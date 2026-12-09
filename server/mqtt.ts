import { connect } from 'mqtt';
import type { MqttClient } from 'mqtt';
import type { InputReading } from '../src/types/clinical.ts';
import { clinicalStore } from './store.ts';

const READINGS_TOPIC = 'health/patients/+/readings';
const METRICS = [
  'heart_rate_bpm', 'spo2_percent', 'systolic_bp_mmhg', 'diastolic_bp_mmhg', 'temperature_c', 'respiratory_rate_rpm',
];
let status: 'disabled' | 'connecting' | 'subscribed' | 'error' = 'disabled';
let client: MqttClient | undefined;

export function getMqttStatus() {
  return status;
}

function parseReading(topic: string, payload: Buffer): InputReading | undefined {
  const patientId = /^health\/patients\/([^/]+)\/readings$/.exec(topic)?.[1];
  if (!patientId || payload.length > 4096) return undefined;
  let body;
  try {
    body = JSON.parse(payload.toString('utf8'));
  } catch {
    return undefined;
  }
  if (body?.patient_id !== patientId || typeof body.device_id !== 'string' || !body.device_id.trim() ||
      !Number.isSafeInteger(body.reading_seq) || body.reading_seq < 0 ||
      !body.metrics || typeof body.metrics !== 'object' || Array.isArray(body.metrics)) return undefined;

  const metrics: Record<string, number> = {};
  for (const key of METRICS) {
    const value = body.metrics[key];
    if (typeof value === 'number' && Number.isFinite(value)) metrics[key] = value;
  }
  if (Object.keys(metrics).length === 0) return undefined;

  return { patient_id: patientId, device_id: body.device_id, reading_seq: body.reading_seq, metrics };
}

export function startMqttSubscriber() {
  const broker = process.env.MQTT_URL?.trim();
  if (!broker || client) return;

  let connection: MqttClient;
  try {
    const url = new URL(broker);
    if (url.protocol !== 'mqtt:' && url.protocol !== 'mqtts:') throw new Error('Unsupported MQTT protocol');
    connection = connect(broker, {
      username: process.env.MQTT_USERNAME || undefined,
      password: process.env.MQTT_PASSWORD || undefined,
      resubscribe: false,
    });
  } catch {
    status = 'error';
    console.warn('[MQTT] Cấu hình broker không hợp lệ.');
    return;
  }

  client = connection;
  status = 'connecting';
  connection.on('connect', () => {
    if (client !== connection) return;
    connection.subscribe(READINGS_TOPIC, { qos: 0 }, (error, granted) => {
      if (client !== connection || !connection.connected) return;
      status = !error && granted?.some((subscription) => subscription.qos === 0) ? 'subscribed' : 'error';
      if (status === 'error') console.warn('[MQTT] Broker từ chối đăng ký topic số đo.');
    });
  });
  connection.on('reconnect', () => { if (client === connection) status = 'connecting'; });
  connection.on('close', () => { if (client === connection && status !== 'error') status = 'connecting'; });
  connection.on('error', () => {
    if (client !== connection) return;
    status = 'error';
    console.warn('[MQTT] Lỗi kết nối broker.');
  });
  connection.on('message', (topic, payload, packet) => {
    if (client !== connection || packet.retain) return;
    const reading = parseReading(topic, payload);
    if (reading) {
      void clinicalStore.ingestReading(reading).catch(() => {
        console.warn('[MQTT] Bỏ lượt đo không thể lưu.');
      });
    }
  });
}

export function stopMqttSubscriber() {
  const connection = client;
  client = undefined;
  status = 'disabled';
  connection?.end(true);
}
