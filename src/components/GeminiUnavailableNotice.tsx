import { GEMINI_ISSUE_LABELS } from '../types/clinical.ts';
import type { SystemConfig } from '../types/clinical.ts';

export function GeminiUnavailableNotice({ config }: { config?: SystemConfig }) {
  if (config?.gemini_status !== 'unavailable' || !config.gemini_issue) return null;

  return (
    <div role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
      <p className="font-semibold">AI hiện không khả dụng. Hệ thống tiếp tục đánh giá tại chỗ.</p>
      <p>{GEMINI_ISSUE_LABELS[config.gemini_issue]}</p>
    </div>
  );
}
