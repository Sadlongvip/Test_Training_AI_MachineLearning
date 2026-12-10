import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import config from '../datasets/synthetic-vitals-v1/scenarios.json' with { type: 'json' };

type Metric = keyof typeof config.baseline.metrics;
type Baseline = Record<Metric, number>;
type Observed = Record<Metric, number | string>;
type Scenario = keyof typeof config.scenarios;
type Anomaly = Exclude<Scenario, 'daily_variation'>;

interface Episode {
  scenario: Anomaly;
  start: number;
  end: number;
}

const metrics = Object.keys(config.baseline.metrics) as Metric[];
const scenarios = config.scenarios;
const intervalMs = config.interval_minutes * 60_000;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function planEpisodes(random: () => number): Episode[] {
  const anomalyTypes = (Object.keys(scenarios) as Scenario[])
    .filter((scenario): scenario is Anomaly => scenario !== 'daily_variation');
  const order = anomalyTypes.flatMap((scenario) =>
    Array<Anomaly>(scenarios[scenario].episodes_per_resident).fill(scenario));

  const { block_readings: blockSize, block_margin_readings: margin, initial_normal_readings: warmup } = config;
  if (warmup + order.length * blockSize !== config.readings_per_resident) {
    throw new Error('Số khối kịch bản không khớp số lượt đo trên mỗi cư dân.');
  }

  for (let index = order.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [order[index], order[swap]] = [order[swap], order[index]];
  }

  return order.map((scenario, block) => {
    const duration = scenarios[scenario].readings_per_episode;
    const placements = blockSize - 2 * margin - duration + 1;
    if (placements < 1) throw new Error(`Kịch bản ${scenario} dài hơn phần cho phép trong khối.`);
    const start = warmup + block * blockSize + margin + Math.floor(random() * placements);
    return { scenario, start, end: start + duration };
  });
}

function baselineMetrics(makeValue: (metric: Metric) => number): Baseline {
  return Object.fromEntries(metrics.map((metric) => [metric, makeValue(metric)])) as Baseline;
}

function measureBaseline(
  state: Baseline,
  centers: Baseline,
  timestamp: number,
  random: () => number,
): Baseline {
  const localHour = new Date(timestamp + config.local_utc_offset_minutes * 60_000).getUTCHours();
  const sleeping = config.baseline.sleep_hours.some(([start, end]) => localHour >= start && localHour < end);
  const active = config.baseline.activity_hours.some(([start, end]) => localHour >= start && localHour < end);
  return baselineMetrics((metric) => {
    const model = config.baseline.metrics[metric];
    const shift = sleeping ? model.sleep_shift : active ? model.activity_shift : 0;
    const target = centers[metric] + shift;
    state[metric] += (target - state[metric]) * config.baseline.reversion + (2 * random() - 1) * model.jitter;
    return Number(state[metric].toFixed(model.decimals));
  });
}

function observe(
  baseline: Baseline,
  scenario: Anomaly,
  episodeAnchor: Baseline,
  episodeStep: number,
  beforeEpisode: Observed,
): Observed {
  const observed: Observed = { ...baseline };
  switch (scenario) {
    case 'heart_rate_spike':
    case 'sensor_noise_spike':
      observed.heart_rate_bpm = baseline.heart_rate_bpm + scenarios[scenario].heart_rate_delta_bpm;
      break;
    case 'systolic_drift':
      observed.systolic_bp_mmhg = episodeAnchor.systolic_bp_mmhg +
        episodeStep * scenarios.systolic_drift.systolic_delta_mmhg_per_reading;
      break;
    case 'joint_vital_shift':
      observed.heart_rate_bpm = baseline.heart_rate_bpm + scenarios.joint_vital_shift.heart_rate_delta_bpm;
      observed.spo2_percent = baseline.spo2_percent + scenarios.joint_vital_shift.spo2_delta_percentage_points;
      observed.systolic_bp_mmhg = baseline.systolic_bp_mmhg + scenarios.joint_vital_shift.systolic_delta_mmhg;
      break;
    case 'sensor_freeze':
      for (const metric of scenarios.sensor_freeze.metrics as Metric[]) observed[metric] = beforeEpisode[metric];
      break;
    case 'missing_spo2':
    case 'invalid_temperature':
      observed[scenarios[scenario].metric as Metric] = scenarios[scenario].csv_value;
      break;
  }
  return observed;
}

export function generateSyntheticVitalsCsv(): string {
  const random = mulberry32(config.seed);
  const startTimestamp = Date.parse(config.start_timestamp);
  const lines = [['patient_id', 'timestamp', ...metrics, 'label', 'scenario_type'].join(',')];

  for (let resident = 1; resident <= config.resident_count; resident += 1) {
    const patientId = `SYN-${String(resident).padStart(3, '0')}`;
    const episodes = planEpisodes(random);
    const centers = baselineMetrics((metric) => {
      const { center, resident_spread: spread } = config.baseline.metrics[metric];
      return center + (2 * random() - 1) * spread;
    });
    const state = { ...centers };
    let episodeAnchor = centers;
    let beforeEpisode: Observed = centers;
    let previous: Observed = centers;

    for (let index = 0; index < config.readings_per_resident; index += 1) {
      const timestamp = startTimestamp + index * intervalMs;
      const baseline = measureBaseline(state, centers, timestamp, random);
      const episode = episodes[0];
      let scenario: Scenario = 'daily_variation';
      let values: Observed = baseline;

      if (episode && index >= episode.start) {
        scenario = episode.scenario;
        if (index === episode.start) {
          episodeAnchor = baseline;
          beforeEpisode = previous;
        }
        values = observe(baseline, scenario, episodeAnchor, index - episode.start + 1, beforeEpisode);
        if (index + 1 === episode.end) episodes.shift();
      }

      lines.push([
        patientId, new Date(timestamp).toISOString(), ...metrics.map((metric) => values[metric]),
        scenarios[scenario].label, scenario,
      ].join(','));
      previous = values;
    }
  }

  return lines.join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const output = new URL('../datasets/synthetic-vitals-v1/readings.csv', import.meta.url);
  writeFileSync(output, generateSyntheticVitalsCsv(), 'utf8');
  console.log('Đã tạo datasets/synthetic-vitals-v1/readings.csv');
}
