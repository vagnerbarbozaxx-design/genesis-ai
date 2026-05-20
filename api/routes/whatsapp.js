// ============================================================
// Webhook WhatsApp (Meta Cloud API)
// GET  -> verificação inicial do webhook
// POST -> recebe mensagens (valida assinatura, enfileira em n8n)
// ============================================================

import express from 'express';
import { logger } from '../services/logger.js';
import { validarAssinatura, parsearWebhook } from '../services/whatsapp-meta.js';
import { identificarClinica, upsertLead, salvarMensagem } from '../services/memory.js';
import { enfileirar } from '../services/n8n-bridge.js';

const router = express.Router();

// ---- Verificação inicial (GET) ----
router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.META_VERIFY_TOKEN) {
    logger.info({ msg: 'webhook_whatsapp_verificado' });
    return res.status(200).send(challenge);
  }
  logger.warn({ msg: 'webhook_whatsapp_verificacao_falhou', token });
  return res.sendStatus(403);
});

// ---- Recebimento de mensagens (POST) ----
router.post('/', async (req, res) => {
  // 1. Valida assinatura HMAC
  const signature = req.header('x-hub-signature-256');
  if (!validarAssinatura(req.rawBody, signature)) {
    logger.warn({ msg: 'webhook_assinatura_invalida' });
    return res.sendStatus(401);
  }

  // 2. Responde 200 IMEDIATAMENTE (Meta exige <5s)
  res.sendStatus(200);

  // 3. Processa em background
  try {
    const mensagens = parsearWebhook(req.body);
    for (const m of mensagens) {
      await processarMensagem(m);
    }
  } catch (err) {
    logger.error({ msg: 'webhook_processamento_erro', erro: err.message, stack: err.stack });
  }
});

async function processarMensagem(m) {
  // Identifica a clínica pelo phone_id (multi-tenant)
  const clinica = await identificarClinica({ whatsapp_phone_id: m.phone_id });
  if (!clinica) {
    logger.warn({ msg: 'clinica_nao_encontrada', phone_id: m.phone_id });
    return;
  }

  // Upsert lead
  const telefone = '+' + m.de.replace(/\D/g, '');
  const lead = await upsertLead({
    clinica_id: clinica.id,
    telefone,
    nome: m.nome_contato,
    origem: 'whatsapp',
  });

  // Salva mensagem recebida
  await salvarMensagem({
    lead_id: lead.id,
    clinica_id: clinica.id,
    canal: 'whatsapp',
    direcao: 'recebida',
    conteudo: m.texto || '',
    midia_url: m.midia?.link,
    midia_tipo: m.midia ? m.tipo : null,
    metadados: { message_id: m.message_id, timestamp: m.timestamp },
  });

  // Enfileira no n8n pra orquestrar Claude + ações
  await enfileirar({
    canal: 'whatsapp',
    clinica_id: clinica.id,
    lead_id: lead.id,
    mensagem: m.texto || '[mídia]',
    message_id: m.message_id,
  });
}

export default router;
