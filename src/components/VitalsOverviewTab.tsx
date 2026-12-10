import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { ANOMALY_SCORE_DESCRIPTION } from '../types/clinical.ts';
import type { Evaluation, Patient } from '../types/clinical.ts';
import {
  engineLabel,
  healthCheckSeverityLabel,
  isHealthCheckIncomplete,
  formatDateTime,
  formatShortTime,
  attentionLevelLabel,
  severityLabel,
  severitySurfaceStyle,
  severityTextColor,
} from '../utils/formatters.ts';
import { GeminiSeveritySuggestion } from './GeminiSeveritySuggestion.tsx';
import { VitalTrendChart } from './VitalTrendChart.tsx';

const ATTENTION_STYLES = {
  LOW: { text: 'text-teal-700', bar: 'bg-teal-600' },
  MODERATE: { text: 'text-amber-700', bar: 'bg-amber-400' },
  HIGH: { text: 'text-amber-700', bar: 'bg-amber-500' },
  VERY_HIGH: { text: 'text-red-700', bar: 'bg-red-600' },
};

interface VitalsOverviewTabProps {
  patient: Patient;
  evaluations: Evaluation[];
  onOpenNewReading: () => void;
}

export function VitalsOverviewTab({
  patient,
  evaluations,
  onOpenNewReading,
}: VitalsOverviewTabProps) {
  const latest = evaluations.length > 0 ? evaluations[evaluations.length - 1] : null;
  const thresholdKeys = Object.keys(patient.nguong_ca_nhan);
  const [selectedMetric, setSelectedMetric] = useState<string>(
    thresholdKeys[0] || 'heart_rate_bpm'
  );

  const activeMetric =
    patient.nguong_ca_nhan[selectedMetric] ? selectedMetric : thresholdKeys[0] || 'heart_rate_bpm';

  if (!latest) {
    return (
      <div className="border border-slate-200 rounded-lg bg-white p-10 text-center">
        <Activity className="w-8 h-8 text-slate-400 mx-auto mb-3" />
        <h3 className="text-base font-semibold text-slate-900">
          Chưa có lượt đo sinh tồn nào
        </h3>
        <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
          Ghi nhận lượt đo thủ công hoặc từ thiết bị ESP32 để hệ thống 3 lớp phân tích ngưỡng và bất thường trong lượt đo.
        </p>
        <button
          type="button"
          onClick={onOpenNewReading}
          className="mt-4 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          Ghi nhận lượt đo đầu tiên
        </button>
      </div>
    );
  }

  const findings = latest.rule_result.findings;
  const anomaly = latest.local_anomaly;
  const attentionStyle = ATTENTION_STYLES[anomaly.attention_level];
  const hc = latest.health_check;
  const incomplete = isHealthCheckIncomplete(hc);
  const severityTone = incomplete ? 'UNKNOWN_THRESHOLD' : hc.overall_severity;

  return (
    <div className="space-y-6">
      {/* Top Clinical Assessment & AI Evaluation Summary */}
      <div
        className={`border rounded-lg p-5 ${severitySurfaceStyle(severityTone)}`}
      >
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className={`font-semibold inline-flex items-center gap-1.5 ${severityTextColor(severityTone)}`}>
                {incomplete || hc.is_exceeded ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                {healthCheckSeverityLabel(hc)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">Lượt đo {latest.reading_id}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">{formatDateTime(latest.timestamp)}</span>
              {latest.device_id && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Thiết bị {latest.device_id}</span>
                </>
              )}
            </div>

            <p className="text-[15px] leading-relaxed font-medium text-slate-900">
              {hc.caregiver_message}
            </p>
            <GeminiSeveritySuggestion severity={latest.gemini_suggested_severity} />
            {latest.gemini_note && <p className="text-sm text-slate-600"><strong>AI – cần điều dưỡng xem lại</strong> · {latest.gemini_note}</p>}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-1">
              <span>Nguồn phân tích: <strong className="font-medium text-slate-700">{engineLabel(latest.engine)}</strong></span>
              {latest.model && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Model: {latest.model}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">Độ trễ: {latest.latency_ms} ms</span>
              {latest.ai_called && latest.usage?.totalTokenCount && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    Gemini {latest.ai_latency_ms} ms / {latest.usage.totalTokenCount} tokens
                  </span>
                </>
              )}
            </div>

            {latest.ai_error && (
              <p className="text-xs text-amber-800 pt-1">
                Chế độ dự phòng: {latest.ai_error}
              </p>
            )}

            {/* 3-Layer Pipeline Trace */}
            <div className="flex flex-wrap items-center gap-2 pt-2 text-[11px]">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/80 border border-slate-200 text-slate-700">
                <strong>Lớp 1 (Ngưỡng):</strong> {healthCheckSeverityLabel(hc)}
                {latest.rule_result.any_trigger ? ' · Kích hoạt' : ' · Không kích hoạt'}
              </span>
              <span className="text-slate-400" aria-hidden="true">→</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/80 border border-slate-200 text-slate-700 font-mono-tabular">
                <strong>Lớp 2 (Local AI):</strong> {anomaly.anomaly_score}/100 ({attentionLevelLabel(anomaly.attention_level)})
              </span>
              <span className="text-slate-400" aria-hidden="true">→</span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                  latest.ai_called
                    ? 'bg-teal-50 border-teal-200 text-teal-800'
                    : latest.ai_error
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-white/80 border-slate-200 text-slate-600'
                }`}
              >
                <strong>Lớp 3 (Gemini):</strong>{' '}
                {latest.ai_called
                  ? 'Đã gọi Gemini + Guardrails'
                  : latest.ai_error
                  ? 'Fallback Local AI'
                  : latest.ai_pending
                  ? 'Đang chờ phản hồi'
                  : 'Không gọi Gemini'}
              </span>
            </div>
          </div>

          {/* Anomaly score summary */}
          <div className="lg:w-64 shrink-0 border border-slate-200/80 bg-white rounded-md p-3.5">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-slate-500">Điểm bất thường (Lớp 2)</span>
              <span className={`text-xs font-semibold ${attentionStyle.text}`}>
                Mức cần chú ý: {attentionLevelLabel(anomaly.attention_level)}
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-2xl font-semibold text-slate-900 font-mono-tabular">
                {anomaly.anomaly_score}
              </span>
              <span className="text-xs text-slate-400 font-mono-tabular">/ 100</span>
            </div>
            <div className="mt-2 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${attentionStyle.bar}`}
                style={{ width: `${anomaly.anomaly_score}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-slate-600">{ANOMALY_SCORE_DESCRIPTION}</p>
          </div>
        </div>
      </div>

      {/* Vital Metrics Grid */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Chỉ số sinh tồn hiện tại
          </h3>
          <span className="text-xs text-slate-500">
            Nhấp vào chỉ số để xem biểu đồ xu hướng
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {findings.map((f) => {
            const isSelected = f.metric_name === activeMetric;
            return (
              <button
                key={f.metric_name}
                type="button"
                onClick={() => setSelectedMetric(f.metric_name)}
                className={`text-left border rounded-lg p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                  isSelected
                    ? 'border-teal-600 bg-teal-50/30'
                    : f.status === 'CRITICAL'
                      ? 'border-red-200 bg-white hover:border-red-300'
                      : f.status === 'WARNING'
                        ? 'border-amber-200 bg-white hover:border-amber-300'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600 truncate">
                    {f.label}
                  </span>
                  <span className={`text-[11px] font-semibold shrink-0 ${severityTextColor(f.status)}`}>
                    {severityLabel(f.status)}
                  </span>
                </div>

                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="text-2xl font-semibold text-slate-900 font-mono-tabular">
                    {f.measured_value}
                  </span>
                  <span className="text-xs text-slate-500">{f.unit}</span>
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 font-mono-tabular">
                  <span className="truncate">{f.allowed_range}</span>
                  {f.trend && (
                    <span className="inline-flex items-center gap-0.5 shrink-0 text-slate-600">
                      {f.trend === 'rising' ? (
                        <ArrowUpRight className="w-3.5 h-3.5 text-amber-600" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5 text-teal-700" />
                      )}
                      {f.projected_next !== null ? `~${f.projected_next}` : ''}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Vital Trend SVG Chart + AI Insights / Guardrails Split */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 border border-slate-200 rounded-lg bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Biểu đồ diễn biến: {patient.nguong_ca_nhan[activeMetric]?.label ?? activeMetric}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Hiển thị {Math.min(10, evaluations.length)} lượt đo gần nhất kèm vùng ngưỡng cá nhân và dự báo kế tiếp
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto max-w-full">
              {thresholdKeys.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedMetric(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    activeMetric === key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {patient.nguong_ca_nhan[key].label}
                </button>
              ))}
            </div>
          </div>

          <VitalTrendChart
            metricKey={activeMetric}
            threshold={patient.nguong_ca_nhan[activeMetric]}
            evaluations={evaluations}
          />
        </div>

        {/* AI Insights, Patterns & Guardrails Panel */}
        <div className="border border-slate-200 rounded-lg bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-teal-700 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900">
              Phân tích AI & Guardrails
            </h3>
          </div>

          {anomaly.patterns.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-500">
                Tổ hợp số đo bất thường
              </div>
              {anomaly.patterns.map((p) => (
                <div
                  key={p.code}
                  className="border border-amber-200 bg-amber-50/50 rounded-md p-2.5 text-xs text-slate-700"
                >
                  <div className="flex items-center justify-between font-mono-tabular text-[11px] font-semibold text-amber-800">
                    <span>{p.code}</span>
                    <span>+{p.bonus} điểm</span>
                  </div>
                  <p className="mt-1 leading-relaxed">{p.description}</p>
                </div>
              ))}
            </div>
          )}

          {anomaly.z_anomalies.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-500">
                Biến động bất thường (Z-Score)
              </div>
              <ul className="space-y-1.5">
                {anomaly.z_anomalies.map((z) => (
                  <li
                    key={z.metric_name}
                    className="flex items-center justify-between text-xs border border-slate-200 rounded px-2.5 py-1.5"
                  >
                    <span className="text-slate-700">{z.label}</span>
                    <span className="font-mono-tabular text-slate-900">
                      Z = {z.z_score > 0 ? `+${z.z_score}` : z.z_score} (nền {z.baseline_mean})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {anomaly.insights.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-500">Nhận định xu hướng</div>
              <ul className="space-y-1.5 text-xs text-slate-600 list-disc pl-4">
                {anomaly.insights.map((ins, i) => (
                  <li key={i} className="leading-relaxed">
                    {ins}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {latest.guardrails_applied.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-1.5 text-xs font-medium text-teal-800">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Guardrails hậu kiểm ({latest.guardrails_applied.length})</span>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-600 font-mono-tabular">
                {latest.guardrails_applied.map((g, idx) => (
                  <li key={idx}>{g}</li>
                ))}
              </ul>
            </div>
          )}

          {anomaly.patterns.length === 0 &&
            anomaly.z_anomalies.length === 0 &&
            anomaly.insights.length === 0 &&
            latest.guardrails_applied.length === 0 && (
              <p className="text-xs text-slate-500 leading-relaxed">
                Chưa ghi nhận tổ hợp số đo bất thường hoặc sai lệch thống kê ở lượt đo này.
              </p>
            )}

          <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100 leading-relaxed">
            {latest.disclaimer}
          </p>
        </div>
      </div>

      {/* Vital Evaluation History Table */}
      <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Lịch sử lượt đo & Đánh giá ({evaluations.length})
          </h3>
          <span className="text-xs text-slate-500">Mới nhất hiển thị trên cùng</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-medium">
                <th className="py-2.5 px-4 whitespace-nowrap">Mã lượt đo</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Thời gian</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Nhịp tim</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">SpO2</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Huyết áp</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Nhiệt độ</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Điểm bất thường</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Đánh giá</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Mức độ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[...evaluations].reverse().map((ev) => (
                <tr key={ev.reading_id + ev.timestamp} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono-tabular font-medium text-slate-900 whitespace-nowrap">
                    {ev.reading_id}
                  </td>
                  <td className="py-2.5 px-4 font-mono-tabular text-slate-500 whitespace-nowrap">
                    {formatShortTime(ev.timestamp)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-800">
                    {ev.metrics.heart_rate_bpm ?? '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-800">
                    {ev.metrics.spo2_percent !== undefined ? `${ev.metrics.spo2_percent}%` : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-800">
                    {ev.metrics.systolic_bp_mmhg ?? '—'}/{ev.metrics.diastolic_bp_mmhg ?? '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-800">
                    {ev.metrics.temperature_c !== undefined ? `${ev.metrics.temperature_c}°C` : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular font-medium text-slate-900">
                    {ev.local_anomaly.anomaly_score}/100
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                    {engineLabel(ev.engine)}
                  </td>
                  <td className={`py-2.5 px-4 font-semibold whitespace-nowrap ${severityTextColor(
                    isHealthCheckIncomplete(ev.health_check)
                      ? 'UNKNOWN_THRESHOLD' : ev.health_check.overall_severity
                  )}`}>
                    {healthCheckSeverityLabel(ev.health_check)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
