// ============================================================
// Gera DM Instagram + email frio + WhatsApp follow-up por lead
// Filtra score >= --min-score (default 70)
// Input:  /tmp/leads-qualificados.json
// Output: /tmp/leads-prontos.csv (importável Lemlist, Mailshake, Folk, Airtable...)
// ============================================================

import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import axios from 'axios';
import pLimit from 'p-limit';

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v];
}));
const INPUT     = args.input  || '/tmp/leads-qualificados.json';
const OUTPUT    = args.output || '/tmp/leads-prontos.csv';
const MIN_SCORE = parseInt(args['min-score'] || '70', 10);

const LLM_BASE  = process.env.LLM_BASE_URL || 'https://openrouter.ai/api/v1';
const LLM_KEY   = process.env.OPENROUTER_API_KEY;
const LLM_MODEL = process.env.LLM_MODEL_PRINCIPAL || 'deepseek/deepseek-v4-pro';
const limite = pLimit(5);

async function carregarPrompt() {
  const p = path.resolve(process.cwd(), '../prompts/outreach-personalizado.md');
  return fs.readFile(p, 'utf-8');
}

/** Pra leads de segmento médico, anexa instruções específicas ao system prompt. */
function ajustarPromptPorSegmento(systemBase, segmento) {
  if (segmento !== 'medicina') return systemBase;
  return systemBase + `

---

## AJUSTE — SEGMENTO MEDICINA

Você está escrevendo pra **consultório médico particular**, não pra clínica de estética. Aplique TODAS as regras abaixo:

- ❌ **NUNCA** prometa resultado clínico, melhora, cura, alívio de sintoma.
- ❌ **NUNCA** mencione procedimento estético, harmonização, botox, antes/depois.
- ✅ Vende **operação da recepção**: responde valor, convênio, endereço, preparo, confirma consulta, reduz no-show.
- ✅ Sempre frisar: **"sem dar orientação médica, escala pra equipe quando o paciente traz sintoma/exame/medicamento"**.
- ✅ Tom mais formal, sem emojis (exceto saudação inicial).
- ✅ Foco em **menos no-show + WhatsApp mais organizado**, não em "agendamento".

Use o template em \`copy/dm-medicos-v1.md\` e \`copy/email-medicos-v1.md\` como referência de tom.`;
}

async function gerar(lead, system) {
  const input = {
    nome_clinica: lead.nome,
    cidade: lead.cidade,
    instagram_handle: lead.instagram_handle,
    instagram_seguidores: lead.instagram_seguidores,
    diagnostico_dor: lead.diagnostico_dor,
    angulo_outreach: lead.angulo_outreach,
    ultimo_post_tema: lead.instagram_ultimo_post_tema,
    primeiro_nome_dona: null,
    segmento: lead.segmento_detectado || 'estetica',
  };

  const systemAjustado = ajustarPromptPorSegmento(system, input.segmento);

  const { data } = await axios.post(`${LLM_BASE}/chat/completions`, {
    model: LLM_MODEL,
    max_tokens: 800,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemAjustado },
      { role: 'user', content: JSON.stringify(input) },
    ],
  }, {
    headers: { Authorization: `Bearer ${LLM_KEY}`, 'HTTP-Referer': 'https://genesisai.com.br', 'X-Title': 'Genesis AI' },
    timeout: 25000,
  });

  const t = (data.choices?.[0]?.message?.content || '').trim();
  const limpo = t.replace(/```json/g, '').replace(/```/g, '').trim();
  try { return JSON.parse(limpo); } catch {
    const m = limpo.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null;
  }
}

function csvEscape(s) {
  if (s == null) return '';
  const str = String(s).replace(/"/g, '""');
  return /[",\n]/.test(str) ? `"${str}"` : str;
}

async function main() {
  const system = await carregarPrompt();
  const todos = JSON.parse(await fs.readFile(INPUT, 'utf-8'));
  const qualificados = todos.filter(l => (l.score || 0) >= MIN_SCORE && l.go_no_go !== 'no_go');
  console.log(`[outreach] ${qualificados.length} leads com score >= ${MIN_SCORE}`);

  const resultados = await Promise.all(qualificados.map((lead, i) =>
    limite(async () => {
      try {
        const c = await gerar(lead, system);
        process.stdout.write(`\r[outreach] ${i + 1}/${qualificados.length}`);
        return { ...lead, ...c };
      } catch (e) {
        return { ...lead, erro_outreach: e.message };
      }
    })
  ));

  // CSV
  const cols = [
    'nome', 'cidade', 'estado', 'telefone', 'email', 'site',
    'instagram_handle', 'instagram_seguidores',
    'score', 'tier', 'diagnostico_dor', 'angulo_outreach',
    'dm_instagram', 'email_assunto', 'email_corpo', 'whatsapp_caso_responda',
  ];
  const linhas = [cols.join(',')];
  for (const r of resultados) linhas.push(cols.map(c => csvEscape(r[c])).join(','));
  await fs.writeFile(OUTPUT, linhas.join('\n'));

  console.log(`\n[outreach] CSV salvo em ${OUTPUT}`);
}

main().catch(e => { console.error(e); process.exit(1); });
