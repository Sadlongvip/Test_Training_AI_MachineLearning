import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { DEFAULT_MODEL, isGeminiAvailable } from './server/pipeline.ts';
import { vitalSimulator } from './server/simulator.ts';
import { clinicalStore } from './server/store.ts';
import { getSavedEvaluationResult, runEvaluation } from './server/evaluation/runner.ts';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  await clinicalStore.init();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // 1. Health check (WEB_DATA_SPEC Section 4)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      gemini_available: isGeminiAvailable(),
      model: DEFAULT_MODEL,
    });
  });

  // 2. Full Dashboard State (WEB_DATA_SPEC Section 4 + Exam History + Online Prescriptions)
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
      if (!body.nguong_ca_nhan || typeof body.nguong_ca_nhan !== 'object') {
        return res.status(400).json({ error: 'Thiếu cấu hình ngưỡng sinh tồn cá nhân (nguong_ca_nhan).' });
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
      res.status(404).json({ error: err instanceof Error ? err.message : 'Không tìm thấy cảnh báo.' });
    }
  });

  app.post('/api/alerts/:id/resolve', async (req, res) => {
    try {
      const alert = await clinicalStore.resolveAlert(req.params.id, req.body?.note);
      res.json({ alert });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Không tìm thấy cảnh báo.' });
    }
  });

  // 6. Medical Examination History (Lịch sử khám bệnh)
  app.get('/api/patients/:id/examinations', async (req, res) => {
    try {
      const examinations = await clinicalStore.getExaminations(req.params.id);
      res.json({ examinations });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lỗi tải lịch sử khám bệnh.' });
    }
  });

  app.post('/api/patients/:id/examinations', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.doctor_name || !body.diagnosis || !body.chief_complaint) {
        return res
          .status(400)
          .json({ error: 'Vui lòng nhập đầy đủ bác sĩ khám, triệu chứng chính và chẩn đoán.' });
      }
      const exam = await clinicalStore.createExamination(req.params.id, {
        visit_date: body.visit_date || new Date().toISOString(),
        visit_type: body.visit_type || 'OUTPATIENT',
        department: String(body.department || 'Khoa Nội tổng hợp'),
        doctor_name: String(body.doctor_name),
        chief_complaint: String(body.chief_complaint),
        clinical_findings: String(body.clinical_findings || ''),
        diagnosis: String(body.diagnosis),
        icd10_code: String(body.icd10_code || 'R69'),
        vital_snapshot:
          body.vital_snapshot && typeof body.vital_snapshot === 'object'
            ? body.vital_snapshot
            : undefined,
        treatment_plan: String(body.treatment_plan || ''),
        follow_up_date: body.follow_up_date || null,
        linked_rx_id: body.linked_rx_id || null,
      });
      res.status(201).json({ examination: exam });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể lưu phiếu khám bệnh.' });
    }
  });

  // 7. Online Prescription Management (Cập nhật đơn thuốc trực tuyến)
  app.get('/api/patients/:id/prescriptions', async (req, res) => {
    try {
      const prescriptions = await clinicalStore.getPrescriptions(req.params.id);
      res.json({ prescriptions });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lỗi tải đơn thuốc.' });
    }
  });

  app.post('/api/patients/:id/prescriptions', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.prescribed_by || !body.diagnosis || !Array.isArray(body.medications) || body.medications.length === 0) {
        return res.status(400).json({
          error: 'Vui lòng nhập bác sĩ kê đơn, chẩn đoán và ít nhất 1 thuốc trong đơn.',
        });
      }
      const prescription = await clinicalStore.createPrescription(req.params.id, {
        exam_id: body.exam_id || null,
        prescribed_by: String(body.prescribed_by),
        department: String(body.department || 'Khoa Nội tổng hợp'),
        diagnosis: String(body.diagnosis),
        valid_until: body.valid_until || null,
        clinical_notes: String(body.clinical_notes || ''),
        medications: body.medications,
      });
      res.status(201).json({ prescription });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể tạo đơn thuốc trực tuyến.' });
    }
  });

  app.patch('/api/prescriptions/:rxId', async (req, res) => {
    try {
      const body = req.body ?? {};
      const prescription = await clinicalStore.updatePrescription(req.params.rxId, body);
      res.json({ prescription });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể cập nhật đơn thuốc.' });
    }
  });

  app.post('/api/prescriptions/:rxId/dispense', async (req, res) => {
    try {
      const prescription = await clinicalStore.dispensePrescription(req.params.rxId, req.body?.actor);
      res.json({ prescription });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể xác nhận cấp phát thuốc.' });
    }
  });

  // 8. Evaluation (Rule-based vs ML-only vs Hybrid)
  app.get('/api/evaluation/results', (_req, res) => {
    const result = getSavedEvaluationResult();
    if (!result) {
      return res.status(404).json({ error: 'Chưa có kết quả đánh giá. Hãy chạy đánh giá trước.' });
    }
    res.json({ result });
  });

  app.post('/api/evaluation/run', (req, res) => {
    try {
      const seed = typeof req.body?.seed === 'number' ? req.body.seed : 20260407;
      const trainRatio = typeof req.body?.train_ratio === 'number' ? req.body.train_ratio : 0.7;
      const sequencesPerScenario = typeof req.body?.sequences_per_scenario === 'number' ? req.body.sequences_per_scenario : 6;
      const result = runEvaluation({ seed, trainRatio, sequencesPerScenario, regenerateDataset: true });
      res.json({ result });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lỗi chạy đánh giá.' });
    }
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VitalCare clinical server listening on http://0.0.0.0:${PORT}`);
    vitalSimulator.start();
  });
}

startServer().catch((err) => {
  console.error('Failed to start VitalCare server:', err);
  process.exit(1);
});


