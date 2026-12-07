import type {
  EngineType,
  PrescriptionStatus,
  RiskLevel,
  SeverityLevel,
  VisitType,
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

export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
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

export function riskLevelLabel(level: RiskLevel): string {
  switch (level) {
    case 'CRITICAL':
      return 'Rủi ro rất cao';
    case 'HIGH':
      return 'Rủi ro cao';
    case 'MODERATE':
      return 'Rủi ro trung bình';
    default:
      return 'Rủi ro thấp';
  }
}

export function engineLabel(engine: EngineType): string {
  switch (engine) {
    case 'gemini+guardrails':
      return 'Gemini Cloud + Guardrails';
    case 'local_ai_fallback':
      return 'Local AI (Fallback)';
    case 'local_ai':
      return 'Local AI Scoring';
    default:
      return 'Quy tắc ngưỡng (Lớp 1)';
  }
}

export function visitTypeLabel(type: VisitType): string {
  switch (type) {
    case 'INPATIENT_ROUND':
      return 'Đi buồng nội trú';
    case 'EMERGENCY':
      return 'Cấp cứu';
    case 'TELECONSULT':
      return 'Hội chẩn trực tuyến';
    default:
      return 'Khám ngoại trú';
  }
}

export function rxStatusLabel(status: PrescriptionStatus): string {
  switch (status) {
    case 'ACTIVE':
      return 'Đang hiệu lực';
    case 'COMPLETED':
      return 'Đã hoàn tất';
    case 'DISCONTINUED':
      return 'Đã ngưng thuốc';
    default:
      return 'Chờ duyệt';
  }
}

export function rxStatusColor(status: PrescriptionStatus): string {
  switch (status) {
    case 'ACTIVE':
      return 'text-teal-700';
    case 'COMPLETED':
      return 'text-slate-600';
    case 'DISCONTINUED':
      return 'text-red-700';
    default:
      return 'text-amber-700';
  }
}

export function findAllergyConflicts(
  allergies: string[] | undefined,
  drugNames: string[]
): string[] {
  if (!allergies || allergies.length === 0) return [];
  const conflicts: string[] = [];
  for (const allergy of allergies) {
    const token = allergy.trim().toLowerCase();
    if (!token) continue;
    for (const drug of drugNames) {
      const lowerDrug = drug.toLowerCase();
      if (
        lowerDrug.includes(token) ||
        (token.includes('penicillin') &&
          (lowerDrug.includes('amoxicillin') || lowerDrug.includes('ampicillin'))) ||
        (token.includes('sulfon') && lowerDrug.includes('bactrim'))
      ) {
        conflicts.push(`${drug} (liên quan dị ứng: ${allergy})`);
      }
    }
  }
  return conflicts;
}
