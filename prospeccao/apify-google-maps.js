// ============================================================
// Extrai clínicas do Google Maps via Apify (ator compass/crawler-google-places)
// Uso: node apify-google-maps.js --cidades=SP,RJ --termos='harmonização facial,botox'
// Output: /tmp/leads-maps.json
// ============================================================

import 'dotenv/config';
import fs from 'fs/promises';
import { ApifyClient } from 'apify-client';

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v];
}));

const CIDADES = (args.cidades || 'São Paulo, SP').split(',').map(s => s.trim());

// Termos: vêm explícitos OU vêm de segmentos.json
async function resolverTermos() {
  if (args.termos) return args.termos.split(',').map(s => s.trim());
  const segmentos = args.segmentos
    ? args.segmentos.split(',').map(s => s.trim())
    : ['estetica', 'odontologia', 'dermatologia']; // medicina precisa ser pedida explícita
  const config = JSON.parse(await fs.readFile(new URL('./segmentos.json', import.meta.url), 'utf-8'));
  return segmentos.flatMap(seg => config[seg] || []);
}
const OUT = args.output || '/tmp/leads-maps.json';

const client = new ApifyClient({ token: process.env.APIFY_TOKEN });

async function main() {
  const TERMOS = await resolverTermos();
  const queries = [];
  for (const c of CIDADES) for (const t of TERMOS) queries.push(`${t} em ${c}`);
  console.log(`[maps] queries=${queries.length} (termos=${TERMOS.length}, cidades=${CIDADES.length})`);

  const maxPorBusca = parseInt(args['max-por-busca'] || '10', 10);
  console.log(`[maps] iniciando actor compass/crawler-google-places (até ${maxPorBusca} por query)...`);
  const run = await client.actor('compass/crawler-google-places').call({
    searchStringsArray: queries,
    maxCrawledPlacesPerSearch: maxPorBusca,
    language: 'pt-BR',
    countryCode: 'br',
    scrapeContacts: true,
    scrapeReviewsCount: 3,
  });
  console.log(`[maps] actor terminou. Run ID: ${run.id}`);

  const { items } = await client.dataset(run.defaultDatasetId).listItems();
  console.log(`[maps] dataset carregado: ${items.length} itens crus`);

  // Normaliza — schema real do compass/crawler-google-places
  const extrairHandle = (urls = []) =>
    urls.length ? urls[0].replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/.*$/, '') : null;

  const leads = items
    .filter(p => p.title && (p.phone || p.phones?.length || p.website || p.placeId))
    .map(p => ({
      nome: p.title,
      cidade: p.city,
      estado: p.state,
      endereco: p.address,
      bairro: p.neighborhood,
      telefone: p.phone || p.phones?.[0],
      email: p.emails?.[0],
      site: p.website,
      instagram_handle: extrairHandle(p.instagrams),
      facebook: p.facebooks?.[0],
      google_rating: p.totalScore,
      google_reviews: p.reviewsCount,
      categoria_google: p.categoryName,
      categorias: p.categories,
      tags_reviews: (p.reviewsTags || []).slice(0, 8),
      descricao: p.description,
      lat: p.location?.lat,
      lng: p.location?.lng,
      place_id: p.placeId,
      url_maps: p.url,
    }));

  // Dedup por placeId (mais confiável que telefone)
  const vistos = new Set();
  const unicos = leads.filter(l => {
    const k = l.place_id || l.instagram_handle || l.telefone;
    if (!k || vistos.has(k)) return false;
    vistos.add(k); return true;
  });

  console.log(`[maps] após filtro: ${leads.length} | após dedup: ${unicos.length} | com Instagram: ${unicos.filter(u => u.instagram_handle).length}`);

  await fs.writeFile(OUT, JSON.stringify(unicos, null, 2));
  console.log(`[maps] ${unicos.length} clínicas salvas em ${OUT}`);
}

main().catch(e => { console.error(e); process.exit(1); });
