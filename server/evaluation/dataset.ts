import fs from 'node:fs';
import path from 'node:path';
import type { MetricThreshold } from '../../src/types/clinical.ts';
import { EVAL_METRICS, type EvalDataset, type EvalMetricName, type EvalPatientProfile, type EvalSample, type EvalScenario } from './types.ts';

function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rand(rng: () => number, min: number, max: number) {
  return min + (max - min) * rng();
}
function randint(rng: () => number, min: number, max: number) {
  return Math.floor(rand(rng, min, max + 1));
}
function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}
function round1(v: number) { return Math.round(v * 10) / 10; }

function makeThresholds(profile: 'adult' | 'elderly'): Record<EvalMetricName, MetricThreshold> {
  if (profile === 'elderly') {
    return {
      heart_rate_bpm: { label: 'Nhịp tim', unit: 'bpm', min: 55, max: 100, critical_min: 40, critical_max: 120 },
      spo2_percent: { label: 'SpO2', unit: '%', min: 92, critical_min: 88 },
      systolic_bp_mmhg: { label: 'Huyết áp tâm thu', unit: 'mmHg', min: 95, max: 145, critical_min: 80, critical_max: 170 },
      diastolic_bp_mmhg: { label: 'Huyết áp tâm trương', unit: 'mmHg', min: 60, max: 90, critical_min: 50, critical_max: 110 },
      temperature_c: { label: 'Nhiệt độ', unit: '°C', min: 36.0, max: 37.5, critical_min: 35.0, critical_max: 38.5 },
    };
  }
  return {
    heart_rate_bpm: { label: 'Nhịp tim', unit: 'bpm', min: 60, max: 100, critical_min: 45, critical_max: 125 },
    spo2_percent: { label: 'SpO2', unit: '%', min: 94, critical_min: 90 },
    systolic_bp_mmhg: { label: 'Huyết áp tâm thu', unit: 'mmHg', min: 95, max: 135, critical_min: 85, critical_max: 160 },
    diastolic_bp_mmhg: { label: 'Huyết áp tâm trương', unit: 'mmHg', min: 60, max: 85, critical_min: 50, critical_max: 100 },
    temperature_c: { label: 'Nhiệt độ', unit: '°C', min: 36.2, max: 37.5, critical_min: 35.2, critical_max: 38.5 },
  };
}

const PATIENTS: EvalPatientProfile[] = [
  { patient_id: 'E001', age: 76, sex: 'male', medical_notes: 'COPD nhẹ, tăng huyết áp', nguong_ca_nhan: makeThresholds('elderly') },
  { patient_id: 'E002', age: 64, sex: 'female', medical_notes: 'Suy tim mạn, đái tháo đường type 2', nguong_ca_nhan: makeThresholds('adult') },
  { patient_id: 'E003', age: 52, sex: 'male', medical_notes: 'Viêm phổi đang điều trị', nguong_ca_nhan: makeThresholds('adult') },
  { patient_id: 'E004', age: 71, sex: 'female', medical_notes: 'Rối loạn lipid máu, tăng huyết áp', nguong_ca_nhan: makeThresholds('elderly') },
];

type ScenarioDef = {
  scenario: EvalScenario;
  label: 0 | 1;
  length: number;
  weight: number;
  generator: (rng: () => number, p: EvalPatientProfile, t: number) => Record<EvalMetricName, number>;
};

function baseVitals(rng: () => number, p: EvalPatientProfile): Record<EvalMetricName, number> {
  const elderly = p.age >= 70;
  return {
    heart_rate_bpm: randint(rng, elderly ? 68 : 65, elderly ? 86 : 82),
    spo2_percent: randint(rng, elderly ? 94 : 96, 99),
    systolic_bp_mmhg: randint(rng, elderly ? 118 : 108, elderly ? 136 : 126),
    diastolic_bp_mmhg: randint(rng, 70, elderly ? 84 : 80),
    temperature_c: round1(rand(rng, 36.4, 37.1)),
  };
}

