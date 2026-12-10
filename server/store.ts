import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ALERT_NEXT_STATUS } from '../src/types/clinical.ts';
import type {
  AlertStatus,
  AlertTicket,
  ClinicalState,
  Evaluation,
  InputReading,
  LocalAnomaly,
  NewPatientInput,
  Patient,
} from '../src/types/clinical.ts';
import {
  buildLocalHealthCheck,
  buildAlertEscalation,
  computeLocalAnomaly,
  createAlertTicketIfNeeded,
  evaluateReadingLocally,
  evaluateSimulatedReadingWithGemini,
} from './pipeline.ts';
import { GeminiService } from './gemini.ts';
import { MONITORING_CONFIG } from './monitoringConfig.ts';
import {
  REPLAY_CSV_BATCH,
  REPLAY_JSON_BATCH,
  SEED_INITIAL_READINGS,
  SEED_PATIENTS,
} from './seedData.ts';

const STATE_FILE = path.resolve(process.cwd(), 'data', 'clinical-state.json');
const LEGACY_DEMO_ROOMS: Record<string, string> = {
  P001: 'Lão khoa - Giường 01',
  P002: 'Tim mạch - Giường 04',
  P003: 'Hô hấp - Giường 07',
  P004: 'Nội tổng hợp - Giường 12',
};

function loadState(stateFile: string): ClinicalState | undefined {
  const raw = fs.readFileSync(stateFile, 'utf-8');
  let parsed: ClinicalState & { examinations?: unknown; prescriptions?: unknown };
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    if (err instanceof SyntaxError) return undefined;
    throw err;
  }
  if (!parsed || !Array.isArray(parsed.patients) || !parsed.patients.length) return undefined;

  if ('examinations' in parsed || 'prescriptions' in parsed) {
    const backupFile = `${stateFile}.pre-anacare.bak`;
    if (!fs.existsSync(backupFile)) {
      fs.writeFileSync(backupFile, raw, { encoding: 'utf-8', flag: 'wx', mode: 0o600 });
    } else if (fs.readFileSync(backupFile, 'utf-8') !== raw) {
      throw new Error('Bản sao trạng thái trước ANACARE khác dữ liệu hiện tại. Hãy lưu riêng bản sao trước khi chuyển đổi.');
    }
    delete parsed.examinations;
    delete parsed.prescriptions;
  }
  for (const patient of parsed.patients) {
    if (patient.room && patient.room === LEGACY_DEMO_ROOMS[patient.patient_id]) {
      patient.room = SEED_PATIENTS.find((seed) => seed.patient_id === patient.patient_id)?.room ?? patient.room;
    }
  }
  migrateLegacyAnomalyData(parsed);
  parsed.alerts = parsed.alerts.map((previous) => {
    const alert = migrateLegacyAlert(previous);
    const { target, next_tier_target } = buildAlertEscalation(alert.severity);
    return {
      ...alert,
      room: alert.room && alert.room === LEGACY_DEMO_ROOMS[alert.patient_id]
        ? SEED_PATIENTS.find((seed) => seed.patient_id === alert.patient_id)?.room ?? alert.room
        : alert.room,
      escalation: {
        ...alert.escalation,
        target,
        next_tier_target,
      },
    };
  });
  return parsed;
}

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

export class ClinicalStore {
  private state: ClinicalState | null = null;
  private seqCounter = 100;

  constructor(
    private readonly stateFile = STATE_FILE,
    private readonly gemini = new GeminiService(),
    private readonly seedReadings: readonly InputReading[] = SEED_INITIAL_READINGS,
    private readonly geminiTimeoutSignal = AbortSignal.timeout
  ) {}

  getGeminiConfig() {
    return this.gemini.getConfig();
  }

  private createDefaultConfig(): ClinicalState['config'] {
    return {
      ...this.getGeminiConfig(),
      cooldown_minutes: MONITORING_CONFIG.alerts.cooldown_minutes,
    };
  }

