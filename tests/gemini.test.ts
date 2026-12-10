import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { GenerateContentResponse } from '@google/genai';
import type { GenerateContentParameters } from '@google/genai';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApiApp } from '../server/api.ts';
import { GeminiService } from '../server/gemini.ts';
import { evaluateReadingLocally } from '../server/pipeline.ts';
import { ClinicalStore } from '../server/store.ts';
import { AlertQueueView } from '../src/components/AlertQueueView.tsx';
import { GeminiUnavailableNotice } from '../src/components/GeminiUnavailableNotice.tsx';
import { VitalsOverviewTab } from '../src/components/VitalsOverviewTab.tsx';
import { GEMINI_ISSUE_LABELS } from '../src/types/clinical.ts';
import type { AlertTicket, ClinicalState, Evaluation, InputReading } from '../src/types/clinical.ts';
import type { SimulationTrace } from '../server/simulator.ts';

const normal = {
  heart_rate_bpm: 78,
  spo2_percent: 94,
  systolic_bp_mmhg: 132,
  diastolic_bp_mmhg: 82,
  temperature_c: 36.7,
};
const warning = { ...normal, heart_rate_bpm: 110, spo2_percent: 89 };
const critical = { ...normal, heart_rate_bpm: 125 };
const warningOutput = {
  overall_severity: 'WARNING',
  highlight_metric_names: ['heart_rate_bpm', 'spo2_percent'],
};

