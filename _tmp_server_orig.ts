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
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lá»—i táº£i dá»¯ liá»‡u há»‡ thá»‘ng.' });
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
      res.status(400).json({ error: err instanceof Error ? err.message : 'Cáº­p nháº­t cáº¥u hÃ¬nh tháº¥t báº¡i.' });
    }
  });

  // Patient management
  app.post('/api/patients', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.full_name || typeof body.full_name !== 'string' || !body.full_name.trim()) {
        return res.status(400).json({ error: 'Vui lÃ²ng nháº­p há» vÃ  tÃªn bá»‡nh nhÃ¢n.' });
      }
      if (!body.nguong_ca_nhan || typeof body.nguong_ca_nhan !== 'object') {
        return res.status(400).json({ error: 'Thiáº¿u cáº¥u hÃ¬nh ngÆ°á»¡ng sinh tá»“n cÃ¡ nhÃ¢n (nguong_ca_nhan).' });
      }
      const patient = await clinicalStore.createPatient(body);
      res.status(201).json({ patient });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'KhÃ´ng thá»ƒ táº¡o há»“ sÆ¡ bá»‡nh nhÃ¢n.' });
    }
  });

  app.patch('/api/patients/:id', async (req, res) => {
    try {
      const patient = await clinicalStore.updatePatient(req.params.id, req.body ?? {});
      res.json({ patient });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'KhÃ´ng thá»ƒ cáº­p nháº­t há»“ sÆ¡ bá»‡nh nhÃ¢n.' });
    }
  });

  // 3. Ingest reading -> 3-layer evaluation + alert ticket (WEB_DATA_SPEC Section 4)
  app.post('/api/readings', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.patient_id || typeof body.patient_id !== 'string') {
        return res.status(400).json({ error: 'Thiáº¿u patient_id.' });
      }
      if (!body.metrics || typeof body.metrics !== 'object') {
        return res.status(400).json({ error: 'Thiáº¿u dá»¯ liá»‡u chá»‰ sá»‘ metrics.' });
      }
      const result = await clinicalStore.ingestReading(body);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Lá»—i xá»­ lÃ½ lÆ°á»£t Ä‘o sinh tá»“n.' });
    }
  });

  // 4. Replay sample readings (WEB_DATA_SPEC Section 4)
  app.post('/api/replay', async (req, res) => {
    try {
      const source = req.body?.source === 'csv' ? 'csv' : 'json';
      const result = await clinicalStore.replay(source);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lá»—i replay dá»¯ liá»‡u máº«u.' });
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
      res.status(400).json({ error: err instanceof Error ? err.message : 'KhÃ´ng thá»ƒ giáº£ láº­p báº¥t thÆ°á»ng.' });
    }
  });

  app.post('/api/simulation/normal', async (req, res) => {
    try {
      const trace = await vitalSimulator.triggerNormal(req.body?.patient_id);
      res.status(201).json({ trace, status: vitalSimulator.getStatus() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'KhÃ´ng thá»ƒ giáº£ láº­p bÃ¬nh thÆ°á»ng.' });
    }
  });

  // 5. Alert lifecycle ACK & RESOLVE (WEB_DATA_SPEC Section 4)
  app.post('/api/alerts/:id/ack', async (req, res) => {
    try {
      const alert = await clinicalStore.ackAlert(req.params.id, req.body?.actor);
      res.json({ alert });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'KhÃ´ng tÃ¬m tháº¥y cáº£nh bÃ¡o.' });
    }
  });

  app.post('/api/alerts/:id/resolve', async (req, res) => {
    try {
      const alert = await clinicalStore.resolveAlert(req.params.id, req.body?.note);
      res.json({ alert });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'KhÃ´ng tÃ¬m tháº¥y cáº£nh bÃ¡o.' });
    }
  });

  // 6. Medical Examination History (Lá»‹ch sá»­ khÃ¡m bá»‡nh)
  app.get('/api/patients/:id/examinations', async (req, res) => {
    try {
      const examinations = await clinicalStore.getExaminations(req.params.id);
      res.json({ examinations });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lá»—i táº£i lá»‹ch sá»­ khÃ¡m bá»‡nh.' });
    }
  });

  app.post('/api/patients/:id/examinations', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.doctor_name || !body.diagnosis || !body.chief_complaint) {
        return res
          .status(400)
          .json({ error: 'Vui lÃ²ng nháº­p Ä‘áº§y Ä‘á»§ bÃ¡c sÄ© khÃ¡m, triá»‡u chá»©ng chÃ­nh vÃ  cháº©n Ä‘oÃ¡n.' });
      }
      const exam = await clinicalStore.createExamination(req.params.id, {
        visit_date: body.visit_date || new Date().toISOString(),
        visit_type: body.visit_type || 'OUTPATIENT',
        department: String(body.department || 'Khoa Ná»™i tá»•ng há»£p'),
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
      res.status(400).json({ error: err instanceof Error ? err.message : 'KhÃ´ng thá»ƒ lÆ°u phiáº¿u khÃ¡m bá»‡nh.' });
    }
  });

  // 7. Online Prescription Management (Cáº­p nháº­t Ä‘Æ¡n thuá»‘c trá»±c tuyáº¿n)
  app.get('/api/patients/:id/prescriptions', async (req, res) => {
    try {
      const prescriptions = await clinicalStore.getPrescriptions(req.params.id);
      res.json({ prescriptions });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Lá»—i táº£i Ä‘Æ¡n thuá»‘c.' });
    }
  });

  app.post('/api/patients/:id/prescriptions', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.prescribed_by || !body.diagnosis || !Array.isArray(body.medications) || body.medications.length === 0) {
        return res.status(400).json({
          error: 'Vui lÃ²ng nháº­p bÃ¡c sÄ© kÃª Ä‘Æ¡n, cháº©n Ä‘oÃ¡n vÃ  Ã­t nháº¥t 1 thuá»‘c trong Ä‘Æ¡n.',
        });
      }
      const prescription = await clinicalStore.createPrescription(req.params.id, {
        exam_id: body.exam_id || null,
        prescribed_by: String(body.prescribed_by),
        department: String(body.department || 'Khoa Ná»™i tá»•ng há»£p'),
        diagnosis: String(body.diagnosis),
        valid_until: body.valid_until || null,
        clinical_notes: String(body.clinical_notes || ''),
        medications: body.medications,
      });
      res.status(201).json({ prescription });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'KhÃ´ng thá»ƒ táº¡o Ä‘Æ¡n thuá»‘c trá»±c tuyáº¿n.' });
    }
  });

  app.patch('/api/prescriptions/:rxId', async (req, res) => {
    try {
      const body = req.body ?? {};
      const prescription = await clinicalStore.updatePrescription(req.params.rxId, body);
      res.json({ prescription });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'KhÃ´ng thá»ƒ cáº­p nháº­t Ä‘Æ¡n thuá»‘c.' });
    }
  });

  app.post('/api/prescriptions/:rxId/dispense', async (req, res) => {
    try {
      const prescription = await clinicalStore.dispensePrescription(req.params.rxId, req.body?.actor);
      res.json({ prescription });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'KhÃ´ng thá»ƒ xÃ¡c nháº­n cáº¥p phÃ¡t thuá»‘c.' });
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


