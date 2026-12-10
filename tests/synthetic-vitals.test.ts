import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import config from '../datasets/synthetic-vitals-v1/scenarios.json' with { type: 'json' };
import { MONITORING_CONFIG } from '../server/monitoringConfig.ts';
import { evaluateReadingLocally } from '../server/pipeline.ts';
import { generateSyntheticVitalsCsv } from '../scripts/generate-synthetic-vitals.ts';
import type { Evaluation, Patient } from '../src/types/clinical.ts';

const output = new URL('../datasets/synthetic-vitals-v1/readings.csv', import.meta.url);
const csv = readFileSync(output, 'utf8');
const [header, ...lines] = csv.trimEnd().split('\n');
const metricKeys = Object.keys(MONITORING_CONFIG.default_patient_thresholds);
const rows = lines.map((line) => {
  const [patientId, timestamp, ...columns] = line.split(',');
  const [label, scenario] = columns.slice(metricKeys.length);
  const metrics = Object.fromEntries(metricKeys.flatMap((key, index) => {
    const cell = columns[index];
    return cell === '' ? [] : [[key, cell === 'ERR' ? cell : Number(cell)]];
  }));
  return { patientId, timestamp, label, scenario, metrics, columnCount: columns.length + 2 };
});

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

test('seeded CSV matches the saved dataset and scenario schedule', () => {
  assert.equal(sha256(generateSyntheticVitalsCsv()), sha256(csv));
  assert.equal(sha256(generateSyntheticVitalsCsv()), sha256(csv));
  assert.deepEqual(header.split(','), ['patient_id', 'timestamp', ...metricKeys, 'label', 'scenario_type']);
  assert.equal(rows.length, config.expected_rows);
  const byLabel: Record<string, number> = {};
  const byScenario: Record<string, number> = {};

  for (const [index, row] of rows.entries()) {
    const resident = Math.floor(index / config.readings_per_resident) + 1;
    const step = index % config.readings_per_resident;
    const time = Date.parse(config.start_timestamp) + step * config.interval_minutes * 60_000;
    assert.equal(row.patientId, `SYN-${String(resident).padStart(3, '0')}`);
    assert.equal(row.timestamp, new Date(time).toISOString());
    assert.equal(row.columnCount, metricKeys.length + 4);
    const scenario = config.scenarios[row.scenario as keyof typeof config.scenarios];
    assert.ok(scenario, `Unknown scenario ${row.scenario}`);
    assert.equal(row.label, scenario.label);
    byLabel[row.label] = (byLabel[row.label] ?? 0) + 1;
    byScenario[row.scenario] = (byScenario[row.scenario] ?? 0) + 1;
    const expectedCount = row.scenario === 'missing_spo2' ? metricKeys.length - 1 : metricKeys.length;
    assert.equal(Object.keys(row.metrics).length, expectedCount);
    assert.equal(Object.hasOwn(row.metrics, 'spo2_percent'), row.scenario !== 'missing_spo2');
    for (const [metric, value] of Object.entries(row.metrics)) {
      if (metric === 'temperature_c' && row.scenario === 'invalid_temperature') {
        assert.equal(value, 'ERR');
      } else {
        assert.ok(Number.isFinite(value), `Invalid ${metric} at CSV row ${index + 2}`);
      }
    }
  }

  assert.deepEqual(byLabel, config.expected_label_rows);
  for (const [name, scenario] of Object.entries(config.scenarios)) {
    assert.equal(byScenario[name], scenario.expected_rows, name);
  }

  for (let offset = 0; offset < rows.length; offset += config.readings_per_resident) {
    const residentRows = rows.slice(offset, offset + config.readings_per_resident);
    assert.ok(residentRows.slice(0, config.initial_normal_readings).every((row) => row.label === 'NORMAL'));
    const episodes: Record<string, number> = {};
    for (let start = config.initial_normal_readings; start < residentRows.length; start += config.block_readings) {
      const block = residentRows.slice(start, start + config.block_readings);
      const first = block.findIndex((row) => row.label !== 'NORMAL');
      const duration = block.filter((row) => row.label !== 'NORMAL').length;
      assert.ok(first >= config.block_margin_readings);
      assert.ok(first + duration <= block.length - config.block_margin_readings);
      const name = block[first].scenario;
      const scenario = config.scenarios[name as keyof typeof config.scenarios];
      assert.ok('readings_per_episode' in scenario);
      assert.equal(duration, scenario.readings_per_episode);
      const episode = block.slice(first, first + duration);
      assert.ok(episode.every((row) => row.scenario === name));
      episodes[name] = (episodes[name] ?? 0) + 1;

      if (name === 'sensor_freeze') {
        for (const row of episode) {
          assert.equal(row.metrics.heart_rate_bpm, block[first - 1].metrics.heart_rate_bpm);
          assert.equal(row.metrics.spo2_percent, block[first - 1].metrics.spo2_percent);
        }
      } else if (name === 'systolic_drift') {
        for (let index = 1; index < episode.length; index += 1) {
          const change = Number(episode[index].metrics.systolic_bp_mmhg) -
            Number(episode[index - 1].metrics.systolic_bp_mmhg);
          assert.equal(change, config.scenarios.systolic_drift.systolic_delta_mmhg_per_reading);
        }
      }
    }
    for (const [name, scenario] of Object.entries(config.scenarios)) {
      if ('episodes_per_resident' in scenario) assert.equal(episodes[name], scenario.episodes_per_resident, name);
    }
  }
});

