import fs from 'node:fs';
import path from 'node:path';
import { computeMetrics, roundedMetrics } from './metrics.ts';
import { generateSyntheticDataset, groupHistories, historyForSample, loadDataset, saveDataset, splitDataset } from './dataset.ts';
import { rulePredict } from './ruleBased.ts';
import { buildFeatureNames, predictLogistic, trainLogisticRegression, type LogisticModelArtifact } from './mlOnly.ts';
import { hybridPredict } from './hybrid.ts';
import type { EvalDataset, EvaluationRunResult, MethodEvalResult } from './types.ts';

export const DATA_EVAL_DIR = path.resolve(process.cwd(), 'data', 'eval');
export const DATASET_PATH = path.resolve(DATA_EVAL_DIR, 'dataset.json');
export const MODEL_PATH = path.resolve(DATA_EVAL_DIR, 'model.json');
export const RESULTS_PATH = path.resolve(DATA_EVAL_DIR, 'results.json');
export const RESULTS_MD_PATH = path.resolve(DATA_EVAL_DIR, 'results.md');

export interface RunEvaluationOptions {
  seed?: number;
  trainRatio?: number;
  sequencesPerScenario?: number;
  regenerateDataset?: boolean;
}

export function ensureEvalDir() {
  fs.mkdirSync(DATA_EVAL_DIR, { recursive: true });
}

export function loadOrGenerateDataset(opts: RunEvaluationOptions = {}): EvalDataset {
  ensureEvalDir();
  if (!opts.regenerateDataset && fs.existsSync(DATASET_PATH)) {
    try {
      return loadDataset(DATASET_PATH);
    } catch {
      // fallthrough regenerate
    }
  }
  const dataset = generateSyntheticDataset({
    seed: opts.seed ?? 20260407,
    trainRatio: opts.trainRatio ?? 0.7,
    sequencesPerScenario: opts.sequencesPerScenario ?? 6,
  });
  saveDataset(dataset, DATASET_PATH);
  return dataset;
}

export function runEvaluation(opts: RunEvaluationOptions = {}): EvaluationRunResult {
  const dataset = loadOrGenerateDataset({ regenerateDataset: true, ...opts });
  const { train, test } = splitDataset(dataset);
  const bySeq = groupHistories(dataset.samples);

  // Prepare ML training data
  const trainHistories = train.map((s) => historyForSample(s, bySeq));
  const model = trainLogisticRegression(train, trainHistories, {
    epochs: 450,
    learningRate: 0.06,
    l2: 0.01,
    decisionThreshold: 0.5,
  });

  const yTrue = test.map((s) => s.label);

  const rulePred = test.map((s) => rulePredict(s, historyForSample(s, bySeq)).label);
  const mlPred = test.map((s) => predictLogistic(model, s, historyForSample(s, bySeq)).label);
  const hybridPred = test.map((s) => hybridPredict(s, historyForSample(s, bySeq), model).label);

  const ruleMetrics = roundedMetrics(computeMetrics(yTrue, rulePred));
  const mlMetrics = roundedMetrics(computeMetrics(yTrue, mlPred));
  const hybridMetrics = roundedMetrics(computeMetrics(yTrue, hybridPred));

  const methods: MethodEvalResult[] = [
    {
      method: 'rule_based',
      display_name: 'Rule-based (ngưỡng)',
      description: 'Cảnh báo khi chỉ số vượt ngưỡng cá nhân (Layer 1 threshold rules).',
      metrics: ruleMetrics,
      notes: [
        'Dùng evaluateThresholds() từ pipeline hiện có.',
        'Không dùng Gemini, không dùng mô hình học máy.',
      ],
    },
    {
      method: 'ml_only',
      display_name: 'ML-only (Logistic Regression)',
      description: 'Mô hình Logistic Regression học từ dữ liệu (đặc trưng giá trị + delta + z-score).',
      metrics: mlMetrics,
      threshold: model.decision_threshold,
      notes: [
        'Không dùng luật ngưỡng cứng khi quyết định.',
        'Feature gồm giá trị hiện tại, delta, z-score cửa sổ lịch sử, số điểm bất thường gần đây.',
      ],
    },
    {
      method: 'hybrid_safety_or',
      display_name: 'Hybrid (Safety-OR)',
      description: 'Kết hợp Rule-based và ML-only theo Safety-OR.',
      metrics: hybridMetrics,
      notes: [
        'Công thức: abnormal = rule_abnormal OR ml_abnormal.',
        'Mục tiêu: giữ recall của rule cho ca vượt ngưỡng rõ và bổ sung bắt bất thường theo mẫu dữ liệu.',
      ],
    },
  ];

  const result: EvaluationRunResult = {
    run_id: `EVAL-${Date.now()}`,
    generated_at: new Date().toISOString(),
    dataset_meta: {
      ...dataset.meta,
      split: {
        ...dataset.meta.split,
        train_samples: train.length,
        test_samples: test.length,
      },
    },
    methods,
    comparison_table: methods.map((m) => ({
      method: m.display_name,
      precision: m.metrics.precision,
      recall: m.metrics.recall,
      f1: m.metrics.f1,
      tp: m.metrics.confusion.tp,
      fp: m.metrics.confusion.fp,
      tn: m.metrics.confusion.tn,
      fn: m.metrics.confusion.fn,
    })),
    config: {
      seed: dataset.meta.seed,
      train_ratio: dataset.meta.split.train_ratio,
      ml: {
        model: 'logistic_regression',
        learning_rate: model.learning_rate,
        epochs: model.epochs,
        l2: model.l2,
        decision_threshold: model.decision_threshold,
        features: buildFeatureNames(),
      },
      hybrid: { formula: 'abnormal = rule_abnormal OR ml_abnormal' },
    },
    disclaimer: 'Kết quả đánh giá dựa trên dataset kịch bản giả lập (synthetic) để so sánh phương pháp, không phải bằng chứng hiệu năng lâm sàng thực tế.',
  };

  ensureEvalDir();
  fs.writeFileSync(MODEL_PATH, JSON.stringify(model, null, 2), 'utf-8');
  fs.writeFileSync(RESULTS_PATH, JSON.stringify(result, null, 2), 'utf-8');
  fs.writeFileSync(RESULTS_MD_PATH, renderResultsMarkdown(result), 'utf-8');
  return result;
}