const SCENARIOS: ScenarioDef[] = [
  {
    scenario: 'normal_stable',
    label: 0,
    length: 18,
    weight: 3,
    generator: (rng, p) => {
      const b = baseVitals(rng, p);
      return {
        heart_rate_bpm: clamp(b.heart_rate_bpm + randint(rng, -4, 4), 58, 96),
        spo2_percent: clamp(b.spo2_percent + randint(rng, -1, 1), 94, 100),
        systolic_bp_mmhg: clamp(b.systolic_bp_mmhg + randint(rng, -6, 6), 100, 138),
        diastolic_bp_mmhg: clamp(b.diastolic_bp_mmhg + randint(rng, -4, 4), 60, 86),
        temperature_c: round1(clamp(b.temperature_c + rand(rng, -0.2, 0.2), 36.1, 37.4)),
      };
    },
  },
  {
    scenario: 'normal_borderline_noise',
    label: 0,
    length: 18,
    weight: 2,
    generator: (rng, p) => {
      const b = baseVitals(rng, p);
      // near edges but mostly within personal thresholds; includes noise/spikes
      return {
        heart_rate_bpm: clamp(b.heart_rate_bpm + randint(rng, -8, 12), 58, 102),
        spo2_percent: clamp(b.spo2_percent + randint(rng, -3, 0), 92, 99),
        systolic_bp_mmhg: clamp(b.systolic_bp_mmhg + randint(rng, -5, 12), 100, 142),
        diastolic_bp_mmhg: clamp(b.diastolic_bp_mmhg + randint(rng, -4, 8), 60, 90),
        temperature_c: round1(clamp(b.temperature_c + rand(rng, -0.1, 0.35), 36.2, 37.7)),
      };
    },
  },
  {
    scenario: 'hypoxia_tachycardia',
    label: 1,
    length: 16,
    weight: 2,
    generator: (rng, p, t) => {
      const b = baseVitals(rng, p);
      const phase = Math.min(1, t / 8);
      return {
        heart_rate_bpm: clamp(Math.round(b.heart_rate_bpm + 15 + phase * 25 + randint(rng, -3, 4)), 95, 145),
        spo2_percent: clamp(Math.round(96 - phase * 10 + randint(rng, -2, 1)), 82, 96),
        systolic_bp_mmhg: clamp(b.systolic_bp_mmhg + randint(rng, -5, 10), 100, 155),
        diastolic_bp_mmhg: clamp(b.diastolic_bp_mmhg + randint(rng, -4, 6), 60, 95),
        temperature_c: round1(clamp(b.temperature_c + rand(rng, 0, 0.5), 36.5, 38.0)),
      };
    },
  },
  {
    scenario: 'hypertensive_surge',
    label: 1,
    length: 16,
    weight: 2,
    generator: (rng, p, t) => {
      const b = baseVitals(rng, p);
      const phase = Math.min(1, t / 7);
      return {
        heart_rate_bpm: clamp(b.heart_rate_bpm + randint(rng, 0, 18), 65, 120),
        spo2_percent: clamp(b.spo2_percent + randint(rng, -2, 0), 92, 100),
        systolic_bp_mmhg: clamp(Math.round(130 + phase * 45 + randint(rng, -4, 6)), 135, 195),
        diastolic_bp_mmhg: clamp(Math.round(82 + phase * 20 + randint(rng, -3, 4)), 85, 125),
        temperature_c: round1(clamp(b.temperature_c + rand(rng, -0.1, 0.2), 36.3, 37.6)),
      };
    },
  },
  {
    scenario: 'fever_tachycardia',
    label: 1,
    length: 16,
    weight: 2,
    generator: (rng, p, t) => {
      const b = baseVitals(rng, p);
      const phase = Math.min(1, t / 7);
      return {
        heart_rate_bpm: clamp(Math.round(b.heart_rate_bpm + 10 + phase * 28 + randint(rng, -3, 5)), 90, 150),
        spo2_percent: clamp(Math.round(97 - phase * 4 + randint(rng, -1, 1)), 90, 99),
        systolic_bp_mmhg: clamp(b.systolic_bp_mmhg + randint(rng, -8, 8), 95, 145),
        diastolic_bp_mmhg: clamp(b.diastolic_bp_mmhg + randint(rng, -5, 5), 58, 92),
        temperature_c: round1(clamp(37.2 + phase * 1.8 + rand(rng, -0.1, 0.2), 37.5, 40.2)),
      };
    },
  },
  {
    scenario: 'bradycardia_hypotension',
    label: 1,
    length: 14,
    weight: 1,
    generator: (rng, p, t) => {
      const b = baseVitals(rng, p);
      const phase = Math.min(1, t / 6);
      return {
        heart_rate_bpm: clamp(Math.round(70 - phase * 30 + randint(rng, -3, 2)), 35, 75),
        spo2_percent: clamp(Math.round(96 - phase * 3 + randint(rng, -1, 1)), 90, 99),
        systolic_bp_mmhg: clamp(Math.round(115 - phase * 35 + randint(rng, -4, 3)), 75, 120),
        diastolic_bp_mmhg: clamp(Math.round(74 - phase * 22 + randint(rng, -3, 2)), 40, 78),
        temperature_c: round1(clamp(b.temperature_c + rand(rng, -0.2, 0.1), 35.8, 37.2)),
      };
    },
  },
  {
    scenario: 'sudden_deterioration',
    label: 1,
    length: 14,
    weight: 1,
    generator: (rng, p, t) => {
      const b = baseVitals(rng, p);
      // sudden drop/rise after stable start (tests delta/z-score behavior)
      const shock = t >= 6;
      return {
        heart_rate_bpm: clamp(Math.round((shock ? b.heart_rate_bpm + 35 : b.heart_rate_bpm + randint(rng, -2, 2)) + randint(rng, -3, 3)), 60, 150),
        spo2_percent: clamp(Math.round((shock ? 89 : b.spo2_percent) + randint(rng, -2, 1)), 82, 99),
        systolic_bp_mmhg: clamp(Math.round((shock ? 160 : b.systolic_bp_mmhg) + randint(rng, -5, 5)), 100, 185),
        diastolic_bp_mmhg: clamp(Math.round((shock ? 100 : b.diastolic_bp_mmhg) + randint(rng, -4, 4)), 60, 115),
        temperature_c: round1(clamp((shock ? 38.8 : b.temperature_c) + rand(rng, -0.1, 0.2), 36.2, 40.0)),
      };
    },
  },
  {
    scenario: 'subtle_drift_abnormal',
    label: 1,
    length: 16,
    weight: 1,
    generator: (rng, p, t) => {
      const b = baseVitals(rng, p);
      // abnormal trend/drift but many points remain within static thresholds (rule may miss early drift)
      const phase = Math.min(1, t / 10);
      return {
        heart_rate_bpm: clamp(Math.round(b.heart_rate_bpm + phase * 22 + randint(rng, -2, 3)), 60, 118),
        spo2_percent: clamp(Math.round(b.spo2_percent - phase * 4 + randint(rng, -1, 0)), 90, 99),
        systolic_bp_mmhg: clamp(Math.round(b.systolic_bp_mmhg + phase * 18 + randint(rng, -4, 4)), 100, 150),
        diastolic_bp_mmhg: clamp(Math.round(b.diastolic_bp_mmhg + phase * 10 + randint(rng, -3, 3)), 60, 96),
        temperature_c: round1(clamp(b.temperature_c + phase * 0.9 + rand(rng, -0.1, 0.15), 36.2, 38.2)),
      };
    },
  },
];

