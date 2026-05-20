// ============================================================
// Wrapper LLM via OpenRouter (DeepSeek V4 Pro principal, V4 Flash fallback)
// Compatível com qualquer modelo OpenAI-style — basta trocar LLM_MODEL_*
// ============================================================

import axios from 'axios';
import fs from 'fs/promises';
import path from 'path';
import { logger } from './logger.js';

const BASE_URL = process.env.LLM_BASE_URL || 'https://openrouter.ai/api/v1';
const API_KEY  = process.env.OPENROUTER_API_KEY;
const MODELO_PRINCIPAL = process.env.LLM_MODEL_PRINCIPAL || 'deepseek/deepseek-v4-pro';
const MODELO_FALLBACK  = process.env.LLM_MODEL_FALLBACK  || 'deepseek/deepseek-v4-flash';

let promptMestre = null;
let promptGuardrails = null;

async function carregarPrompts() {
  if (promptMestre && promptGuardrails) return;
  const dir = '/prompts';
  promptMestre     = await fs.readFile(path.join(dir, 'recepcionista-master.md'), 'utf-8');
  promptGuardrails = await fs.readFile(path.join(dir, 'seguranca-guardrails.md'), 'utf-8');
}

/** Substitui {{VAR}} no prompt com dados da clínica */
function preencherVariaveis(template, clinica, contexto = {}) {
  const procs = clinica.procedimentos || [];
  const procedimentos = procs
    .map(p => `${p.nome} (R$ ${p.preco_min}-${p.preco_max}, ${p.duracao_min}min)`).join('; ');

  // Lista detalhada como bullet list — facilita o modelo "ver" o catálogo
  const listaDetalhada = procs.length === 0
    ? '⚠️ NENHUM procedimento cadastrado. Esta clínica oferece apenas CONSULTA. NÃO ofereça nenhum procedimento estético, dental ou cirúrgico.'
    : procs.map((p, i) =>
        `${i + 1}. **${p.nome}** — R$ ${p.preco_min}${p.preco_max && p.preco_max !== p.preco_min ? ` a R$ ${p.preco_max}` : ''}` +
        (p.duracao_min ? ` (${p.duracao_min}min)` : '')
      ).join('\n');

  const profissionais = (clinica.profissionais || []).map(p => p.nome || p).join(', ');
  const horarios = JSON.stringify(clinica.horarios || {});
  const pagamentos = (clinica.formas_pagamento || []).join(', ');
  const diferenciais = (clinica.diferenciais || []).join(' | ');
  const overrides = clinica.prompt_overrides || {};
  const overridesJson = JSON.stringify(overrides, null, 2);
  const segmento = clinica.segmento || 'estetica';
  const espMedicaLine = segmento === 'medicina' && clinica.especialidade_medica
    ? `**Especialidade:** ${clinica.especialidade_medica}.`
    : '';

  // Convênios extraídos explicitamente do prompt_overrides
  const convenios = overrides.convenios || overrides.convenios_aceitos || [];
  const conveniosLine = convenios.length === 0
    ? '🚫 Esta clínica **NÃO aceita convênio** — só atende particular ou reembolso. Se perguntarem se aceita plano X, responda: "Atendemos apenas particular ou com reembolso depois — quer mais informações sobre como fazer o reembolso?"'
    : `✅ **Aceita estes convênios (e SOMENTE estes):** ${convenios.join(', ')}.`;

  const preparoConsulta = overrides.preparo_consulta
    || (segmento === 'medicina' ? 'Levar exames anteriores e lista de medicamentos em uso.' : 'Vir com o rosto/pele limpo, sem maquiagem.');

  return template
    .replaceAll('{{NOME_CLINICA}}', clinica.nome || '')
    .replaceAll('{{TIPO_CLINICA}}', clinica.tipo_clinica || 'estética')
    .replaceAll('{{SEGMENTO}}', segmento)
    .replaceAll('{{ESPECIALIDADE_MEDICA_LINE}}', espMedicaLine)
    .replaceAll('{{ENDERECO}}', clinica.endereco || '')
    .replaceAll('{{NOME_RECEPCIONISTA}}', clinica.nome_recepcionista || 'Sofia')
    .replaceAll('{{LISTA_PROCEDIMENTOS_DETALHADA}}', listaDetalhada)
    .replaceAll('{{LISTA_PROCEDIMENTOS}}', procedimentos)
    .replaceAll('{{TABELA_PRECOS}}', procedimentos)
    .replaceAll('{{CONVENIOS_LINE}}', conveniosLine)
    .replaceAll('{{PREPARO_CONSULTA}}', preparoConsulta)
    .replaceAll('{{PROFISSIONAIS}}', profissionais)
    .replaceAll('{{HORARIOS_FUNCIONAMENTO}}', horarios)
    .replaceAll('{{PAGAMENTOS}}', pagamentos)
    .replaceAll('{{DIFERENCIAIS_CLINICA}}', diferenciais)
    .replaceAll('{{TELEFONE_EMERGENCIA}}', clinica.telefone_emergencia || '')
    .replaceAll('{{NOME_PROFISSIONAL}}', profissionais.split(',')[0] || 'a profissional')
    .replaceAll('{{PROMPT_OVERRIDES}}', overridesJson)
    .replaceAll('{{HISTORICO}}', contexto.historico_resumo || '')
    .replaceAll('{{PERFIL_LEAD}}', contexto.perfil_lead || '')
    .replaceAll('{{REVIEWS_CLINICA}}', contexto.reviews || '')
    .replaceAll('{{DESCONTOS_AUTORIZADOS}}', JSON.stringify(overrides.descontos_autorizados || []));
}

