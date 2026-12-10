import { ThinkingLevel, Type } from '@google/genai';
import crypto from 'node:crypto';
import { MONITORING_CONFIG } from './monitoringConfig.ts';
import { classifyGeminiError, GEMINI_TIMEOUT_MS } from './gemini.ts';
import type { GeminiService } from './gemini.ts';
import { GEMINI_ISSUE_LABELS } from '../src/types/clinical.ts';
import type {
  AlertTicket,
  AlertEscalation,
  Evaluation,
  HealthCheck,
  HealthCheckAlert,
  InputReading,
  LocalAnomaly,
  MetricDataIssue,
  MetricThreshold,
  Patient,
  AttentionLevel,
  AnomalyPattern,
  RuleFinding,
  RuleResult,
  SeverityLevel,
  ZAnomaly,
} from '../src/types/clinical.ts';

export const CLINICAL_DISCLAIMER =
  'Cảnh báo hỗ trợ theo dõi sinh tồn tự động, không thay thế chẩn đoán hoặc quyết định lâm sàng trực tiếp của bác sĩ.';

const SEVERITY_RANK: Record<SeverityLevel, number> = {
  NORMAL: 0,
  UNKNOWN_THRESHOLD: 1,
  WARNING: 2,
  CRITICAL: 3,
};

