export type SeverityLevel = 'NORMAL' | 'WARNING' | 'CRITICAL' | 'UNKNOWN_THRESHOLD';
export type AttentionLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'VERY_HIGH';
export const ANOMALY_SCORE_DESCRIPTION =
  'Điểm 0–100 tóm tắt mức bất thường của số đo, không phải xác suất nguy hiểm.';
export const MONITORING_CONFIG_NOTICE =
  'Ngưỡng sinh tồn, điểm bất thường và thời gian cảnh báo là giá trị minh họa, chưa duyệt.';
export type EngineType = 'rules_only' | 'local_ai' | 'local_ai_gemini_disabled' | 'local_ai_fallback' | 'gemini+guardrails';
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
  metrics: Record<string, unknown>;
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
  data_issues?: MetricDataIssue[];
}

export interface MetricDataIssue {
  metric_name: string;
  label: string;
  kind: 'missing' | 'invalid' | 'unknown_threshold';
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
  ai_pending?: true;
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
  device_id?: string | null;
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

export type NewPatientInput = Omit<Patient, 'patient_id' | 'nguong_ca_nhan'> &
  Partial<Pick<Patient, 'patient_id' | 'nguong_ca_nhan'>>;

export interface SystemConfig {
  model: string;
  gemini_available: boolean;
  use_gemini: boolean;
  gemini_status: 'disabled' | 'checking' | 'ready' | 'unavailable';
  gemini_issue: GeminiIssue | null;
  cooldown_minutes: number;
}

export type GeminiIssue = 'missing_key' | 'invalid_model' | 'access_denied' | 'provider_error' | 'timeout' | 'invalid_response';

export const GEMINI_ISSUE_LABELS: Record<GeminiIssue, string> = {
  missing_key: 'Chưa cấu hình API key Gemini.',
  invalid_model: 'Không tìm thấy model hoặc model không hỗ trợ tạo nội dung.',
  access_denied: 'API key chưa có quyền truy cập Gemini hoặc model này.',
  provider_error: 'Dịch vụ Gemini đang gặp lỗi hoặc giới hạn yêu cầu.',
  timeout: 'Yêu cầu Gemini đã quá thời gian chờ.',
  invalid_response: 'Gemini trả về phản hồi không hợp lệ.',
};

export interface ClinicalState {
  patients: Patient[];
  evaluations: Record<string, Evaluation[]>;
  alerts: AlertTicket[];
  config: SystemConfig;
}