function reading(metrics: InputReading['metrics'] = warning, readingId = 'task1-reading'): InputReading {
  return {
    patient_id: 'P001',
    device_id: 'task1-simulator',
    reading_id: readingId,
    timestamp: '2026-12-01T07:00:00.000Z',
    metrics,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function response(text: string) {
  const result = new GenerateContentResponse();
  Object.defineProperty(result, 'text', { value: text });
  return result;
}

function output(value: unknown = warningOutput) {
  return response(JSON.stringify(value));
}

async function setup(t: TestContext, options: {
  hasKey?: boolean;
  generate?: () => Promise<GenerateContentResponse>;
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'anacare-test-'));
  const stateFile = join(directory, 'state.json');
  const deadline = new AbortController();
  const requestStarted = deferred<GenerateContentParameters>();
  const generate = t.mock.fn(async (request: GenerateContentParameters) => {
    requestStarted.resolve(request);
    return options.generate ? options.generate() : output();
  });
  const gemini = new GeminiService(
    () => ({
      models: {
        get: async () => ({ supportedActions: ['generateContent'] }),
        generateContent: generate,
      },
    }),
    () => options.hasKey === false ? undefined : 'mock-api-key-for-task1'
  );
  const store = new ClinicalStore(stateFile, gemini, [], (delay) => {
    assert.equal(delay, 18_000);
    return deadline.signal;
  });
  const server = createApiApp(store).listen(0, '127.0.0.1');
  t.after(async () => {
    deadline.abort();
    await nextTurn();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    rmSync(directory, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;

  async function request<T>(path: string, method = 'GET', body?: unknown, expected = 200): Promise<T> {
    const res = await fetch(url + path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
    const data = await res.json();
    assert.equal(res.status, expected, JSON.stringify(data));
    return data as T;
  }
  return {
    store, gemini, stateFile, deadline, generate, requestStarted: requestStarted.promise, request,
    state: () => request<ClinicalState>('/api/state'),
    persisted: () => JSON.parse(readFileSync(stateFile, 'utf-8')) as ClinicalState,
    enable: (use_gemini = true) => request('/api/config', 'PATCH', { use_gemini }),
  };
}

function assertRuleTicket(state: ClinicalState, input: InputReading, severity: AlertTicket['severity']) {
  const ticket = state.alerts.find((item) => item.reading_id === input.reading_id);
  const evaluation = state.evaluations.P001.find((item) => item.reading_id === input.reading_id);
  assert.ok(ticket);
  assert.ok(evaluation);
  const rule = evaluateReadingLocally({
    patient: state.patients[0], rawReading: input, history: [], seqFallback: 0,
  });
  assert.equal(rule.rule_result.overall_severity, severity);
  assert.equal(ticket.severity, severity);
  assert.deepEqual(ticket.alerts, rule.health_check.alerts);
  assert.equal(ticket.caregiver_message, rule.health_check.caregiver_message);
  assert.deepEqual(evaluation.health_check, rule.health_check);
  return { ticket, evaluation };
}

function overview(state: ClinicalState, evaluations = state.evaluations.P001) {
  return renderToStaticMarkup(createElement(VitalsOverviewTab, {
    patient: state.patients[0], evaluations, onOpenNewReading: () => {},
  }));
}

function queue(state: ClinicalState) {
  return renderToStaticMarkup(createElement(AlertQueueView, {
    alerts: state.alerts, patients: state.patients,
    onAckAlert: async () => {}, onChangeStatus: async () => {}, onSelectPatient: () => {},
  }));
}

test('T1a · tắt Gemini chủ động', async (t) => {
  const env = await setup(t);
  const input = reading();
  await env.enable(false);
  await env.store.ingestSimulatedReading(input);
  const state = await env.state();
  const { evaluation } = assertRuleTicket(state, input, 'WARNING');
  assert.equal(evaluation.engine, 'local_ai_gemini_disabled');
  assert.equal(evaluation.ai_error, null);
  assert.equal(env.generate.mock.callCount(), 0);
  assert.match(overview(state), /Không dùng AI Gemini · đã tắt/);
  assert.equal(renderToStaticMarkup(createElement(GeminiUnavailableNotice, { config: state.config })), '');
});

test('T1b · bật Gemini khi thiếu API key', async (t) => {
  const env = await setup(t, { hasKey: false });
  const input = reading();
  await env.enable();
  await env.store.ingestSimulatedReading(input);
  const state = await env.state();
  const { evaluation } = assertRuleTicket(state, input, 'WARNING');
  assert.equal(evaluation.engine, 'local_ai_fallback');
  assert.equal(evaluation.ai_error, GEMINI_ISSUE_LABELS.missing_key);
  assert.equal(env.generate.mock.callCount(), 0);
  assert.match(renderToStaticMarkup(createElement(GeminiUnavailableNotice, { config: state.config })),
    /AI hiện không khả dụng/);
});

test('T2 · API và tệp trạng thái có WARNING trước khi Gemini timeout', { timeout: 5000 }, async (t) => {
  const late = deferred<GenerateContentResponse>();
  const env = await setup(t, { generate: () => late.promise });
  await env.enable();
  const input = reading();
  const ingestion = env.store.ingestSimulatedReading(input);
  const request = await env.requestStarted;
  const before = assertRuleTicket(await env.state(), input, 'WARNING');
  assert.deepEqual(assertRuleTicket(env.persisted(), input, 'WARNING').ticket, before.ticket);
  assert.equal(before.evaluation.ai_pending, true);
  assert.equal(before.evaluation.ai_error, null);
  assert.equal(request.config?.abortSignal, env.deadline.signal);
  assert.equal(request.config.abortSignal.aborted, false);
  assert.equal((await ingestion).alertTicket?.alert_id, before.ticket.alert_id);
  env.deadline.abort();
  await nextTurn();
  const after = assertRuleTicket(await env.state(), input, 'WARNING');
  assert.deepEqual(after.ticket, before.ticket);
  assert.equal(after.evaluation.ai_error, GEMINI_ISSUE_LABELS.timeout);
  assert.equal(after.evaluation.ai_pending, undefined);
  assert.deepEqual(env.persisted().evaluations.P001[0], after.evaluation);
});

test('T3 · lỗi kết nối Gemini', async (t) => {
  const env = await setup(t, { generate: async () => { throw new Error('ECONNRESET'); } });
  await env.enable();
  const input = reading();
  await env.store.ingestSimulatedReading(input);
  const { evaluation } = assertRuleTicket(await env.state(), input, 'WARNING');
  assert.equal(evaluation.ai_error, GEMINI_ISSUE_LABELS.provider_error);
  assert.equal(evaluation.engine, 'local_ai_fallback');
});

test('T4 · phản hồi JSON hỏng', async (t) => {
  const env = await setup(t, { generate: async () => response('{invalid') });
  await env.enable();
  const input = reading();
  await env.store.ingestSimulatedReading(input);
  const { evaluation } = assertRuleTicket(await env.state(), input, 'WARNING');
  assert.equal(evaluation.ai_error, GEMINI_ISSUE_LABELS.invalid_response);
});

test('T5 · Gemini hạ CRITICAL xuống NORMAL', async (t) => {
  const env = await setup(t, { generate: async () => output({
    overall_severity: 'NORMAL', highlight_metric_names: ['heart_rate_bpm'],
  }) });
  await env.enable();
  const input = reading(critical);
  await env.store.ingestSimulatedReading(input);
  const { evaluation, ticket } = assertRuleTicket(await env.state(), input, 'CRITICAL');
  assert.match(evaluation.guardrails_applied.join(' '), /\[G1\]/);
  assert.equal(ticket.escalation.target, 'Nurse (Điều dưỡng)');
  assert.equal(ticket.gemini_suggested_severity, undefined);
});

test('T6 · Gemini tự nâng WARNING lên CRITICAL', async (t) => {
  const env = await setup(t, { generate: async () => output({ ...warningOutput, overall_severity: 'CRITICAL' }) });
  await env.enable();
  const input = reading();
  await env.store.ingestSimulatedReading(input);
  const state = await env.state();
  const { evaluation, ticket } = assertRuleTicket(state, input, 'WARNING');
  assert.match(evaluation.guardrails_applied.join(' '), /\[G1\]/);
  assert.equal(ticket.escalation.target, 'Caregiver (Nhân viên chăm sóc)');
  assert.equal(ticket.escalation.next_tier_target, 'Nurse (Điều dưỡng)');
  assert.equal(ticket.gemini_suggested_severity, 'CRITICAL');
  assert.match(queue(state), /AI đề xuất – cần điều dưỡng xem lại<\/strong> · Nguy kịch/);
});

test('T7 · Gemini bịa chỉ số và bỏ sót chỉ số đo', async (t) => {
  const env = await setup(t, { generate: async () => output({
    ...warningOutput, highlight_metric_names: ['heart_rate_bpm', 'respiratory_rate_rpm'],
  }) });
  await env.enable();
  const input = reading();
  await env.store.ingestSimulatedReading(input);
  const { ticket, evaluation } = assertRuleTicket(await env.state(), input, 'WARNING');
  assert.match(evaluation.guardrails_applied.join(' '), /\[G2\].*\[G4\]/);
  assert.equal(ticket.gemini_note, 'Số đo được đánh dấu: Nhịp tim 110 bpm.');
});

test('T8 · Gemini chỉ trả một trong hai chỉ số vượt ngưỡng', async (t) => {
  const env = await setup(t, { generate: async () => output({
    ...warningOutput, highlight_metric_names: ['spo2_percent'],
  }) });
  await env.enable();
  const input = reading();
  await env.store.ingestSimulatedReading(input);
  const { evaluation, ticket } = assertRuleTicket(await env.state(), input, 'WARNING');
  assert.match(evaluation.guardrails_applied.join(' '), /\[G4\]/);
  assert.equal(ticket.alerts.length, 2);
});

for (const [label, invalid] of [
  ['chẩn đoán', { ...warningOutput, caregiver_message: 'Viêm phổi' }],
  ['gợi ý thuốc', { ...warningOutput, caregiver_message: 'Dùng aspirin' }],
  ['sai kiểu', { ...warningOutput, highlight_metric_names: [110] }],
] as const) {
  test(`T9 · từ chối phản hồi có ${label}`, async (t) => {
    const env = await setup(t, { generate: async () => output(invalid) });
    await env.enable();
    const input = reading();
    await env.store.ingestSimulatedReading(input);
    const state = await env.state();
    const { evaluation, ticket } = assertRuleTicket(state, input, 'WARNING');
    assert.equal(evaluation.ai_error, GEMINI_ISSUE_LABELS.invalid_response);
    assert.equal(ticket.gemini_note, undefined);
    assert.equal(ticket.gemini_suggested_severity, undefined);
    const markup = queue(state).replaceAll('&lt;', '<').replaceAll('&gt;', '>');
    assert.ok(markup.includes(ticket.caregiver_message));
    assert.doesNotMatch(markup, /Viêm phổi|Dùng aspirin/);
  });
}

test('T9 · dựng ghi chú hợp lệ từ dữ liệu Lớp 1', async (t) => {
  const env = await setup(t);
  await env.enable();
  const input = reading();
  await env.store.ingestSimulatedReading(input);
  const state = await env.state();
  const { ticket } = assertRuleTicket(state, input, 'WARNING');
  assert.equal(ticket.gemini_note, 'Số đo được đánh dấu: Nhịp tim 110 bpm, SpO2 89 %.');
  assert.match(queue(state), /AI – cần điều dưỡng xem lại/);
});

test('T10 · lượt đo NORMAL bỏ qua Gemini và ticket', async (t) => {
  const env = await setup(t);
  await env.enable();
  await env.store.ingestSimulatedReading(reading(normal));
  const state = await env.state();
  assert.equal(state.config.gemini_status, 'ready');
  assert.equal(state.evaluations.P001[0].rule_result.overall_severity, 'NORMAL');
  assert.equal(state.alerts.length, 0);
  assert.equal(env.generate.mock.callCount(), 0);
});

test('T13 · kết quả đến sau timeout không đổi ghi chú điều dưỡng hoặc đánh giá', { timeout: 5000 }, async (t) => {
  const late = deferred<GenerateContentResponse>();
  const env = await setup(t, { generate: () => late.promise });
  await env.enable();
  const input = reading();
  const { alertTicket } = await env.store.ingestSimulatedReading(input);
  assert.ok(alertTicket);
  await env.requestStarted;
  env.deadline.abort();
  const path = `/api/alerts/${alertTicket.alert_id}`;
  await env.request(path + '/ack', 'POST', { actor: 'Điều dưỡng thử nghiệm' });
  for (const status of ['UNDER_REVIEW', 'IN_PROGRESS', 'RESOLVED']) {
    await env.request(path + '/status', 'PATCH', { status, note: 'Ghi chú xử lý của điều dưỡng' });
  }
  const before = assertRuleTicket(await env.state(), input, 'WARNING');
  assert.equal(before.evaluation.ai_error, GEMINI_ISSUE_LABELS.timeout);
  assert.equal(before.ticket.resolution_note, 'Ghi chú xử lý của điều dưỡng');
  late.resolve(output({ ...warningOutput, overall_severity: 'CRITICAL' }));
  await nextTurn();
  assert.deepEqual(assertRuleTicket(await env.state(), input, 'WARNING'), before);
  assert.deepEqual(assertRuleTicket(env.persisted(), input, 'WARNING'), before);
});

test('T14 · gửi trùng khi chờ, sau khi xong và sau khi nạp lại trạng thái', { timeout: 5000 }, async (t) => {
  const pending = deferred<GenerateContentResponse>();
  const env = await setup(t, { generate: () => pending.promise });
  await env.enable();
  const input = reading();
  const [first, duplicate] = await Promise.all([
    env.store.ingestSimulatedReading(input), env.store.ingestSimulatedReading(input),
  ]);
  assert.ok(first.alertTicket);
  assert.equal(duplicate.alertTicket?.alert_id, first.alertTicket.alert_id);
  await env.requestStarted;
  assert.equal(env.generate.mock.callCount(), 1);
  pending.resolve(output());
  await nextTurn();
  const after = await env.store.ingestSimulatedReading(input);
  const restarted = new ClinicalStore(env.stateFile, env.gemini, []);
  const replayed = await restarted.ingestSimulatedReading(input);
  assert.equal(replayed.alertTicket?.alert_id, after.alertTicket?.alert_id);
  assert.equal(replayed.alertTicket?.gemini_note, 'Số đo được đánh dấu: Nhịp tim 110 bpm, SpO2 89 %.');
  assert.equal(env.generate.mock.callCount(), 1);
  assert.equal((await restarted.getState()).alerts.length, 1);
  assert.equal((await restarted.getState()).evaluations.P001.length, 1);
});

test('T15 · dữ liệu thiếu, không hợp lệ và chưa có ngưỡng', async (t) => {
  const env = await setup(t);
  const initial = await env.state();
  const patient = initial.patients[0];
  const { temperature_c: _temperature, ...thresholds } = patient.nguong_ca_nhan;
  await env.request('/api/patients/P001', 'PATCH', { nguong_ca_nhan: thresholds });
  const inputs = [
    reading({ heart_rate_bpm: 78 }, 'partial'),
    reading({ heart_rate_bpm: '78', spo2_percent: null, temperature_c: 36.7 }, 'invalid'),
    reading({ heart_rate_bpm: 110 }, 'partial-warning'),
  ];
  for (const input of inputs) {
    await env.request('/api/readings', 'POST', input, 201);
  }
  const state = await env.state();
  const [partial, invalid, partialWarning] = state.evaluations.P001;
  assert.ok(partial.health_check.data_issues?.some(({ metric_name, kind }) =>
    metric_name === 'temperature_c' && kind === 'missing'));
  assert.match(overview(state, [partial]), /Dữ liệu chưa đầy đủ.*Thiếu: SpO2/);
  assert.deepEqual(invalid.metrics, { temperature_c: 36.7 });
  assert.ok(invalid.health_check.data_issues?.some(({ metric_name, kind }) =>
    metric_name === 'temperature_c' && kind === 'unknown_threshold'));
  assert.match(overview(state, [invalid]), /Không hợp lệ: Nhịp tim.*Không hợp lệ: SpO2.*Chưa có ngưỡng: Nhiệt độ/);
  assert.equal(partialWarning.health_check.overall_severity, 'WARNING');
  assert.equal(state.alerts.length, 1);
  assert.equal(state.alerts[0].reading_id, 'partial-warning');
  assert.match(overview(state, [partialWarning]), /Cảnh báo.*Thiếu: SpO2/);
});

test('Cooldown giữ ticket cũ, còn CRITICAL được vượt WARNING', async (t) => {
  const env = await setup(t);
  await env.enable();
  await env.store.ingestSimulatedReading(reading(warning, 'warning-first'));
  const suppressed = await env.store.ingestSimulatedReading(reading(warning, 'warning-second'));
  assert.equal(suppressed.suppressedByCooldown, true);
  assert.equal(suppressed.alertTicket, null);
  assert.equal(env.generate.mock.callCount(), 1);
  await env.store.ingestSimulatedReading(reading(critical, 'critical-after-warning'));
  const state = await env.state();
  assert.deepEqual(state.alerts.map((ticket) => ticket.severity), ['CRITICAL', 'WARNING']);
  assert.equal(env.generate.mock.callCount(), 2);
});

test('Smoke · health, IoT Simulator và hàng đợi cảnh báo', async (t) => {
  const pending = deferred<GenerateContentResponse>();
  const env = await setup(t, { generate: () => pending.promise });
  await env.enable();
  const health = await env.request<{ ok: boolean; gemini_status: string }>('/api/health');
  assert.equal(health.ok, true);
  assert.equal(health.gemini_status, 'ready');

  const { trace } = await env.request<{ trace: SimulationTrace }>('/api/simulation/abnormal', 'POST', {
    patient_id: 'P001',
  }, 201);
  assert.equal(trace.alert_created, true);
  assert.equal(trace.layer1.overall_severity, 'CRITICAL');
  assert.equal(trace.layer3.ai_called, false);
  const before = await env.state();
  const ticket = before.alerts[0];
  assert.equal(ticket.reading_id, trace.reading_id);
  assert.equal(ticket.severity, trace.layer1.overall_severity);
  assert.ok(queue(before).includes(ticket.alert_id));

  pending.resolve(output({ overall_severity: 'NORMAL', highlight_metric_names: ['heart_rate_bpm'] }));
  await nextTurn();
  const { traces } = await env.request<{ traces: SimulationTrace[] }>('/api/simulation');
  assert.equal(traces[0].layer3.engine, 'gemini+guardrails');
  assert.match(traces[0].layer3.guardrails_applied.join(' '), /\[G1\]/);
  assert.equal((await env.state()).alerts[0].severity, 'CRITICAL');
});

test('POST readings nhận cảnh báo từ IoT Simulator và giữ số đo tại chỗ', async (t) => {
  const env = await setup(t);
  await env.enable();
  const input = reading();
  const result = await env.request<{ evaluation: Evaluation; alertTicket: AlertTicket }>('/api/readings', 'POST', input, 201);
  const state = await env.state();
  const { ticket } = assertRuleTicket(state, input, 'WARNING');
  assert.equal(result.alertTicket.alert_id, ticket.alert_id);
  assert.equal(result.evaluation.ai_called, false);
  assert.equal(env.generate.mock.callCount(), 0);
  assert.ok(queue(state).includes(ticket.alert_id));
});
