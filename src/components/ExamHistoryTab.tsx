import { useState } from 'react';
import { Calendar, FileText, Plus, Search, Stethoscope, X } from 'lucide-react';
import type { Evaluation, ExaminationRecord, Patient, VisitType } from '../types/clinical.ts';
import { formatDateOnly, formatDateTime, visitTypeLabel } from '../utils/formatters.ts';

interface ExamHistoryTabProps {
  patient: Patient;
  examinations: ExaminationRecord[];
  latestEvaluation: Evaluation | null;
  onCreateExamination: (payload: {
    visit_date: string;
    visit_type: VisitType;
    department: string;
    doctor_name: string;
    chief_complaint: string;
    clinical_findings: string;
    diagnosis: string;
    icd10_code: string;
    vital_snapshot?: Record<string, number>;
    treatment_plan: string;
    follow_up_date?: string | null;
  }) => Promise<void>;
  onJumpToPrescription: (rxId: string) => void;
  onCreatePrescriptionFromExam: (exam: ExaminationRecord) => void;
}

export function ExamHistoryTab({
  patient,
  examinations,
  latestEvaluation,
  onCreateExamination,
  onJumpToPrescription,
  onCreatePrescriptionFromExam,
}: ExamHistoryTabProps) {
  const [search, setSearch] = useState('');
  const [visitFilter, setVisitFilter] = useState<'ALL' | VisitType>('ALL');
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [visitType, setVisitType] = useState<VisitType>('OUTPATIENT');
  const [department, setDepartment] = useState('Khoa Nội tổng hợp');
  const [doctorName, setDoctorName] = useState('BS.CKII Trần Hoàng Hải');
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [clinicalFindings, setClinicalFindings] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [icd10Code, setIcd10Code] = useState('');
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [includeLatestVitals, setIncludeLatestVitals] = useState(true);

  const filtered = examinations.filter((ex) => {
    if (visitFilter !== 'ALL' && ex.visit_type !== visitFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      ex.diagnosis.toLowerCase().includes(q) ||
      ex.icd10_code.toLowerCase().includes(q) ||
      ex.doctor_name.toLowerCase().includes(q) ||
      ex.chief_complaint.toLowerCase().includes(q) ||
      ex.department.toLowerCase().includes(q)
    );
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!doctorName.trim() || !chiefComplaint.trim() || !diagnosis.trim()) {
      setError('Vui lòng điền bác sĩ khám, triệu chứng chính và chẩn đoán.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateExamination({
        visit_date: new Date().toISOString(),
        visit_type: visitType,
        department: department.trim() || 'Khoa Nội tổng hợp',
        doctor_name: doctorName.trim(),
        chief_complaint: chiefComplaint.trim(),
        clinical_findings: clinicalFindings.trim(),
        diagnosis: diagnosis.trim(),
        icd10_code: icd10Code.trim() || 'R69',
        vital_snapshot: includeLatestVitals && latestEvaluation ? latestEvaluation.metrics : undefined,
        treatment_plan: treatmentPlan.trim(),
        follow_up_date: followUpDate || null,
      });
      setShowModal(false);
      setChiefComplaint('');
      setClinicalFindings('');
      setDiagnosis('');
      setIcd10Code('');
      setTreatmentPlan('');
      setFollowUpDate('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu phiếu khám.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm chẩn đoán, ICD-10, bác sĩ..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
            {(
              [
                { id: 'ALL', label: 'Tất cả' },
                { id: 'OUTPATIENT', label: 'Ngoại trú' },
                { id: 'INPATIENT_ROUND', label: 'Đi buồng' },
                { id: 'EMERGENCY', label: 'Cấp cứu' },
                { id: 'TELECONSULT', label: 'Hội chẩn' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setVisitFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  visitFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowModal(true)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Ghi nhận lượt khám mới
        </button>
      </div>

      {/* Examination Timeline List */}
      {filtered.length === 0 ? (
        <div className="border border-slate-200 rounded-lg bg-white p-10 text-center">
          <Stethoscope className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900">
            Không có hồ sơ khám bệnh phù hợp
          </h3>
          <p className="text-sm text-slate-500 mt-1">
            Chưa có lượt khám nào được ghi nhận theo bộ lọc hiện tại cho {patient.full_name}.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((ex) => (
            <article
              key={ex.exam_id}
              className="border border-slate-200 rounded-lg bg-white p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono-tabular font-medium text-slate-700">
                      {ex.exam_id}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{formatDateTime(ex.visit_date)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-teal-800">
                      {visitTypeLabel(ex.visit_type)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{ex.department}</span>
                  </div>
                  <h4 className="text-base font-semibold text-slate-900 mt-1.5">
                    {ex.diagnosis}
                    <span className="ml-2 text-xs font-mono-tabular font-medium text-slate-500">
                      ICD-10: {ex.icd10_code}
                    </span>
                  </h4>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {ex.linked_rx_id ? (
                    <button
                      type="button"
                      onClick={() => onJumpToPrescription(ex.linked_rx_id!)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 border border-teal-200 bg-teal-50/50 hover:bg-teal-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Xem đơn {ex.linked_rx_id}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onCreatePrescriptionFromExam(ex)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Kê đơn từ lượt khám
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-sm">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-500">Lý do khám & Triệu chứng</div>
                  <p className="text-slate-800 leading-relaxed">{ex.chief_complaint}</p>
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-500">Khám lâm sàng & Cận lâm sàng</div>
                  <p className="text-slate-700 leading-relaxed">
                    {ex.clinical_findings || 'Chưa ghi nhận chi tiết cận lâm sàng.'}
                  </p>
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-500">Hướng xử trí & Điều trị</div>
                  <p className="text-slate-800 leading-relaxed">
                    {ex.treatment_plan || 'Theo dõi theo phác đồ khoa.'}
                  </p>
                </div>
              </div>

              {/* Vital Snapshot & Footer metadata */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    Bác sĩ khám: <strong className="font-medium text-slate-800">{ex.doctor_name}</strong>
                  </span>
                  {ex.follow_up_date && (
                    <span className="inline-flex items-center gap-1 text-slate-600">
                      <Calendar className="w-3.5 h-3.5 text-teal-700" />
                      Tái khám dự kiến: <span className="font-mono-tabular font-medium">{formatDateOnly(ex.follow_up_date)}</span>
                    </span>
                  )}
                </div>

                {ex.vital_snapshot && Object.keys(ex.vital_snapshot).length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tabular text-slate-600">
                    <span>Sinh tồn lúc khám:</span>
                    {ex.vital_snapshot.heart_rate_bpm !== undefined && (
                      <span>Mạch {ex.vital_snapshot.heart_rate_bpm}</span>
                    )}
                    {ex.vital_snapshot.spo2_percent !== undefined && (
                      <span>SpO2 {ex.vital_snapshot.spo2_percent}%</span>
                    )}
                    {ex.vital_snapshot.systolic_bp_mmhg !== undefined && (
                      <span>
                        HA {ex.vital_snapshot.systolic_bp_mmhg}/{ex.vital_snapshot.diastolic_bp_mmhg ?? '—'}
                      </span>
                    )}
                    {ex.vital_snapshot.temperature_c !== undefined && (
                      <span>Nhiệt {ex.vital_snapshot.temperature_c}°C</span>
                    )}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* New Examination Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Ghi nhận lượt khám bệnh mới
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Bệnh nhân: {patient.full_name} ({patient.patient_id})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
                aria-label="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
              {error && (
                <div className="p-3 border border-red-200 bg-red-50 text-xs text-red-700 rounded-md">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hình thức khám
                  </label>
                  <select
                    value={visitType}
                    onChange={(e) => setVisitType(e.target.value as VisitType)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="OUTPATIENT">Khám ngoại trú</option>
                    <option value="INPATIENT_ROUND">Đi buồng nội trú</option>
                    <option value="EMERGENCY">Cấp cứu</option>
                    <option value="TELECONSULT">Hội chẩn trực tuyến</option>
                  </select>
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
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bác sĩ khám
                  </label>
                  <input
                    type="text"
                    value={doctorName}
                    onChange={(e) => setDoctorName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Lý do khám / Triệu chứng chính
                </label>
                <textarea
                  rows={2}
                  value={chiefComplaint}
                  onChange={(e) => setChiefComplaint(e.target.value)}
                  placeholder="VD: Khó thở tăng về đêm, ho khan, mệt mỏi..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kết quả khám lâm sàng & Cận lâm sàng
                </label>
                <textarea
                  rows={2}
                  value={clinicalFindings}
                  onChange={(e) => setClinicalFindings(e.target.value)}
                  placeholder="VD: Phổi ran rít nhẹ hai đáy, tim đều, ECG nhịp xoang..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Chẩn đoán xác định
                  </label>
                  <input
                    type="text"
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    placeholder="VD: Đợt cấp COPD mức độ nhẹ"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mã ICD-10
                  </label>
                  <input
                    type="text"
                    value={icd10Code}
                    onChange={(e) => setIcd10Code(e.target.value)}
                    placeholder="VD: J44.1"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hướng xử trí & Kế hoạch điều trị
                </label>
                <textarea
                  rows={2}
                  value={treatmentPlan}
                  onChange={(e) => setTreatmentPlan(e.target.value)}
                  placeholder="VD: Điều chỉnh liều thuốc giãn phế quản, theo dõi SpO2..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Ngày hẹn tái khám
                  </label>
                  <input
                    type="date"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                {latestEvaluation && (
                  <label className="flex items-center gap-2 text-xs text-slate-700 pt-5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeLatestVitals}
                      onChange={(e) => setIncludeLatestVitals(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    Đính kèm chỉ số sinh tồn mới nhất ({latestEvaluation.reading_id})
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-md transition-colors"
                >
                  {submitting ? 'Đang lưu...' : 'Lưu phiếu khám'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
