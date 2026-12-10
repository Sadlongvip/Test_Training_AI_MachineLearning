import { useState } from 'react';
import { AlertTriangle, Bell, Check, Clock } from 'lucide-react';
import { ALERT_NEXT_STATUS, ANOMALY_SCORE_DESCRIPTION } from '../types/clinical.ts';
import type { AlertOutcome, AlertStatus, AlertStatusChange, AlertTicket, Patient } from '../types/clinical.ts';
import { formatDateTime, severityLabel, severityTextColor } from '../utils/formatters.ts';
import { GeminiSeveritySuggestion } from './GeminiSeveritySuggestion.tsx';

interface AlertQueueViewProps {
  alerts: AlertTicket[];
  patients: Patient[];
  onAckAlert: (alertId: string, actor: string) => Promise<void>;
  onChangeStatus: (alertId: string, change: AlertStatusChange) => Promise<void>;
  onSelectPatient: (patientId: string) => void;
}

const STATUS_LABELS: Record<AlertStatus, string> = {
  NEW: 'Mới',
  UNDER_REVIEW: 'Đang xem xét',
  IN_PROGRESS: 'Đang xử lý',
  RESOLVED: 'Đã xử lý',
  CLOSED: 'Đã đóng',
};

const ACTION_LABELS = {
  UNDER_REVIEW: 'Bắt đầu xem xét',
  IN_PROGRESS: 'Bắt đầu xử lý',
  RESOLVED: 'Đánh dấu đã xử lý',
  CLOSED: 'Đóng cảnh báo',
};

const OUTCOME_LABELS: Record<AlertOutcome, string> = {
  CONFIRMED: 'Xác nhận',
  FALSE_ALARM: 'Báo nhầm',
};

