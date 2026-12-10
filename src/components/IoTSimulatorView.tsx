import { useState } from 'react';
import { Play, RefreshCw, Send } from 'lucide-react';
import { ANOMALY_SCORE_DESCRIPTION } from '../types/clinical.ts';
import type { AlertTicket, Evaluation, InputReading, Patient } from '../types/clinical.ts';
import { engineLabel, healthCheckSeverityLabel, isHealthCheckIncomplete, severityTextColor } from '../utils/formatters.ts';
import { GeminiSeveritySuggestion } from './GeminiSeveritySuggestion.tsx';

interface IoTSimulatorViewProps {
  patients: Patient[];
  defaultPatientId: string;
  onSubmitReading: (reading: InputReading) => Promise<{
    evaluation: Evaluation;
    alertTicket: AlertTicket | null;
    suppressedByCooldown: boolean;
  }>;
  onReplay: (source: 'json' | 'csv') => Promise<{ replayed: number }>;
}

export function IoTSimulatorView({
  patients,
  defaultPatientId,
  onSubmitReading,
  onReplay,
}: IoTSimulatorViewProps) {
  const [mode, setMode] = useState<'form' | 'esp32'>('form');
  const [patientId, setPatientId] = useState(defaultPatientId || patients[0]?.patient_id || 'P001');
  const [deviceId, setDeviceId] = useState('ESP32_01');
  const [heartRate, setHeartRate] = useState('116');
  const [spo2, setSpo2] = useState('88');
  const [sbp, setSbp] = useState('154');
  const [dbp, setDbp] = useState('94');
  const [temp, setTemp] = useState('37.2');

  const [rawJson, setRawJson] = useState(
    JSON.stringify(
      {
        device_id: 'ESP32_01',
        patient_id: defaultPatientId || 'P001',
        reading_seq: 12,
        metrics: {
          heart_rate_bpm: 122,
          spo2_percent: 87,
          systolic_bp_mmhg: 160,
          diastolic_bp_mmhg: 95,
          temperature_c: 38.6,
        },
      },
      null,
      2
    )
  );

  const [submitting, setSubmitting] = useState(false);
  const [replaying, setReplaying] = useState<'json' | 'csv' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    evaluation: Evaluation;
    alertTicket: AlertTicket | null;
    suppressedByCooldown: boolean;
  } | null>(null);
  const [replayNotice, setReplayNotice] = useState<string | null>(null);

  const applyPreset = (preset: 'normal' | 'lowSpo2' | 'highBloodPressure' | 'highTemperature') => {
    if (preset === 'normal') {
      setHeartRate('76');
      setSpo2('97');
      setSbp('124');
      setDbp('78');
      setTemp('36.6');
    } else if (preset === 'lowSpo2') {
      setHeartRate('122');
      setSpo2('87');
      setSbp('148');
      setDbp('90');
      setTemp('37.1');
    } else if (preset === 'highBloodPressure') {
      setHeartRate('98');
      setSpo2('95');
      setSbp('176');
      setDbp('108');
      setTemp('36.8');
    } else if (preset === 'highTemperature') {
      setHeartRate('118');
      setSpo2('93');
      setSbp('118');
      setDbp('74');
      setTemp('38.9');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setReplayNotice(null);
    setSubmitting(true);
    try {
      let payload: InputReading;
      if (mode === 'esp32') {
        payload = JSON.parse(rawJson) as InputReading;
      } else {
        payload = {
          patient_id: patientId,
          device_id: deviceId.trim() || null,
          metrics: {
            heart_rate_bpm: Number(heartRate),
            spo2_percent: Number(spo2),
            systolic_bp_mmhg: Number(sbp),
            diastolic_bp_mmhg: Number(dbp),
            temperature_c: Number(temp),
          },
        };
      }
      const res = await onSubmitReading(payload);
      setLastResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi gửi dữ liệu đo.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplay = async (source: 'json' | 'csv') => {
    setReplaying(source);
    setError(null);
    setReplayNotice(null);
    try {
      const res = await onReplay(source);
      setReplayNotice(`Đã nạp và phân tích xong ${res.replayed} lượt đo mẫu (${source.toUpperCase()}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Replay thất bại.');
    } finally {
      setReplaying(null);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      {/* Left: Input Form / ESP32 Payload + Replay */}
      <div className="space-y-5">
        <div className="border border-slate-200 rounded-lg bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Gửi lượt đo sinh tồn (POST /api/readings)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Chạy trực tiếp qua Pipeline 3 lớp: Quy tắc ngưỡng → Local Risk → Gemini + Guardrails
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setMode('form')}
                className={`px-2.5 py-1 text-xs font-medium rounded ${
                  mode === 'form' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Nhập chỉ số
              </button>
              <button
                type="button"
                onClick={() => setMode('esp32')}
                className={`px-2.5 py-1 text-xs font-medium rounded ${
                  mode === 'esp32' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Payload ESP32 JSON
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3 border border-red-200 bg-red-50 text-xs text-red-700 rounded-md">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'form' ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Bệnh nhân
                    </label>
                    <select
                      value={patientId}
                      onChange={(e) => setPatientId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-teal-600"
                    >
                      {patients.map((p) => (
                        <option key={p.patient_id} value={p.patient_id}>
                          {p.patient_id} — {p.full_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mã thiết bị ESP32
                    </label>
                    <input
                      type="text"
                      value={deviceId}
                      onChange={(e) => setDeviceId(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-500">Mẫu số đo</div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => applyPreset('normal')}
                      className="px-2.5 py-1 text-xs border border-slate-200 rounded hover:bg-slate-50 text-slate-700"
                    >
                      Ổn định bình thường
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset('lowSpo2')}
                      className="px-2.5 py-1 text-xs border border-red-200 rounded hover:bg-red-50 text-red-700"
                    >
                      SpO2 thấp + Nhịp tim cao
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset('highBloodPressure')}
                      className="px-2.5 py-1 text-xs border border-amber-200 rounded hover:bg-amber-50 text-amber-800"
                    >
                      Huyết áp cao
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset('highTemperature')}
                      className="px-2.5 py-1 text-xs border border-amber-200 rounded hover:bg-amber-50 text-amber-800"
                    >
                      Nhiệt độ cao + Nhịp tim cao
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Nhịp tim (bpm)
                    </label>
                    <input
                      type="number"
                      value={heartRate}
                      onChange={(e) => setHeartRate(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      SpO2 (%)
                    </label>
                    <input
                      type="number"
                      value={spo2}
                      onChange={(e) => setSpo2(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      HA tâm thu
                    </label>
                    <input
                      type="number"
                      value={sbp}
                      onChange={(e) => setSbp(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      HA tâm trương
                    </label>
                    <input
                      type="number"
                      value={dbp}
                      onChange={(e) => setDbp(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Nhiệt độ (°C)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={temp}
                      onChange={(e) => setTemp(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                      required
                    />
                  </div>
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Gói tin JSON từ ESP32 MQTT
                </label>
                <textarea
                  rows={10}
                  value={rawJson}
                  onChange={(e) => setRawJson(e.target.value)}
                  className="w-full p-3 text-xs font-mono-tabular bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-md transition-colors"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Đang phân tích 3 lớp...' : 'Gửi lượt đo & Đánh giá AI'}
            </button>
          </form>
        </div>

        {/* Batch Replay Panel */}
        <div className="border border-slate-200 rounded-lg bg-white p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Chạy lại bộ dữ liệu mẫu (POST /api/replay)
          </h3>
          <p className="text-xs text-slate-500">
            Phát lại luồng dữ liệu cảm biến chuẩn hóa từ nguồn JSON hoặc CSV để kiểm chứng độ nhạy cảnh báo.
          </p>
          {replayNotice && (
            <div className="p-2.5 border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 rounded">
              {replayNotice}
            </div>
          )}
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={replaying !== null}
              onClick={() => handleReplay('json')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 border border-slate-200 hover:bg-slate-50 rounded-md"
            >
              <Play className="w-3.5 h-3.5 text-teal-700" />
              {replaying === 'json' ? 'Đang chạy...' : 'Replay dữ liệu JSON'}
            </button>
            <button
              type="button"
              disabled={replaying !== null}
              onClick={() => handleReplay('csv')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 border border-slate-200 hover:bg-slate-50 rounded-md"
            >
              <RefreshCw className="w-3.5 h-3.5 text-teal-700" />
              {replaying === 'csv' ? 'Đang chạy...' : 'Replay dữ liệu CSV'}
            </button>
          </div>
        </div>
      </div>

      {/* Right: Live Pipeline Output Inspector */}
      <div className="border border-slate-200 rounded-lg bg-white p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Kết quả Pipeline 3 lớp (Evaluation Output)
          </h3>
          {lastResult && (
            <span className={`text-xs font-semibold ${severityTextColor(
              isHealthCheckIncomplete(lastResult.evaluation.health_check)
                ? 'UNKNOWN_THRESHOLD' : lastResult.evaluation.health_check.overall_severity
            )}`}>
              {healthCheckSeverityLabel(lastResult.evaluation.health_check)}
            </span>
          )}
        </div>

        {!lastResult ? (
          <div className="h-80 flex items-center justify-center border border-dashed border-slate-200 rounded-md text-xs text-slate-500">
            Gửi một lượt đo ở cột bên trái để xem chi tiết đầu ra từ Lớp 1, Lớp 2 và Gemini + Guardrails.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-3.5 border border-slate-200 bg-slate-50 rounded-md space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-600">
                <span>Engine: <strong className="text-slate-900">{engineLabel(lastResult.evaluation.engine)}</strong></span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">Điểm bất thường: {lastResult.evaluation.local_anomaly.anomaly_score}/100</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">{lastResult.evaluation.latency_ms} ms</span>
              </div>
              <p className="text-sm font-medium text-slate-900">
                {lastResult.evaluation.health_check.caregiver_message}
              </p>
              <GeminiSeveritySuggestion severity={lastResult.evaluation.gemini_suggested_severity} />
              {lastResult.evaluation.gemini_note && <p><strong>AI – cần điều dưỡng xem lại</strong> · {lastResult.evaluation.gemini_note}</p>}
              <p className="text-slate-500">{ANOMALY_SCORE_DESCRIPTION}</p>
              {lastResult.alertTicket && (
                <p className="text-teal-800 font-mono-tabular">
                  Đã tạo ticket cảnh báo: {lastResult.alertTicket.alert_id}
                </p>
              )}
              {lastResult.suppressedByCooldown && (
                <p className="text-amber-700">
                  Cảnh báo được gộp theo cơ chế chống lặp (cooldown).
                </p>
              )}
            </div>

            <pre className="p-3.5 bg-slate-900 text-slate-100 rounded-md text-[11px] font-mono-tabular overflow-x-auto max-h-[420px]">
              {JSON.stringify(lastResult, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