function maxSeverity(a: SeverityLevel, b: SeverityLevel): SeverityLevel {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

export function formatAllowedRange(t: MetricThreshold): string {
  const parts: string[] = [];
  if (t.min !== undefined && t.max !== undefined) {
    parts.push(`${t.min} - ${t.max} ${t.unit}`);
  } else if (t.min !== undefined) {
    parts.push(`>= ${t.min} ${t.unit}`);
  } else if (t.max !== undefined) {
    parts.push(`<= ${t.max} ${t.unit}`);
  }
  const crit: string[] = [];
  if (t.critical_min !== undefined) crit.push(`< ${t.critical_min}`);
  if (t.critical_max !== undefined) crit.push(`> ${t.critical_max}`);
  if (crit.length > 0) {
    parts.push(`(nguy kịch ${crit.join(' hoặc ')})`);
  }
  return parts.join(' ');
}

export function normalizeReading(
  raw: InputReading,
  seqFallback: number
): {
  reading_id: string;
  patient_id: string;
  device_id: string | null;
  timestamp: string;
  metrics: Record<string, number>;
} {
  const deviceId = raw.device_id ? String(raw.device_id).trim() : null;
  let readingId = raw.reading_id ? String(raw.reading_id).trim() : '';
  if (!readingId) {
    if (deviceId && typeof raw.reading_seq === 'number') {
      readingId = `${deviceId}_SEQ_${raw.reading_seq}`;
    } else if (typeof raw.reading_seq === 'number') {
      readingId = `SEQ_${raw.reading_seq}`;
    } else {
      readingId = `R_${String(seqFallback).padStart(4, '0')}`;
    }
  }

  const metrics = Object.fromEntries(Object.entries(raw.metrics)
    .flatMap(([key, value]) => typeof value === 'number' && Number.isFinite(value)
      ? [[key, Number(value.toFixed(2))]]
      : []));

  const timestamp = raw.timestamp
    ? new Date(raw.timestamp).toISOString()
    : new Date().toISOString();

  return {
    reading_id: readingId,
    patient_id: String(raw.patient_id).trim(),
    device_id: deviceId,
    timestamp,
    metrics,
  };
}

// Layer 1: Deterministic Threshold + Trend Projection Engine
export function evaluateThresholds(
  patient: Patient,
  metrics: Record<string, number>,
  history: Evaluation[]
): RuleResult {
  const { minimum_delta, latest_delta_weight } = MONITORING_CONFIG.trend;
  const thresholds = patient.nguong_ca_nhan ?? {};
  const findings: RuleFinding[] = [];
  let overall: SeverityLevel = 'NORMAL';
  let anyTrigger = false;

  for (const [metricName, value] of Object.entries(metrics)) {
    const threshold = Object.hasOwn(thresholds, metricName) ? thresholds[metricName] : undefined;
    if (!threshold) {
      findings.push({
        metric_name: metricName,
        label: metricName,
        measured_value: value,
        unit: '',
        allowed_range: 'Chưa cấu hình ngưỡng',
        status: 'UNKNOWN_THRESHOLD',
        reason: 'Chưa thiết lập ngưỡng cá nhân cho chỉ số này.',
        trend: null,
        projected_next: null,
        projected_crossing: false,
        exceeds_threshold: false,
      });
      overall = maxSeverity(overall, 'UNKNOWN_THRESHOLD');
      continue;
    }

    const allowedRange = formatAllowedRange(threshold);
    let status: SeverityLevel = 'NORMAL';
    let reason = 'Trong ngưỡng cá nhân cho phép.';
    let exceeds = false;

    if (threshold.critical_min !== undefined && value < threshold.critical_min) {
      status = 'CRITICAL';
      reason = `${threshold.label} (${value} ${threshold.unit}) xuống dưới ngưỡng nguy kịch (< ${threshold.critical_min} ${threshold.unit}).`;
      exceeds = true;
    } else if (threshold.critical_max !== undefined && value > threshold.critical_max) {
      status = 'CRITICAL';
      reason = `${threshold.label} (${value} ${threshold.unit}) vượt ngưỡng nguy kịch (> ${threshold.critical_max} ${threshold.unit}).`;
      exceeds = true;
    } else if (threshold.min !== undefined && value < threshold.min) {
      status = 'WARNING';
      reason = `${threshold.label} (${value} ${threshold.unit}) thấp hơn ngưỡng bình thường (< ${threshold.min} ${threshold.unit}).`;
      exceeds = true;
    } else if (threshold.max !== undefined && value > threshold.max) {
      status = 'WARNING';
      reason = `${threshold.label} (${value} ${threshold.unit}) vượt ngưỡng bình thường (> ${threshold.max} ${threshold.unit}).`;
      exceeds = true;
    }

    // Trend calculation from recent readings
    const prevValues = history
      .map((e) => e.metrics[metricName])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

    let trend: 'rising' | 'falling' | null = null;
    let projectedNext: number | null = null;
    let projectedCrossing = false;

    if (prevValues.length >= 1) {
      const lastVal = prevValues[prevValues.length - 1];
      const delta = value - lastVal;
      if (Math.abs(delta) >= minimum_delta) {
        trend = delta > 0 ? 'rising' : 'falling';
        // Smooth projection with previous 2 deltas if available
        let slope = delta;
        if (prevValues.length >= 2) {
          const prevDelta = lastVal - prevValues[prevValues.length - 2];
          slope = delta * latest_delta_weight + prevDelta * (1 - latest_delta_weight);
        }
        projectedNext = Number((value + slope).toFixed(1));
        if (
          (threshold.max !== undefined && projectedNext > threshold.max) ||
          (threshold.min !== undefined && projectedNext < threshold.min) ||
          (threshold.critical_max !== undefined && projectedNext > threshold.critical_max) ||
          (threshold.critical_min !== undefined && projectedNext < threshold.critical_min)
        ) {
          projectedCrossing = true;
          if (!exceeds) {
            reason += ` Xu hướng ${trend === 'rising' ? 'tăng' : 'giảm'} dự báo lượt kế tiếp đạt ~${projectedNext} ${threshold.unit}.`;
          }
        }
      }
    }

    if (exceeds || projectedCrossing) {
      anyTrigger = true;
    }
    overall = maxSeverity(overall, status);

    findings.push({
      metric_name: metricName,
      label: threshold.label,
      measured_value: value,
      unit: threshold.unit,
      allowed_range: allowedRange,
      status,
      reason,
      trend,
      projected_next: projectedNext,
      projected_crossing: projectedCrossing,
      exceeds_threshold: exceeds,
    });
  }

  return {
    any_trigger: anyTrigger,
    overall_severity: overall,
    findings,
  };
}

// Layer 2: Local anomaly scoring
export function computeLocalAnomaly(
  metrics: Record<string, number>,
  ruleResult: RuleResult,
  history: Evaluation[]
): LocalAnomaly {
  const config = MONITORING_CONFIG.anomaly;
  const { weights, attention_cutoffs } = config;
  const {
    low_spo2_high_heart_rate: lowSpo2HighHr,
    high_systolic_bp: highSbp,
    high_temperature_high_heart_rate: highTempHighHr,
    low_heart_rate_low_systolic_bp: lowHrLowSbp,
  } = config.patterns;
  let score = 0;
  const patterns: AnomalyPattern[] = [];
  const zAnomalies: ZAnomaly[] = [];
  const insights: string[] = [];

  for (const f of ruleResult.findings) {
    if (f.status === 'CRITICAL') score += weights.critical;
    else if (f.status === 'WARNING') score += weights.warning;
    else if (f.projected_crossing) score += weights.projected_crossing;
  }

  // Combinations of measured values
  const hr = metrics.heart_rate_bpm;
  const spo2 = metrics.spo2_percent;
  const sbp = metrics.systolic_bp_mmhg;
  const temp = metrics.temperature_c;

  if (typeof spo2 === 'number' && typeof hr === 'number' &&
      spo2 < lowSpo2HighHr.spo2_below && hr > lowSpo2HighHr.heart_rate_above) {
    const bonus = spo2 < lowSpo2HighHr.extra_bonus_spo2_below ? lowSpo2HighHr.increased_bonus : lowSpo2HighHr.bonus;
    score += bonus;
    patterns.push({
      code: 'LOW_SPO2_HIGH_HEART_RATE',
      description: `SpO2 thấp (${spo2}%) đồng thời nhịp tim cao (${hr} bpm).`,
      bonus,
    });
  }

  if (typeof sbp === 'number' && sbp >= highSbp.systolic_at_least) {
    const bonus = sbp >= highSbp.extra_bonus_systolic_at_least ? highSbp.increased_bonus : highSbp.bonus;
    score += bonus;
    patterns.push({
      code: 'HIGH_SYSTOLIC_BP',
      description: `Huyết áp tâm thu cao (${sbp} mmHg).`,
      bonus,
    });
  }

  if (typeof temp === 'number' && typeof hr === 'number' &&
      temp >= highTempHighHr.temperature_at_least && hr >= highTempHighHr.heart_rate_at_least) {
    const bonus = highTempHighHr.bonus;
    score += bonus;
    patterns.push({
      code: 'HIGH_TEMPERATURE_HIGH_HEART_RATE',
      description: `Nhiệt độ cao (${temp}°C) đồng thời nhịp tim cao (${hr} bpm).`,
      bonus,
    });
  }

  if (typeof hr === 'number' && typeof sbp === 'number' &&
      hr < lowHrLowSbp.heart_rate_below && sbp < lowHrLowSbp.systolic_below) {
    const bonus = lowHrLowSbp.bonus;
    score += bonus;
    patterns.push({
      code: 'LOW_HEART_RATE_LOW_SYSTOLIC_BP',
      description: `Nhịp tim thấp (${hr} bpm) đồng thời huyết áp tâm thu thấp (${sbp} mmHg).`,
      bonus,
    });
  }

  // Z-score anomalies against historical baseline
  if (history.length >= 2) {
    for (const f of ruleResult.findings) {
      const vals = history
        .map((h) => h.metrics[f.metric_name])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (vals.length >= 2) {
        const mean = vals.reduce((acc, v) => acc + v, 0) / vals.length;
        const variance =
          vals.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / vals.length;
        const std = Math.max(Math.sqrt(variance), config.minimum_standard_deviation);
        const z = Number(((f.measured_value - mean) / std).toFixed(2));
        if (Math.abs(z) >= config.z_score_cutoff) {
          score += weights.z_anomaly;
          zAnomalies.push({
            metric_name: f.metric_name,
            label: f.label,
            z_score: z,
            baseline_mean: Number(mean.toFixed(1)),
            measured_value: f.measured_value,
          });
        }
      }
    }
  }

  // Trend insights
  for (const f of ruleResult.findings) {
    if (f.projected_crossing && f.projected_next !== null) {
      insights.push(
        `Dự báo xu hướng: ${f.label} đang ${f.trend === 'rising' ? 'tăng' : 'giảm'}, có thể đạt ~${f.projected_next} ${f.unit} ở lượt đo kế tiếp.`
      );
    }
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  let attentionLevel: AttentionLevel = 'LOW';
  if (clampedScore >= attention_cutoffs.very_high || ruleResult.overall_severity === 'CRITICAL') attentionLevel = 'VERY_HIGH';
  else if (clampedScore >= attention_cutoffs.high) attentionLevel = 'HIGH';
  else if (clampedScore >= attention_cutoffs.moderate || ruleResult.overall_severity === 'WARNING') attentionLevel = 'MODERATE';

  return {
    anomaly_score: clampedScore,
    attention_level: attentionLevel,
    patterns,
    z_anomalies: zAnomalies,
    insights,
  };
}

export function buildLocalHealthCheck(
  ruleResult: RuleResult,
  localAnomaly: LocalAnomaly,
  dataIssues: MetricDataIssue[] = []
): HealthCheck {
  const alerts: HealthCheckAlert[] = ruleResult.findings
    .filter((f) => f.exceeds_threshold)
    .map((f) => ({
      metric_name: f.metric_name,
      measured_value: f.measured_value,
      allowed_range: f.allowed_range,
      status: f.status,
    }));

  const isExceeded = alerts.length > 0;
  const issueLabels = { missing: 'Thiếu', invalid: 'Không hợp lệ', unknown_threshold: 'Chưa có ngưỡng' };
  const dataMessage = dataIssues.map(({ kind, label }) => `${issueLabels[kind]}: ${label}.`).join(' ');
  let caregiverMessage = '';
  if (!isExceeded) {
    caregiverMessage = dataIssues.length > 0
      ? `Dữ liệu chưa đầy đủ. ${dataMessage}`
      : ruleResult.any_trigger
      ? 'Một số chỉ số có xu hướng tiệm cận ngưỡng đã cấu hình.'
      : 'Chưa ghi nhận số đo vượt ngưỡng đã cấu hình.';
  } else {
    const summaryParts = alerts.map((a) => {
      const finding = ruleResult.findings.find((f) => f.metric_name === a.metric_name);
      const label = finding?.label ?? a.metric_name;
      const unit = finding?.unit ?? '';
      return `${label} ${a.measured_value}${unit ? ' ' + unit : ''} (ngưỡng ${a.allowed_range})`;
    });
    const patternNote =
      localAnomaly.patterns.length > 0 ? ` ${localAnomaly.patterns[0].description}` : '';
    caregiverMessage = `Số đo vượt ngưỡng: ${summaryParts.join(', ')}.${patternNote}`;
    if (dataMessage) caregiverMessage += ` ${dataMessage}`;
  }

  return {
    is_exceeded: isExceeded,
    overall_severity: ruleResult.overall_severity,
    alerts,
    caregiver_message: caregiverMessage,
    ...(dataIssues.length > 0 ? { data_issues: dataIssues } : {}),
  };
}

// Layer 3 receives only allowlisted synthetic measurements. Rule outputs can
// contain patient-specific labels or thresholds and stay on the server.
function buildGeminiPayload(metrics: Record<string, number>) {
  const metricNames = ['heart_rate_bpm', 'spo2_percent', 'systolic_bp_mmhg', 'diastolic_bp_mmhg', 'temperature_c'];
  const syntheticMetrics: Record<string, number> = {};
  for (const metric of metricNames) {
    if (Number.isFinite(metrics[metric])) syntheticMetrics[metric] = metrics[metric];
  }
  return { simulated_metrics: syntheticMetrics };
}

interface GeminiOutput {
  overall_severity: SeverityLevel;
  highlight_metric_names: string[];
}

function isGeminiOutput(output: unknown): output is GeminiOutput {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return false;
  const { overall_severity, highlight_metric_names } = output as Record<string, unknown>;
  return Object.keys(output).length === 2 &&
    typeof overall_severity === 'string' && Object.hasOwn(SEVERITY_RANK, overall_severity) &&
    Array.isArray(highlight_metric_names) && highlight_metric_names.length <= 3 &&
    highlight_metric_names.every((metric) => typeof metric === 'string');
}

export function applyGuardrails(
  geminiOutput: GeminiOutput,
  ruleResult: RuleResult
): { guardrailsApplied: string[]; suggestedSeverity?: SeverityLevel; note?: string } {
  const guardrailsApplied: string[] = [];
  const severity = ruleResult.overall_severity;
  const aiSeverity = geminiOutput.overall_severity;
  const suggestedSeverity = SEVERITY_RANK[aiSeverity] > SEVERITY_RANK[severity]
    ? aiSeverity
    : undefined;
  if (aiSeverity !== severity) {
    guardrailsApplied.push(`[G1] Giữ mức ${severity} theo Lớp 1 khi Gemini trả về ${aiSeverity}.`);
  }

  // Gemini selects metrics. The server renders labels and values from Layer 1.
  const findingsByMetric = new Map(ruleResult.findings
    .filter((finding) => finding.exceeds_threshold || finding.projected_crossing)
    .map((finding) => [finding.metric_name, finding]));
  const selected = new Set(geminiOutput.highlight_metric_names);
  const highlights: string[] = [];
  for (const metric of selected) {
    const finding = findingsByMetric.get(metric);
    if (!finding) {
      guardrailsApplied.push('[G2] Bỏ chỉ số Gemini chọn ngoài danh sách của Lớp 1.');
      continue;
    }
    highlights.push(`${finding.label} ${finding.measured_value}${finding.unit ? ' ' + finding.unit : ''}`);
  }
  if (ruleResult.findings.some((finding) => finding.exceeds_threshold && !selected.has(finding.metric_name))) {
    guardrailsApplied.push('[G4] Giữ đầy đủ chỉ số vượt ngưỡng của Lớp 1.');
  }
  const note = highlights.length > 0 ? `Số đo được đánh dấu: ${highlights.join(', ')}.` : undefined;
  return { guardrailsApplied, suggestedSeverity, note };
}


export function evaluateReadingLocally(params: {
  patient: Patient;
  rawReading: InputReading;
  history: Evaluation[];
  seqFallback: number;
}): Evaluation {
  const startMs = Date.now();
  const normalized = normalizeReading(params.rawReading, params.seqFallback);
  const defaults: Record<string, MetricThreshold> = MONITORING_CONFIG.default_patient_thresholds;
  const thresholds = params.patient.nguong_ca_nhan ?? {};
  const expectedMetrics = new Set([...Object.keys(defaults), ...Object.keys(thresholds)]);
  const dataIssues: MetricDataIssue[] = [];
  for (const metricName of new Set([...expectedMetrics, ...Object.keys(params.rawReading.metrics)])) {
    const label = thresholds[metricName]?.label ?? defaults[metricName]?.label ?? metricName;
    if (!Object.hasOwn(params.rawReading.metrics, metricName)) {
      dataIssues.push({ metric_name: metricName, label, kind: 'missing' });
    } else if (!Object.hasOwn(normalized.metrics, metricName)) {
      dataIssues.push({ metric_name: metricName, label, kind: 'invalid' });
    } else if (!Object.hasOwn(thresholds, metricName)) {
      dataIssues.push({ metric_name: metricName, label, kind: 'unknown_threshold' });
    }
  }

  // Layer 1
  const ruleResult = evaluateThresholds(params.patient, normalized.metrics, params.history);
  // Layer 2
  const localAnomaly = computeLocalAnomaly(
    normalized.metrics,
    ruleResult,
    params.history
  );
  return {
    ...normalized,
    rule_result: ruleResult,
    local_anomaly: localAnomaly,
    health_check: buildLocalHealthCheck(ruleResult, localAnomaly, dataIssues),
    engine: ruleResult.any_trigger ? 'local_ai' : 'rules_only',
    model: null,
    ai_called: false,
    ai_error: null,
    guardrails_applied: [],
    latency_ms: Math.max(1, Date.now() - startMs),
    ai_latency_ms: 0,
    usage: null,
    disclaimer: CLINICAL_DISCLAIMER,
  };
}

export async function evaluateSimulatedReadingWithGemini(
  evaluation: Evaluation,
  gemini: GeminiService,
  timeoutSignal: (ms: number) => AbortSignal = AbortSignal.timeout
): Promise<Evaluation> {
  const { rule_result: ruleResult } = evaluation;
  if (!evaluation.health_check.is_exceeded) return evaluation;

  const session = gemini.getSession();
  if (!session) {
    const config = gemini.getConfig();
    if (!config.use_gemini) return evaluation;
    return {
      ...evaluation,
      model: config.model,
      engine: 'local_ai_fallback',
      ai_error: config.gemini_issue ? GEMINI_ISSUE_LABELS[config.gemini_issue] : 'Đang kiểm tra model Gemini.',
    };
  }

  const payload = buildGeminiPayload(evaluation.metrics);
  if (Object.keys(payload.simulated_metrics).length === 0) return evaluation;
  const aiStart = Date.now();
  const signal = timeoutSignal(GEMINI_TIMEOUT_MS);
  const fallback = (issue: Parameters<GeminiService['reportIssue']>[1], guardrails: string[] = []): Evaluation => {
    gemini.reportIssue(session, issue);
    const aiLatencyMs = Date.now() - aiStart;
    return {
      ...evaluation,
      engine: 'local_ai_fallback',
      model: session.model,
      ai_error: GEMINI_ISSUE_LABELS[issue],
      guardrails_applied: guardrails,
      ai_latency_ms: aiLatencyMs,
      latency_ms: evaluation.latency_ms + aiLatencyMs,
    };
  };
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  let response;
  try {
    signal.throwIfAborted();
    response = await Promise.race([aborted, session.client.models.generateContent({
      model: session.model,
      contents: JSON.stringify(payload),
      config: {
        abortSignal: signal,
        systemInstruction:
          'Chỉ phân tích số đo sinh tồn mô phỏng đã cung cấp. Không chẩn đoán bệnh, suy đoán nguyên nhân, chấm điểm nguy cơ y khoa, đề xuất thuốc hoặc hướng xử trí. ' +
          'Chỉ trả JSON gồm overall_severity là mức đề xuất để điều dưỡng xem lại và highlight_metric_names là tối đa 3 mã chỉ số đáng chú ý có trong đầu vào. Không thêm văn bản tự do.',
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overall_severity: {
              type: Type.STRING,
              enum: ['NORMAL', 'WARNING', 'CRITICAL', 'UNKNOWN_THRESHOLD'],
            },
            highlight_metric_names: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              maxItems: 3,
            },
          },
          required: ['overall_severity', 'highlight_metric_names'],
        },
      },
    })]);
    signal.throwIfAborted();
  } catch (error) {
    return fallback(classifyGeminiError(error, signal));
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
  try {
    const aiLatencyMs = Date.now() - aiStart;
    const parsed = JSON.parse(response.text ?? 'null');
    if (!isGeminiOutput(parsed)) {
      return fallback('invalid_response', ['[G2] Bỏ phản hồi Gemini sai cấu trúc.']);
    }
    const { guardrailsApplied, suggestedSeverity, note } = applyGuardrails(parsed, ruleResult);
    const usage = response.usageMetadata;
    return {
      ...evaluation,
      gemini_note: note,
      gemini_suggested_severity: suggestedSeverity,
      engine: 'gemini+guardrails',
      model: session.model,
      ai_called: true,
      ai_latency_ms: aiLatencyMs,
      guardrails_applied: guardrailsApplied,
      latency_ms: evaluation.latency_ms + Date.now() - aiStart,
      usage: usage ? {
        promptTokenCount: usage.promptTokenCount,
        candidatesTokenCount: usage.candidatesTokenCount,
        totalTokenCount: usage.totalTokenCount,
      } : null,
    };
  } catch {
    return fallback('invalid_response');
  }
}

