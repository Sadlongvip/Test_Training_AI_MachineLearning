export type SeverityLevel = 'NORMAL' | 'WARNING' | 'CRITICAL' | 'UNKNOWN_THRESHOLD';
export type RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
export type EngineType = 'rules_only' | 'local_ai' | 'local_ai_fallback' | 'gemini+guardrails';
export type AlertStatus = 'NOTIFIED' | 'ACK' | 'RESOLVED';
export type VisitType = 'OUTPATIENT' | 'INPATIENT_ROUND' | 'EMERGENCY' | 'TELECONSULT';
export type PrescriptionStatus = 'ACTIVE' | 'COMPLETED' | 'DISCONTINUED' | 'PENDING_REVIEW';

export interface MetricThreshold {
  label: string;
  unit: string;
  min?: number;
  max?: number;
  critical_min?: number;
  critical_max?: number;
}

export interface Caregiver {
  name: string;
  relationship: string;
  phone: string;
}

export interface Patient {
  patient_id: string;
  full_name: string;
  age: number;
  sex: 'male' | 'female' | 'other' | null;
  room: string | null;
  medical_notes: string;
  caregiver: Caregiver | null;
  nguong_ca_nhan: Record<string, MetricThreshold>;
  blood_type?: string;
  allergies?: string[];
  insurance_code?: string;
}

export interface InputReading {
  reading_id?: string;
  patient_id: string;
  device_id?: string | null;
  reading_seq?: number;
  timestamp?: string;
  metrics: Record<string, number>;
}

export interface RuleFinding {
  metric_name: string;
  label: string;
  measured_value: number;
  unit: string;
  allowed_range: string;
  status: SeverityLevel;
  reason: string;
  trend: 'rising' | 'falling' | null;
  projected_next: number | null;
  projected_crossing: boolean;
  exceeds_threshold: boolean;
}

export interface RuleResult {
  any_trigger: boolean;
  overall_severity: SeverityLevel;
  findings: RuleFinding[];
}

export interface RiskPattern {
  code: string;
  description: string;
  bonus: number;
}

export interface ZAnomaly {
  metric_name: string;
  label: string;
  z_score: number;
  baseline_mean: number;
  measured_value: number;
}

export interface LocalRisk {
  risk_score: number;
  risk_level: RiskLevel;
  patterns: RiskPattern[];
  z_anomalies: ZAnomaly[];
  insights: string[];
}

export interface HealthCheckAlert {
  metric_name: string;
  measured_value: number;
  allowed_range: string;
  status: SeverityLevel;
}

export interface HealthCheck {
  is_exceeded: boolean;
  overall_severity: SeverityLevel;
  alerts: HealthCheckAlert[];
  caregiver_message: string;
}

export interface TokenUsage {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
}

export interface Evaluation {
  patient_id: string;
  reading_id: string;
  device_id: string | null;
  timestamp: string;
  metrics: Record<string, number>;
  rule_result: RuleResult;
  local_risk: LocalRisk;
  health_check: HealthCheck;
  engine: EngineType;
  model: string | null;
  ai_called: boolean;
  ai_error: string | null;
  guardrails_applied: string[];
  latency_ms: number;
  ai_latency_ms: number;
  usage: TokenUsage | null;
  disclaimer: string;
}

export interface AlertEscalation {
  tier: number;
  target: string;
  escalate_after_minutes: number;
  next_tier_target: string;
}

export interface AlertTicket {
  alert_id: string;
  patient_id: string;
  room: string | null;
  reading_id: string;
  severity: 'WARNING' | 'CRITICAL';
  risk_score: number;
  status: AlertStatus;
  created_at: string;
  ack_by: string | null;
  ack_at: string | null;
  resolved_at: string | null;
  resolution_note?: string;
  alerts: HealthCheckAlert[];
  caregiver_message: string;
  escalation: AlertEscalation;
}

export interface ExaminationRecord {
  exam_id: string;
  patient_id: string;
  visit_date: string;
  visit_type: VisitType;
  department: string;
  doctor_name: string;
  chief_complaint: string;
  clinical_findings: string;
  diagnosis: string;
  icd10_code: string;
  vital_snapshot?: Record<string, number>;
  treatment_plan: string;
  follow_up_date?: string | null;
  linked_rx_id?: string | null;
  created_at: string;
}

export interface PrescriptionMedication {
  med_id: string;
  drug_name: string;
  active_ingredient?: string;
  dosage: string;
  route: string;
  frequency: string;
  timing_note: string;
  duration_days: number;
  quantity: number;
  unit: string;
}

export interface PrescriptionRevision {
  revised_at: string;
  revised_by: string;
  summary: string;
}

export interface PrescriptionRecord {
  rx_id: string;
  patient_id: string;
  exam_id?: string | null;
  prescribed_by: string;
  department: string;
  diagnosis: string;
  status: PrescriptionStatus;
  issued_at: string;
  updated_at: string;
  valid_until?: string | null;
  clinical_notes: string;
  dispensed: boolean;
  dispensed_at?: string | null;
  dispensed_by?: string | null;
  medications: PrescriptionMedication[];
  revision_history: PrescriptionRevision[];
}

export interface SystemConfig {
  model: string;
  gemini_available: boolean;
  use_gemini: boolean;
  cooldown_minutes: number;
  history_limit: number;
}

export interface ClinicalState {
  patients: Patient[];
  evaluations: Record<string, Evaluation[]>;
  alerts: AlertTicket[];
  examinations: Record<string, ExaminationRecord[]>;
  prescriptions: Record<string, PrescriptionRecord[]>;
  config: SystemConfig;
}

export interface EvalConfusionMatrix {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface EvalMetricsResult {
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  support_positive: number;
  support_negative: number;
  confusion: EvalConfusionMatrix;
}

export interface EvalMethodResult {
  method: 'rule_based' | 'ml_only' | 'hybrid_safety_or';
  display_name: string;
  description: string;
  metrics: EvalMetricsResult;
  threshold?: number;
  notes: string[];
}

export interface EvaluationRunResult {
  run_id: string;
  generated_at: string;
  dataset_meta: {
    name: string;
    seed: number;
    generated_at: string;
    total_samples: number;
    positive_samples: number;
    negative_samples: number;
    scenarios: Record<string, number>;
    split: {
      train_ratio: number;
      test_ratio: number;
      train_sequences: number;
      test_sequences: number;
      train_samples: number;
      test_samples: number;
    };
    metric_keys: string[];
    label_definition: string;
  };
  methods: EvalMethodResult[];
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
      model: string;
      learning_rate: number;
      epochs: number;
      l2: number;
      decision_threshold: number;
      features: string[];
    };
    hybrid: { formula: string };
  };
  disclaimer: string;
}