  async init(): Promise<ClinicalState> {
    if (this.state) return this.state;

    if (fs.existsSync(this.stateFile)) {
      const state = loadState(this.stateFile);
      if (state) {
        state.config = this.createDefaultConfig();
        for (const evaluation of Object.values(state.evaluations).flat()) {
          if (!evaluation.ai_pending) continue;
          delete evaluation.ai_pending;
          evaluation.engine = 'local_ai_fallback';
          evaluation.ai_error = 'Máy chủ đã khởi động lại trong khi chờ Gemini.';
        }
        this.seqCounter += Object.values(state.evaluations).reduce((count, evaluations) => count + evaluations.length, 0);
        this.state = state;
        return state;
      }
    }

    // Build initial state from deterministic Layer 1+2 seed readings (fast startup without blocking on external API)
    const initialState: ClinicalState = {
      patients: structuredClone(SEED_PATIENTS),
      evaluations: {},
      alerts: [],
      config: this.createDefaultConfig(),
    };

    for (const p of initialState.patients) {
      initialState.evaluations[p.patient_id] = [];
    }

    for (const reading of this.seedReadings) {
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
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
    const temporary = `${this.stateFile}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify(this.state, null, 2), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(temporary, this.stateFile);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }

  async getState(): Promise<ClinicalState> {
    const s = await this.init();
    Object.assign(s.config, this.getGeminiConfig());
    return s;
  }

  async updateConfig(patch: { use_gemini?: boolean }): Promise<ClinicalState['config']> {
    const s = await this.init();
    if (typeof patch.use_gemini === 'boolean') {
      this.gemini.setEnabled(patch.use_gemini);
    }
    Object.assign(s.config, this.getGeminiConfig());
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
    if (!rawReading.metrics || typeof rawReading.metrics !== 'object' || Array.isArray(rawReading.metrics) ||
        Object.keys(rawReading.metrics).length === 0) {
      throw new Error('Cần cung cấp ít nhất 1 chỉ số sinh tồn trong metrics.');
    }

    const history = s.evaluations[patient.patient_id] ?? [];
    const readingId = typeof rawReading.reading_id === 'string' ? rawReading.reading_id.trim() : '';
    if (isSynthetic && readingId) {
      const deviceId = rawReading.device_id ? String(rawReading.device_id).trim() : null;
      const existing = history.find((entry) => entry.reading_id === readingId && entry.device_id === deviceId);
      if (existing) {
        const alertTicket = s.alerts.find((alert) => alert.patient_id === patient.patient_id &&
          alert.reading_id === readingId && alert.created_at === existing.timestamp &&
          (alert.device_id === undefined || alert.device_id === deviceId)) ?? null;
        return { evaluation: existing, alertTicket, suppressedByCooldown: !alertTicket && existing.health_check.is_exceeded };
      }
    }

    const evaluation = evaluateReadingLocally({
      patient,
      rawReading,
      history,
      seqFallback: ++this.seqCounter,
    });
    const useGemini = this.getGeminiConfig().use_gemini;
    if (isSynthetic && evaluation.health_check.is_exceeded && !useGemini) {
      evaluation.engine = 'local_ai_gemini_disabled';
    }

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
    const enrich = alertTicket && isSynthetic && useGemini;
    if (enrich) evaluation.ai_pending = true;
    try {
      this.persist();
    } catch (error) {
      history.pop();
      if (alertTicket) s.alerts.shift();
      throw error;
    }

    if (enrich) {
      void evaluateSimulatedReadingWithGemini(evaluation, this.gemini, this.geminiTimeoutSignal)
        .then((result) => {
          Object.assign(evaluation, result);
          delete evaluation.ai_pending;
          alertTicket.gemini_note = evaluation.gemini_note;
          alertTicket.gemini_suggested_severity = evaluation.gemini_suggested_severity;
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
        reading_id: `${item.reading_id}_${randomUUID()}`,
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

}

export const clinicalStore = new ClinicalStore();
