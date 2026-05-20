// Cria uma nova clínica + usuário dona (interativo via stdin)
// Uso: docker compose exec api npm run clinica:criar
import 'dotenv/config';
import readline from 'node:readline/promises';
import bcrypt from 'bcrypt';
import pg from 'pg';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const pergunta = (q) => rl.question(q + ' ');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

(async () => {
  await client.connect();
  console.log('\n=== Genesis AI — Nova Clínica ===\n');

  const nome = await pergunta('Nome da clínica:');
  const segmento = await pergunta('Segmento (estetica/odontologia/dermatologia/medicina):');
  const especialidade = segmento === 'medicina'
    ? await pergunta('Especialidade médica (cardiologia/ginecologia/...):')
    : null;
  const tipo = segmento; // alias legado pro campo tipo_clinica
  const cidade = await pergunta('Cidade:');
  const estado = await pergunta('Estado (UF):');
  const wa = await pergunta('WhatsApp E.164 (+5511...):');
  const phoneId = await pergunta('Phone ID Meta:');
  const ig = await pergunta('Instagram handle (@...):');
  const gcal = await pergunta('Google Calendar ID:');
  const plano = await pergunta('Plano (essencial/pro/premium):');
  const emailDona = await pergunta('Email da dona:');
  const senhaDona = await pergunta('Senha da dona:');
  const nomeDona = await pergunta('Nome da dona:');

  const { rows: c } = await client.query(
    `INSERT INTO clinicas (nome, tipo_clinica, segmento, especialidade_medica, cidade, estado,
       whatsapp_numero, whatsapp_phone_id, instagram_handle, google_calendar_id, plano)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [nome, tipo, segmento, especialidade, cidade, estado, wa, phoneId, ig, gcal, plano]
  );
  const clinica_id = c[0].id;

  const senha_hash = await bcrypt.hash(senhaDona, 12);
  await client.query(
    `INSERT INTO usuarios (clinica_id, email, senha_hash, nome, papel)
     VALUES ($1,$2,$3,$4,'dona')`,
    [clinica_id, emailDona, senha_hash, nomeDona]
  );

  console.log('\n✓ Clínica criada com ID:', clinica_id);
  console.log('✓ Login do dashboard:', emailDona);

  rl.close();
  await client.end();
})().catch(e => { console.error(e); process.exit(1); });