export function getSavedEvaluationResult(): EvaluationRunResult | null {
  if (!fs.existsSync(RESULTS_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(RESULTS_PATH, 'utf-8')) as EvaluationRunResult;
  } catch {
    return null;
  }
}

export function renderResultsMarkdown(result: EvaluationRunResult): string {
  const lines: string[] = [];
  lines.push('# So sánh Rule-based vs ML-only vs Hybrid (Safety-OR)');
  lines.push('');
  lines.push(`- Run ID: ${result.run_id}`);
  lines.push(`- Generated at: ${result.generated_at}`);
  lines.push(`- Dataset: ${result.dataset_meta.name} (seed=${result.dataset_meta.seed})`);
  lines.push(`- Samples: total=${result.dataset_meta.total_samples}, positive=${result.dataset_meta.positive_samples}, negative=${result.dataset_meta.negative_samples}`);
  lines.push(`- Split: train=${result.dataset_meta.split.train_samples}, test=${result.dataset_meta.split.test_samples} (by sequence)`);
  lines.push('');
  lines.push('## Bảng so sánh');
  lines.push('');
  lines.push('| Method | Precision | Recall | F1 | TP | FP | TN | FN |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const row of result.comparison_table) {
    lines.push(`| ${row.method} | ${row.precision.toFixed(4)} | ${row.recall.toFixed(4)} | ${row.f1.toFixed(4)} | ${row.tp} | ${row.fp} | ${row.tn} | ${row.fn} |`);
  }
  lines.push('');
  lines.push('## Ghi chú');
  lines.push('');
  lines.push('- Rule-based: vượt ngưỡng cá nhân (Layer 1).');
  lines.push('- ML-only: Logistic Regression (features: value, delta, z-score, abnormal_count_prev_window).');
  lines.push('- Hybrid: Safety-OR = rule_abnormal OR ml_abnormal.');
  lines.push(`- ${result.disclaimer}`);
  lines.push('');
  return lines.join('\n');
}

export function loadModelArtifact(): LogisticModelArtifact | null {
  if (!fs.existsSync(MODEL_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(MODEL_PATH, 'utf-8')) as LogisticModelArtifact;
  } catch {
    return null;
  }
}
