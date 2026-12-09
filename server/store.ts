import fs from 'node:fs';
import path from 'node:path';
import { ALERT_NEXT_STATUS } from '../src/types/clinical.ts';
import type {
  AlertStatus,
  AlertTicket,
  ClinicalState,
  Evaluation,
  ExaminationRecord,
  InputReading,
  LocalAnomaly,
  NewPatientInput,
  Patient,
  PrescriptionMedication,
  PrescriptionRecord,
  PrescriptionStatus,
} from '../src/types/clinical.ts';
import {
  DEFAULT_MODEL,
  buildLocalHealthCheck,
  computeLocalAnomaly,
  createAlertTicketIfNeeded,
  evaluateReadingLocally,
  evaluateSimulatedReadingWithGemini,
  isGeminiAvailable,
} from './pipeline.ts';
import { MONITORING_CONFIG } from './monitoringConfig.ts';
import {
  REPLAY_CSV_BATCH,
  REPLAY_JSON_BATCH,
  SEED_EXAMINATIONS,
  SEED_INITIAL_READINGS,
  SEED_PATIENTS,
  SEED_PRESCRIPTIONS,
} from './seedData.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.resolve(DATA_DIR, 'clinical-state.json');

export class AlertWorkflowError extends Error {
  readonly statusCode: 400 | 404 | 409;

