import type { SeverityLevel } from '../types/clinical.ts';
import { severityLabel } from '../utils/formatters.ts';

export function GeminiSeveritySuggestion({ severity }: { severity?: SeverityLevel }) {
  if (!severity) return null;

  return (
    <p className="text-sm text-amber-800">
      <strong>AI đề xuất – cần điều dưỡng xem lại</strong> · {severityLabel(severity)}
    </p>
  );
}
