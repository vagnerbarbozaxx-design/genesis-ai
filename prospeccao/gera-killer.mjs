// Gera mensagem KILLER personalizada por clínica, com dados Instagram reais.
import 'dotenv/config';
import fs from 'fs/promises';
import axios from 'axios';
import pLimit from 'p-limit';

const LLM_BASE = process.env.LLM_BASE_URL || 'https://openrouter.ai/api/v1';
const LLM_KEY = process.env.OPENROUTER_API_KEY;
const MODEL = 'deepseek/deepseek-v4-pro';
const FALLBACK = 'deepseek/deepseek-v4-flash';

const system = await fs.readFile('/tmp/prompt-killer.md', 'utf-8');
const leads = JSON.parse(await fs.readFile('/Users/vagnerbarbozaxx/genesis-ai/output/leads-fase1b-enriquecidos.json', 'utf-8'));
const qualificadas = leads
  .filter(l => l.qualificado_final)
  .sort((a, b) => (b.score || 0) - (a.score || 0));

console.log(`Gerando mensagem killer pra ${qualificadas.length} clínicas qualificadas...`);
const limite = pLimit(3);

async function chamar(input, modelo) {
  const { data } = await axios.post(`${LLM_BASE}/chat/completions`, {
    model: modelo,
    max_tokens: 1500,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify(input) },
    ],
  }, {
    headers: { Authorization: `Bearer ${LLM_KEY}`, 'HTTP-Referer':'https://genesisai.com.br', 'X-Title':'Genesis AI' },
    timeout: 60000,
  });
  const t = (data.choices?.[0]?.message?.content || '').replace(/```json/g,'').replace(/```/g,'').trim();
  const m = t.match(/\{[\s\S]*\}/);
  return m ? JSON.parse(m[0]) : null;
}

const resultados = await Promise.all(qualificadas.map((l, i) => limite(async () => {
  const input = {
    nome_clinica: l.nome,
    cidade: l.cidade,
    bairro: l.bairro,
    instagram_handle: l.instagram_handle,
    google_rating: l.google_rating,
    google_reviews: l.google_reviews,
    ig_seguidores: l.ig_seguidores,
    ig_posts_por_semana: l.ig_posts_por_semana,
    ig_ultimo_post_dias: l.ig_ultimo_post_dias,
    ig_business: l.ig_business,
    ig_tem_whatsapp: l.ig_tem_whatsapp,
    ig_link_externo: l.ig_link_externo,
    ig_bio: l.ig_bio,
    ig_categoria: l.ig_categoria,
    diagnostico_dor: l.diagnostico_dor,
  };

  for (const modelo of [MODEL, FALLBACK]) {
    for (let n = 0; n < 3; n++) {
      try {
        const p = await chamar(input, modelo);
        if (p?.dm_instagram && p.dm_instagram.length > 60) {
          console.log(`  ✓ ${i+1}/${qualificadas.length} ${l.nome.slice(0,35)} [${modelo.split('/')[1]}]`);
          return { ...l, killer_dm: p.dm_instagram, killer_abordagem: p.abordagem_estrategica, killer_gatilho: p.gatilho_principal, killer_porque: p.porque_funciona };
        }
      } catch (e) {}
    }
  }
  console.log(`  ✗ ${i+1}/${qualificadas.length} ${l.nome.slice(0,35)} FALHOU`);
  return l;
})));

await fs.writeFile('/Users/vagnerbarbozaxx/genesis-ai/output/leads-fase1c-killer.json', JSON.stringify(resultados, null, 2));
console.log(`\n✓ Salvo em /Users/vagnerbarbozaxx/genesis-ai/output/leads-fase1c-killer.json`);
console.log(`Completos: ${resultados.filter(r => r.killer_dm).length}/${resultados.length}`);
