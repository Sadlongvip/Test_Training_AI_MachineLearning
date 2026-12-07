import { useState } from 'react';
import { X } from 'lucide-react';
import type { MetricThreshold, Patient } from '../types/clinical.ts';

interface NewPatientModalProps {
  onClose: () => void;
  onCreate: (input: Omit<Patient, 'patient_id'> & { patient_id?: string }) => Promise<void>;
}

const DEFAULT_THRESHOLDS: Record<string, MetricThreshold> = {
  heart_rate_bpm: {
    label: 'Nhịp tim',
    unit: 'bpm',
    min: 55,
    max: 100,
    critical_min: 40,
    critical_max: 120,
  },
  spo2_percent: {
    label: 'SpO2',
    unit: '%',
    min: 92,
    critical_min: 88,
  },
  systolic_bp_mmhg: {
    label: 'Huyết áp tâm thu',
    unit: 'mmHg',
    min: 95,
    max: 140,
    critical_min: 80,
    critical_max: 170,
  },
  diastolic_bp_mmhg: {
    label: 'Huyết áp tâm trương',
    unit: 'mmHg',
    min: 60,
    max: 90,
    critical_min: 50,
    critical_max: 110,
  },
  temperature_c: {
    label: 'Nhiệt độ',
    unit: '°C',
    min: 36.0,
    max: 37.5,
    critical_min: 35.0,
    critical_max: 38.5,
  },
};

export function NewPatientModal({ onClose, onCreate }: NewPatientModalProps) {
  const [patientId, setPatientId] = useState('');
  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('65');
  const [sex, setSex] = useState<'male' | 'female' | 'other'>('male');
  const [room, setRoom] = useState('');
  const [bloodType, setBloodType] = useState('O+');
  const [allergies, setAllergies] = useState('');
  const [medicalNotes, setMedicalNotes] = useState('');
  const [caregiverName, setCaregiverName] = useState('');
  const [caregiverRel, setCaregiverRel] = useState('Người nhà');
  const [caregiverPhone, setCaregiverPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim()) {
      setError('Vui lòng nhập họ và tên bệnh nhân.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreate({
        patient_id: patientId.trim() || undefined,
        full_name: fullName.trim(),
        age: Number(age) || 0,
        sex,
        room: room.trim() || null,
        blood_type: bloodType.trim() || undefined,
        allergies: allergies
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        medical_notes: medicalNotes.trim(),
        caregiver: caregiverName.trim()
          ? {
              name: caregiverName.trim(),
              relationship: caregiverRel.trim() || 'Người nhà',
              phone: caregiverPhone.trim(),
            }
          : null,
        nguong_ca_nhan: structuredClone(DEFAULT_THRESHOLDS),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo hồ sơ bệnh nhân.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Tiếp nhận bệnh nhân mới
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Khởi tạo hồ sơ kèm bảng ngưỡng sinh tồn cá nhân mặc định
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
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
                Mã BN (tự sinh nếu trống)
              </label>
              <input
                type="text"
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                placeholder="VD: P005"
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Họ và tên bệnh nhân
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="VD: Đỗ Minh Tâm"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tuổi</label>
              <input
                type="number"
                min={0}
                max={120}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Giới tính</label>
              <select
                value={sex}
                onChange={(e) => setSex(e.target.value as 'male' | 'female' | 'other')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="male">Nam</option>
                <option value="female">Nữ</option>
                <option value="other">Khác</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nhóm máu</label>
              <input
                type="text"
                value={bloodType}
                onChange={(e) => setBloodType(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phòng / Giường</label>
              <input
                type="text"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder="Nội - G05"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tiền sử dị ứng (cách nhau bởi dấu phẩy)
            </label>
            <input
              type="text"
              value={allergies}
              onChange={(e) => setAllergies(e.target.value)}
              placeholder="VD: Penicillin, Hải sản"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tiền sử bệnh lý & Ghi chú lâm sàng
            </label>
            <textarea
              rows={2}
              value={medicalNotes}
              onChange={(e) => setMedicalNotes(e.target.value)}
              placeholder="VD: Tăng huyết áp, theo dõi nhịp tim..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Người chăm sóc
              </label>
              <input
                type="text"
                value={caregiverName}
                onChange={(e) => setCaregiverName(e.target.value)}
                placeholder="Họ tên người nhà"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quan hệ</label>
              <input
                type="text"
                value={caregiverRel}
                onChange={(e) => setCaregiverRel(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Điện thoại</label>
              <input
                type="text"
                value={caregiverPhone}
                onChange={(e) => setCaregiverPhone(e.target.value)}
                placeholder="090..."
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-md"
            >
              {submitting ? 'Đang tạo...' : 'Tạo hồ sơ bệnh nhân'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
