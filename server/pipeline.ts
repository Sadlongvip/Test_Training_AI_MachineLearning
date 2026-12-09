import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'node:crypto';
import type {
  AlertTicket,
  Evaluation,
  HealthCheck,
  HealthCheckAlert,
  InputReading,
  LocalRisk,
  MetricThreshold,
  Patient,
  RiskLevel,
  RiskPattern,
  RuleFinding,
  RuleResult,
  SeverityLevel,
  ZAnomaly,
} from '../src/types/clinical.ts';

export const CLINICAL_DISCLAIMER =
  'Cảnh báo hỗ trợ theo dõi sinh tồn tự động, không thay thế chẩn đoán hoặc quyết định lâm sàng trực tiếp của bác sĩ.';

export const DEFAULT_MODEL = 'gemini-4-hydrogen';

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

  const metrics: Record<string, number> = {};
  if (raw.metrics && typeof raw.metrics === 'object') {
    for (const [k, v] of Object.entries(raw.metrics)) {
      const num = Number(v);
      if (Number.isFinite(num)) {
        metrics[k] = Number(num.toFixed(2));
      }
    }
  }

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
  const findings: RuleFinding[] = [];
  let overall: SeverityLevel = 'NORMAL';
  let anyTrigger = false;

  for (const [metricName, value] of Object.entries(metrics)) {
    const threshold = patient.nguong_ca_nhan?.[metricName];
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
      if (Math.abs(delta) >= 0.2) {
        trend = delta > 0 ? 'rising' : 'falling';
        // Smooth projection with previous 2 deltas if available
        let slope = delta;
        if (prevValues.length >= 2) {
          const prevDelta = lastVal - prevValues[prevValues.length - 2];
          slope = delta * 0.65 + prevDelta * 0.35;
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

// Layer 2: Local AI Risk Scoring & Anomaly Detection
export function computeLocalRisk(
  patient: Patient,
  metrics: Record<string, number>,
  ruleResult: RuleResult,
  history: Evaluation[]
): LocalRisk {
  let score = 0;
  const patterns: RiskPattern[] = [];
  const zAnomalies: ZAnomaly[] = [];
  const insights: string[] = [];

  for (const f of ruleResult.findings) {
    if (f.status === 'CRITICAL') score += 35;
    else if (f.status === 'WARNING') score += 18;
    else if (f.projected_crossing) score += 8;
  }

  // Clinical syndrome pattern detection
  const hr = metrics.heart_rate_bpm;
  const spo2 = metrics.spo2_percent;
  const sbp = metrics.systolic_bp_mmhg;
  const temp = metrics.temperature_c;

  if (typeof spo2 === 'number' && typeof hr === 'number' && spo2 < 92 && hr > 100) {
    const bonus = spo2 < 88 ? 20 : 15;
    score += bonus;
    patterns.push({
      code: 'HYPOXIA_TACHYCARDIA',
      description: `SpO2 giảm (${spo2}%) kèm nhịp tim tăng (${hr} bpm) — dấu hiệu bù trừ thiếu oxy hoặc đợt cấp hô hấp.`,
      bonus,
    });
  }

  if (typeof sbp === 'number' && sbp >= 155) {
    const bonus = sbp >= 170 ? 20 : 12;
    score += bonus;
    patterns.push({
      code: 'HYPERTENSIVE_SURGE',
      description: `Huyết áp tâm thu tăng cao (${sbp} mmHg) cần kiểm tra tuân thủ thuốc hạ áp và triệu chứng thần kinh.`,
      bonus,
    });
  }

  if (typeof temp === 'number' && typeof hr === 'number' && temp >= 38.2 && hr >= 100) {
    const bonus = 14;
    score += bonus;
    patterns.push({
      code: 'FEBRILE_TACHYCARDIA',
      description: `Sốt (${temp}°C) đi kèm nhịp tim nhanh (${hr} bpm) gợi ý đáp ứng viêm/nhiễm trùng tiến triển.`,
      bonus,
    });
  }

  if (typeof hr === 'number' && typeof sbp === 'number' && hr < 50 && sbp < 95) {
    const bonus = 18;
    score += bonus;
    patterns.push({
      code: 'BRADYCARDIA_HYPOTENSION',
      description: `Nhịp chậm (${hr} bpm) kèm tụt huyết áp (${sbp} mmHg) — nguy cơ giảm tưới máu mô.`,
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
        const std = Math.max(Math.sqrt(variance), 1);
        const z = Number(((f.measured_value - mean) / std).toFixed(2));
        if (Math.abs(z) >= 1.8) {
          score += 6;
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

  if (patient.medical_notes && ruleResult.any_trigger) {
    insights.push(`Bối cảnh lâm sàng: ${patient.medical_notes}`);
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  let riskLevel: RiskLevel = 'LOW';
  if (clampedScore >= 75 || ruleResult.overall_severity === 'CRITICAL') riskLevel = 'CRITICAL';
  else if (clampedScore >= 50) riskLevel = 'HIGH';
  else if (clampedScore >= 20 || ruleResult.overall_severity === 'WARNING') riskLevel = 'MODERATE';

  return {
    risk_score: clampedScore,
    risk_level: riskLevel,
    patterns,
    z_anomalies: zAnomalies,
    insights,
  };
}

export function buildLocalHealthCheck(
  ruleResult: RuleResult,
  localRisk: LocalRisk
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
  let caregiverMessage = '';
  if (!isExceeded) {
    caregiverMessage = ruleResult.any_trigger
      ? `Các chỉ số hiện tại còn trong ngưỡng cho phép nhưng có xu hướng tiệm cận giới hạn. Tiếp tục theo dõi định kỳ.`
      : `Tất cả chỉ số sinh tồn của bệnh nhân đang ở mức ổn định bình thường.`;
  } else {
    const summaryParts = alerts.map((a) => {
      const finding = ruleResult.findings.find((f) => f.metric_name === a.metric_name);
      const label = finding?.label ?? a.metric_name;
      const unit = finding?.unit ?? '';
      return `${label} ${a.measured_value}${unit ? ' ' + unit : ''} (${a.status === 'CRITICAL' ? 'nguy kịch' : 'vượt ngưỡng'})`;
    });
    const patternNote =
      localRisk.patterns.length > 0 ? ` ${localRisk.patterns[0].description}` : '';
    const action =
      ruleResult.overall_severity === 'CRITICAL'
        ? 'Cần kiểm tra bệnh nhân ngay và báo bác sĩ trực.'
        : 'Cần theo dõi sát và đo lại sau 15 phút.';
    caregiverMessage = `Phát hiện bất thường: ${summaryParts.join(', ')}.${patternNote} ${action}`;
  }

  return {
    is_exceeded: isExceeded,
    overall_severity: ruleResult.overall_severity,
    alerts,
    caregiver_message: caregiverMessage,
  };
}

// Layer 3: Privacy-Masked Gemini Payload & Deterministic Guardrails
export function buildGeminiPayload(
  patient: Patient,
  reading: { reading_id: string; timestamp: string; metrics: Record<string, number> },
  history: Evaluation[],
  ruleResult: RuleResult,
  localRisk: LocalRisk,
  historyLimit = 5
) {
  // Privacy rule: NEVER send full_name or caregiver.phone to Gemini Cloud
  return {
    benh_nhan: {
      patient_id: patient.patient_id,
      tuoi: patient.age,
      gioi_tinh: patient.sex,
      medical_notes: patient.medical_notes,
      nguong_ca_nhan: patient.nguong_ca_nhan,
    },
    du_lieu_iot_hien_tai: {
      reading_id: reading.reading_id,
      timestamp: reading.timestamp,
      metrics: reading.metrics,
    },
    lich_su_gan_nhat: history.slice(-historyLimit).map((h) => ({
      reading_id: h.reading_id,
      timestamp: h.timestamp,
      metrics: h.metrics,
      overall_severity: h.health_check.overall_severity,
    })),
    ket_qua_lop_1: ruleResult,
    danh_gia_rui_ro_cuc_bo: localRisk,
  };
}

export function applyGuardrails(
  geminiOutput: Partial<HealthCheck>,
  ruleResult: RuleResult,
  localFallback: HealthCheck,
  measuredMetrics: Record<string, number>
): { healthCheck: HealthCheck; guardrailsApplied: string[]; suggestedSeverity?: SeverityLevel } {
  const guardrailsApplied: string[] = [];

  // 1. Layer 1 determines severity; higher Gemini assessments require review.
  const severity = ruleResult.overall_severity;
  const aiSeverity = geminiOutput.overall_severity;
  const validAiSeverity = aiSeverity === 'NORMAL' || aiSeverity === 'WARNING' ||
    aiSeverity === 'CRITICAL' || aiSeverity === 'UNKNOWN_THRESHOLD';
  const suggestedSeverity = validAiSeverity && SEVERITY_RANK[aiSeverity] > SEVERITY_RANK[severity]
    ? aiSeverity
    : undefined;
  if (validAiSeverity && aiSeverity !== severity) {
    guardrailsApplied.push(`[G1] Giữ mức ${severity} theo Lớp 1 khi Gemini trả về ${aiSeverity}.`);
  }

  // 2. Remove fabricated metrics or NORMAL alerts
  const rawAlerts = Array.isArray(geminiOutput.alerts) ? geminiOutput.alerts : [];
  const filteredAlerts: HealthCheckAlert[] = [];
  for (const a of rawAlerts) {
    if (!a || typeof a.metric_name !== 'string') continue;
    if (!(a.metric_name in measuredMetrics)) {
      guardrailsApplied.push(`[G2] Loại bỏ chỉ số không tồn tại trong lượt đo: ${a.metric_name}.`);
      continue;
    }
    if (a.status === 'NORMAL') {
      guardrailsApplied.push(`[G2] Loại bỏ cảnh báo có trạng thái NORMAL: ${a.metric_name}.`);
      continue;
    }
    filteredAlerts.push({ ...a });
  }

  // 3. Enforce exact Layer 1 truth on measured_value, allowed_range, status
  const findingByMetric = new Map(ruleResult.findings.map((f) => [f.metric_name, f]));
  const normalizedAlerts: HealthCheckAlert[] = [];
  const seenMetrics = new Set<string>();

  for (const a of filteredAlerts) {
    const f = findingByMetric.get(a.metric_name);
    if (!f || !f.exceeds_threshold) {
      guardrailsApplied.push(`[G3] Chuẩn hóa bỏ chỉ số chưa vượt ngưỡng Lớp 1: ${a.metric_name}.`);
      continue;
    }
    if (
      a.measured_value !== f.measured_value ||
      a.status !== f.status ||
      a.allowed_range !== f.allowed_range
    ) {
      guardrailsApplied.push(`[G3] Đồng bộ số liệu/ngưỡng Lớp 1 cho ${a.metric_name}.`);
    }
    if (!seenMetrics.has(a.metric_name)) {
      seenMetrics.add(a.metric_name);
      normalizedAlerts.push({
        metric_name: f.metric_name,
        measured_value: f.measured_value,
        allowed_range: f.allowed_range,
        status: f.status,
      });
    }
  }

  // 4. Add back any missing Layer 1 exceeded alerts
  for (const f of ruleResult.findings) {
    if (f.exceeds_threshold && !seenMetrics.has(f.metric_name)) {
      seenMetrics.add(f.metric_name);
      normalizedAlerts.push({
        metric_name: f.metric_name,
        measured_value: f.measured_value,
        allowed_range: f.allowed_range,
        status: f.status,
      });
      guardrailsApplied.push(`[G4] Bổ sung cảnh báo Lớp 1 bị thiếu: ${f.metric_name}.`);
    }
  }

  const isExceeded = normalizedAlerts.length > 0;
  if (geminiOutput.is_exceeded !== isExceeded) {
    guardrailsApplied.push(`[G3] Đồng bộ is_exceeded = ${isExceeded}.`);
  }

  // 5. Ensure non-empty caregiver_message
  let caregiverMessage =
    typeof geminiOutput.caregiver_message === 'string'
      ? geminiOutput.caregiver_message.trim()
      : '';
  if (!caregiverMessage) {
    caregiverMessage = localFallback.caregiver_message;
    guardrailsApplied.push('[G5] Fallback caregiver_message từ Local AI do AI trả về rỗng.');
  } else if (aiSeverity !== severity) {
    caregiverMessage = localFallback.caregiver_message;
  }

  return {
    healthCheck: {
      is_exceeded: isExceeded,
      overall_severity: severity,
      alerts: normalizedAlerts,
      caregiver_message: caregiverMessage,
    },
    guardrailsApplied,
    suggestedSeverity,
  };
}

let cachedAiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY' || key.trim().length < 10) {
    return null;
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey: key.trim(),
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

export function isGeminiAvailable(): boolean {
  return getAiClient() !== null;
}

export function evaluateReadingLocally(params: {
  patient: Patient;
  rawReading: InputReading;
  history: Evaluation[];
  seqFallback: number;
}): Evaluation {
  const startMs = Date.now();
  const normalized = normalizeReading(params.rawReading, params.seqFallback);

  // Layer 1
  const ruleResult = evaluateThresholds(params.patient, normalized.metrics, params.history);
  // Layer 2
  const localRisk = computeLocalRisk(
    params.patient,
    normalized.metrics,
    ruleResult,
    params.history
  );
  return {
    ...normalized,
    rule_result: ruleResult,
    local_risk: localRisk,
    health_check: buildLocalHealthCheck(ruleResult, localRisk),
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

export async function evaluateReadingWithGemini(params: {
  patient: Patient;
  evaluation: Evaluation;
  history: Evaluation[];
  historyLimit: number;
}): Promise<Evaluation> {
  const { patient, evaluation, history, historyLimit } = params;
  const { rule_result: ruleResult, health_check: localHealthCheck, local_risk: localRisk } = evaluation;
  if (!ruleResult.any_trigger) return { ...evaluation, model: DEFAULT_MODEL };

  const ai = getAiClient();
  if (!ai) {
    return {
      ...evaluation,
      model: DEFAULT_MODEL,
      engine: 'local_ai_fallback',
      ai_error: 'Chưa cấu hình GEMINI_API_KEY hợp lệ — sử dụng đánh giá Local AI.',
    };
  }

  const payload = buildGeminiPayload(patient, evaluation, history, ruleResult, localRisk, historyLimit);
  const aiStart = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const response = await ai.models.generateContent({
      model: DEFAULT_MODEL,
      contents: JSON.stringify(payload),
      config: {
        abortSignal: controller.signal,
        systemInstruction:
          'Bạn là hệ thống hỗ trợ phân tích sinh tồn lâm sàng. Dựa vào dữ liệu ẩn danh đầu vào (không nhắc tên bệnh nhân hay số điện thoại), hãy đánh giá mức độ nghiêm trọng và viết caregiver_message bằng tiếng Việt rõ ràng, ngắn gọn (tối đa 3 câu) cho điều dưỡng/người chăm sóc. Không bịa đặt chỉ số ngoài dữ liệu đo.' +
          (ruleResult.overall_severity === 'CRITICAL'
            ? ' Với cảnh báo cấp cứu, caregiver_message chỉ tóm tắt các chỉ số bất thường, không đưa ra hướng xử trí.'
            : '') +
          ' Nếu đề xuất mức nghiêm trọng khác Lớp 1, ghi mức đề xuất trong overall_severity. Không yêu cầu kích hoạt tuyến cấp cứu trong caregiver_message.',
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            is_exceeded: { type: Type.BOOLEAN },
            overall_severity: {
              type: Type.STRING,
              description: 'NORMAL, WARNING, or CRITICAL',
            },
            alerts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  metric_name: { type: Type.STRING },
                  measured_value: { type: Type.NUMBER },
                  allowed_range: { type: Type.STRING },
                  status: { type: Type.STRING },
                },
              },
            },
            caregiver_message: { type: Type.STRING },
          },
        },
      },
    });
    const aiLatencyMs = Date.now() - aiStart;
    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<HealthCheck>;
    const { healthCheck, guardrailsApplied, suggestedSeverity } = applyGuardrails(
      parsed, ruleResult, localHealthCheck, evaluation.metrics
    );
    const usage = response.usageMetadata;
    return {
      ...evaluation,
      health_check: healthCheck,
      gemini_suggested_severity: suggestedSeverity,
      engine: 'gemini+guardrails',
      model: DEFAULT_MODEL,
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
  } catch (err) {
    const aiLatencyMs = Date.now() - aiStart;
    return {
      ...evaluation,
      engine: 'local_ai_fallback',
      model: DEFAULT_MODEL,
      ai_error: err instanceof Error
        ? `Fallback Local AI (${err.message.slice(0, 120)})`
        : 'Fallback Local AI do lỗi kết nối Gemini.',
      ai_latency_ms: aiLatencyMs,
      latency_ms: evaluation.latency_ms + aiLatencyMs,
    };
  } finally {
    clearTimeout(timeout);
  }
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
    if (a.status === 'RESOLVED') return false;
    const ageMin = (nowMs - new Date(a.created_at).getTime()) / 60000;
    // Allow bypassing cooldown if severity escalates to CRITICAL from WARNING
    if (sev === 'CRITICAL' && a.severity === 'WARNING') return false;
    return ageMin >= 0 && ageMin < cooldownMinutes;
  });

  if (recentUnresolved) {
    return { alertTicket: null, suppressedByCooldown: true };
  }

  const ticketId = `ALT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const isCritical = sev === 'CRITICAL';

  const ticket: AlertTicket = {
    alert_id: ticketId,
    patient_id: patient.patient_id,
    room: patient.room,
    reading_id: evaluation.reading_id,
    severity: sev,
    risk_score: evaluation.local_risk.risk_score,
    status: 'NOTIFIED',
    created_at: evaluation.timestamp,
    ack_by: null,
    ack_at: null,
    resolved_at: null,
    alerts: evaluation.health_check.alerts,
    caregiver_message: evaluation.health_check.caregiver_message,
    gemini_suggested_severity: evaluation.gemini_suggested_severity,
    escalation: isCritical
      ? {
          tier: 1,
          target: 'Bác sĩ trực & Điều dưỡng trưởng',
          escalate_after_minutes: 5,
          next_tier_target: 'Đội cấp cứu nội viện (Code Blue)',
        }
      : {
          tier: 1,
          target: patient.caregiver
            ? `Điều dưỡng buồng & Người nhà (${patient.caregiver.name})`
            : 'Điều dưỡng buồng bệnh',
          escalate_after_minutes: 15,
          next_tier_target: 'Bác sĩ điều trị phụ trách',
        },
  };

  return { alertTicket: ticket, suppressedByCooldown: false };
}