export function buildAlertEscalation(severity: AlertTicket['severity']): AlertEscalation {
  const critical = severity === 'CRITICAL';
  return {
    tier: 1,
    target: critical ? 'Nurse (Điều dưỡng)' : 'Caregiver (Nhân viên chăm sóc)',
    escalate_after_minutes: MONITORING_CONFIG.alerts.escalation_minutes[severity],
    next_tier_target: critical ? 'Care Manager (Quản lý chăm sóc)' : 'Nurse (Điều dưỡng)',
  };
}

export function createAlertTicketIfNeeded(params: {
  evaluation: Evaluation;
  patient: Patient;
  existingAlerts: AlertTicket[];
  cooldownMinutes: number;
}): { alertTicket: AlertTicket | null; suppressedByCooldown: boolean } {
  const { evaluation, patient, existingAlerts, cooldownMinutes } = params;
  const sev = evaluation.rule_result.overall_severity;

  if (sev !== 'WARNING' && sev !== 'CRITICAL') {
    return { alertTicket: null, suppressedByCooldown: false };
  }

  const nowMs = new Date(evaluation.timestamp).getTime() || Date.now();
  const recentUnresolved = existingAlerts.find((a) => {
    if (a.patient_id !== patient.patient_id) return false;
    if (a.status === 'RESOLVED' || a.status === 'CLOSED') return false;
    const ageMin = (nowMs - new Date(a.created_at).getTime()) / 60000;
    // Allow bypassing cooldown if severity escalates to CRITICAL from WARNING
    if (sev === 'CRITICAL' && a.severity === 'WARNING') return false;
    return ageMin >= 0 && ageMin < cooldownMinutes;
  });

  if (recentUnresolved) {
    return { alertTicket: null, suppressedByCooldown: true };
  }

  const ticketId = `ALT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const ticket: AlertTicket = {
    alert_id: ticketId,
    patient_id: patient.patient_id,
    room: patient.room,
    reading_id: evaluation.reading_id,
    device_id: evaluation.device_id,
    severity: sev,
    anomaly_score: evaluation.local_anomaly.anomaly_score,
    status: 'NEW',
    created_at: evaluation.timestamp,
    ack_by: null,
    ack_at: null,
    resolved_at: null,
    outcome: null,
    closed_at: null,
    closed_by: null,
    alerts: evaluation.health_check.alerts,
    caregiver_message: evaluation.health_check.caregiver_message,
    escalation: buildAlertEscalation(sev),
  };

  return { alertTicket: ticket, suppressedByCooldown: false };
}