test('Layer 1 replay misses in-range health patterns and flags numeric sensor noise', (t) => {
  const patient: Patient = {
    patient_id: '', full_name: '', age: 75, sex: null, room: null, medical_notes: '', caregiver: null,
    nguong_ca_nhan: MONITORING_CONFIG.default_patient_thresholds,
  };
  let history: Evaluation[] = [];
  const missed = { systolic_drift: 0, joint_vital_shift: 0 };
  let noiseCrossings = 0;

  for (const [index, row] of rows.entries()) {
    if (patient.patient_id !== row.patientId) {
      history = [];
      patient.patient_id = row.patientId;
    }
    const evaluation = evaluateReadingLocally({
      patient,
      rawReading: { patient_id: row.patientId, timestamp: row.timestamp, metrics: row.metrics },
      history,
      seqFallback: index + 1,
    });
    const { any_trigger: triggered, findings } = evaluation.rule_result;
    if (row.scenario === 'systolic_drift' || row.scenario === 'joint_vital_shift') {
      assert.equal(row.label, 'HEALTH_PATTERN_ANOMALY');
      if (!triggered && findings.length === metricKeys.length && findings.every((finding) => !finding.exceeds_threshold)) {
        missed[row.scenario] += 1;
      }
    } else if (row.scenario === 'sensor_noise_spike') {
      assert.equal(row.label, 'DATA_QUALITY_ANOMALY');
      if (findings.some((finding) => finding.metric_name === 'heart_rate_bpm' && finding.exceeds_threshold)) {
        noiseCrossings += 1;
      }
    } else if (row.scenario === 'missing_spo2' || row.scenario === 'invalid_temperature') {
      const expected = row.scenario === 'missing_spo2' ? ['spo2_percent', 'missing'] : ['temperature_c', 'invalid'];
      assert.ok(evaluation.health_check.data_issues?.some(
        (issue) => issue.metric_name === expected[0] && issue.kind === expected[1],
      ));
    }
    history.push(evaluation);
  }

  assert.ok(missed.systolic_drift > 0);
  assert.ok(missed.joint_vital_shift > 0);
  assert.ok(noiseCrossings > 0);
  t.diagnostic(`Layer 1 misses: ${missed.systolic_drift} drift, ${missed.joint_vital_shift} joint shift. Noise crossings: ${noiseCrossings}.`);
});
