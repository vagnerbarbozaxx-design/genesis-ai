// ============================================================
// Memória persistente: Postgres (CRM, conversas) + Redis (sessão, cache)
// ============================================================

import pg from 'pg';
import Redis from 'ioredis';
import { logger } from './logger.js';

// ---- Postgres ----
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
});

pool.on('error', (err) => {
  logger.error({ msg: 'postgres_pool_erro', erro: err.message });
});

// ---- Redis ----
export const redis = new Redis(process.env.REDIS_URL, {
  maxRetriesPerRequest: 3,
});

redis.on('error', (err) => {
  logger.error({ msg: 'redis_erro', erro: err.message });
});

// ============================================================
// Helpers de domínio
// ============================================================

/** Identifica clínica pelo phone_id da Meta ou page_id do Instagram */
export async function identificarClinica({ whatsapp_phone_id, instagram_page_id }) {
  const cache_key = `clinica:${whatsapp_phone_id || instagram_page_id}`;
  const cached = await redis.get(cache_key);
  if (cached) return JSON.parse(cached);

  const filtro = whatsapp_phone_id
    ? { campo: 'whatsapp_phone_id', valor: whatsapp_phone_id }
    : { campo: 'instagram_page_id', valor: instagram_page_id };

  const { rows } = await pool.query(
    `SELECT * FROM clinicas WHERE ${filtro.campo} = $1 AND ativo = true LIMIT 1`,
    [filtro.valor]
  );
  if (!rows[0]) return null;

  await redis.setex(cache_key, 300, JSON.stringify(rows[0])); // cache 5min
  return rows[0];
}

/** Encontra ou cria lead pelo (clinica_id, telefone) */
export async function upsertLead({ clinica_id, telefone, instagram_handle, nome, origem }) {
  const chave = telefone || instagram_handle;
  if (!chave) throw new Error('upsertLead: telefone ou instagram_handle obrigatório');

  const campo = telefone ? 'telefone' : 'instagram_handle';
  const { rows: existente } = await pool.query(
    `SELECT * FROM leads WHERE clinica_id = $1 AND ${campo} = $2 LIMIT 1`,
    [clinica_id, chave]
  );

  if (existente[0]) {
    await pool.query(
      `UPDATE leads SET ultimo_contato = NOW() WHERE id = $1`,
      [existente[0].id]
    );
    return existente[0];
  }

  const { rows: novo } = await pool.query(
    `INSERT INTO leads (clinica_id, telefone, instagram_handle, nome, origem)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [clinica_id, telefone, instagram_handle, nome, origem]
  );
  return novo[0];
}

/** Salva mensagem recebida ou enviada */
export async function salvarMensagem({
  lead_id, clinica_id, canal, direcao, conteudo, midia_url, midia_tipo, metadados, enviado_por, usuario_id,
}) {
  const { rows } = await pool.query(
    `INSERT INTO conversas
     (lead_id, clinica_id, canal, direcao, conteudo, midia_url, midia_tipo, metadados, enviado_por, usuario_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    [lead_id, clinica_id, canal, direcao, conteudo, midia_url, midia_tipo, metadados || {}, enviado_por || 'agente', usuario_id]
  );
  return rows[0];
}

/** Recupera últimas N mensagens do lead, ordem cronológica */
export async function historicoConversa(lead_id, limite = 20) {
  const { rows } = await pool.query(
    `SELECT direcao, conteudo, criado_em
     FROM conversas WHERE lead_id = $1
     ORDER BY criado_em DESC LIMIT $2`,
    [lead_id, limite]
  );
  return rows.reverse();
}

/** Atualiza estado/score/tags do lead após resposta do Claude */
export async function atualizarLead(lead_id, { estado, score_intencao, tags, procedimento_interesse, nome }) {
  const campos = [];
  const valores = [];
  let i = 1;
  if (estado)                { campos.push(`estado = $${i++}`);                valores.push(estado); }
  if (score_intencao != null){ campos.push(`score_intencao = $${i++}`);        valores.push(score_intencao); }
  if (tags)                  { campos.push(`tags = $${i++}`);                  valores.push(tags); }
  if (procedimento_interesse){ campos.push(`procedimento_interesse = $${i++}`);valores.push(procedimento_interesse); }
  if (nome)                  { campos.push(`nome = $${i++}`);                  valores.push(nome); }
  if (!campos.length) return;

  valores.push(lead_id);
  await pool.query(
    `UPDATE leads SET ${campos.join(', ')} WHERE id = $${i}`,
    valores
  );
}
