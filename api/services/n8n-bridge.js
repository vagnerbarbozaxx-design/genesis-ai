// ============================================================
// Bridge — encaminha mensagens recebidas para o workflow n8n principal
// Mantemos a lógica de orquestração no n8n (visual, fácil de ajustar)
// ============================================================

import axios from 'axios';
import { logger } from './logger.js';

const N8N_BASE = `${process.env.N8N_PROTOCOL || 'http'}://${process.env.N8N_HOST}:${process.env.N8N_PORT || 5678}`;
const WEBHOOK_PATH = '/webhook/genesis/mensagem-recebida';

export async function enfileirar(payload) {
  try {
    await axios.post(`${N8N_BASE}${WEBHOOK_PATH}`, payload, {
      timeout: 5000,
      headers: { 'Content-Type': 'application/json' },
    });
    logger.info({ msg: 'n8n_enfileirado', canal: payload.canal, lead_id: payload.lead_id });
  } catch (err) {
    logger.error({ msg: 'n8n_erro_enfileirar', erro: err.message });
    throw err;
  }
}
