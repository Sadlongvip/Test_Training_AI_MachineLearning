import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  History,
  Pill,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ExaminationRecord,
  Patient,
  PrescriptionMedication,
  PrescriptionRecord,
  PrescriptionStatus,
} from '../types/clinical.ts';
import {
  findAllergyConflicts,
  formatDateOnly,
  formatDateTime,
  rxStatusColor,
  rxStatusLabel,
} from '../utils/formatters.ts';

interface PrescriptionsTabProps {
  patient: Patient;
  prescriptions: PrescriptionRecord[];
  highlightedRxId: string | null;
  prefilledExam: ExaminationRecord | null;
  onClearPrefilledExam: () => void;
  onCreatePrescription: (payload: {
    exam_id?: string | null;
    prescribed_by: string;
    department: string;
    diagnosis: string;
    valid_until?: string | null;
    clinical_notes: string;
    medications: Omit<PrescriptionMedication, 'med_id'>[];
  }) => Promise<void>;
  onUpdatePrescription: (
    rxId: string,
    patch: {
      status?: PrescriptionStatus;
      diagnosis?: string;
      clinical_notes?: string;
      valid_until?: string | null;
      medications?: PrescriptionMedication[];
      revised_by?: string;
      revision_summary?: string;
    }
  ) => Promise<void>;
  onDispensePrescription: (rxId: string, actor?: string) => Promise<void>;
}

