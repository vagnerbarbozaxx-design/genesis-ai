// Regenera DM/email pros prospects que ficaram em branco no CSV master
import 'dotenv/config';
import fs from 'fs/promises';
import axios from 'axios';
import pLimit from 'p-limit';

const LLM_BASE = process.env.LLM_BASE_URL || 'https://openrouter.ai/api/v1';
const LLM_KEY = process.env.OPENROUTER_API_KEY;
const LLM_MODEL = 'deepseek/deepseek-v4-pro';

const system = await fs.readFile('/Users/vagnerbarbozaxx/genesis-ai/prompts/outreach-personalizado.md', 'utf-8');

// Lê o CSV master direto
const csvText = await fs.readFile('/tmp/leads-prontos-master.csv', 'utf-8');
function parseCSV(text) {
  const lines = text.split('\n');
  const headers = lines[0].split(',');
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cells = []; let cur = ''; let inQ = false;
    for (const ch of lines[i] + ',') {
      if (ch === '"') inQ = !inQ;
      else if (ch === ',' && !inQ) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    rows.push(Object.fromEntries(headers.map((h, j) => [h, cells[j] || ''])));
  }
  return rows;
}

const rows = parseCSV(csvText);
const faltantes = rows.filter(r => !r.dm_instagram || r.dm_instagram.length < 30);
console.log(`Re-gerando outreach pra ${faltantes.length}/${rows.length} prospects...`);

const limite = pLimit(2);
const resultados = await Promise.all(faltantes.map((r, i) => limite(async () => {
  const input = {
    nome_clinica: r.nome, cidade: r.cidade,
    instagram_handle: r.instagram_handle,
    google_rating: r.google_rating, google_reviews: r.google_reviews,
    diagnostico_dor: r.diagnostico_dor, angulo_outreach: r.angulo_outreach,
    segmento: 'estetica',
  };
  for (let n = 0; n < 4; n++) {
    try {
      const { data } = await axios.post(`${LLM_BASE}/chat/completions`, {
        model: LLM_MODEL, max_tokens: 1200,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system + '\n\n## OBRIGATÓRIO: gere TODOS os 4 campos (dm_instagram, email_assunto, email_corpo, whatsapp_caso_responda). Nunca deixe vazio.' },
          { role: 'user', content: JSON.stringify(input) },
        ],
      }, { headers: { Authorization: `Bearer ${LLM_KEY}`, 'HTTP-Referer':'https://genesisai.com.br', 'X-Title':'Genesis AI' }, timeout: 40000 });
      const txt = (data.choices?.[0]?.message?.content || '').replace(/```json/g,'').replace(/```/g,'').trim();
      const m = txt.match(/\{[\s\S]*\}/);
      const p = m ? JSON.parse(m[0]) : null;
      if (p?.dm_instagram && p.dm_instagram.length > 30) {
        console.log(`  ✓ ${i+1}/${faltantes.length} ${r.nome.slice(0,40)}`);
        Object.assign(r, p);
        return r;
      }
    } catch (e) {}
    if (n === 3) console.log(`  ✗ ${i+1}/${faltantes.length} ${r.nome.slice(0,40)} (4 tentativas falharam)`);
  }
  return r;
})));

// Reescreve CSV com tudo completo
const cols = ['nome','cidade','bairro','telefone','instagram_handle','google_rating','google_reviews','score','tier','diagnostico_dor','angulo_outreach','dm_instagram','email_assunto','email_corpo','whatsapp_caso_responda'];
const esc = s => { if (s == null) return ''; s = String(s).replace(/"/g,'""'); return /[",\n]/.test(s) ? `"${s}"` : s; };
const linhas = [cols.join(',')];
for (const r of rows) linhas.push(cols.map(c => esc(r[c])).join(','));
await fs.writeFile('/tmp/leads-prontos-master-v2.csv', linhas.join('\n'));
console.log('\nCSV final: /tmp/leads-prontos-master-v2.csv');
const completos = rows.filter(r => r.dm_instagram && r.dm_instagram.length > 30).length;
console.log(`Prospects com DM completa: ${completos}/${rows.length}`);
