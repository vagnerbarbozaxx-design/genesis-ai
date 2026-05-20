// ============================================================
// Enriquece cada lead com dados do Instagram (Apify apify/instagram-profile-scraper)
// Input:  /tmp/leads-maps.json
// Output: /tmp/leads-enriquecidos.json
// ============================================================

import 'dotenv/config';
import fs from 'fs/promises';
import { ApifyClient } from 'apify-client';

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v];
}));
const INPUT  = args.input  || '/tmp/leads-maps.json';
const OUTPUT = args.output || '/tmp/leads-enriquecidos.json';

const client = new ApifyClient({ token: process.env.APIFY_TOKEN });

async function main() {
  const leads = JSON.parse(await fs.readFile(INPUT, 'utf-8'));
  const handles = leads.map(l => l.instagram_handle).filter(Boolean);
  console.log(`[ig] handles=${handles.length}`);

  const run = await client.actor('apify/instagram-profile-scraper').call({
    usernames: handles,
    resultsLimit: 1,
  });
  const { items } = await client.dataset(run.defaultDatasetId).listItems();

  // Mapeia por handle
  const porHandle = new Map();
  for (const i of items) {
    porHandle.set(i.username?.toLowerCase(), i);
  }

  const enriquecidos = leads.map(l => {
    const ig = porHandle.get((l.instagram_handle || '').toLowerCase());
    if (!ig) return { ...l, enriquecido: false };

    const ultimo = ig.latestPosts?.[0];
    const diasUltimoPost = ultimo
      ? Math.floor((Date.now() - new Date(ultimo.timestamp).getTime()) / (1000 * 60 * 60 * 24))
      : null;

    return {
      ...l,
      enriquecido: true,
      instagram_seguidores: ig.followersCount,
      instagram_seguindo: ig.followsCount,
      instagram_bio: ig.biography,
      instagram_verificado: ig.verified,
      instagram_total_posts: ig.postsCount,
      instagram_ultimo_post_em: ultimo?.timestamp || null,
      instagram_ultimo_post_dias_atras: diasUltimoPost,
      instagram_ultimo_post_tema: ultimo?.caption?.slice(0, 200) || null,
    };
  });

  await fs.writeFile(OUTPUT, JSON.stringify(enriquecidos, null, 2));
  console.log(`[ig] ${enriquecidos.filter(x => x.enriquecido).length}/${leads.length} enriquecidos em ${OUTPUT}`);
}

main().catch(e => { console.error(e); process.exit(1); });
