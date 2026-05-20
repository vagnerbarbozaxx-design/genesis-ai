// ============================================================
// Meta WhatsApp Cloud API — enviar mensagens, mídia, templates
// + validação de assinatura webhook
// ============================================================

import axios from 'axios';
import crypto from 'crypto';
import { logger } from './logger.js';

const META_API = 'https://graph.facebook.com/v21.0';

/** Valida assinatura HMAC-SHA256 enviada no header X-Hub-Signature-256 */
export function validarAssinatura(rawBody, signature, appSecret = process.env.META_APP_SECRET) {
  if (!signature || !appSecret) return false;
  const esperada = 'sha256=' + crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');
  // timingSafeEqual exige buffers do mesmo tamanho
  if (signature.length !== esperada.length) return false;
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(esperada));
}

/** Envia mensagem de texto */
export async function enviarTexto({ phone_id, token, para, texto }) {
  const url = `${META_API}/${phone_id}/messages`;
  try {
    const { data } = await axios.post(url, {
      messaging_product: 'whatsapp',
      to: para,
      type: 'text',
      text: { body: texto, preview_url: true },
    }, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 10000,
    });
    logger.info({ msg: 'whatsapp_enviado', para, message_id: data.messages?.[0]?.id });
    return data;
  } catch (err) {
    logger.error({ msg: 'whatsapp_erro_envio', para, erro: err.response?.data || err.message });
    throw err;
  }
}

/** Envia mídia (imagem, vídeo, documento) por URL pública */
export async function enviarMidia({ phone_id, token, para, tipo, url, caption }) {
  const endpoint = `${META_API}/${phone_id}/messages`;
  const body = {
    messaging_product: 'whatsapp',
    to: para,
    type: tipo,           // image | video | audio | document
    [tipo]: { link: url, caption },
  };
  const { data } = await axios.post(endpoint, body, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 15000,
  });
  return data;
}

/** Envia template (necessário pra abrir conversa fora da janela 24h) */
export async function enviarTemplate({ phone_id, token, para, template_name, idioma = 'pt_BR', componentes = [] }) {
  const url = `${META_API}/${phone_id}/messages`;
  const { data } = await axios.post(url, {
    messaging_product: 'whatsapp',
    to: para,
    type: 'template',
    template: { name: template_name, language: { code: idioma }, components: componentes },
  }, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10000,
  });
  return data;
}

/** Marca mensagem como lida */
export async function marcarLida({ phone_id, token, message_id }) {
  const url = `${META_API}/${phone_id}/messages`;
  await axios.post(url, {
    messaging_product: 'whatsapp',
    status: 'read',
    message_id,
  }, { headers: { Authorization: `Bearer ${token}` } });
}

/** Parser do payload de webhook — extrai mensagens com formato canônico */
export function parsearWebhook(body) {
  const mensagens = [];
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const phone_id = v.metadata?.phone_number_id;
      for (const m of v.messages || []) {
        mensagens.push({
          phone_id,
          message_id: m.id,
          de: m.from,
          tipo: m.type,
          texto: m.text?.body,
          midia: m.image || m.video || m.audio || m.document,
          timestamp: m.timestamp,
          nome_contato: v.contacts?.[0]?.profile?.name,
        });
      }
    }
  }
  return mensagens;
}
