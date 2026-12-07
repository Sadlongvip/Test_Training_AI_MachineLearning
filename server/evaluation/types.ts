import type { MetricThreshold } from '../../src/types/clinical.ts';

export const EVAL_METRICS = [
  'heart_rate_bpm',
  'spo2_percent',
  'systolic_bp_mmhg',
  'diastolic_bp_mmhg',
  'temperature_c',
] as const;

export type EvalMetricName = (typeof EVAL_METRICS)[number];

export type BinaryLabel = 0 | 1;

export type EvalScenario =
  | 'normal_stable'
  | 'normal_borderline_noise'
  | 'hypoxia_tachycardia'
  | 'hypertensive_surge'
  | 'fever_tachycardia'
  | 'bradycardia_hypotension'
  | 'sudden_deterioration'
  | 'subtle_drift_abnormal';

export interface EvalPatientProfile {
  patient_id: string;
  age: number;
  sex: 'male' | 'female';
  medical_notes: string;
  nguong_ca_nhan: Record<EvalMetricName, MetricThreshold>;
}

export interface EvalSample {
  id: string;
  sequence_id: string;
  patient_id: string;
  t_index: number;
  timestamp: string;
  scenario: EvalScenario;
  label: BinaryLabel;
  metrics: Record<EvalMetricName, number>;
  patient: EvalPatientProfile;
}

export interface EvalDatasetMeta {
  name: string;
  seed: number;
  generated_at: string;
  total_samples: number;
  positive_samples: number;
  negative_samples: number;
  scenarios: Record<EvalScenario, number>;
  split: {
    train_ratio: number;
    test_ratio: number;
    train_sequences: number;
    test_sequences: number;
    train_samples: number;
    test_samples: number;
  };
  metric_keys: EvalMetricName[];
  label_definition: string;
}

export interface EvalDataset {
  meta: EvalDatasetMeta;
  samples: EvalSample[];
}

export interface ConfusionMatrix {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface EvalMetrics {
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  support_positive: number;
  support_negative: number;
  confusion: ConfusionMatrix;
}

export interface MethodEvalResult {
  method: 'rule_based' | 'ml_only' | 'hybrid_safety_or';
  display_name: string;
  description: string;
  metrics: EvalMetrics;
  threshold?: number;
  notes: string[];
}

export interface EvaluationRunResult {
  run_id: string;
  generated_at: string;
  dataset_meta: EvalDatasetMeta;
  methods: MethodEvalResult[];
  comparison_table: Array<{
    method: string;
    precision: number;
    recall: number;
    f1: number;
    tp: number;
    fp: number;
    tn: number;
    fn: number;
  }>;
  config: {
    seed: number;
    train_ratio: number;
    ml: {
      model: 'logistic_regression';
      learning_rate: number;
      epochs: number;
      l2: number;
      decision_threshold: number;
      features: string[];
    };
    hybrid: {
      formula: 'abnormal = rule_abnormal OR ml_abnormal';
    };
  };
  disclaimer: string;
}
