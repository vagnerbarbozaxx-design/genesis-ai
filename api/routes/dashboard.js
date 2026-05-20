// ============================================================
// Dashboard backend — endpoints consumidos pelo React
// Tudo protegido por JWT + escopo de clínica
// ============================================================

import express from 'express';
import { pool } from '../services/memory.js';
import { autenticar, escopoClinica } from './auth.js';
import { enviarTexto } from '../services/whatsapp-meta.js';
import { logger } from '../services/logger.js';

const router = express.Router();

router.use(autenticar);

// ---- Métricas (cards do dashboard) ----
router.get('/:clinicaId/metricas', escopoClinica, async (req, res) => {
  const { clinicaId } = req.params;
  const { rows: hoje } = await pool.query(
    `SELECT * FROM metricas_diarias WHERE clinica_id = $1 AND data = CURRENT_DATE LIMIT 1`,
    [clinicaId]
  );
  const { rows: ultimos30 } = await pool.query(
    `SELECT
      COALESCE(SUM(leads_novos), 0)              AS leads_novos,
      COALESCE(SUM(agendamentos_criados), 0)     AS agendamentos,
      COALESCE(SUM(no_shows), 0)                 AS no_shows,
      COALESCE(AVG(conversao_lead_agendamento), 0) AS conversao_media
     FROM metricas_diarias
     WHERE clinica_id = $1 AND data >= CURRENT_DATE - INTERVAL '30 days'`,
    [clinicaId]
  );
  const { rows: funil } = await pool.query(
    `SELECT * FROM v_funil_30d WHERE clinica_id = $1`,
    [clinicaId]
  );

  res.json({
    hoje: hoje[0] || {},
    ultimos_30_dias: ultimos30[0],
    funil: funil[0] || { novos: 0, qualificados: 0, agendados: 0, clientes: 0, perdidos: 0 },
  });
});

// ---- Conversas (lista paginada) ----
router.get('/:clinicaId/conversas', escopoClinica, async (req, res) => {
  const { clinicaId } = req.params;
  const limite = Math.min(parseInt(req.query.limite) || 50, 200);
  const offset = parseInt(req.query.offset) || 0;
  const { rows } = await pool.query(
    `SELECT * FROM v_leads_resumo
     WHERE clinica_id = $1
     ORDER BY ultimo_contato DESC NULLS LAST
     LIMIT $2 OFFSET $3`,
    [clinicaId, limite, offset]
  );
  res.json({ conversas: rows, paginacao: { limite, offset } });
});

// ---- Conversa individual (histórico completo de 1 lead) ----
router.get('/:clinicaId/conversas/:leadId', escopoClinica, async (req, res) => {
  const { clinicaId, leadId } = req.params;
  const { rows: lead } = await pool.query(
    `SELECT * FROM leads WHERE id = $1 AND clinica_id = $2`,
    [leadId, clinicaId]
  );
  if (!lead[0]) return res.status(404).json({ erro: 'lead_nao_encontrado' });

  const { rows: mensagens } = await pool.query(
    `SELECT * FROM conversas WHERE lead_id = $1 ORDER BY criado_em ASC`,
    [leadId]
  );

  res.json({ lead: lead[0], mensagens });
});

// ---- Humano assume conversa e envia mensagem manual ----
router.post('/:clinicaId/conversas/:leadId/mensagem', escopoClinica, async (req, res) => {
  const { clinicaId, leadId } = req.params;
  const { texto } = req.body || {};
  if (!texto) return res.status(400).json({ erro: 'texto_obrigatorio' });

  const { rows: c } = await pool.query(
    `SELECT c.whatsapp_phone_id, l.telefone
     FROM clinicas c JOIN leads l ON l.clinica_id = c.id
     WHERE c.id = $1 AND l.id = $2`,
    [clinicaId, leadId]
  );
  if (!c[0]) return res.status(404).json({ erro: 'nao_encontrado' });

  await enviarTexto({
    phone_id: c[0].whatsapp_phone_id,
    token: process.env.META_WHATSAPP_TOKEN,
    para: c[0].telefone.replace('+', ''),
    texto,
  });

  await pool.query(
    `INSERT INTO conversas (lead_id, clinica_id, canal, direcao, conteudo, enviado_por, usuario_id)
     VALUES ($1, $2, 'whatsapp', 'enviada', $3, 'humano', $4)`,
    [leadId, clinicaId, texto, req.usuario.sub]
  );

  logger.info({ msg: 'humano_enviou', clinica_id: clinicaId, lead_id: leadId, usuario_id: req.usuario.sub });
  res.json({ ok: true });
});

// ---- Agendamentos ----
router.get('/:clinicaId/agendamentos', escopoClinica, async (req, res) => {
  const { clinicaId } = req.params;
  const { rows } = await pool.query(
    `SELECT a.*, l.nome AS lead_nome, l.telefone
     FROM agendamentos a JOIN leads l ON l.id = a.lead_id
     WHERE a.clinica_id = $1 AND a.data_hora >= CURRENT_DATE - INTERVAL '7 days'
     ORDER BY a.data_hora ASC`,
    [clinicaId]
  );
  res.json({ agendamentos: rows });
});

// ---- Leads (Kanban) ----
router.get('/:clinicaId/leads', escopoClinica, async (req, res) => {
  const { clinicaId } = req.params;
  const { rows } = await pool.query(
    `SELECT * FROM v_leads_resumo WHERE clinica_id = $1 ORDER BY ultimo_contato DESC NULLS LAST LIMIT 500`,
    [clinicaId]
  );
  res.json({ leads: rows });
});

// ---- Configurações ----
router.get('/:clinicaId/config', escopoClinica, async (req, res) => {
  const { clinicaId } = req.params;
  const { rows } = await pool.query(
    `SELECT id, nome, prompt_overrides, procedimentos, horarios, profissionais,
            formas_pagamento, diferenciais, nome_recepcionista
     FROM clinicas WHERE id = $1`,
    [clinicaId]
  );
  res.json(rows[0] || {});
});

router.put('/:clinicaId/config', escopoClinica, async (req, res) => {
  const { clinicaId } = req.params;
  const c = req.body || {};
  await pool.query(
    `UPDATE clinicas SET
      nome = COALESCE($2, nome),
      prompt_overrides = COALESCE($3, prompt_overrides),
      procedimentos = COALESCE($4, procedimentos),
      horarios = COALESCE($5, horarios),
      profissionais = COALESCE($6, profissionais),
      formas_pagamento = COALESCE($7, formas_pagamento),
      diferenciais = COALESCE($8, diferenciais),
      nome_recepcionista = COALESCE($9, nome_recepcionista)
     WHERE id = $1`,
    [clinicaId, c.nome, c.prompt_overrides, c.procedimentos, c.horarios, c.profissionais,
     c.formas_pagamento, c.diferenciais, c.nome_recepcionista]
  );
  res.json({ ok: true });
});

export default router;
