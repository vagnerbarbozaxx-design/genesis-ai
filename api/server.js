// ============================================================
// GENESIS AI — API Node.js
// Webhooks WhatsApp/Instagram + backend do dashboard
// ============================================================

import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';

import { logger } from './services/logger.js';
import { pool, redis } from './services/memory.js';

import whatsappRouter from './routes/whatsapp.js';
import instagramRouter from './routes/instagram.js';
import dashboardRouter from './routes/dashboard.js';
import authRouter from './routes/auth.js';

const app = express();
const PORT = process.env.API_PORT || 3000;

// ---- Middlewares ----
app.use(helmet());
app.use(cors({ origin: true, credentials: true }));

// Webhooks Meta exigem raw body para validação de assinatura
app.use('/webhook', express.json({
  verify: (req, _res, buf) => { req.rawBody = buf; }
}));
app.use(express.json({ limit: '5mb' }));

// Rate limit global (proteção básica)
app.use(rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
}));

// Logging de cada request (estruturado)
app.use((req, _res, next) => {
  logger.info({
    msg: 'http_request',
    method: req.method,
    path: req.path,
    ip: req.ip,
  });
  next();
});

// ---- Healthcheck ----
app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    await redis.ping();
    res.json({ status: 'ok', tempo: new Date().toISOString() });
  } catch (err) {
    logger.error({ msg: 'healthcheck_falhou', err: err.message });
    res.status(503).json({ status: 'erro', erro: err.message });
  }
});

// ---- Rotas ----
app.use('/webhook/whatsapp', whatsappRouter);
app.use('/webhook/instagram', instagramRouter);
app.use('/api/auth', authRouter);
app.use('/api/dashboard', dashboardRouter);

// ---- Tratamento de erro global ----
app.use((err, _req, res, _next) => {
  logger.error({ msg: 'erro_nao_tratado', erro: err.message, stack: err.stack });
  res.status(500).json({ erro: 'erro_interno' });
});

// ---- 404 ----
app.use((_req, res) => {
  res.status(404).json({ erro: 'rota_nao_encontrada' });
});

// ---- Start ----
app.listen(PORT, () => {
  logger.info({ msg: 'api_iniciada', porta: PORT, env: process.env.NODE_ENV });
});

// Encerramento gracioso
const shutdown = async (sig) => {
  logger.info({ msg: 'encerrando', sinal: sig });
  await pool.end().catch(() => {});
  await redis.quit().catch(() => {});
  process.exit(0);
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