export interface GenerateDatasetOptions {
  seed?: number;
  trainRatio?: number;
  sequencesPerScenario?: number;
}

export function generateSyntheticDataset(opts: GenerateDatasetOptions = {}): EvalDataset {
  const seed = opts.seed ?? 20260407;
  const trainRatio = opts.trainRatio ?? 0.7;
  const sequencesPerScenario = opts.sequencesPerScenario ?? 6;
  const rng = mulberry32(seed);
  const samples: EvalSample[] = [];

  let seqCounter = 0;
  let sampleCounter = 0;
  const scenarioCounts = {} as Record<EvalScenario, number>;

  for (const scenario of SCENARIOS) {
    scenarioCounts[scenario.scenario] = 0;
    for (let s = 0; s < sequencesPerScenario; s++) {
      const patient = PATIENTS[(seqCounter + s) % PATIENTS.length];
      const seqId = `SEQ_${String(++seqCounter).padStart(4, '0')}_${scenario.scenario}`;
      const length = scenario.length + randint(rng, -2, 3);
      const baseTime = Date.parse('2026-12-07T00:00:00+07:00') + seqCounter * 3600_000;
      for (let t = 0; t < length; t++) {
        const metrics = scenario.generator(rng, patient, t);
        // ensure all metric keys present and rounded
        const normalized = {
          heart_rate_bpm: Math.round(metrics.heart_rate_bpm),
          spo2_percent: Math.round(metrics.spo2_percent),
          systolic_bp_mmhg: Math.round(metrics.systolic_bp_mmhg),
          diastolic_bp_mmhg: Math.round(metrics.diastolic_bp_mmhg),
          temperature_c: round1(metrics.temperature_c),
        } as Record<EvalMetricName, number>;

        // Derive label by scenario plus safety rule: if scenario marked abnormal only after onset, keep 0 before onset.
        let label: 0 | 1 = scenario.label;
        if (scenario.scenario === 'sudden_deterioration') {
          label = t >= 6 ? 1 : 0;
        }
        // borderline noise can occasionally cross one mild threshold due to randomness; keep label 0 but rare cases are allowed as hard FP tests.
        // (ground truth is scenario-defined)

        sampleCounter++;
        samples.push({
          id: `S${String(sampleCounter).padStart(5, '0')}`,
          sequence_id: seqId,
          patient_id: patient.patient_id,
          t_index: t,
          timestamp: new Date(baseTime + t * 5 * 60_000).toISOString(),
          scenario: scenario.scenario,
          label,
          metrics: normalized,
          patient,
        });
        scenarioCounts[scenario.scenario] = (scenarioCounts[scenario.scenario] ?? 0) + 1;
      }
    }
  }

  // deterministic split by sequence id hash-like order
  const seqIds = Array.from(new Set(samples.map((s) => s.sequence_id)));
  const sortedSeqs = seqIds.sort((a, b) => a.localeCompare(b));
  const trainSeqCount = Math.max(1, Math.floor(sortedSeqs.length * trainRatio));
  const trainSeqs = new Set(sortedSeqs.slice(0, trainSeqCount));
  const testSeqs = new Set(sortedSeqs.slice(trainSeqCount));
  const trainSamples = samples.filter((s) => trainSeqs.has(s.sequence_id)).length;
  const testSamples = samples.filter((s) => testSeqs.has(s.sequence_id)).length;

  const positive = samples.filter((s) => s.label === 1).length;
  const negative = samples.length - positive;

  return {
    meta: {
      name: 'synthetic_vitals_scenario_dataset_v1',
      seed,
      generated_at: new Date().toISOString(),
      total_samples: samples.length,
      positive_samples: positive,
      negative_samples: negative,
      scenarios: scenarioCounts,
      split: {
        train_ratio: trainRatio,
        test_ratio: round1(1 - trainRatio),
        train_sequences: trainSeqs.size,
        test_sequences: testSeqs.size,
        train_samples: trainSamples,
        test_samples: testSamples,
      },
      metric_keys: [...EVAL_METRICS],
      label_definition: 'Binary label per reading: 1=abnormal clinical scenario requiring alert, 0=normal/borderline-safe scenario. sudden_deterioration is labeled 0 before onset and 1 from onset onward.',
    },
    samples,
  };
}

