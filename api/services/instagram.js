// ============================================================
// Instagram Graph API — DMs
// ============================================================

import axios from 'axios';
import { logger } from './logger.js';

const META_API = 'https://graph.facebook.com/v21.0';

/** Envia DM via Instagram Graph API (Send Message endpoint) */
export async function enviarDM({ page_id, token, igsid, texto }) {
  const url = `${META_API}/${page_id}/messages`;
  try {
    const { data } = await axios.post(url, {
      recipient: { id: igsid },
      message: { text: texto },
      messaging_type: 'RESPONSE',
    }, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 10000,
    });
    logger.info({ msg: 'instagram_dm_enviado', igsid, message_id: data.message_id });
    return data;
  } catch (err) {
    logger.error({ msg: 'instagram_dm_erro', igsid, erro: err.response?.data || err.message });
    throw err;
  }
}

/** Parser de webhook do Instagram Messenger */
export function parsearWebhook(body) {
  const mensagens = [];
  for (const entry of body.entry || []) {
    const page_id = entry.id;
    for (const msg of entry.messaging || []) {
      if (!msg.message || msg.message.is_echo) continue;
      mensagens.push({
        page_id,
        message_id: msg.message.mid,
        igsid: msg.sender.id,
        texto: msg.message.text,
        timestamp: msg.timestamp,
      });
    }
  }
  return mensagens;
}