  constructor(statusCode: 400 | 404 | 409, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

function requireAlertActor(actor: unknown): string {
  if (typeof actor !== 'string' || !actor.trim()) {
    throw new AlertWorkflowError(400, 'Nhập tên người thao tác.');
  }
  return actor.trim();
}

function migrateLegacyAlert(alert: AlertTicket): AlertTicket {
  const status = (alert as { status: AlertStatus | 'NOTIFIED' | 'ACK' }).status;
  if (alert.closed_at !== undefined) return alert;

  // The old resolve workflow could fabricate an ACK under this placeholder.
  const hasNamedAck = Boolean(alert.ack_at && alert.ack_by && alert.ack_by !== 'Điều dưỡng trực');
  return {
    ...alert,
    status: status === 'NOTIFIED' || status === 'ACK' ? 'NEW' : status,
    ack_by: hasNamedAck ? alert.ack_by : null,
    ack_at: hasNamedAck ? alert.ack_at : null,
    outcome: null,
    closed_at: null,
    closed_by: null,
  };
}

function createDefaultConfig(): ClinicalState['config'] {
  return {
    model: DEFAULT_MODEL,
    gemini_available: isGeminiAvailable(),
    // Cloud analysis requires a fresh opt-in after each server start.
    use_gemini: false,
    cooldown_minutes: MONITORING_CONFIG.alerts.cooldown_minutes,
  };
}

function migrateLegacyAnomalyData(state: ClinicalState) {
  for (const [patientId, evaluations] of Object.entries(state.evaluations)) {
    state.evaluations[patientId] = evaluations.map((item) => {
      const { local_risk: legacy, ...evaluation } = item as Evaluation & {
        local_risk?: Pick<LocalAnomaly, 'z_anomalies'> & {
          risk_score: number;
          risk_level: LocalAnomaly['attention_level'] | 'CRITICAL';
        };
      };
      if (!legacy) return item;

      const localAnomaly = computeLocalAnomaly(evaluation.metrics, evaluation.rule_result, []);
      localAnomaly.anomaly_score = legacy.risk_score;
      localAnomaly.attention_level = legacy.risk_level === 'CRITICAL' ? 'VERY_HIGH' : legacy.risk_level;
      localAnomaly.z_anomalies = legacy.z_anomalies;
      return {
        ...evaluation,
        local_anomaly: localAnomaly,
        health_check: buildLocalHealthCheck(evaluation.rule_result, localAnomaly),
        ai_error: evaluation.ai_error ? 'Lượt đo đã lưu sử dụng kết quả tại chỗ.' : null,
        guardrails_applied: evaluation.guardrails_applied.length > 0
          ? ['Lượt đo đã lưu có can thiệp hậu kiểm.'] : [],
      };
    });
  }

  state.alerts = state.alerts.map((item) => {
    const { risk_score: legacyScore, ...alert } = item as AlertTicket & { risk_score?: number };
    if (legacyScore === undefined) return item;

    const evaluation = state.evaluations[alert.patient_id]?.find(
      (reading) => reading.reading_id === alert.reading_id && reading.timestamp === alert.created_at
    );
    return {
      ...alert,
      anomaly_score: legacyScore,
      gemini_note: undefined,
      caregiver_message: evaluation?.health_check.caregiver_message ??
        'Xem chi tiết các số đo trong cảnh báo đã lưu.',
    };
  });
}

class ClinicalStore {
  private state: ClinicalState | null = null;
  private seqCounter = 100;

  async init(): Promise<ClinicalState> {
    if (this.state) return this.state;

    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    if (fs.existsSync(STATE_FILE)) {
      try {
        const raw = fs.readFileSync(STATE_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as ClinicalState;
        if (parsed && Array.isArray(parsed.patients) && parsed.patients.length > 0) {
          migrateLegacyAnomalyData(parsed);
          parsed.alerts = parsed.alerts.map(migrateLegacyAlert);
          parsed.config = createDefaultConfig();
          this.state = parsed;
          return this.state;
        }
      } catch {
        // Re-seed if file is corrupted
      }
    }

    // Build initial state from deterministic Layer 1+2 seed readings (fast startup without blocking on external API)
    const initialState: ClinicalState = {
      patients: structuredClone(SEED_PATIENTS),
      evaluations: {},
      alerts: [],
      examinations: structuredClone(SEED_EXAMINATIONS),
      prescriptions: structuredClone(SEED_PRESCRIPTIONS),
      config: createDefaultConfig(),
    };

    for (const p of initialState.patients) {
      initialState.evaluations[p.patient_id] = [];
    }

    for (const reading of SEED_INITIAL_READINGS) {
      const patient = initialState.patients.find((p) => p.patient_id === reading.patient_id);
      if (!patient) continue;
      const history = initialState.evaluations[patient.patient_id] ?? [];
      const evaluation = evaluateReadingLocally({
        patient,
        rawReading: reading,
        history,
        seqFallback: ++this.seqCounter,
      });
      history.push(evaluation);
      initialState.evaluations[patient.patient_id] = history;

      const { alertTicket } = createAlertTicketIfNeeded({
        evaluation,
        patient,
        existingAlerts: initialState.alerts,
        cooldownMinutes: initialState.config.cooldown_minutes,
      });
      if (alertTicket) {
        initialState.alerts.unshift(alertTicket);
      }
    }

    this.state = initialState;
    this.persist();
    return this.state;
  }

  private persist() {
    if (!this.state) return;
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2), 'utf-8');
  }

  async getState(): Promise<ClinicalState> {
    const s = await this.init();
    s.config.gemini_available = isGeminiAvailable();
    return s;
  }

  async updateConfig(patch: { use_gemini?: boolean }): Promise<ClinicalState['config']> {
    const s = await this.init();
    if (typeof patch.use_gemini === 'boolean') {
      s.config.use_gemini = patch.use_gemini;
    }
    s.config.gemini_available = isGeminiAvailable();
    this.persist();
    return s.config;
  }

  async createPatient(input: NewPatientInput): Promise<Patient> {
    const s = await this.init();
    let id = (input.patient_id ?? '').trim().toUpperCase();
    if (!id) {
      id = `P${String(s.patients.length + 1).padStart(3, '0')}`;
    }
    if (s.patients.some((p) => p.patient_id === id)) {
      throw new Error(`Mã bệnh nhân "${id}" đã tồn tại.`);
    }
    const newPatient: Patient = {
      patient_id: id,
      full_name: String(input.full_name).trim(),
      age: Number(input.age) || 0,
      sex: input.sex ?? 'other',
      room: input.room ? String(input.room).trim() : null,
      medical_notes: String(input.medical_notes ?? '').trim(),
      blood_type: input.blood_type ? String(input.blood_type).trim() : undefined,
      allergies: Array.isArray(input.allergies) ? input.allergies : [],
      insurance_code: input.insurance_code ? String(input.insurance_code).trim() : undefined,
      caregiver: input.caregiver ?? null,
      nguong_ca_nhan: structuredClone(input.nguong_ca_nhan ?? MONITORING_CONFIG.default_patient_thresholds),
    };
    s.patients.push(newPatient);
    s.evaluations[id] = [];
    s.examinations[id] = [];
    s.prescriptions[id] = [];
    this.persist();
    return newPatient;
  }

  async updatePatient(patientId: string, patch: Partial<Patient>): Promise<Patient> {
    const s = await this.init();
    const patient = s.patients.find((p) => p.patient_id === patientId);
    if (!patient) throw new Error(`Không tìm thấy bệnh nhân ${patientId}.`);
    if (typeof patch.full_name === 'string' && patch.full_name.trim()) {
      patient.full_name = patch.full_name.trim();
    }
    if (typeof patch.age === 'number') patient.age = patch.age;
    if (patch.sex !== undefined) patient.sex = patch.sex;
    if (patch.room !== undefined) patient.room = patch.room;
    if (typeof patch.medical_notes === 'string') patient.medical_notes = patch.medical_notes;
    if (patch.caregiver !== undefined) patient.caregiver = patch.caregiver;
    if (patch.blood_type !== undefined) patient.blood_type = patch.blood_type;
    if (Array.isArray(patch.allergies)) patient.allergies = patch.allergies;
    if (patch.insurance_code !== undefined) patient.insurance_code = patch.insurance_code;
    if (patch.nguong_ca_nhan && typeof patch.nguong_ca_nhan === 'object') {
      patient.nguong_ca_nhan = patch.nguong_ca_nhan;
    }
    this.persist();
    return patient;
  }

  ingestReading(rawReading: InputReading) {
    return this.processReading(rawReading, false);
  }

  // Only call with synthetic measurements generated independently of patient data.
  ingestSimulatedReading(rawReading: InputReading) {
    return this.processReading(rawReading, true);
  }

  private async processReading(rawReading: InputReading, isSynthetic: boolean): Promise<{
    evaluation: Evaluation;
    alertTicket: AlertTicket | null;
    suppressedByCooldown: boolean;
  }> {
    const s = await this.init();
    const patient = s.patients.find((p) => p.patient_id === rawReading.patient_id);
    if (!patient) {
      throw new Error(`Không tìm thấy bệnh nhân mã "${rawReading.patient_id}".`);
    }
    if (!rawReading.metrics || Object.keys(rawReading.metrics).length === 0) {
      throw new Error('Cần cung cấp ít nhất 1 chỉ số sinh tồn trong metrics.');
    }

    const history = s.evaluations[patient.patient_id] ?? [];
    const localEvaluation = evaluateReadingLocally({
      patient,
      rawReading,
      history,
      seqFallback: ++this.seqCounter,
    });
    const isCritical = localEvaluation.rule_result.overall_severity === 'CRITICAL';
    const useGemini = isSynthetic && s.config.use_gemini;
    const evaluation = useGemini && !isCritical
      ? await evaluateSimulatedReadingWithGemini(localEvaluation)
      : localEvaluation;

    history.push(evaluation);
    s.evaluations[patient.patient_id] = history;

    const { alertTicket, suppressedByCooldown } = createAlertTicketIfNeeded({
      evaluation,
      patient,
      existingAlerts: s.alerts,
      cooldownMinutes: s.config.cooldown_minutes,
    });

    if (alertTicket) {
      s.alerts.unshift(alertTicket);
    }
    this.persist();

    if (isCritical && alertTicket && useGemini) {
      void evaluateSimulatedReadingWithGemini(localEvaluation)
        .then((result) => {
          if (!result.gemini_note) return;
          alertTicket.gemini_note = result.gemini_note;
          this.persist();
        })
        .catch((err) => console.error(`Không thể bổ sung ghi chú Gemini cho ${alertTicket.alert_id}.`, err));
    }

    return { evaluation, alertTicket, suppressedByCooldown };
  }

  async replay(source: 'json' | 'csv' = 'json'): Promise<{ replayed: number }> {
    const batch = source === 'csv' ? REPLAY_CSV_BATCH : REPLAY_JSON_BATCH;
    let count = 0;
    for (const item of batch) {
      await this.ingestSimulatedReading({
        ...item,
        timestamp: new Date().toISOString(),
        reading_id: `${item.reading_id}_${Date.now().toString().slice(-4)}`,
      });
      count += 1;
    }
    return { replayed: count };
  }

  async ackAlert(alertId: string, actor: unknown): Promise<AlertTicket> {
    const s = await this.init();
    const alert = s.alerts.find((a) => a.alert_id === alertId);
    if (!alert) throw new AlertWorkflowError(404, `Không tìm thấy cảnh báo ${alertId}.`);
    const actorName = requireAlertActor(actor);
    if (alert.status === 'CLOSED') throw new AlertWorkflowError(409, 'Cảnh báo đã đóng.');
    if (alert.ack_at) {
      if (alert.ack_by === actorName) return alert;
      throw new AlertWorkflowError(409, 'Cảnh báo đã được tiếp nhận.');
    }
    alert.ack_by = actorName;
    alert.ack_at = new Date().toISOString();
    this.persist();
    return alert;
  }

  async setAlertStatus(
    alertId: string,
    input: { status?: unknown; note?: unknown; outcome?: unknown; actor?: unknown }
  ): Promise<AlertTicket> {
    const s = await this.init();
    const alert = s.alerts.find((a) => a.alert_id === alertId);
    if (!alert) throw new AlertWorkflowError(404, `Không tìm thấy cảnh báo ${alertId}.`);
    const { status, note, outcome, actor } = input;
    if (status !== 'UNDER_REVIEW' && status !== 'IN_PROGRESS' && status !== 'RESOLVED' && status !== 'CLOSED') {
      throw new AlertWorkflowError(400, 'Trạng thái cảnh báo không hợp lệ.');
    }
    if (status !== alert.status && status !== ALERT_NEXT_STATUS[alert.status]) {
      throw new AlertWorkflowError(409, 'Cần thực hiện bước tiếp theo trong vòng đời cảnh báo.');
    }

    if (status === 'CLOSED') {
      if (outcome !== 'CONFIRMED' && outcome !== 'FALSE_ALARM') {
        throw new AlertWorkflowError(400, 'Chọn Xác nhận hoặc Báo nhầm để đóng cảnh báo.');
      }
      const actorName = requireAlertActor(actor);
      if (alert.status === 'CLOSED') {
        if (alert.outcome === outcome && alert.closed_by === actorName) return alert;
        throw new AlertWorkflowError(409, 'Cảnh báo đã đóng.');
      }
      alert.outcome = outcome;
      alert.closed_by = actorName;
      alert.closed_at = new Date().toISOString();
    } else if (status === alert.status) {
      return alert;
    } else if (status === 'RESOLVED') {
      if (note !== undefined && typeof note !== 'string') {
        throw new AlertWorkflowError(400, 'Ghi chú xử lý phải là văn bản.');
      }
      alert.resolved_at = new Date().toISOString();
      alert.resolution_note = note?.trim() || undefined;
    }
    alert.status = status;
    this.persist();
    return alert;
  }

  // Medical Examination History CRUD
  async getExaminations(patientId: string): Promise<ExaminationRecord[]> {
    const s = await this.init();
    return s.examinations[patientId] ?? [];
  }

  async createExamination(
    patientId: string,
    input: Omit<ExaminationRecord, 'exam_id' | 'patient_id' | 'created_at'>
  ): Promise<ExaminationRecord> {
    const s = await this.init();
    const patient = s.patients.find((p) => p.patient_id === patientId);
    if (!patient) throw new Error(`Không tìm thấy bệnh nhân ${patientId}.`);

    const now = new Date();
    const dateStamp = now.toISOString().slice(0, 10).replace(/-/g, '');
    const list = s.examinations[patientId] ?? [];
    const exam: ExaminationRecord = {
      ...input,
      exam_id: `EX-${dateStamp}-${String(list.length + 1).padStart(2, '0')}`,
      patient_id: patientId,
      visit_date: input.visit_date || now.toISOString(),
      created_at: now.toISOString(),
    };
    list.unshift(exam);
    s.examinations[patientId] = list;
    this.persist();
    return exam;
  }

  // Online Prescription CRUD & Real-time Revision
  async getPrescriptions(patientId: string): Promise<PrescriptionRecord[]> {
    const s = await this.init();
    return s.prescriptions[patientId] ?? [];
  }

  async createPrescription(
    patientId: string,
    input: {
      exam_id?: string | null;
      prescribed_by: string;
      department: string;
      diagnosis: string;
      valid_until?: string | null;
      clinical_notes: string;
      medications: Omit<PrescriptionMedication, 'med_id'>[];
    }
  ): Promise<PrescriptionRecord> {
    const s = await this.init();
    const patient = s.patients.find((p) => p.patient_id === patientId);
    if (!patient) throw new Error(`Không tìm thấy bệnh nhân ${patientId}.`);

    const now = new Date();
    const dateStamp = now.toISOString().slice(0, 10).replace(/-/g, '');
    const list = s.prescriptions[patientId] ?? [];
    const rxId = `RX-${dateStamp}-${String(list.length + 1).padStart(2, '0')}-${Date.now().toString().slice(-3)}`;

    const rx: PrescriptionRecord = {
      rx_id: rxId,
      patient_id: patientId,
      exam_id: input.exam_id ?? null,
      prescribed_by: input.prescribed_by.trim(),
      department: input.department.trim(),
      diagnosis: input.diagnosis.trim(),
      status: 'ACTIVE',
      issued_at: now.toISOString(),
      updated_at: now.toISOString(),
      valid_until: input.valid_until ?? null,
      clinical_notes: input.clinical_notes.trim(),
      dispensed: false,
      dispensed_at: null,
      dispensed_by: null,
      medications: input.medications.map((m, idx) => ({
        ...m,
        med_id: `M-${Date.now().toString().slice(-4)}-${idx + 1}`,
      })),
      revision_history: [
        {
          revised_at: now.toISOString(),
          revised_by: input.prescribed_by.trim(),
          summary: 'Khởi tạo đơn thuốc trực tuyến mới.',
        },
      ],
    };

    list.unshift(rx);
    s.prescriptions[patientId] = list;

    // Link back to exam if exam_id provided
    if (input.exam_id) {
      const exams = s.examinations[patientId] ?? [];
      const exam = exams.find((e) => e.exam_id === input.exam_id);
      if (exam) exam.linked_rx_id = rxId;
    }

    this.persist();
    return rx;
  }

  async updatePrescription(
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
  ): Promise<PrescriptionRecord> {
    const s = await this.init();
    let found: PrescriptionRecord | undefined;
    for (const list of Object.values(s.prescriptions)) {
      found = list.find((r) => r.rx_id === rxId);
      if (found) break;
    }
    if (!found) throw new Error(`Không tìm thấy đơn thuốc ${rxId}.`);

    const nowIso = new Date().toISOString();
    if (patch.status) found.status = patch.status;
    if (typeof patch.diagnosis === 'string') found.diagnosis = patch.diagnosis.trim();
    if (typeof patch.clinical_notes === 'string') {
      found.clinical_notes = patch.clinical_notes.trim();
    }
    if (patch.valid_until !== undefined) found.valid_until = patch.valid_until;
    if (Array.isArray(patch.medications)) {
      found.medications = patch.medications.map((m, idx) => ({
        ...m,
        med_id: m.med_id || `M-${Date.now().toString().slice(-4)}-${idx + 1}`,
      }));
    }
    found.updated_at = nowIso;

    const actor = patch.revised_by?.trim() || found.prescribed_by;
    const summary =
      patch.revision_summary?.trim() ||
      (patch.status === 'DISCONTINUED'
        ? 'Ngưng sử dụng đơn thuốc trực tuyến.'
        : patch.status === 'COMPLETED'
          ? 'Đánh dấu hoàn tất liệu trình đơn thuốc.'
          : 'Cập nhật danh mục thuốc / liều dùng trực tuyến.');

    found.revision_history.unshift({
      revised_at: nowIso,
      revised_by: actor,
      summary,
    });

    this.persist();
    return found;
  }

  async dispensePrescription(rxId: string, actor?: string): Promise<PrescriptionRecord> {
    const s = await this.init();
    let found: PrescriptionRecord | undefined;
    for (const list of Object.values(s.prescriptions)) {
      found = list.find((r) => r.rx_id === rxId);
      if (found) break;
    }
    if (!found) throw new Error(`Không tìm thấy đơn thuốc ${rxId}.`);

    const nowIso = new Date().toISOString();
    const pharmacist = actor?.trim() || 'DS. Trực nhà thuốc';
    found.dispensed = true;
    found.dispensed_at = nowIso;
    found.dispensed_by = pharmacist;
    found.updated_at = nowIso;
    found.revision_history.unshift({
      revised_at: nowIso,
      revised_by: pharmacist,
      summary: 'Xác nhận đã cấp phát thuốc cho bệnh nhân.',
    });

    this.persist();
    return found;
  }
}

export const clinicalStore = new ClinicalStore();
