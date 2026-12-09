import { MONITORING_CONFIG } from './monitoringConfig.ts';
import type {
  InputReading,
  Patient,
} from '../src/types/clinical.ts';

export const SEED_PATIENTS: Patient[] = [
  {
    patient_id: 'P001',
    full_name: 'Nguyễn Văn A',
    age: 78,
    sex: 'male',
    room: 'Phòng 01',
    medical_notes: 'Tiền sử tăng huyết áp độ II, COPD nhẹ giai đoạn B, theo dõi SpO2 ban đêm.',
    blood_type: 'O+',
    allergies: ['Penicillin'],
    insurance_code: 'DN-4-79-0192834',
    caregiver: {
      name: 'Nguyễn Thị H',
      relationship: 'Con gái',
      phone: '0900000001',
    },
    nguong_ca_nhan: MONITORING_CONFIG.seed_patient_thresholds.P001,
  },
  {
    patient_id: 'P002',
    full_name: 'Trần Thị Bình',
    age: 64,
    sex: 'female',
    room: 'Phòng 04',
    medical_notes: 'Suy tim phân suất tống máu giảm nhẹ (HFmrEF), đái tháo đường type 2.',
    blood_type: 'A+',
    allergies: ['Sulfonamide'],
    insurance_code: 'DN-4-79-0481920',
    caregiver: {
      name: 'Trần Minh Tuấn',
      relationship: 'Con trai',
      phone: '0912345678',
    },
    nguong_ca_nhan: MONITORING_CONFIG.seed_patient_thresholds.P002,
  },
  {
    patient_id: 'P003',
    full_name: 'Lê Minh Khang',
    age: 52,
    sex: 'male',
    room: 'Phòng 07',
    medical_notes: 'Viêm phổi cộng đồng đang điều trị kháng sinh ngày thứ 3, cần theo dõi thân nhiệt.',
    blood_type: 'B+',
    allergies: [],
    insurance_code: 'HT-3-79-0837120',
    caregiver: {
      name: 'Phạm Ngọc Lan',
      relationship: 'Vợ',
      phone: '0987654321',
    },
    nguong_ca_nhan: MONITORING_CONFIG.seed_patient_thresholds.P003,
  },
  {
    patient_id: 'P004',
    full_name: 'Phạm Thị Lan',
    age: 71,
    sex: 'female',
    room: 'Phòng 12',
    medical_notes: 'Rối loạn lipid máu, thoái hóa khớp gối, huyết áp ổn định với điều trị duy trì.',
    blood_type: 'AB+',
    allergies: ['Aspirin'],
    insurance_code: 'DN-4-79-0294711',
    caregiver: {
      name: 'Đỗ Hoàng Nam',
      relationship: 'Con rể',
      phone: '0933445566',
    },
    nguong_ca_nhan: MONITORING_CONFIG.seed_patient_thresholds.P004,
  },
];

