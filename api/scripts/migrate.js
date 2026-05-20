// Aplica schema.sql ao Postgres
import 'dotenv/config';
import fs from 'fs';
import pg from 'pg';

const sql = fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf-8');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

(async () => {
  await client.connect();
  console.log('aplicando schema...');
  await client.query(sql);
  console.log('ok');
  await client.end();
})().catch(e => { console.error(e); process.exit(1); });
