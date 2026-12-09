import type { InputReading, AttentionLevel, SeverityLevel, EngineType } from '../src/types/clinical.ts';
import { clinicalStore } from './store.ts';

export interface SimulationTrace {
  reading_id: string;
  patient_id: string;
  patient_name: string;
  timestamp: string;
  metrics: Record<string, number>;
  layer1: {
    any_trigger: boolean;
    overall_severity: SeverityLevel;
  };
  layer2: {
    anomaly_score: number;
    attention_level: AttentionLevel;
  };
  layer3: {
    triggered: boolean;
    ai_called: boolean;
    engine: EngineType;
    ai_error: string | null;
    guardrails_applied: string[];
  };
  alert_created: boolean;
  overall_severity: SeverityLevel;
}

export interface SimulationStatus {
  running: boolean;
  interval_ms: number;
  last_tick_at: string | null;
  total_generated: number;
  traces: SimulationTrace[];
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function getBaselineMetrics(metrics: Record<string, number> = {}): {
  hr: number;
  spo2: number;
  sys: number;
  dia: number;
  temp: number;
} {
  const m = metrics;
  return {
    hr: typeof m.heart_rate_bpm === 'number' ? m.heart_rate_bpm : 76,
    spo2: typeof m.spo2_percent === 'number' ? m.spo2_percent : 97,
    sys: typeof m.systolic_bp_mmhg === 'number' ? m.systolic_bp_mmhg : 120,
    dia: typeof m.diastolic_bp_mmhg === 'number' ? m.diastolic_bp_mmhg : 78,
    temp: typeof m.temperature_c === 'number' ? m.temperature_c : 36.7,
  };
}

function buildRandomWalkMetrics(previousSyntheticMetrics?: Record<string, number>): Record<string, number> {
  const c = getBaselineMetrics(previousSyntheticMetrics);
  let sys = Math.round(clamp(c.sys + (Math.random() - 0.5) * 5, 70, 190));
  const dia = Math.round(clamp(c.dia + (Math.random() - 0.5) * 3, 45, 120));
  if (sys <= dia + 20) {
    sys = Math.min(190, dia + 22);
  }
  return {
    heart_rate_bpm: Math.round(clamp(c.hr + (Math.random() - 0.5) * 4, 40, 160)),
    spo2_percent: Math.round(clamp(c.spo2 + (Math.random() - 0.48) * 1.5, 82, 100)),
    systolic_bp_mmhg: sys,
    diastolic_bp_mmhg: dia,
    temperature_c: Number(clamp(c.temp + (Math.random() - 0.5) * 0.14, 35.0, 40.5).toFixed(1)),
  };
}

class VitalSimulator {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private intervalMs = 4000;
  private tickInFlight = false;
  private lastTickAt: string | null = null;
  private totalGenerated = 0;
  private traces: SimulationTrace[] = [];
  private syntheticBaselines = new Map<string, Record<string, number>>();

  getStatus(): SimulationStatus {
    return {
      running: this.running,
      interval_ms: this.intervalMs,
      last_tick_at: this.lastTickAt,
      total_generated: this.totalGenerated,
      traces: this.traces,
    };
  }

