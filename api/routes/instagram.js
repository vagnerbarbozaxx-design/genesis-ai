// ============================================================
// Webhook Instagram (Graph API)
// Mesmo padrão do WhatsApp: GET verifica, POST processa
// ============================================================

import express from 'express';
import { logger } from '../services/logger.js';
import { validarAssinatura } from '../services/whatsapp-meta.js';
import { parsearWebhook } from '../services/instagram.js';
import { identificarClinica, upsertLead, salvarMensagem } from '../services/memory.js';
import { enfileirar } from '../services/n8n-bridge.js';

const router = express.Router();

router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token === process.env.META_VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

router.post('/', async (req, res) => {
  const signature = req.header('x-hub-signature-256');
  if (!validarAssinatura(req.rawBody, signature)) {
    logger.warn({ msg: 'instagram_assinatura_invalida' });
    return res.sendStatus(401);
  }
  res.sendStatus(200);

  try {
    const mensagens = parsearWebhook(req.body);
    for (const m of mensagens) {
      const clinica = await identificarClinica({ instagram_page_id: m.page_id });
      if (!clinica) continue;

      const lead = await upsertLead({
        clinica_id: clinica.id,
        instagram_handle: m.igsid,
        origem: 'instagram',
      });

      await salvarMensagem({
        lead_id: lead.id,
        clinica_id: clinica.id,
        canal: 'instagram',
        direcao: 'recebida',
        conteudo: m.texto || '',
        metadados: { message_id: m.message_id, igsid: m.igsid, timestamp: m.timestamp },
      });

      await enfileirar({
        canal: 'instagram',
        clinica_id: clinica.id,
        lead_id: lead.id,
        mensagem: m.texto || '[mídia]',
        message_id: m.message_id,
        igsid: m.igsid,
      });
    }
  } catch (err) {
    logger.error({ msg: 'instagram_erro_processamento', erro: err.message });
  }
});

export default router;
