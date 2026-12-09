import { useState } from 'react';
import { AlertTriangle, Bell, Check, CheckCircle2, Clock } from 'lucide-react';
import { ANOMALY_SCORE_DESCRIPTION } from '../types/clinical.ts';
import type { AlertStatus, AlertTicket, Patient } from '../types/clinical.ts';
import { formatDateTime, severityLabel, severityTextColor } from '../utils/formatters.ts';
import { GeminiSeveritySuggestion } from './GeminiSeveritySuggestion.tsx';

interface AlertQueueViewProps {
  alerts: AlertTicket[];
  patients: Patient[];
  onAckAlert: (alertId: string, actor?: string) => Promise<void>;
  onResolveAlert: (alertId: string, note?: string) => Promise<void>;
  onSelectPatient: (patientId: string) => void;
}

export function AlertQueueView({
  alerts,
  patients,
  onAckAlert,
  onResolveAlert,
  onSelectPatient,
}: AlertQueueViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | AlertStatus>('ALL');
  const [actorName, setActorName] = useState('ĐD. Lê Thị Mai');
  const [resolveNoteById, setResolveNoteById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const patientMap = new Map(patients.map((p) => [p.patient_id, p]));

  const filtered = alerts.filter((a) =>
    statusFilter === 'ALL' ? true : a.status === statusFilter
  );

  const statusText = (s: AlertStatus) => {
    if (s === 'NOTIFIED') return 'Chờ tiếp nhận';
    if (s === 'ACK') return 'Đã tiếp nhận';
    return 'Đã xử lý';
  };

  const handleAck = async (id: string) => {
    setBusyId(id);
    try {
      await onAckAlert(id, actorName);
    } finally {
      setBusyId(null);
    }
  };

  const handleResolve = async (id: string) => {
    setBusyId(id);
    try {
      await onResolveAlert(id, resolveNoteById[id] || 'Đã kiểm tra lâm sàng và xử trí ổn định.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {(
            [
              { id: 'ALL', label: `Tất cả (${alerts.length})` },
              {
                id: 'NOTIFIED',
                label: `Chờ tiếp nhận (${alerts.filter((a) => a.status === 'NOTIFIED').length})`,
              },
              {
                id: 'ACK',
                label: `Đang theo dõi (${alerts.filter((a) => a.status === 'ACK').length})`,
              },
              {
                id: 'RESOLVED',
                label: `Đã xử lý (${alerts.filter((a) => a.status === 'RESOLVED').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label className="text-slate-600 whitespace-nowrap">Người trực xác nhận:</label>
          <input
            type="text"
            value={actorName}
            onChange={(e) => setActorName(e.target.value)}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-md text-xs w-44 focus:outline-none focus:border-teal-600"
          />
        </div>
      </div>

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
            const isBusy = busyId === ticket.alert_id;
            return (
              <div
                key={ticket.alert_id}
                className={`border rounded-lg bg-white p-5 space-y-3 ${
                  ticket.status !== 'RESOLVED' && ticket.severity === 'CRITICAL'
                    ? 'border-red-200'
                    : ticket.status !== 'RESOLVED' && ticket.severity === 'WARNING'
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
                        Trạng thái: {statusText(ticket.status)}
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
                        {ticket.patient_id} · {ticket.room ?? 'Chưa phân buồng'} · Lượt {ticket.reading_id}
                      </span>
                    </div>

                    <p className="text-sm text-slate-800 leading-relaxed">
                      {ticket.caregiver_message}
                    </p>
                    <GeminiSeveritySuggestion severity={ticket.gemini_suggested_severity} />
                    {ticket.gemini_note && (
                      <p className="text-sm text-slate-600 leading-relaxed">
                        <strong>Ghi chú Gemini</strong> · {ticket.gemini_note}
                      </p>
                    )}
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                    {ticket.status === 'NOTIFIED' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAck(ticket.alert_id)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-amber-900 border border-amber-300 bg-amber-50 hover:bg-amber-100 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Tiếp nhận (ACK)
                      </button>
                    )}

                    {ticket.status !== 'RESOLVED' && (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={resolveNoteById[ticket.alert_id] ?? ''}
                          onChange={(e) =>
                            setResolveNoteById((prev) => ({
                              ...prev,
                              [ticket.alert_id]: e.target.value,
                            }))
                          }
                          placeholder="Ghi chú xử trí..."
                          className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md w-44 focus:outline-none focus:border-teal-600"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleResolve(ticket.alert_id)}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Đóng cảnh báo
                        </button>
                      </div>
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

                {(ticket.ack_at || ticket.resolved_at) && (
                  <div className="text-[11px] text-slate-500 font-mono-tabular flex flex-wrap gap-x-4 gap-y-1">
                    {ticket.ack_at && (
                      <span>
                        Tiếp nhận bởi {ticket.ack_by} lúc {formatDateTime(ticket.ack_at)}
                      </span>
                    )}
                    {ticket.resolved_at && (
                      <span>
                        Đóng lúc {formatDateTime(ticket.resolved_at)}
                        {ticket.resolution_note ? ` — "${ticket.resolution_note}"` : ''}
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
