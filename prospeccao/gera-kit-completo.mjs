// Gera kit completo de outreach (DM + WhatsApp D+2 + Email D+5 + Último toque D+10)
// pra cada prospect score >= 60, com persuasão pesada.
import 'dotenv/config';
import fs from 'fs/promises';
import axios from 'axios';
import pLimit from 'p-limit';

const LLM_BASE = process.env.LLM_BASE_URL || 'https://openrouter.ai/api/v1';
const LLM_KEY = process.env.OPENROUTER_API_KEY;
const LLM_MODEL = 'deepseek/deepseek-v4-pro';
const LLM_FALLBACK = 'deepseek/deepseek-v4-flash';

const system = await fs.readFile('/Users/vagnerbarbozaxx/genesis-ai/prompts/outreach-persuasivo.md', 'utf-8');
const leads = JSON.parse(await fs.readFile('/tmp/leads-qualificados-master.json', 'utf-8'));

const candidatos = leads
  .filter(l => (l.score || 0) >= 60)
  .sort((a, b) => (b.score || 0) - (a.score || 0));

console.log(`Gerando kit pra ${candidatos.length} prospects...`);
const limite = pLimit(3);

async function chamarLLM(input, modelo) {
  const { data } = await axios.post(`${LLM_BASE}/chat/completions`, {
    model: modelo,
    max_tokens: 2000,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify(input) },
    ],
  }, { headers: { Authorization: `Bearer ${LLM_KEY}`, 'HTTP-Referer':'https://genesisai.com.br', 'X-Title':'Genesis AI' }, timeout: 60000 });
  const txt = (data.choices?.[0]?.message?.content || '').replace(/```json/g,'').replace(/```/g,'').trim();
  const m = txt.match(/\{[\s\S]*\}/);
  return m ? JSON.parse(m[0]) : null;
}

const resultados = await Promise.all(candidatos.map((lead, i) => limite(async () => {
  const input = {
    nome_clinica: lead.nome,
    cidade: lead.cidade,
    bairro: lead.bairro,
    instagram_handle: lead.instagram_handle,
    google_rating: lead.google_rating,
    google_reviews: lead.google_reviews,
    diagnostico_dor: lead.diagnostico_dor,
    angulo_outreach: lead.angulo_outreach,
    segmento: 'estetica',
  };

  for (let modelo of [LLM_MODEL, LLM_FALLBACK]) {
    for (let n = 0; n < 3; n++) {
      try {
        const p = await chamarLLM(input, modelo);
        if (p?.dm_instagram && p?.whatsapp_d2 && p?.email_corpo && p?.ultimo_toque_d10) {
          console.log(`  ✓ ${i+1}/${candidatos.length} ${lead.nome.slice(0,40)} [${modelo.split('/')[1]}]`);
          return { ...lead, ...p };
        }
        throw new Error('campos incompletos');
      } catch (e) {
        if (n === 2) continue; // próximo modelo
      }
    }
  }
  console.log(`  ✗ ${i+1}/${candidatos.length} ${lead.nome.slice(0,40)} FALHOU`);
  return { ...lead, dm_instagram:'[regenerar]', whatsapp_d2:'', email_corpo:'', ultimo_toque_d10:'' };
})));

// CSV master
const cols = ['nome','cidade','bairro','telefone','instagram_handle','google_rating','google_reviews','score','tier',
              'diagnostico_dor','angulo_outreach',
              'dm_instagram','whatsapp_d2','email_assunto','email_corpo','ultimo_toque_d10'];
const esc = s => { if (s == null) return ''; s = String(s).replace(/"/g,'""'); return /[",\n]/.test(s) ? `"${s}"` : s; };
await fs.writeFile('/tmp/kit-completo.csv',
  [cols.join(',')].concat(resultados.map(r => cols.map(c => esc(r[c])).join(','))).join('\n')
);

// JSON também (mais fácil pra outros tools)
await fs.writeFile('/tmp/kit-completo.json', JSON.stringify(resultados, null, 2));

const completos = resultados.filter(r => r.dm_instagram && r.dm_instagram !== '[regenerar]' && r.whatsapp_d2 && r.email_corpo && r.ultimo_toque_d10);
console.log(`\n✓ Completos: ${completos.length}/${resultados.length}`);
console.log(`✓ CSV: /tmp/kit-completo.csv`);
console.log(`✓ JSON: /tmp/kit-completo.json`);
