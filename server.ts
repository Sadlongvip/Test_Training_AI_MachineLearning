import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import type { Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { getGeminiConfig } from './server/gemini.ts';
import { getMqttStatus, startMqttSubscriber, stopMqttSubscriber } from './server/mqtt.ts';
import { vitalSimulator } from './server/simulator.ts';
import { AlertWorkflowError, clinicalStore } from './server/store.ts';

const PORT = Number(process.env.PORT || 3000);

function sendAlertError(res: Response, err: unknown) {
  if (err instanceof AlertWorkflowError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: 'Không thể cập nhật cảnh báo.' });
}

async function startServer() {
  await clinicalStore.init();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // 1. Health check (WEB_DATA_SPEC Section 4)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      ...getGeminiConfig(),
      mqtt_status: getMqttStatus(),
    });
  });

  // 2. Full Dashboard State (WEB_DATA_SPEC Section 4)
  app.get('/api/state', async (_req, res) => {
    try {
      const state = await clinicalStore.getState();
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lỗi tải dữ liệu hệ thống.' });
    }
  });

  // Toggle use_gemini pipeline setting
  app.patch('/api/config', async (req, res) => {
    try {
      const { use_gemini } = req.body ?? {};
      const config = await clinicalStore.updateConfig({
        use_gemini: typeof use_gemini === 'boolean' ? use_gemini : undefined,
      });
      res.json({ config });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Cập nhật cấu hình thất bại.' });
    }
  });

  // Patient management
  app.post('/api/patients', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.full_name || typeof body.full_name !== 'string' || !body.full_name.trim()) {
        return res.status(400).json({ error: 'Vui lòng nhập họ và tên bệnh nhân.' });
      }
      if (body.nguong_ca_nhan !== undefined &&
          (!body.nguong_ca_nhan || typeof body.nguong_ca_nhan !== 'object' || Array.isArray(body.nguong_ca_nhan))) {
        return res.status(400).json({ error: 'Cấu hình ngưỡng sinh tồn cá nhân (nguong_ca_nhan) không hợp lệ.' });
      }
      const patient = await clinicalStore.createPatient(body);
      res.status(201).json({ patient });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể tạo hồ sơ bệnh nhân.' });
    }
  });

  app.patch('/api/patients/:id', async (req, res) => {
    try {
      const patient = await clinicalStore.updatePatient(req.params.id, req.body ?? {});
      res.json({ patient });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể cập nhật hồ sơ bệnh nhân.' });
    }
  });

  // 3. Ingest reading -> 3-layer evaluation + alert ticket (WEB_DATA_SPEC Section 4)
  app.post('/api/readings', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.patient_id || typeof body.patient_id !== 'string') {
        return res.status(400).json({ error: 'Thiếu patient_id.' });
      }
      if (!body.metrics || typeof body.metrics !== 'object') {
        return res.status(400).json({ error: 'Thiếu dữ liệu chỉ số metrics.' });
      }
      const result = await clinicalStore.ingestReading(body);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Lỗi xử lý lượt đo sinh tồn.' });
    }
  });

  // 4. Replay sample readings (WEB_DATA_SPEC Section 4)
  app.post('/api/replay', async (req, res) => {
    try {
      const source = req.body?.source === 'csv' ? 'csv' : 'json';
      const result = await clinicalStore.replay(source);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lỗi replay dữ liệu mẫu.' });
    }
  });

  // 4b. Auto-simulation controls & 3-layer trace
  app.get('/api/simulation', (_req, res) => {
    res.json(vitalSimulator.getStatus());
  });

  app.post('/api/simulation/start', (req, res) => {
    const intervalMs = req.body?.interval_ms;
    res.json(vitalSimulator.start(typeof intervalMs === 'number' ? intervalMs : undefined));
  });

  app.post('/api/simulation/stop', (_req, res) => {
    res.json(vitalSimulator.stop());
  });

  app.post('/api/simulation/abnormal', async (req, res) => {
    try {
      const trace = await vitalSimulator.triggerAbnormal(req.body?.patient_id);
      res.status(201).json({ trace, status: vitalSimulator.getStatus() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể giả lập bất thường.' });
    }
  });

  app.post('/api/simulation/normal', async (req, res) => {
    try {
      const trace = await vitalSimulator.triggerNormal(req.body?.patient_id);
      res.status(201).json({ trace, status: vitalSimulator.getStatus() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể giả lập bình thường.' });
    }
  });

  // 5. Alert lifecycle ACK & RESOLVE (WEB_DATA_SPEC Section 4)
  app.post('/api/alerts/:id/ack', async (req, res) => {
    try {
      const alert = await clinicalStore.ackAlert(req.params.id, req.body?.actor);
      res.json({ alert });
    } catch (err) {
      sendAlertError(res, err);
    }
  });

  app.patch('/api/alerts/:id/status', async (req, res) => {
    try {
      const alert = await clinicalStore.setAlertStatus(req.params.id, req.body ?? {});
      res.json({ alert });
    } catch (err) {
      sendAlertError(res, err);
    }
  });

  app.post('/api/alerts/:id/resolve', async (req, res) => {
    try {
      const alert = await clinicalStore.setAlertStatus(req.params.id, { status: 'RESOLVED', note: req.body?.note });
      res.json({ alert });
    } catch (err) {
      sendAlertError(res, err);
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Không tìm thấy API.' });
  });

  // Vite middleware in development or static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`ANACARE server listening on http://0.0.0.0:${PORT}`);
    startMqttSubscriber();
    vitalSimulator.start();
  });
  server.on('close', () => {
    stopMqttSubscriber();
    vitalSimulator.stop();
  });
}

startServer().catch((err) => {
  console.error('Failed to start ANACARE server:', err);
  process.exit(1);
});
