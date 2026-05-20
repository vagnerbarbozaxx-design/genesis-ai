// Re-gera outreach pros prospects que ficaram sem DM no CSV
import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import axios from 'axios';
import pLimit from 'p-limit';

const LLM_BASE = process.env.LLM_BASE_URL || 'https://openrouter.ai/api/v1';
const LLM_KEY  = process.env.OPENROUTER_API_KEY;
const LLM_MODEL = 'deepseek/deepseek-v4-pro';

const system = await fs.readFile('/Users/vagnerbarbozaxx/genesis-ai/prompts/outreach-personalizado.md', 'utf-8');
const leads  = JSON.parse(await fs.readFile('/tmp/leads-qualificados.json', 'utf-8'));
const candidatos = leads.filter(l => (l.score || 0) >= 60 && l.go_no_go !== 'no_go').slice(0, 8);

console.log(`Re-gerando outreach pra ${candidatos.length} prospects...`);
const limite = pLimit(3);

const resultados = await Promise.all(candidatos.map((lead, i) => limite(async () => {
  for (let n = 0; n < 3; n++) {
    try {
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
      const { data } = await axios.post(`${LLM_BASE}/chat/completions`, {
        model: LLM_MODEL,
        max_tokens: 1024,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: JSON.stringify(input) },
        ],
      }, { headers: { Authorization: `Bearer ${LLM_KEY}`, 'HTTP-Referer': 'https://genesisai.com.br', 'X-Title':'Genesis AI' }, timeout: 30000 });

      const txt = (data.choices?.[0]?.message?.content || '').replace(/```json/g,'').replace(/```/g,'').trim();
      const m = txt.match(/\{[\s\S]*\}/);
      const parsed = m ? JSON.parse(m[0]) : null;
      if (!parsed?.dm_instagram) throw new Error('campo dm_instagram vazio');
      console.log(`  ✓ ${i+1}/${candidatos.length} ${lead.nome.slice(0,40)}`);
      return { ...lead, ...parsed };
    } catch (e) {
      console.log(`  ⚠ ${i+1}/${candidatos.length} tentativa ${n+1} falhou: ${e.message}`);
      if (n === 2) return { ...lead, dm_instagram: '[FALHOU - re-rodar manualmente]', email_assunto:'', email_corpo:'', whatsapp_caso_responda:'' };
    }
  }
})));

// CSV
const cols = ['nome','cidade','bairro','telefone','instagram_handle','google_rating','google_reviews','score','tier','diagnostico_dor','angulo_outreach','dm_instagram','email_assunto','email_corpo','whatsapp_caso_responda'];
const esc = (s) => { if (s==null) return ''; const str = String(s).replace(/"/g,'""'); return /[",\n]/.test(str) ? `"${str}"` : str; };
const linhas = [cols.join(',')];
for (const r of resultados) linhas.push(cols.map(c => esc(r[c])).join(','));
await fs.writeFile('/tmp/leads-prontos-v2.csv', linhas.join('\n'));
console.log('\nCSV salvo: /tmp/leads-prontos-v2.csv');