  start(intervalMs?: number): SimulationStatus {
    if (typeof intervalMs === 'number' && Number.isFinite(intervalMs) && intervalMs >= 1000) {
      this.intervalMs = Math.round(intervalMs);
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = true;
    this.timer = setInterval(() => {
      void this.step();
    }, this.intervalMs);
    console.log(`[SIM] Auto-simulation started (interval=${this.intervalMs}ms)`);
    return this.getStatus();
  }

  stop(): SimulationStatus {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    console.log('[SIM] Auto-simulation stopped');
    return this.getStatus();
  }

  private async ingestAndTrace(
    patientId: string,
    patientName: string,
    metrics: Record<string, number>,
    isSynthetic: boolean
  ): Promise<SimulationTrace> {
    const reading: InputReading = {
      patient_id: patientId,
      device_id: `ESP32_SIM_${patientId}`,
      timestamp: new Date().toISOString(),
      metrics,
    };
    const { evaluation, alertTicket } = await (isSynthetic
      ? clinicalStore.ingestSimulatedReading(reading)
      : clinicalStore.ingestReading(reading));
    if (isSynthetic) this.syntheticBaselines.set(patientId, metrics);
    this.lastTickAt = evaluation.timestamp;
    this.totalGenerated += 1;

    const trace: SimulationTrace = {
      reading_id: evaluation.reading_id,
      patient_id: patientId,
      patient_name: patientName,
      timestamp: evaluation.timestamp,
      metrics: evaluation.metrics,
      layer1: {
        any_trigger: evaluation.rule_result.any_trigger,
        overall_severity: evaluation.rule_result.overall_severity,
      },
      layer2: {
        anomaly_score: evaluation.local_anomaly.anomaly_score,
        attention_level: evaluation.local_anomaly.attention_level,
      },
      layer3: {
        triggered: evaluation.rule_result.any_trigger,
        ai_called: evaluation.ai_called,
        engine: evaluation.engine,
        ai_error: evaluation.ai_error,
        guardrails_applied: evaluation.guardrails_applied,
      },
      alert_created: Boolean(alertTicket),
      overall_severity: evaluation.health_check.overall_severity,
    };

    this.traces.unshift(trace);
    if (this.traces.length > 15) {
      this.traces.length = 15;
    }

    const l3Status = trace.layer3.ai_called
      ? `called (engine=${trace.layer3.engine})`
      : trace.layer3.triggered
      ? `fallback (engine=${trace.layer3.engine})`
      : `skipped (engine=${trace.layer3.engine})`;

    console.log(
      `[SIM] ${patientId} (${patientName}) | HR=${metrics.heart_rate_bpm} SpO2=${metrics.spo2_percent} BP=${metrics.systolic_bp_mmhg}/${metrics.diastolic_bp_mmhg} T=${metrics.temperature_c} | L1=${trace.layer1.overall_severity} (trigger=${trace.layer1.any_trigger}) -> L2=${trace.layer2.anomaly_score}/100 (${trace.layer2.attention_level}) -> L3=${l3Status}${alertTicket ? ` | ALERT=${alertTicket.alert_id}` : ''}`
    );

    return trace;
  }

  async step(): Promise<SimulationTrace[]> {
    if (!this.running || this.tickInFlight) return [];
    this.tickInFlight = true;
    const batchTraces: SimulationTrace[] = [];
    try {
      const state = await clinicalStore.getState();
      if (state.patients.length === 0) return [];

      for (const patient of state.patients) {
        if (!this.running) break;
        const metrics = buildRandomWalkMetrics(this.syntheticBaselines.get(patient.patient_id));

        const trace = await this.ingestAndTrace(
          patient.patient_id,
          patient.full_name,
          metrics,
          true
        );
        batchTraces.push(trace);
      }
      return batchTraces;
    } catch (err) {
      console.error('[SIM] Step error:', err);
      return batchTraces;
    } finally {
      this.tickInFlight = false;
    }
  }

  async triggerAbnormal(patientId?: string): Promise<SimulationTrace> {
    const state = await clinicalStore.getState();
    const patient =
      (patientId ? state.patients.find((p) => p.patient_id === patientId) : null) ??
      state.patients[0];
    if (!patient) {
      throw new Error('Không có bệnh nhân nào trong hệ thống để giả lập.');
    }

    const scenario: Record<string, number> =
      Math.random() > 0.5
        ? {
            heart_rate_bpm: 128,
            spo2_percent: 88,
            systolic_bp_mmhg: 82,
            diastolic_bp_mmhg: 52,
            temperature_c: 37.1,
          }
        : {
            heart_rate_bpm: 118,
            spo2_percent: 93,
            systolic_bp_mmhg: 156,
            diastolic_bp_mmhg: 96,
            temperature_c: 39.2,
          };

    return this.ingestAndTrace(
      patient.patient_id,
      patient.full_name,
      scenario,
      true
    );
  }

  async triggerNormal(patientId?: string): Promise<SimulationTrace> {
    const state = await clinicalStore.getState();
    const patient =
      (patientId ? state.patients.find((p) => p.patient_id === patientId) : null) ??
      state.patients[0];
    if (!patient) {
      throw new Error('Không có bệnh nhân nào trong hệ thống để giả lập.');
    }

    const defaults: Record<string, number> = {
      heart_rate_bpm: 74,
      spo2_percent: 98,
      systolic_bp_mmhg: 118,
      diastolic_bp_mmhg: 76,
      temperature_c: 36.6,
    };

    const metrics: Record<string, number> = {};
    for (const [key, fallback] of Object.entries(defaults)) {
      const t = patient.nguong_ca_nhan[key];
      if (t && typeof t.min === 'number' && typeof t.max === 'number') {
        const mid = (t.min + t.max) / 2;
        metrics[key] = key === 'temperature_c' ? Number(mid.toFixed(1)) : Math.round(mid);
      } else {
        metrics[key] = fallback;
      }
    }

    if (metrics.systolic_bp_mmhg <= metrics.diastolic_bp_mmhg + 20) {
      metrics.systolic_bp_mmhg = metrics.diastolic_bp_mmhg + 24;
    }

    return this.ingestAndTrace(
      patient.patient_id,
      patient.full_name,
      metrics,
      false // This scenario uses thresholds from the patient's profile.
    );
  }
}

export const vitalSimulator = new VitalSimulator();
