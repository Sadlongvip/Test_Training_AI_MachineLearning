import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './server/api.ts';
import { startMqttSubscriber, stopMqttSubscriber } from './server/mqtt.ts';
import { vitalSimulator } from './server/simulator.ts';
import { clinicalStore } from './server/store.ts';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  await clinicalStore.init();
  const app = createApiApp(clinicalStore, vitalSimulator);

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
