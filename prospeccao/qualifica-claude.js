// ============================================================
// Qualifica cada lead com Claude — score 0-100 + diagnóstico + ângulo
// Input:  /tmp/leads-enriquecidos.json
// Output: /tmp/leads-qualificados.json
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
const INPUT  = args.input  || '/tmp/leads-enriquecidos.json';
const OUTPUT = args.output || '/tmp/leads-qualificados.json';

const LLM_BASE  = process.env.LLM_BASE_URL || 'https://openrouter.ai/api/v1';
const LLM_KEY   = process.env.OPENROUTER_API_KEY;
const LLM_MODEL = process.env.LLM_MODEL_PRINCIPAL || 'deepseek/deepseek-v4-pro';
const limite = pLimit(5);

async function carregarPrompt() {
  const p = path.resolve(process.cwd(), '../prompts/qualificador-lead.md');
  return fs.readFile(p, 'utf-8');
}

async function qualificar(lead, system) {
  const input = {
    nome: lead.nome,
    cidade: lead.cidade,
    bairro: lead.bairro,
    endereco: lead.endereco,
    telefone: lead.telefone,
    site: lead.site,
    instagram_handle: lead.instagram_handle || null,
    instagram_seguidores: lead.instagram_seguidores || null,
    instagram_bio: lead.instagram_bio || null,
    instagram_ultimo_post_dias_atras: lead.instagram_ultimo_post_dias_atras || null,
    facebook: lead.facebook || null,
    google_rating: lead.google_rating,
    google_reviews: lead.google_reviews,
    categoria_google: lead.categoria_google,
    tags_reviews: lead.tags_reviews || [],
    descricao: lead.descricao || null,
    segmento: 'estetica',
  };

  const { data } = await axios.post(`${LLM_BASE}/chat/completions`, {
    model: LLM_MODEL,
    max_tokens: 512,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify(input) },
    ],
  }, {
    headers: { Authorization: `Bearer ${LLM_KEY}`, 'HTTP-Referer': 'https://genesisai.com.br', 'X-Title': 'Genesis AI' },
    timeout: 25000,
  });

  const texto = (data.choices?.[0]?.message?.content || '').trim();
  const limpo = texto.replace(/```json/g, '').replace(/```/g, '').trim();
  try { return JSON.parse(limpo); } catch {
    const m = limpo.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null;
  }
}

async function main() {
  const system = await carregarPrompt();
  const leads = JSON.parse(await fs.readFile(INPUT, 'utf-8'));
  // Aceita leads "crus" (só Maps) ou enriquecidos com IG
  const enriq = leads.filter(l => l.nome && (l.telefone || l.instagram_handle));
  console.log(`[qualifica] processando ${enriq.length} leads...`);

  const resultados = await Promise.all(enriq.map((lead, i) =>
    limite(async () => {
      try {
        const q = await qualificar(lead, system);
        process.stdout.write(`\r[qualifica] ${i + 1}/${enriq.length}`);
        return { ...lead, ...q };
      } catch (e) {
        console.warn('falhou', lead.instagram_handle, e.message);
        return { ...lead, score: 0, go_no_go: 'aguardar', erro: e.message };
      }
    })
  ));

  resultados.sort((a, b) => (b.score || 0) - (a.score || 0));
  await fs.writeFile(OUTPUT, JSON.stringify(resultados, null, 2));
  console.log(`\n[qualifica] salvo em ${OUTPUT}`);
  console.log(`[qualifica] distribuição: A=${resultados.filter(r => r.tier==='A').length} B=${resultados.filter(r => r.tier==='B').length} C=${resultados.filter(r => r.tier==='C').length}`);
}

main().catch(e => { console.error(e); process.exit(1); });
