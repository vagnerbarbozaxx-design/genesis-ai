// ============================================================
// Logger estruturado JSON — winston
// Todo log vai em formato {ts, level, msg, ...campos}
// ============================================================

import winston from 'winston';

const { combine, timestamp, json, errors } = winston.format;

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: combine(
    timestamp(),
    errors({ stack: true }),
    json()
  ),
  defaultMeta: { servico: 'genesis-api' },
  transports: [
    new winston.transports.Console(),
  ],
});
