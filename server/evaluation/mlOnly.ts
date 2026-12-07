import type { EvalMetricName, EvalSample } from './types.ts';
import { metricNames } from './ruleBased.ts';

export interface Standardizer {
  mean: number[];
  std: number[];
}

export interface LogisticModelArtifact {
  model: 'logistic_regression';
  feature_names: string[];
  weights: number[]; // includes bias as last element
  standardizer: Standardizer;
  decision_threshold: number;
  train_samples: number;
  epochs: number;
  learning_rate: number;
  l2: number;
}

function sigmoid(z: number): number {
  if (z >= 0) {
    const ez = Math.exp(-z);
    return 1 / (1 + ez);
  }
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
}

function std(values: number[], m: number): number {
  if (values.length <= 1) return 1;
  const v = values.reduce((acc, x) => acc + (x - m) * (x - m), 0) / values.length;
  const s = Math.sqrt(v);
  return s < 1e-6 ? 1 : s;
}

export function buildFeatureNames(): string[] {
  const names: string[] = [];
  const metrics = metricNames();
  for (const m of metrics) names.push(`${m}_value`);
  for (const m of metrics) names.push(`${m}_delta`);
  for (const m of metrics) names.push(`${m}_zscore`);
  names.push('abnormal_count_prev_window');
  return names;
}

export function extractFeatures(sample: EvalSample, history: EvalSample[]): number[] {
  const metrics = metricNames();
  const prev = history.length > 0 ? history[history.length - 1] : undefined;
  const features: number[] = [];

  for (const m of metrics) features.push(sample.metrics[m]);
  for (const m of metrics) {
    const prevVal = prev ? prev.metrics[m] : sample.metrics[m];
    features.push(Number((sample.metrics[m] - prevVal).toFixed(4)));
  }
  for (const m of metrics) {
    const window = history.slice(-6).map((h) => h.metrics[m]);
    if (window.length < 2) {
      features.push(0);
    } else {
      const mu = mean(window);
      const sd = std(window, mu);
      features.push(Number(((sample.metrics[m] - mu) / sd).toFixed(4)));
    }
  }

  // count how many prior readings in short window were labeled abnormal (contextual trend feature)
  const prevWindow = history.slice(-5);
  const abnormalCount = prevWindow.filter((h) => h.label === 1).length;
  features.push(abnormalCount);

  return features;
}

export function fitStandardizer(rows: number[][]): Standardizer {
  if (rows.length === 0) return { mean: [], std: [] };
  const dim = rows[0].length;
  const means: number[] = [];
  const stds: number[] = [];
  for (let j = 0; j < dim; j++) {
    const col = rows.map((r) => r[j]);
    const m = mean(col);
    means.push(m);
    stds.push(std(col, m));
  }
  return { mean: means, std: stds };
}

export function applyStandardizer(rows: number[][], scaler: Standardizer): number[][] {
  return rows.map((row) => row.map((v, j) => (v - scaler.mean[j]) / (scaler.std[j] || 1)));
}

export function trainLogisticRegression(
  samples: EvalSample[],
  histories: EvalSample[][],
  opts?: { epochs?: number; learningRate?: number; l2?: number; decisionThreshold?: number }
): LogisticModelArtifact {
  const epochs = opts?.epochs ?? 400;
  const learningRate = opts?.learningRate ?? 0.05;
  const l2 = opts?.l2 ?? 0.01;
  const decisionThreshold = opts?.decisionThreshold ?? 0.5;
  const featureNames = buildFeatureNames();
  const Xraw = samples.map((s, i) => extractFeatures(s, histories[i]));
  const y = samples.map((s) => s.label);
  const scaler = fitStandardizer(Xraw);
  const X = applyStandardizer(Xraw, scaler);
  const dim = featureNames.length;
  const weights = new Array(dim + 1).fill(0); // last is bias

  for (let epoch = 0; epoch < epochs; epoch++) {
    const grad = new Array(dim + 1).fill(0);
    for (let i = 0; i < X.length; i++) {
      const xi = X[i];
      let z = weights[dim];
      for (let j = 0; j < dim; j++) z += weights[j] * xi[j];
      const p = sigmoid(z);
      const err = p - y[i];
      for (let j = 0; j < dim; j++) grad[j] += err * xi[j];
      grad[dim] += err;
    }
    const n = Math.max(1, X.length);
    for (let j = 0; j < dim; j++) {
      grad[j] = grad[j] / n + l2 * weights[j];
      weights[j] -= learningRate * grad[j];
    }
    grad[dim] = grad[dim] / n;
    weights[dim] -= learningRate * grad[dim];
  }

  return {
    model: 'logistic_regression',
    feature_names: featureNames,
    weights,
    standardizer: scaler,
    decision_threshold: decisionThreshold,
    train_samples: samples.length,
    epochs,
    learning_rate: learningRate,
    l2,
  };
}

export function predictLogisticProbability(
  model: LogisticModelArtifact,
  sample: EvalSample,
  history: EvalSample[]
): number {
  const xRaw = extractFeatures(sample, history);
  const x = xRaw.map((v, j) => (v - model.standardizer.mean[j]) / (model.standardizer.std[j] || 1));
  let z = model.weights[model.weights.length - 1];
  for (let j = 0; j < x.length; j++) z += model.weights[j] * x[j];
  return sigmoid(z);
}

export function predictLogistic(model: LogisticModelArtifact, sample: EvalSample, history: EvalSample[]): { label: 0 | 1; score: number } {
  const p = predictLogisticProbability(model, sample, history);
  return { label: p >= model.decision_threshold ? 1 : 0, score: p };
}