const emptyMedication = (): PrescriptionMedication => ({
  med_id: `TMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  drug_name: '',
  active_ingredient: '',
  dosage: '1 viên',
  route: 'Uống',
  frequency: '1 lần/ngày',
  timing_note: 'Sau ăn sáng',
  duration_days: 7,
  quantity: 7,
  unit: 'viên',
});

export function PrescriptionsTab({
  patient,
  prescriptions,
  highlightedRxId,
  prefilledExam,
  onClearPrefilledExam,
  onCreatePrescription,
  onUpdatePrescription,
  onDispensePrescription,
}: PrescriptionsTabProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | PrescriptionStatus>('ALL');
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | null>(null);
  const [editingRx, setEditingRx] = useState<PrescriptionRecord | null>(null);
  const [previewRx, setPreviewRx] = useState<PrescriptionRecord | null>(null);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form fields
  const [examId, setExamId] = useState<string | null>(null);
  const [prescribedBy, setPrescribedBy] = useState('BS.CKII Trần Hoàng Hải');
  const [department, setDepartment] = useState('Khoa Lão khoa');
  const [diagnosis, setDiagnosis] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [rxStatus, setRxStatus] = useState<PrescriptionStatus>('ACTIVE');
  const [revisionSummary, setRevisionSummary] = useState('');
  const [medications, setMedications] = useState<PrescriptionMedication[]>([emptyMedication()]);

  useEffect(() => {
    if (prefilledExam) {
      setEditorMode('create');
      setEditingRx(null);
      setExamId(prefilledExam.exam_id);
      setPrescribedBy(prefilledExam.doctor_name);
      setDepartment(prefilledExam.department);
      setDiagnosis(prefilledExam.diagnosis);
      setValidUntil(prefilledExam.follow_up_date || '');
      setClinicalNotes('');
      setMedications([emptyMedication()]);
      setError(null);
    }
  }, [prefilledExam]);

  const openCreateModal = () => {
    onClearPrefilledExam();
    setEditorMode('create');
    setEditingRx(null);
    setExamId(null);
    setPrescribedBy('BS.CKII Trần Hoàng Hải');
    setDepartment('Khoa Nội tổng hợp');
    setDiagnosis('');
    setValidUntil('');
    setClinicalNotes('');
    setMedications([emptyMedication()]);
    setError(null);
  };

  const openEditModal = (rx: PrescriptionRecord) => {
    setEditorMode('edit');
    setEditingRx(rx);
    setExamId(rx.exam_id ?? null);
    setPrescribedBy(rx.prescribed_by);
    setDepartment(rx.department);
    setDiagnosis(rx.diagnosis);
    setValidUntil(rx.valid_until ?? '');
    setClinicalNotes(rx.clinical_notes);
    setRxStatus(rx.status);
    setRevisionSummary('');
    setMedications(rx.medications.map((m) => ({ ...m })));
    setError(null);
  };

  const closeEditor = () => {
    setEditorMode(null);
    setEditingRx(null);
    onClearPrefilledExam();
  };

  const updateMedRow = (
    idx: number,
    field: keyof PrescriptionMedication,
    value: string | number
  ) => {
    setMedications((prev) =>
      prev.map((m, i) => (i === idx ? { ...m, [field]: value } : m))
    );
  };

  const allergyConflicts = findAllergyConflicts(
    patient.allergies,
    medications.map((m) => `${m.drug_name} ${m.active_ingredient ?? ''}`)
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const validMeds = medications.filter((m) => m.drug_name.trim().length > 0);
    if (!prescribedBy.trim() || !diagnosis.trim() || validMeds.length === 0) {
      setError('Cần nhập bác sĩ kê đơn, chẩn đoán và ít nhất 1 tên thuốc.');
      return;
    }

    setSubmitting(true);
    try {
      if (editorMode === 'create') {
        await onCreatePrescription({
          exam_id: examId,
          prescribed_by: prescribedBy.trim(),
          department: department.trim(),
          diagnosis: diagnosis.trim(),
          valid_until: validUntil || null,
          clinical_notes: clinicalNotes.trim(),
          medications: validMeds.map(({ med_id: _id, ...rest }) => rest),
        });
      } else if (editorMode === 'edit' && editingRx) {
        await onUpdatePrescription(editingRx.rx_id, {
          status: rxStatus,
          diagnosis: diagnosis.trim(),
          clinical_notes: clinicalNotes.trim(),
          valid_until: validUntil || null,
          medications: validMeds,
          revised_by: prescribedBy.trim(),
          revision_summary:
            revisionSummary.trim() ||
            `Cập nhật đơn thuốc trực tuyến (${validMeds.length} thuốc).`,
        });
      }
      closeEditor();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi cập nhật đơn thuốc.');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = prescriptions.filter((rx) =>
    statusFilter === 'ALL' ? true : rx.status === statusFilter
  );

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {(
            [
              { id: 'ALL', label: `Tất cả (${prescriptions.length})` },
              { id: 'ACTIVE', label: 'Đang hiệu lực' },
              { id: 'COMPLETED', label: 'Đã hoàn tất' },
              { id: 'DISCONTINUED', label: 'Đã ngưng' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Kê đơn thuốc trực tuyến
        </button>
      </div>

      {/* Allergy Notice if patient has allergies */}
      {patient.allergies && patient.allergies.length > 0 && (
        <div className="border border-amber-200 bg-amber-50/50 rounded-lg px-4 py-3 flex items-center gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            Cảnh báo dị ứng thuốc của bệnh nhân:{' '}
            <strong className="font-semibold">{patient.allergies.join(', ')}</strong>. Hệ thống tự động đối chiếu khi bác sĩ kê hoặc sửa đơn trực tuyến.
          </span>
        </div>
      )}

      {/* Prescriptions List */}
      {filtered.length === 0 ? (
        <div className="border border-slate-200 rounded-lg bg-white p-10 text-center">
          <Pill className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900">
            Chưa có đơn thuốc nào
          </h3>
          <p className="text-sm text-slate-500 mt-1">
            Tạo đơn thuốc trực tuyến mới cho {patient.full_name} để theo dõi liều dùng và lịch sử chỉnh sửa.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((rx) => {
            const isHighlighted = highlightedRxId === rx.rx_id;
            const showHistory = !!expandedHistoryIds[rx.rx_id];

            return (
              <section
                key={rx.rx_id}
                className={`border rounded-lg bg-white overflow-hidden transition-colors ${
                  isHighlighted ? 'border-teal-600 ring-1 ring-teal-600/20' : 'border-slate-200'
                }`}
              >
                {/* Prescription Header */}
                <div className="p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono-tabular font-semibold text-slate-900">
                        {rx.rx_id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${rxStatusColor(rx.status)}`}>
                        {rxStatusLabel(rx.status)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        Cập nhật: {formatDateTime(rx.updated_at)}
                      </span>
                      {rx.valid_until && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">
                            Hiệu lực đến {formatDateOnly(rx.valid_until)}
                          </span>
                        </>
                      )}
                    </div>
                    <h4 className="text-base font-semibold text-slate-900">
                      {rx.diagnosis}
                    </h4>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>Bác sĩ kê đơn: <strong className="font-medium text-slate-700">{rx.prescribed_by}</strong></span>
                      <span aria-hidden="true">·</span>
                      <span>{rx.department}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {rx.dispensed
                          ? `Đã cấp phát (${rx.dispensed_by ?? 'Nhà thuốc'})`
                          : 'Chưa cấp phát tại nhà thuốc'}
                      </span>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!rx.dispensed && rx.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => onDispensePrescription(rx.rx_id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 border border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Xác nhận cấp phát
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditModal(rx)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 border border-teal-200 bg-teal-50/40 hover:bg-teal-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Cập nhật trực tuyến
                    </button>

                    <button
                      type="button"
                      onClick={() => setPreviewRx(rx)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Xem bản in
                    </button>
                  </div>
                </div>

                {/* Medications Data Grid */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-medium">
                        <th className="py-2.5 px-4">Tên thuốc / Hàm lượng</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">Đường dùng</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">Liều / Lần</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">Tần suất</th>
                        <th className="py-2.5 px-4">Thời điểm dùng</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Số ngày</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Số lượng</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rx.medications.map((m) => (
                        <tr key={m.med_id} className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-900">{m.drug_name}</div>
                            {m.active_ingredient && (
                              <div className="text-[11px] text-slate-500">{m.active_ingredient}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{m.route}</td>
                          <td className="py-2.5 px-4 font-mono-tabular text-slate-900 whitespace-nowrap">
                            {m.dosage}
                          </td>
                          <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap">{m.frequency}</td>
                          <td className="py-2.5 px-4 text-slate-600">{m.timing_note}</td>
                          <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-700">
                            {m.duration_days} ngày
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                            {m.quantity} {m.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Clinical Notes & Revision Audit Footer */}
                <div className="px-5 py-3.5 bg-slate-50/60 border-t border-slate-100 space-y-2.5 text-xs">
                  {rx.clinical_notes && (
                    <p className="text-slate-700 leading-relaxed">
                      <span className="font-medium text-slate-900">Dặn dò lâm sàng: </span>
                      {rx.clinical_notes}
                    </p>
                  )}

                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHistoryIds((prev) => ({
                          ...prev,
                          [rx.rx_id]: !prev[rx.rx_id],
                        }))
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      <History className="w-3.5 h-3.5" />
                      Lịch sử chỉnh sửa trực tuyến ({rx.revision_history.length})
                    </button>
                  </div>

                  {showHistory && (
                    <ul className="space-y-1.5 pt-2 border-t border-slate-200/70">
                      {rx.revision_history.map((rev, idx) => (
                        <li
                          key={idx}
                          className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] text-slate-600"
                        >
                          <span>
                            <strong className="font-medium text-slate-800">{rev.revised_by}</strong>:{' '}
                            {rev.summary}
                          </span>
                          <span className="font-mono-tabular text-slate-400">
                            {formatDateTime(rev.revised_at)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Create / Edit Online Prescription Modal */}
      {editorMode && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {editorMode === 'create'
                    ? 'Kê đơn thuốc trực tuyến mới'
                    : `Cập nhật đơn thuốc ${editingRx?.rx_id}`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Bệnh nhân: {patient.full_name} ({patient.patient_id})
                  {examId ? ` · Liên kết lượt khám ${examId}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
                aria-label="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-5 overflow-y-auto">
              {error && (
                <div className="p-3 border border-red-200 bg-red-50 text-xs text-red-700 rounded-md">
                  {error}
                </div>
              )}

              {allergyConflicts.length > 0 && (
                <div className="p-3 border border-red-300 bg-red-50 text-xs text-red-800 rounded-md flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Cảnh báo tương tác dị ứng thuốc!</div>
                    <div className="mt-0.5">{allergyConflicts.join('; ')}</div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bác sĩ phụ trách
                  </label>
                  <input
                    type="text"
                    value={prescribedBy}
                    onChange={(e) => setPrescribedBy(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Chuyên khoa
                  </label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hiệu lực đến ngày
                  </label>
                  <input
                    type="date"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                {editorMode === 'edit' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Trạng thái đơn
                    </label>
                    <select
                      value={rxStatus}
                      onChange={(e) => setRxStatus(e.target.value as PrescriptionStatus)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-teal-600"
                    >
                      <option value="ACTIVE">Đang hiệu lực</option>
                      <option value="COMPLETED">Đã hoàn tất</option>
                      <option value="DISCONTINUED">Ngưng sử dụng</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Chẩn đoán kê đơn
                </label>
                <input
                  type="text"
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  placeholder="VD: Tăng huyết áp độ II, Đợt cấp COPD nhẹ"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                  required
                />
              </div>

              {/* Dynamic Medication Rows */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    Danh mục thuốc ({medications.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setMedications((prev) => [...prev, emptyMedication()])}
                    className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Thêm thuốc
                  </button>
                </div>

                <div className="space-y-3">
                  {medications.map((med, idx) => (
                    <div
                      key={med.med_id}
                      className="border border-slate-200 rounded-md p-3.5 bg-slate-50/50 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono-tabular font-semibold text-slate-600">
                          Thuốc #{idx + 1}
                        </span>
                        {medications.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setMedications((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="inline-flex items-center gap-1 text-xs text-red-600 hover:text-red-800"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Xóa
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] text-slate-600 mb-1">
                            Tên thuốc & hàm lượng
                          </label>
                          <input
                            type="text"
                            value={med.drug_name}
                            onChange={(e) => updateMedRow(idx, 'drug_name', e.target.value)}
                            placeholder="VD: Amlodipine 5mg"
                            className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">
                            Hoạt chất (tùy chọn)
                          </label>
                          <input
                            type="text"
                            value={med.active_ingredient ?? ''}
                            onChange={(e) =>
                              updateMedRow(idx, 'active_ingredient', e.target.value)
                            }
                            placeholder="VD: Amlodipine besilate"
                            className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">
                            Đường dùng
                          </label>
                          <input
                            type="text"
                            value={med.route}
                            onChange={(e) => updateMedRow(idx, 'route', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">
                            Liều / Lần
                          </label>
                          <input
                            type="text"
                            value={med.dosage}
                            onChange={(e) => updateMedRow(idx, 'dosage', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">
                            Tần suất
                          </label>
                          <input
                            type="text"
                            value={med.frequency}
                            onChange={(e) => updateMedRow(idx, 'frequency', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">
                            Số ngày
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={med.duration_days}
                            onChange={(e) =>
                              updateMedRow(idx, 'duration_days', Number(e.target.value) || 1)
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">
                            Số lượng
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={med.quantity}
                            onChange={(e) =>
                              updateMedRow(idx, 'quantity', Number(e.target.value) || 1)
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 mb-1">
                            Đơn vị
                          </label>
                          <input
                            type="text"
                            value={med.unit}
                            onChange={(e) => updateMedRow(idx, 'unit', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">
                          Cách dùng & Thời điểm uống
                        </label>
                        <input
                          type="text"
                          value={med.timing_note}
                          onChange={(e) => updateMedRow(idx, 'timing_note', e.target.value)}
                          placeholder="VD: Sau ăn sáng 07:00"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Dặn dò lâm sàng & Theo dõi tác dụng phụ
                </label>
                <textarea
                  rows={2}
                  value={clinicalNotes}
                  onChange={(e) => setClinicalNotes(e.target.value)}
                  placeholder="VD: Đo huyết áp trước khi uống thuốc, tái khám ngay nếu khó thở tăng..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              {editorMode === 'edit' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Lý do / Tóm tắt thay đổi đơn thuốc (ghi vào nhật ký chỉnh sửa)
                  </label>
                  <input
                    type="text"
                    value={revisionSummary}
                    onChange={(e) => setRevisionSummary(e.target.value)}
                    placeholder="VD: Điều chỉnh liều hoặc bổ sung thuốc theo diễn biến sinh tồn mới nhất"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={closeEditor}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-md transition-colors"
                >
                  {submitting
                    ? 'Đang lưu...'
                    : editorMode === 'create'
                      ? 'Phát hành đơn trực tuyến'
                      : 'Lưu cập nhật đơn thuốc'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Electronic Prescription Preview Modal */}
      {previewRx && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between no-print">
              <span className="text-sm font-semibold text-slate-900">
                Bản xem trước đơn thuốc điện tử
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md"
                >
                  <Printer className="w-3.5 h-3.5" />
                  In đơn thuốc
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRx(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
                  aria-label="Đóng"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-8 overflow-y-auto space-y-6 text-sm text-slate-900">
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <div className="text-xs font-semibold text-teal-800">PHÒNG KHÁM & GIÁM SÁT LÂM SÀNG VITALCARE</div>
                  <h2 className="text-xl font-bold mt-1">ĐƠN THUỐC ĐIỆN TỬ</h2>
                </div>
                <div className="text-right text-xs font-mono-tabular text-slate-600">
                  <div>Mã đơn: {previewRx.rx_id}</div>
                  <div>Ngày kê: {formatDateTime(previewRx.issued_at)}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">Họ tên bệnh nhân:</span>{' '}
                  <strong className="font-semibold">{patient.full_name}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Mã BN / Phòng:</span>{' '}
                  <span className="font-mono-tabular">
                    {patient.patient_id} · {patient.room ?? 'Ngoại trú'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Tuổi / Giới tính:</span>{' '}
                  <span>{patient.age} tuổi</span>
                </div>
                <div>
                  <span className="text-slate-500">Chẩn đoán:</span>{' '}
                  <strong className="font-semibold">{previewRx.diagnosis}</strong>
                </div>
              </div>

              <div className="border-t border-b border-slate-200 py-4 space-y-3">
                {previewRx.medications.map((m, idx) => (
                  <div key={m.med_id} className="flex items-baseline justify-between gap-4">
                    <div>
                      <div className="font-semibold">
                        {idx + 1}. {m.drug_name}
                      </div>
                      <div className="text-xs text-slate-600 pl-4 mt-0.5">
                        {m.route}: {m.dosage}/lần, {m.frequency} · {m.timing_note} ({m.duration_days} ngày)
                      </div>
                    </div>
                    <div className="font-mono-tabular font-semibold whitespace-nowrap">
                      {m.quantity} {m.unit}
                    </div>
                  </div>
                ))}
              </div>

              {previewRx.clinical_notes && (
                <div className="text-xs text-slate-700">
                  <strong>Lời dặn của bác sĩ:</strong> {previewRx.clinical_notes}
                </div>
              )}

              <div className="flex justify-end pt-4">
                <div className="text-center text-xs">
                  <div className="text-slate-500">Bác sĩ điều trị</div>
                  <div className="font-semibold mt-8">{previewRx.prescribed_by}</div>
                  <div className="text-slate-500">{previewRx.department}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
