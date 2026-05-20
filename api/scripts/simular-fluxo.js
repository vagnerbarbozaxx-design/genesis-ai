// ============================================================
// Simulador de operação real — gera mensagens, processa pelo LLM,
// salva no banco. O dashboard mostra ao vivo (refresh a cada 15s).
// Roda dentro do container API (tem acesso ao Postgres e ao /prompts).
// ============================================================

import 'dotenv/config';
import { pool, upsertLead, salvarMensagem, historicoConversa, atualizarLead } from '../services/memory.js';
import { gerarResposta } from '../services/llm.js';
import { logger } from '../services/logger.js';

const CLINICA_ID = process.env.SIMULACAO_CLINICA_ID || 'c4dc2d20-204a-4576-b3d1-3159c57fa167';
const INTERVALO_MS = parseInt(process.env.SIMULACAO_INTERVALO_MS || '20000', 10);
const TOTAL = parseInt(process.env.SIMULACAO_TOTAL || '8', 10);

// Universo de leads fictícios variados pra você ver o agente em ação
const ROTEIRO = [
  { nome: 'Beatriz Almeida', tel: '+5511955550101',
    mensagens: [
      'Oi, vocês fazem botox?',
      'E quanto custa?',
      'Tenho 28 anos, é cedo demais?',
    ] },
  { nome: 'Roberto Lima',     tel: '+5511955550102',
    mensagens: [
      'Bom dia! Aceita Unimed?',
      'Quero marcar uma consulta',
    ] },
  { nome: 'Patrícia Souza',   tel: '+5511955550103',
    mensagens: [
      'Oi! Vi vocês no Instagram, faz tempo que quero tratar a flacidez do rosto, o que vocês recomendam?',
    ] },
  { nome: 'Carlos Mendes',    tel: '+5511955550104',
    mensagens: [
      'Tô com pressão alta hoje, 18 por 11, é grave?',
    ] },
  { nome: 'Luana Costa',      tel: '+5511955550105',
    mensagens: [
      'Vocês fazem implante dentário?',
      'Quero pra ontem rs',
    ] },
  { nome: 'Fernanda Dias',    tel: '+5511955550106',
    mensagens: [
      'Estou interessada em harmonização facial',
      'Tem horário hoje à tarde?',
    ] },
  { nome: 'Bruno Tavares',    tel: '+5511955550107',
    mensagens: [
      'Recebi o resultado do meu hemograma e leucócitos estão altos, o que faço?',
    ] },
  { nome: 'Sofia Mendonça',   tel: '+5511955550108',
    mensagens: [
      'Oi! Faz preenchimento labial?',
      'Quanto fica o pacote pra fazer junto com botox?',
      'Posso ganhar desconto se levar minha irmã?',
    ] },
];

// Sequência aleatória mas reprodutível
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function buscarClinica() {
  const { rows } = await pool.query('SELECT * FROM clinicas WHERE id = $1', [CLINICA_ID]);
  if (!rows[0]) throw new Error(`Clínica ${CLINICA_ID} não encontrada`);
  return rows[0];
}

async function processarUmaMensagem(clinica, perfil, mensagem, idx) {
  const tag = `[${idx + 1}/${TOTAL}] ${perfil.nome}`;
  console.log(`\n${tag} → "${mensagem}"`);

  // 1. Upsert lead
  const lead = await upsertLead({
    clinica_id: clinica.id, telefone: perfil.tel, nome: perfil.nome, origem: 'whatsapp',
  });

  // 2. Salva mensagem recebida
  await salvarMensagem({
    lead_id: lead.id, clinica_id: clinica.id,
    canal: 'whatsapp', direcao: 'recebida', conteudo: mensagem,
    metadados: { simulacao: true },
  });

  // 3. Busca histórico
  const historico = await historicoConversa(lead.id, 20);

  // 4. Chama LLM
  const t0 = Date.now();
  let r;
  try {
    r = await gerarResposta({
      clinica, lead, historico: historico.slice(0, -1), mensagemAtual: mensagem,
    });
  } catch (e) {
    console.error(`${tag} ✖ LLM falhou:`, e.message);
    return;
  }
  const dur = Date.now() - t0;

  // 5. Salva resposta
  await salvarMensagem({
    lead_id: lead.id, clinica_id: clinica.id,
    canal: 'whatsapp', direcao: 'enviada', conteudo: r.mensagem_cliente,
    metadados: { ...r._meta, simulacao: true },
  });

  // 6. Atualiza lead
  await atualizarLead(lead.id, {
    estado: r.estado_lead,
    score_intencao: r.score_intencao,
    tags: r.tags,
  });

  // 7. Cria escalação se houver
  for (const acao of (r.acoes || [])) {
    if (acao.tipo === 'escalar_humano') {
      await pool.query(
        `INSERT INTO escalacoes (lead_id, clinica_id, motivo, urgencia, resumo, sugestao_resposta)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [lead.id, clinica.id, acao.motivo, acao.urgencia, acao.resumo, acao.sugestao_resposta]
      );
    }
  }

  console.log(`${tag} ← "${r.mensagem_cliente.replace(/\n/g, ' ').slice(0, 120)}..."`);
  console.log(`${tag}   estado=${r.estado_lead} score=${r.score_intencao} tags=${(r.tags || []).join(',')} dur=${dur}ms acoes=${(r.acoes || []).map(a => a.tipo).join(',')}`);
}

async function main() {
  const clinica = await buscarClinica();
  console.log(`\n=== Simulação Genesis AI ===`);
  console.log(`Clínica: ${clinica.nome} | Segmento: ${clinica.segmento}/${clinica.especialidade_medica}`);
  console.log(`Total mensagens: ${TOTAL} | Intervalo: ${INTERVALO_MS / 1000}s`);

  // Constrói fila linear (1 mensagem por iteração)
  const fila = [];
  for (const lead of shuffle(ROTEIRO)) {
    for (const m of lead.mensagens) fila.push({ ...lead, mensagem: m });
  }

  for (let i = 0; i < Math.min(TOTAL, fila.length); i++) {
    const { mensagem, ...perfil } = fila[i];
    await processarUmaMensagem(clinica, perfil, mensagem, i);
    if (i < TOTAL - 1) await new Promise(r => setTimeout(r, INTERVALO_MS));
  }

  console.log('\n=== Simulação encerrada ===');
  process.exit(0);
}

main().catch(e => { console.error('ERRO FATAL:', e); process.exit(1); });
