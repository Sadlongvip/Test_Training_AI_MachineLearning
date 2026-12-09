export type SeverityLevel = 'NORMAL' | 'WARNING' | 'CRITICAL' | 'UNKNOWN_THRESHOLD';
export type AttentionLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'VERY_HIGH';
export const ANOMALY_SCORE_DESCRIPTION =
  'Điểm 0–100 tóm tắt mức bất thường của số đo, không phải xác suất nguy hiểm.';
export const MONITORING_CONFIG_NOTICE =
  'Ngưỡng sinh tồn, điểm bất thường và thời gian cảnh báo là giá trị minh họa, chưa duyệt.';
export type EngineType = 'rules_only' | 'local_ai' | 'local_ai_fallback' | 'gemini+guardrails';
export type AlertStatus = 'NEW' | 'UNDER_REVIEW' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type AlertOutcome = 'CONFIRMED' | 'FALSE_ALARM';
export const ALERT_NEXT_STATUS = {
  NEW: 'UNDER_REVIEW',
  UNDER_REVIEW: 'IN_PROGRESS',
  IN_PROGRESS: 'RESOLVED',
  RESOLVED: 'CLOSED',
  CLOSED: null,
} as const satisfies Record<AlertStatus, AlertStatus | null>;

export type AlertStatusChange =
  | { status: 'UNDER_REVIEW' | 'IN_PROGRESS' }
  | { status: 'RESOLVED'; note?: string }
  | { status: 'CLOSED'; outcome: AlertOutcome; actor: string };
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

export interface AnomalyPattern {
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

export interface LocalAnomaly {
  anomaly_score: number;
  attention_level: AttentionLevel;
  patterns: AnomalyPattern[];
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
  local_anomaly: LocalAnomaly;
  health_check: HealthCheck;
  gemini_note?: string;
  gemini_suggested_severity?: SeverityLevel;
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
  anomaly_score: number;
  status: AlertStatus;
  created_at: string;
  ack_by: string | null;
  ack_at: string | null;
  resolved_at: string | null;
  resolution_note?: string;
  outcome: AlertOutcome | null;
  closed_at: string | null;
  closed_by: string | null;
  gemini_note?: string;
  gemini_suggested_severity?: SeverityLevel;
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

export type NewPatientInput = Omit<Patient, 'patient_id' | 'nguong_ca_nhan'> &
  Partial<Pick<Patient, 'patient_id' | 'nguong_ca_nhan'>>;

export interface SystemConfig {
  model: string;
  gemini_available: boolean;
  use_gemini: boolean;
  cooldown_minutes: number;
}

export interface ClinicalState {
  patients: Patient[];
  evaluations: Record<string, Evaluation[]>;
  alerts: AlertTicket[];
  examinations: Record<string, ExaminationRecord[]>;
  prescriptions: Record<string, PrescriptionRecord[]>;
  config: SystemConfig;
}