export function AlertQueueView({
  alerts,
  patients,
  onAckAlert,
  onChangeStatus,
  onSelectPatient,
}: AlertQueueViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | AlertStatus>('ALL');
  const [actorName, setActorName] = useState('');
  const [resolveNoteById, setResolveNoteById] = useState<Record<string, string>>({});
  const [outcomeById, setOutcomeById] = useState<Record<string, AlertOutcome | ''>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const patientMap = new Map(patients.map((p) => [p.patient_id, p]));

  const filtered = alerts.filter((a) =>
    statusFilter === 'ALL' ? true : a.status === statusFilter
  );

  const runAlertAction = async (id: string, action: () => Promise<void>) => {
    setBusyId(id);
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể cập nhật cảnh báo.');
    } finally {
      setBusyId(null);
    }
  };

  const advanceAlert = (id: string, status: AlertStatusChange['status']) => {
    if (status === 'CLOSED') {
      const outcome = outcomeById[id];
      if (!outcome || !actorName.trim()) return;
      return runAlertAction(id, () => onChangeStatus(id, { status, outcome, actor: actorName }));
    }
    const change = status === 'RESOLVED' ? { status, note: resolveNoteById[id] } : { status };
    return runAlertAction(id, () => onChangeStatus(id, change));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto min-w-0">
          {(['ALL', ...Object.keys(STATUS_LABELS)] as Array<'ALL' | AlertStatus>).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              aria-pressed={statusFilter === status}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === status
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {status === 'ALL' ? `Tất cả (${alerts.length})` :
                `${STATUS_LABELS[status]} (${alerts.filter((alert) => alert.status === status).length})`}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label htmlFor="alert-actor" className="text-slate-600">Tên người thao tác (tự khai)</label>
          <input
            id="alert-actor"
            type="text"
            value={actorName}
            onChange={(e) => setActorName(e.target.value)}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-md text-xs w-44 focus:outline-none focus:border-teal-600"
          />
        </div>
      </div>

      {actionError && <p role="alert" className="text-sm text-red-700">{actionError}</p>}

      {filtered.length === 0 ? (
        <div className="border border-slate-200 rounded-lg bg-white p-10 text-center">
          <Bell className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900">
            Không có cảnh báo nào trong hàng đợi
          </h3>
          <p className="text-sm text-slate-500 mt-1">
            Mọi cảnh báo sinh tồn mới từ cảm biến ESP32 hoặc nhập liệu sẽ tự động hiển thị tại đây.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((ticket) => {
            const patient = patientMap.get(ticket.patient_id);
            const nextStatus = ALERT_NEXT_STATUS[ticket.status];
            const isActive = ticket.status !== 'RESOLVED' && ticket.status !== 'CLOSED';
            return (
              <div
                key={ticket.alert_id}
                className={`border rounded-lg bg-white p-5 space-y-3 ${
                  isActive && ticket.severity === 'CRITICAL'
                    ? 'border-red-200'
                    : isActive && ticket.severity === 'WARNING'
                      ? 'border-amber-200'
                      : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className={`font-semibold inline-flex items-center gap-1 ${severityTextColor(ticket.severity)}`}>
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {severityLabel(ticket.severity)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular font-medium text-slate-800">
                        {ticket.alert_id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular" title={ANOMALY_SCORE_DESCRIPTION}>
                        Điểm bất thường: {ticket.anomaly_score}/100
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700">
                        Trạng thái: {STATUS_LABELS[ticket.status]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{formatDateTime(ticket.created_at)}</span>
                    </div>

                    <div className="flex flex-wrap items-baseline gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectPatient(ticket.patient_id)}
                        className="text-base font-semibold text-slate-900 hover:text-teal-700 hover:underline text-left"
                      >
                        {patient?.full_name ?? ticket.patient_id}
                      </button>
                      <span className="text-xs text-slate-500 font-mono-tabular">
                        {ticket.patient_id} · {ticket.room ?? 'Chưa xếp phòng'} · Lượt {ticket.reading_id}
                      </span>
                    </div>

                    <p className="text-sm text-slate-800 leading-relaxed">
                      {ticket.caregiver_message}
                    </p>
                    <GeminiSeveritySuggestion severity={ticket.gemini_suggested_severity} />
                    {ticket.gemini_note && (
                      <p className="text-sm text-slate-600 leading-relaxed">
                        <strong>AI – cần điều dưỡng xem lại</strong> · {ticket.gemini_note}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col items-stretch gap-2 lg:w-56 shrink-0">
                    {ticket.status !== 'CLOSED' && !ticket.ack_at && (
                      <button
                        type="button"
                        disabled={busyId !== null || !actorName.trim()}
                        onClick={() => runAlertAction(ticket.alert_id, () => onAckAlert(ticket.alert_id, actorName))}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-amber-900 border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 rounded-md transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Tiếp nhận (ACK)
                      </button>
                    )}
                    {nextStatus === 'RESOLVED' && (
                      <input
                        type="text"
                        aria-label="Ghi chú xử lý"
                        value={resolveNoteById[ticket.alert_id] ?? ''}
                        onChange={(e) => setResolveNoteById((prev) => ({ ...prev, [ticket.alert_id]: e.target.value }))}
                        placeholder="Ghi chú xử lý (tùy chọn)"
                        className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                      />
                    )}
                    {nextStatus === 'CLOSED' && (
                      <label className="space-y-1 text-xs text-slate-700">
                        <span>Kết quả xem xét (bắt buộc)</span>
                        <select
                          required
                          value={outcomeById[ticket.alert_id] ?? ''}
                          onChange={(e) => setOutcomeById((prev) => ({ ...prev, [ticket.alert_id]: e.target.value as AlertOutcome | '' }))}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md bg-white"
                        >
                          <option value="">Chọn kết quả</option>
                          <option value="CONFIRMED">{OUTCOME_LABELS.CONFIRMED}</option>
                          <option value="FALSE_ALARM">{OUTCOME_LABELS.FALSE_ALARM}</option>
                        </select>
                      </label>
                    )}
                    {nextStatus && (
                      <button
                        type="button"
                        disabled={busyId !== null || (nextStatus === 'CLOSED' && (!actorName.trim() || !outcomeById[ticket.alert_id]))}
                        onClick={() => advanceAlert(ticket.alert_id, nextStatus)}
                        className="px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-md transition-colors"
                      >
                        {ACTION_LABELS[nextStatus]}
                      </button>
                    )}
                  </div>
                </div>

                {/* Abnormal metrics & Escalation timeline */}
                <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-tabular">
                    {ticket.alerts.map((a, idx) => (
                      <span key={idx}>
                        <strong className={severityTextColor(a.status)}>{a.metric_name}:</strong>{' '}
                        {a.measured_value} (chuẩn {a.allowed_range})
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 text-slate-500">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Leo thang minh họa cấp {ticket.escalation.tier}: {ticket.escalation.target} (sau{' '}
                      {ticket.escalation.escalate_after_minutes}p → {ticket.escalation.next_tier_target})
                    </span>
                  </div>
                </div>

                {(ticket.ack_at || ticket.resolved_at || ticket.closed_at) && (
                  <div className="text-[11px] text-slate-500 font-mono-tabular flex flex-wrap gap-x-4 gap-y-1">
                    {ticket.ack_at && (
                      <span>
                        Tiếp nhận bởi {ticket.ack_by} lúc {formatDateTime(ticket.ack_at)}
                      </span>
                    )}
                    {ticket.resolved_at && (
                      <span>
                        Xử lý xong lúc {formatDateTime(ticket.resolved_at)}
                        {ticket.resolution_note ? ` — "${ticket.resolution_note}"` : ''}
                      </span>
                    )}
                    {ticket.closed_at && ticket.outcome && (
                      <span>
                        {OUTCOME_LABELS[ticket.outcome]} · Đóng bởi {ticket.closed_by} lúc {formatDateTime(ticket.closed_at)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
