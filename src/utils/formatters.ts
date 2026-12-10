import type {
  EngineType,
  HealthCheck,
  AttentionLevel,
  SeverityLevel,
} from '../types/clinical.ts';

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function sexLabel(sex: 'male' | 'female' | 'other' | null | undefined): string {
  if (sex === 'male') return 'Nam';
  if (sex === 'female') return 'Nữ';
  return 'Khác';
}

export function severityLabel(severity: SeverityLevel): string {
  switch (severity) {
    case 'CRITICAL':
      return 'Nguy kịch';
    case 'WARNING':
      return 'Cảnh báo';
    case 'UNKNOWN_THRESHOLD':
      return 'Chưa có ngưỡng';
    default:
      return 'Bình thường';
  }
}

export function severityTextColor(severity: SeverityLevel): string {
  switch (severity) {
    case 'CRITICAL':
      return 'text-red-700';
    case 'WARNING':
      return 'text-amber-700';
    case 'UNKNOWN_THRESHOLD':
      return 'text-slate-500';
    default:
      return 'text-emerald-700';
  }
}

export function healthCheckSeverityLabel(check: HealthCheck): string {
  return isHealthCheckIncomplete(check)
    ? 'Dữ liệu chưa đầy đủ'
    : severityLabel(check.overall_severity);
}

export function isHealthCheckIncomplete(check: HealthCheck): boolean {
  return Boolean(check.data_issues?.length) && !check.is_exceeded;
}

export function severitySurfaceStyle(severity: SeverityLevel): string {
  switch (severity) {
    case 'CRITICAL':
      return 'border-red-200 bg-red-50/60';
    case 'WARNING':
      return 'border-amber-200 bg-amber-50/50';
    default:
      return 'border-slate-200 bg-white';
  }
}

export function attentionLevelLabel(level: AttentionLevel): string {
  switch (level) {
    case 'VERY_HIGH':
      return 'Rất cao';
    case 'HIGH':
      return 'Cao';
    case 'MODERATE':
      return 'Trung bình';
    default:
      return 'Thấp';
  }
}

export function engineLabel(engine: EngineType): string {
  switch (engine) {
    case 'gemini+guardrails':
      return 'Gemini Cloud + Guardrails';
    case 'local_ai_fallback':
      return 'Local AI (Fallback)';
    case 'local_ai_gemini_disabled':
      return 'Không dùng AI Gemini · đã tắt';
    case 'local_ai':
      return 'Local AI Scoring';
    default:
      return 'Quy tắc ngưỡng (Lớp 1)';
  }
}
