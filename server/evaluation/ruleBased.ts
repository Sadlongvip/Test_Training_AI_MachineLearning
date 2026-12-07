import type { MetricThreshold, Patient } from '../../src/types/clinical.ts';
import { evaluateThresholds } from '../pipeline.ts';
import type { EvalMetricName, EvalPatientProfile, EvalSample } from './types.ts';

export function toPipelinePatient(profile: EvalPatientProfile): Patient {
  return {
    patient_id: profile.patient_id,
    full_name: profile.patient_id,
    age: profile.age,
    sex: profile.sex,
    room: null,
    medical_notes: profile.medical_notes,
    caregiver: null,
    nguong_ca_nhan: profile.nguong_ca_nhan as Record<string, MetricThreshold>,
  };
}

export function rulePredict(sample: EvalSample, history: EvalSample[]): { label: 0 | 1; score: number; reason: string } {
  const patient = toPipelinePatient(sample.patient);
  // Map history samples to minimal Evaluation-like objects expected by evaluateThresholds
  const hist = history.map((h) => ({
    metrics: h.metrics as Record<string, number>,
  })) as any;
  const rule = evaluateThresholds(patient, sample.metrics as Record<string, number>, hist);
  // Rule-based = threshold exceedance only (v??t ng??ng)
  const label: 0 | 1 = rule.overall_severity === 'WARNING' || rule.overall_severity === 'CRITICAL' ? 1 : 0;
  const triggered = rule.findings.filter((f) => f.exceeds_threshold || f.projected_crossing).map((f) => f.metric_name);
  return {
    label,
    score: label,
    reason: triggered.length > 0 ? `rule_trigger:${triggered.join(',')}` : 'within_thresholds',
  };
}

export function metricNames(): EvalMetricName[] {
  return ['heart_rate_bpm', 'spo2_percent', 'systolic_bp_mmhg', 'diastolic_bp_mmhg', 'temperature_c'];
}