export const SEED_INITIAL_READINGS: InputReading[] = [
  // P001 baseline -> warning -> escalating readings
  {
    reading_id: 'R001',
    patient_id: 'P001',
    device_id: 'ESP32_01',
    timestamp: '2026-12-06T07:00:00+07:00',
    metrics: {
      heart_rate_bpm: 78,
      spo2_percent: 94,
      systolic_bp_mmhg: 132,
      diastolic_bp_mmhg: 82,
      temperature_c: 36.7,
    },
  },
  {
    reading_id: 'R002',
    patient_id: 'P001',
    device_id: 'ESP32_01',
    timestamp: '2026-12-06T09:15:00+07:00',
    metrics: {
      heart_rate_bpm: 92,
      spo2_percent: 91,
      systolic_bp_mmhg: 142,
      diastolic_bp_mmhg: 86,
      temperature_c: 36.9,
    },
  },
  {
    reading_id: 'R003',
    patient_id: 'P001',
    device_id: 'ESP32_01',
    timestamp: '2026-12-06T11:30:00+07:00',
    metrics: {
      heart_rate_bpm: 112,
      spo2_percent: 89,
      systolic_bp_mmhg: 150,
      diastolic_bp_mmhg: 92,
      temperature_c: 37.1,
    },
  },
  // P002 stable -> mild BP elevation
  {
    reading_id: 'R004',
    patient_id: 'P002',
    device_id: 'ESP32_02',
    timestamp: '2026-12-06T08:00:00+07:00',
    metrics: {
      heart_rate_bpm: 72,
      spo2_percent: 97,
      systolic_bp_mmhg: 124,
      diastolic_bp_mmhg: 76,
      temperature_c: 36.5,
    },
  },
  {
    reading_id: 'R005',
    patient_id: 'P002',
    device_id: 'ESP32_02',
    timestamp: '2026-12-06T11:00:00+07:00',
    metrics: {
      heart_rate_bpm: 76,
      spo2_percent: 96,
      systolic_bp_mmhg: 130,
      diastolic_bp_mmhg: 80,
      temperature_c: 36.6,
    },
  },
  // P003 fever + tachycardia
  {
    reading_id: 'R006',
    patient_id: 'P003',
    device_id: 'ESP32_03',
    timestamp: '2026-12-06T08:30:00+07:00',
    metrics: {
      heart_rate_bpm: 96,
      spo2_percent: 95,
      systolic_bp_mmhg: 126,
      diastolic_bp_mmhg: 78,
      temperature_c: 37.8,
    },
  },
  {
    reading_id: 'R007',
    patient_id: 'P003',
    device_id: 'ESP32_03',
    timestamp: '2026-12-06T11:15:00+07:00',
    metrics: {
      heart_rate_bpm: 114,
      spo2_percent: 92,
      systolic_bp_mmhg: 122,
      diastolic_bp_mmhg: 76,
      temperature_c: 38.7,
    },
  },
  // P004 normal baseline
  {
    reading_id: 'R008',
    patient_id: 'P004',
    device_id: 'ESP32_04',
    timestamp: '2026-12-06T09:00:00+07:00',
    metrics: {
      heart_rate_bpm: 68,
      spo2_percent: 98,
      systolic_bp_mmhg: 118,
      diastolic_bp_mmhg: 74,
      temperature_c: 36.4,
    },
  },
];

export const REPLAY_JSON_BATCH: InputReading[] = [
  {
    reading_id: 'R_REPLAY_01',
    patient_id: 'P001',
    device_id: 'ESP32_01',
    timestamp: '2026-12-06T12:10:00+07:00',
    metrics: {
      heart_rate_bpm: 124,
      spo2_percent: 87,
      systolic_bp_mmhg: 162,
      diastolic_bp_mmhg: 96,
      temperature_c: 37.4,
    },
  },
  {
    reading_id: 'R_REPLAY_02',
    patient_id: 'P002',
    device_id: 'ESP32_02',
    timestamp: '2026-12-06T12:15:00+07:00',
    metrics: {
      heart_rate_bpm: 98,
      spo2_percent: 92,
      systolic_bp_mmhg: 148,
      diastolic_bp_mmhg: 91,
      temperature_c: 36.8,
    },
  },
];

export const REPLAY_CSV_BATCH: InputReading[] = [
  {
    reading_id: 'CSV_SEQ_01',
    patient_id: 'P003',
    device_id: 'ESP32_03',
    timestamp: '2026-12-06T12:20:00+07:00',
    metrics: {
      heart_rate_bpm: 102,
      spo2_percent: 94,
      systolic_bp_mmhg: 124,
      diastolic_bp_mmhg: 78,
      temperature_c: 37.9,
    },
  },
  {
    reading_id: 'CSV_SEQ_02',
    patient_id: 'P004',
    device_id: 'ESP32_04',
    timestamp: '2026-12-06T12:25:00+07:00',
    metrics: {
      heart_rate_bpm: 71,
      spo2_percent: 98,
      systolic_bp_mmhg: 122,
      diastolic_bp_mmhg: 76,
      temperature_c: 36.5,
    },
  },
];