export function splitDataset(dataset: EvalDataset): { train: EvalSample[]; test: EvalSample[]; trainSeqs: Set<string>; testSeqs: Set<string> } {
  const seqIds = Array.from(new Set(dataset.samples.map((s) => s.sequence_id))).sort((a, b) => a.localeCompare(b));
  const trainSeqCount = Math.max(1, Math.floor(seqIds.length * dataset.meta.split.train_ratio));
  const trainSeqs = new Set(seqIds.slice(0, trainSeqCount));
  const testSeqs = new Set(seqIds.slice(trainSeqCount));
  return {
    train: dataset.samples.filter((s) => trainSeqs.has(s.sequence_id)),
    test: dataset.samples.filter((s) => testSeqs.has(s.sequence_id)),
    trainSeqs,
    testSeqs,
  };
}

export function groupHistories(samples: EvalSample[]): Map<string, EvalSample[]> {
  const bySeq = new Map<string, EvalSample[]>();
  for (const s of samples) {
    const arr = bySeq.get(s.sequence_id) ?? [];
    arr.push(s);
    bySeq.set(s.sequence_id, arr);
  }
  for (const arr of bySeq.values()) arr.sort((a, b) => a.t_index - b.t_index);
  return bySeq;
}

export function historyForSample(sample: EvalSample, bySeq: Map<string, EvalSample[]>): EvalSample[] {
  const seq = bySeq.get(sample.sequence_id) ?? [];
  return seq.filter((s) => s.t_index < sample.t_index);
}

export function saveDataset(dataset: EvalDataset, outPath: string) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(dataset, null, 2), 'utf-8');
}

export function loadDataset(filePath: string): EvalDataset {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as EvalDataset;
}

