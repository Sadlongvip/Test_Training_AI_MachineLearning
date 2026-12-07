import type { ConfusionMatrix, EvalMetrics } from './types.ts';

export function computeConfusion(labels: number[], predictions: number[]): ConfusionMatrix {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < labels.length; i++) {
    const y = labels[i] ? 1 : 0;
    const p = predictions[i] ? 1 : 0;
    if (y === 1 && p === 1) tp++;
    else if (y === 0 && p === 1) fp++;
    else if (y === 0 && p === 0) tn++;
    else fn++;
  }
  return { tp, fp, tn, fn };
}

function safeDiv(n: number, d: number): number {
  return d === 0 ? 0 : n / d;
}

export function computeMetrics(labels: number[], predictions: number[]): EvalMetrics {
  const confusion = computeConfusion(labels, predictions);
  const precision = safeDiv(confusion.tp, confusion.tp + confusion.fp);
  const recall = safeDiv(confusion.tp, confusion.tp + confusion.fn);
  const f1 = safeDiv(2 * precision * recall, precision + recall);
  const accuracy = safeDiv(confusion.tp + confusion.tn, labels.length);
  const support_positive = labels.filter((v) => v === 1).length;
  const support_negative = labels.filter((v) => v === 0).length;
  return {
    precision,
    recall,
    f1,
    accuracy,
    support_positive,
    support_negative,
    confusion,
  };
}

export function roundMetric(n: number, digits = 4): number {
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

export function roundedMetrics(m: EvalMetrics): EvalMetrics {
  return {
    ...m,
    precision: roundMetric(m.precision),
    recall: roundMetric(m.recall),
    f1: roundMetric(m.f1),
    accuracy: roundMetric(m.accuracy),
  };
}
