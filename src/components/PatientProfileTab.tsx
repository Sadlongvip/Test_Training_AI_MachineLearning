import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import type { MetricThreshold, Patient } from '../types/clinical.ts';

interface PatientProfileTabProps {
  patient: Patient;
  onUpdatePatient: (patientId: string, patch: Partial<Patient>) => Promise<void>;
}

export function PatientProfileTab({
  patient,
  onUpdatePatient,
}: PatientProfileTabProps) {
  const [room, setRoom] = useState(patient.room ?? '');
  const [medicalNotes, setMedicalNotes] = useState(patient.medical_notes);
  const [allergiesText, setAllergiesText] = useState((patient.allergies ?? []).join(', '));
  const [caregiverName, setCaregiverName] = useState(patient.caregiver?.name ?? '');
  const [caregiverRel, setCaregiverRel] = useState(patient.caregiver?.relationship ?? '');
  const [caregiverPhone, setCaregiverPhone] = useState(patient.caregiver?.phone ?? '');
  const [thresholds, setThresholds] = useState<Record<string, MetricThreshold>>(
    structuredClone(patient.nguong_ca_nhan)
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRoom(patient.room ?? '');
    setMedicalNotes(patient.medical_notes);
    setAllergiesText((patient.allergies ?? []).join(', '));
    setCaregiverName(patient.caregiver?.name ?? '');
    setCaregiverRel(patient.caregiver?.relationship ?? '');
    setCaregiverPhone(patient.caregiver?.phone ?? '');
    setThresholds(structuredClone(patient.nguong_ca_nhan));
    setSavedNotice(null);
    setError(null);
  }, [patient]);

  const updateThresholdField = (
    metricKey: string,
    field: 'min' | 'max' | 'critical_min' | 'critical_max',
    rawVal: string
  ) => {
    setThresholds((prev) => {
      const current = { ...prev[metricKey] };
      if (rawVal.trim() === '') {
        delete current[field];
      } else {
        const num = Number(rawVal);
        if (Number.isFinite(num)) {
          current[field] = num;
        }
      }
      return { ...prev, [metricKey]: current };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(null);

    // Validate threshold logic (critical_min < min, critical_max > max)
    for (const [, t] of Object.entries(thresholds)) {
      if (t.min !== undefined && t.critical_min !== undefined && t.critical_min >= t.min) {
        setError(`Ngưỡng ${t.label}: critical_min phải nhỏ hơn min.`);
        return;
      }
      if (t.max !== undefined && t.critical_max !== undefined && t.critical_max <= t.max) {
        setError(`Ngưỡng ${t.label}: critical_max phải lớn hơn max.`);
        return;
      }
    }

    setSaving(true);
    try {
      const allergies = allergiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await onUpdatePatient(patient.patient_id, {
        room: room.trim() || null,
        medical_notes: medicalNotes.trim(),
        allergies,
        caregiver: caregiverName.trim()
          ? {
              name: caregiverName.trim(),
              relationship: caregiverRel.trim() || 'Người nhà',
              phone: caregiverPhone.trim(),
            }
          : null,
        nguong_ca_nhan: thresholds,
      });
      setSavedNotice('Đã lưu cấu hình ngưỡng sinh tồn và hồ sơ bệnh nhân.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu thất bại.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {error && (
        <div className="p-3 border border-red-200 bg-red-50 text-xs text-red-700 rounded-md">
          {error}
        </div>
      )}
      {savedNotice && (
        <div className="p-3 border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 rounded-md">
          {savedNotice}
        </div>
      )}

      {/* Clinical Profile & Caregiver */}
      <div className="border border-slate-200 rounded-lg bg-white p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">
          Thông tin lâm sàng & Người chăm sóc
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Phòng / Giường bệnh
            </label>
            <input
              type="text"
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tiền sử dị ứng (cách nhau bởi dấu phẩy)
            </label>
            <input
              type="text"
              value={allergiesText}
              onChange={(e) => setAllergiesText(e.target.value)}
              placeholder="VD: Penicillin, Aspirin"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Tiền sử bệnh lý & Ghi chú lâm sàng (medical_notes)
          </label>
          <textarea
            rows={2}
            value={medicalNotes}
            onChange={(e) => setMedicalNotes(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Người chăm sóc chính
            </label>
            <input
              type="text"
              value={caregiverName}
              onChange={(e) => setCaregiverName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Mối quan hệ
            </label>
            <input
              type="text"
              value={caregiverRel}
              onChange={(e) => setCaregiverRel(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Số điện thoại liên hệ
            </label>
            <input
              type="text"
              value={caregiverPhone}
              onChange={(e) => setCaregiverPhone(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>
        </div>
      </div>

      {/* Personal Vital Thresholds Table */}
      <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Bảng ngưỡng sinh tồn cá nhân (nguong_ca_nhan)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Lớp 1 đánh giá trực tiếp theo các ngưỡng này. Vượt min/max sẽ kích hoạt WARNING; vượt critical sẽ kích hoạt CRITICAL.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-medium">
                <th className="py-2.5 px-4">Chỉ số</th>
                <th className="py-2.5 px-4">Đơn vị</th>
                <th className="py-2.5 px-4">Nguy kịch dưới</th>
                <th className="py-2.5 px-4">Ngưỡng dưới (min)</th>
                <th className="py-2.5 px-4">Ngưỡng trên (max)</th>
                <th className="py-2.5 px-4">Nguy kịch trên</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {Object.entries(thresholds).map(([key, t]) => (
                <tr key={key}>
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-slate-900">{t.label}</div>
                    <div className="font-mono-tabular text-[11px] text-slate-400">{key}</div>
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{t.unit}</td>
                  <td className="py-2.5 px-4">
                    <input
                      type="number"
                      step="0.1"
                      value={t.critical_min ?? ''}
                      onChange={(e) => updateThresholdField(key, 'critical_min', e.target.value)}
                      className="w-24 px-2 py-1 font-mono-tabular border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                    />
                  </td>
                  <td className="py-2.5 px-4">
                    <input
                      type="number"
                      step="0.1"
                      value={t.min ?? ''}
                      onChange={(e) => updateThresholdField(key, 'min', e.target.value)}
                      className="w-24 px-2 py-1 font-mono-tabular border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                    />
                  </td>
                  <td className="py-2.5 px-4">
                    <input
                      type="number"
                      step="0.1"
                      value={t.max ?? ''}
                      onChange={(e) => updateThresholdField(key, 'max', e.target.value)}
                      className="w-24 px-2 py-1 font-mono-tabular border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                    />
                  </td>
                  <td className="py-2.5 px-4">
                    <input
                      type="number"
                      step="0.1"
                      value={t.critical_max ?? ''}
                      onChange={(e) => updateThresholdField(key, 'critical_max', e.target.value)}
                      className="w-24 px-2 py-1 font-mono-tabular border border-slate-200 rounded focus:outline-none focus:border-teal-600"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-md transition-colors"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Đang lưu...' : 'Lưu cấu hình hồ sơ'}
        </button>
      </div>
    </form>
  );
}