/** Chamada principal */
export async function gerarResposta({ clinica, lead, historico, mensagemAtual }) {
  await carregarPrompts();

  const contexto = {
    perfil_lead: `Nome: ${lead.nome || 'desconhecido'} | Estado: ${lead.estado} | Tags: ${(lead.tags || []).join(',')} | Procedimento interesse: ${lead.procedimento_interesse || 'n/a'} | Notas: ${lead.notas_humano || 'nenhuma'}`,
    historico_resumo: '',
  };

  const systemPrompt = preencherVariaveis(
    `${promptGuardrails}\n\n---\n\n${promptMestre}`,
    clinica,
    contexto
  );

  // Histórico vira mensagens user/assistant (formato OpenAI)
  const messages = [
    { role: 'system', content: systemPrompt },
    ...historico.map(m => ({
      role: m.direcao === 'recebida' ? 'user' : 'assistant',
      content: m.conteudo,
    })),
    { role: 'user', content: mensagemAtual },
  ];

  return chamarComFallback({ messages, clinica_id: clinica.id });
}

/** Tenta modelo principal (2048 tokens), fallback (2048), depois RESPOSTA SEGURA hardcoded. */
async function chamarComFallback({ messages, clinica_id }) {
  // 2048 tokens em vez de 1024 — JSON estruturado em PT-BR usa mais espaço.
  // Resolve a maior parte dos "json_invalido por truncamento" que vimos antes.
  const tentativas = [
    { modelo: MODELO_PRINCIPAL, max_tokens: 2048, timeout_ms: 30000 },
    { modelo: MODELO_FALLBACK,  max_tokens: 2048, timeout_ms: 25000 },
  ];

  let ultimoErro = null;
  for (const t of tentativas) {
    for (let n = 0; n < 3; n++) {
      try {
        const t0 = Date.now();
        const { data } = await axios.post(`${BASE_URL}/chat/completions`, {
          model: t.modelo,
          messages,
          max_tokens: t.max_tokens,
          response_format: { type: 'json_object' },
        }, {
          headers: {
            Authorization: `Bearer ${API_KEY}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://genesisai.com.br',
            'X-Title': 'Genesis AI',
          },
          timeout: t.timeout_ms,
        });

        const texto = data.choices?.[0]?.message?.content || '';
        const usage = data.usage || {};
        const dur = Date.now() - t0;
        logger.info({
          msg: 'llm_ok', clinica_id, modelo: t.modelo, tentativa: n + 1,
          input_tokens: usage.prompt_tokens, output_tokens: usage.completion_tokens,
          duracao_ms: dur,
        });

        const parsed = extrairJSON(texto);
        if (!parsed) throw new Error('json_invalido');

        parsed._meta = {
          modelo: t.modelo,
          input_tokens: usage.prompt_tokens,
          output_tokens: usage.completion_tokens,
          duracao_ms: dur,
        };
        return parsed;
      } catch (err) {
        ultimoErro = err;
        const status = err.response?.status || 0;
        const transitorio = status === 429 || status === 529 || status >= 500 || err.code === 'ECONNABORTED';
        logger.warn({
          msg: 'llm_falhou', clinica_id, modelo: t.modelo, tentativa: n + 1,
          erro: err.message, status, transitorio,
          detalhe: err.response?.data,
        });
        if (!transitorio && err.message !== 'json_invalido') break;
        await dormir(2 ** n * 1000);
      }
    }
  }

  // 3ª linha de defesa: nenhuma resposta deve cair no vazio.
  // Detecta sinais de urgência médica na mensagem do lead.
  const ultimaMsg = (messages[messages.length - 1]?.content || '').toLowerCase();
  const urgencia = /\b(dor no peito|falta de ar|sangra(ndo|mento)|press(ao|ão).*(alta|baixa)|desmaio|tontura forte|18 ?x ?11|17 ?x ?10|19 ?x ?|conv[uú]ls(ao|ão|ões)|alergia.*grave|inch(ou|ado|aço)|reaç(ao|ão).*alérgica|n[aã]o consigo respirar)\b/i.test(ultimaMsg);

  logger.error({
    msg: 'llm_fallback_hardcoded_acionado', clinica_id,
    urgencia_detectada: urgencia,
    erro: ultimoErro?.message,
  });

  if (urgencia) {
    return {
      mensagem_cliente:
        '⚠️ Recebi sua mensagem e ela parece urgente. Por favor, ligue agora para o SAMU (192) ou procure o pronto-socorro mais próximo. ' +
        '\n\n---\n\nA equipe da clínica foi avisada e vai entrar em contato com você em instantes.',
      estado_lead: 'novo',
      score_intencao: 100,
      tags: ['fallback_hardcoded', 'urgencia_detectada'],
      acoes: [{
        tipo: 'escalar_humano', urgencia: 'alta',
        motivo: 'llm_falhou_em_urgencia',
        resumo: 'LLM falhou ao processar mensagem com sinal de urgência médica. Resposta padrão enviada.',
        sugestao_resposta: 'Contatar paciente imediatamente para confirmar que recebeu orientação e saber o estado atual.',
      }],
      proxima_etapa: 'acolhimento',
      _meta: { modelo: 'fallback_hardcoded_urgencia', input_tokens: 0, output_tokens: 0 },
    };
  }

  return {
    mensagem_cliente:
      'Recebi sua mensagem 💛 A equipe da clínica já foi avisada e vai te responder em instantes. ' +
      '\n\n---\n\nSe for urgência médica, por favor ligue para o SAMU (192) ou procure pronto-socorro.',
    estado_lead: 'novo',
    score_intencao: 50,
    tags: ['fallback_hardcoded'],
    acoes: [{
      tipo: 'escalar_humano', urgencia: 'media',
      motivo: 'llm_falhou',
      resumo: 'LLM falhou em ambos modelos. Mensagem padrão enviada ao paciente.',
      sugestao_resposta: 'Responder manualmente quando possível.',
    }],
    proxima_etapa: 'acolhimento',
    _meta: { modelo: 'fallback_hardcoded', input_tokens: 0, output_tokens: 0 },
  };
}

/** Extrai JSON do texto (mesmo com markdown ao redor) */
function extrairJSON(texto) {
  const limpo = texto.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
  try { return JSON.parse(limpo); } catch {}
  const m = limpo.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

const dormir = (ms) => new Promise(r => setTimeout(r, ms));
