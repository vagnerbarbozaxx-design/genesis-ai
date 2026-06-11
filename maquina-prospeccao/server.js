import "dotenv/config";
import express from "express";
import cors from "cors";
import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ───────────────────────────────────────────────────────────
// Config (tudo via variáveis de ambiente — chaves NUNCA no front)
// ───────────────────────────────────────────────────────────
const PORT = Number(process.env.PORT || 8742);
const GOOGLE_PLACES_API_KEY = process.env.GOOGLE_PLACES_API_KEY || "";
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || "";
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-20250514";

// CORS — só o(s) domínio(s) permitido(s). Lista separada por vírgula.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGIN ||
  "https://maquina.genesis-ia.tech")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// Rate limit: req por janela, por IP.
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 30);
const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000);

// Teto de gasto diário (USD). Cada análise consome ~Places + ~Claude.
const DAILY_BUDGET_USD = Number(process.env.DAILY_BUDGET_USD || 5);
const COST_PER_ANALISE_USD = Number(process.env.COST_PER_ANALISE_USD || 0.05);

const DATA_DIR = path.join(__dirname, "data");
const HIST_FILE = path.join(DATA_DIR, "historico.json");
const SPEND_FILE = path.join(DATA_DIR, "gastos.json");

if (!fsSync.existsSync(DATA_DIR)) fsSync.mkdirSync(DATA_DIR, { recursive: true });

// ───────────────────────────────────────────────────────────
// Segmentos + estimativas padrão (mensagens/dia, ticket médio R$)
// ───────────────────────────────────────────────────────────
const SEGMENTOS = {
  clinica_odontologica: { label: "Clínica odontológica", msgs: 25, ticket: 600 },
  estetica: { label: "Clínica de estética", msgs: 30, ticket: 350 },
  medica: { label: "Clínica médica", msgs: 20, ticket: 400 },
  advocacia: { label: "Advocacia", msgs: 12, ticket: 1500 },
  fisioterapia: { label: "Fisioterapia", msgs: 18, ticket: 250 },
  salao: { label: "Salão de beleza", msgs: 35, ticket: 120 },
  oficina: { label: "Oficina mecânica", msgs: 15, ticket: 800 },
  imobiliaria: { label: "Imobiliária", msgs: 20, ticket: 2500 },
  academia: { label: "Academia", msgs: 25, ticket: 150 },
  veterinaria: { label: "Clínica veterinária", msgs: 22, ticket: 300 },
  restaurante: { label: "Restaurante", msgs: 40, ticket: 90 },
  pet_shop: { label: "Pet shop", msgs: 28, ticket: 150 },
  nutricionista: { label: "Nutricionista", msgs: 15, ticket: 300 },
  psicologo: { label: "Psicólogo", msgs: 12, ticket: 350 },
  estetica_automotiva: { label: "Estética automotiva", msgs: 18, ticket: 400 },
  corretora_seguros: { label: "Corretora de seguros", msgs: 14, ticket: 1200 },
  hotel: { label: "Hotel / pousada", msgs: 20, ticket: 500 },
  escola_idiomas: { label: "Escola de idiomas", msgs: 16, ticket: 450 },
  assistencia_tecnica: { label: "Assistência técnica", msgs: 25, ticket: 200 },
  outro: { label: "Outro", msgs: 20, ticket: 300 },
};

// ───────────────────────────────────────────────────────────
// App + middlewares de segurança
// ───────────────────────────────────────────────────────────
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // atrás do nginx
app.use(express.json({ limit: "64kb" }));

app.use(
  cors({
    origin(origin, cb) {
      // Permite chamadas same-origin / ferramentas locais (sem header Origin).
      if (!origin) return cb(null, true);
      if (ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
      return cb(new Error("Origin não permitida"));
    },
  })
);

// Rate limit simples em memória (por IP).
const hits = new Map();
function rateLimit(req, res, next) {
  const ip = req.ip || req.connection?.remoteAddress || "anon";
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || now > rec.reset) {
    hits.set(ip, { count: 1, reset: now + RATE_LIMIT_WINDOW_MS });
    return next();
  }
  rec.count += 1;
  if (rec.count > RATE_LIMIT_MAX) {
    const espera = Math.ceil((rec.reset - now) / 1000);
    return res.status(429).json({
      erro: "rate_limit",
      mensagem: `Você fez muitas análises seguidas. Aguarde ${espera}s e tente de novo.`,
    });
  }
  next();
}
// Limpeza periódica do mapa de rate limit.
setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of hits) if (now > rec.reset) hits.delete(ip);
}, RATE_LIMIT_WINDOW_MS).unref?.();

// ───────────────────────────────────────────────────────────
// Persistência (JSON local no servidor)
// ───────────────────────────────────────────────────────────
async function lerJSON(file, fallback) {
  try {
    const txt = await fs.readFile(file, "utf8");
    return JSON.parse(txt);
  } catch {
    return fallback;
  }
}
async function escreverJSON(file, data) {
  const tmp = file + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await fs.rename(tmp, file);
}

function hojeISO() {
  return new Date().toISOString().slice(0, 10);
}

async function gastoHoje() {
  const g = await lerJSON(SPEND_FILE, {});
  return Number(g[hojeISO()] || 0);
}
async function registrarGasto(valor) {
  const g = await lerJSON(SPEND_FILE, {});
  const d = hojeISO();
  g[d] = Number(g[d] || 0) + valor;
  await escreverJSON(SPEND_FILE, g);
  return g[d];
}

// ───────────────────────────────────────────────────────────
// Google Places API (New) — Text Search com FieldMask enxuto
// ───────────────────────────────────────────────────────────
async function buscarPlace(query) {
  const fields = [
    "places.displayName",
    "places.formattedAddress",
    "places.rating",
    "places.userRatingCount",
    "places.nationalPhoneNumber",
    "places.internationalPhoneNumber",
    "places.websiteUri",
    "places.businessStatus",
    "places.regularOpeningHours.weekdayDescriptions",
    "places.googleMapsUri",
  ].join(",");

  const resp = await fetch(
    "https://places.googleapis.com/v1/places:searchText",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": GOOGLE_PLACES_API_KEY,
        "X-Goog-FieldMask": fields,
      },
      body: JSON.stringify({
        textQuery: query,
        languageCode: "pt-BR",
        regionCode: "BR",
        maxResultCount: 1,
      }),
    }
  );

  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    const err = new Error(`Google Places ${resp.status}`);
    err.status = resp.status;
    err.body = body;
    throw err;
  }
  const json = await resp.json();
  const p = json.places?.[0];
  if (!p) return null;
  return {
    nome: p.displayName?.text || null,
    endereco: p.formattedAddress || null,
    rating: typeof p.rating === "number" ? p.rating : null,
    userRatingCount: typeof p.userRatingCount === "number" ? p.userRatingCount : 0,
    phone: p.nationalPhoneNumber || p.internationalPhoneNumber || null,
    website: p.websiteUri || null,
    businessStatus: p.businessStatus || null,
    horarios: p.regularOpeningHours?.weekdayDescriptions || null,
    mapsUri: p.googleMapsUri || null,
  };
}

// ───────────────────────────────────────────────────────────
// Score de oportunidade (0–100; quanto MAIOR, mais vale prospectar)
// ───────────────────────────────────────────────────────────
function calcularScore(p, seg) {
  let score = 0;
  const motivos = [];
  const reviews = p.userRatingCount || 0;
  const rating = p.rating;
  const temSite = !!p.website;

  // Volume de demanda (mais avaliações = mais contatos = mais leads escapando)
  if (reviews >= 150) {
    score += 32;
    motivos.push(`${reviews} avaliações indicam alto volume de contatos — muita gente escapa sem resposta rápida`);
  } else if (reviews >= 50) {
    score += 24;
    motivos.push(`${reviews} avaliações mostram movimento consistente de clientes`);
  } else if (reviews >= 15) {
    score += 13;
    motivos.push(`${reviews} avaliações: volume moderado de procura`);
  } else {
    score += 4;
    motivos.push(`apenas ${reviews} avaliações — demanda ainda baixa, menos urgente`);
  }

  // Reputação
  if (rating != null) {
    if (rating >= 4.5) {
      score += 24;
      motivos.push(`nota ${rating} excelente — a reputação atrai leads que exigem resposta rápida`);
    } else if (rating >= 4.0) {
      score += 18;
      motivos.push(`nota ${rating} sólida, base boa pra crescer`);
    } else if (rating >= 3.5) {
      score += 11;
      motivos.push(`nota ${rating} mediana — atendimento provavelmente falha em pontos`);
    } else {
      score += 15;
      motivos.push(`nota ${rating} baixa — sinal claro de problema no atendimento`);
    }
  } else {
    score += 8;
    motivos.push("sem nota registrada no Google");
  }

  // Presença digital
  if (!temSite) {
    score += 30;
    motivos.push("não tem site — presença digital fraca, fácil de impressionar com um agente 24h");
  } else {
    score += 6;
  }

  // Canal de contato
  if (!p.phone) {
    score += 6;
    motivos.push("sem telefone público — canal de contato limitado");
  }

  // Negócio fechado/temporariamente fechado derruba tudo
  if (p.businessStatus && p.businessStatus !== "OPERATIONAL") {
    score = Math.min(score, 15);
    motivos.push("o Google indica que o negócio pode não estar operacional");
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let faixa, cor, frase;
  if (score >= 70) {
    faixa = "alta";
    cor = "verde";
    frase = `Oportunidade ALTA (${score}/100): ${motivos.slice(0, 2).join("; ")}.`;
  } else if (score >= 45) {
    faixa = "media";
    cor = "amarelo";
    frase = `Oportunidade MÉDIA (${score}/100): ${motivos.slice(0, 2).join("; ")}.`;
  } else {
    faixa = "baixa";
    cor = "vermelho";
    frase = `Oportunidade BAIXA (${score}/100): ${motivos.slice(0, 2).join("; ")}.`;
  }
  return { score, faixa, cor, frase, motivos };
}

// ───────────────────────────────────────────────────────────
// Horas abertas por semana (a partir do horário REAL do Google)
// weekdayDescriptions: ["segunda-feira: 09:00 – 17:00", "sábado: Fechado", ...]
// Retorna { horasSemana, fracaoFechado } ou null se não houver horário.
// ───────────────────────────────────────────────────────────
function horasAbertasSemana(horarios) {
  if (!Array.isArray(horarios) || horarios.length === 0) return null;
  let horas = 0;
  let temAlgum = false;
  for (const linha of horarios) {
    const txt = String(linha);
    if (/24\s*h|24 horas|aberto 24/i.test(txt)) {
      horas += 24;
      temAlgum = true;
      continue;
    }
    // captura todos os pares HH:MM – HH:MM da linha (aceita –, — ou -)
    const pares = txt.match(/(\d{1,2}:\d{2})\s*[–—-]\s*(\d{1,2}:\d{2})/g);
    if (!pares) continue;
    for (const par of pares) {
      const m = par.match(/(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})/);
      if (!m) continue;
      let ini = Number(m[1]) * 60 + Number(m[2]);
      let fim = Number(m[3]) * 60 + Number(m[4]);
      if (fim <= ini) fim += 24 * 60; // vira a meia-noite
      horas += (fim - ini) / 60;
      temAlgum = true;
    }
  }
  if (!temAlgum) return null;
  horas = Math.min(horas, 168);
  return { horasSemana: Math.round(horas), fracaoFechado: Math.max(0, Math.min(1, (168 - horas) / 168)) };
}

// ───────────────────────────────────────────────────────────
// Prejuízo mensal — PROJEÇÃO ancorada em sinais REAIS do Google.
// Não é valor medido (impossível de fora): é uma estimativa que VARIA
// por negócio conforme avaliações (volume de procura) e horário (janela
// em que a mensagem chega e ninguém responde). Se o usuário informa
// mensagens/dia e ticket, esses números reais mandam na conta.
//
// contatos/mês → derivado das avaliações quando não informado:
//   ~2,5% dos clientes deixam review, acumulados em ~36 meses, e ~45%
//   dos contatos viram cliente ⇒ contatos/dia ≈ avaliações × 0,08.
// fração perdida = 4% (mesmo aberto) + 20% × (fração do tempo fechado).
// dos perdidos, 20% (conservador) teriam fechado se respondidos na hora.
// ───────────────────────────────────────────────────────────
function calcularPrejuizo(seg, msgsDia, ticket, place = {}) {
  const def = SEGMENTOS[seg] || SEGMENTOS.outro;
  const reviews = Number(place.userRatingCount) || 0;

  // Contatos/dia: número do usuário (real) tem prioridade; senão deriva das
  // avaliações — com TETO pra não explodir em redes/grandes (ex: 14 mil reviews).
  const usouMsgsUsuario = Number(msgsDia) > 0;
  const contatosDiaDerivado = Math.min(40, Math.max(3, Math.round(reviews * 0.08)));
  const m = usouMsgsUsuario ? Number(msgsDia) : contatosDiaDerivado;

  // Ticket: do usuário (real) ou padrão do segmento
  const usouTicketUsuario = Number(ticket) > 0;
  const t = usouTicketUsuario ? Number(ticket) : def.ticket;

  // Conta 100% real só quando AMBOS os números vêm do usuário
  const calculoReal = usouMsgsUsuario && usouTicketUsuario;

  // Janela de perda a partir do horário REAL
  const horas = horasAbertasSemana(place.horarios);
  const fracaoFechado = horas ? horas.fracaoFechado : 0.6; // sem horário: assume 60% fechado
  const fracaoPerdida = 0.04 + 0.20 * fracaoFechado;
  const convAposPerda = 0.20; // dos perdidos, % que teria fechado (conservador)

  const contatosMes = m * 30;
  const perdidosMes = contatosMes * fracaoPerdida;
  const leadsPerdidosFloat = perdidosMes * convAposPerda;
  const leadsPerdidosMes = Math.round(leadsPerdidosFloat);
  const prejuizoMes = Math.round(leadsPerdidosFloat * t);

  return {
    prejuizoMes,
    msgsDia: m,
    ticket: t,
    leadsPerdidosMes,
    // transparência: o que veio de dado real vs. estimado
    calculoReal,
    usouEstimativa: !calculoReal,
    baseContatos: usouMsgsUsuario ? "informado" : "avaliacoes",
    baseTicket: usouTicketUsuario ? "informado" : "segmento",
    reviewsBase: reviews,
    horasSemana: horas ? horas.horasSemana : null,
    fracaoFechadoPct: Math.round(fracaoFechado * 100),
    fracaoPerdidaPct: Math.round(fracaoPerdida * 100),
    convAposPerdaPct: Math.round(convAposPerda * 100),
  };
}

// ───────────────────────────────────────────────────────────
// Claude — diagnóstico + 3 mensagens + próximo passo
// ───────────────────────────────────────────────────────────
function montarPromptClaude(dados) {
  const { place, segLabel, score, prejuizo, cidade } = dados;
  const reais = (n) =>
    "R$ " + Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
  return `Você é o assistente comercial do Vagner, que vende AGENTES DE IA de atendimento ("recepcionista digital 24/7") para negócios no Brasil. Vagner está prospectando este negócio REAL:

DADOS REAIS (Google):
- Nome: ${place.nome}
- Segmento: ${segLabel}
- Cidade: ${cidade}
- Endereço: ${place.endereco || "não informado"}
- Nota no Google: ${place.rating != null ? place.rating : "sem nota"}
- Total de avaliações: ${place.userRatingCount || 0}
- Tem site? ${place.website ? "SIM (" + place.website + ")" : "NÃO"}
- Telefone público? ${place.phone ? "SIM" : "NÃO"}
- Status: ${place.businessStatus || "desconhecido"}
- Horário: ${place.horarios ? "aberto ~" + (prejuizo.horasSemana ?? "?") + "h/semana (fica " + prejuizo.fracaoFechadoPct + "% do tempo fechado)" : "não informado no Google"}
- Score de oportunidade calculado: ${score}/100
- Prejuízo mensal: ${prejuizo.calculoReal
  ? `${reais(prejuizo.prejuizoMes)} (≈ ${prejuizo.leadsPerdidosMes} clientes/mês), calculado com os números REAIS que o Vagner informou (${prejuizo.msgsDia} contatos/dia, ticket ${reais(prejuizo.ticket)}). Pode citar esse valor com segurança.`
  : `NÃO calculado com dados reais do negócio (o Vagner não informou contatos/dia nem ticket). NÃO invente nem cite um valor em reais — fale do RISCO de perder clientes de forma qualitativa, sem número cravado.`}

Responda APENAS com um JSON válido (sem texto fora do JSON, sem markdown) neste formato exato:
{
  "diagnostico": "3 a 4 frases específicas baseadas nos DADOS REAIS acima. Cite o número real de avaliações, a nota real e se tem ou não site. Aponte os pontos fracos prováveis de atendimento DESTE segmento (${segLabel}) e por que custam caro em clientes perdidos.",
  "mensagens": [
    { "angulo": "Elogio + dor", "texto": "mensagem pronta pra WhatsApp/DM que elogia a reputação real (cite a nota/avaliações) e aponta o buraco no atendimento" },
    { "angulo": "Prejuízo direto", "texto": "mensagem que foca no dinheiro perdido por não atender na hora. ${prejuizo.calculoReal ? "Pode citar ~" + reais(prejuizo.prejuizoMes) + "/mês de forma natural." : "NÃO cite valor em reais (não foi calculado com dados reais) — fale do prejuízo de forma qualitativa, ex: 'cada cliente que não responde na hora vira venda do concorrente'."}" },
    { "angulo": "Curiosidade/prova", "texto": "mensagem curta que provoca curiosidade e oferece mostrar o agente funcionando" }
  ],
  "proximo_passo": "1 frase com a melhor próxima ação para ESTE caso específico."
}

REGRAS das mensagens:
- Português do Brasil, calorosas, profissionais, humanas. NADA de linguagem de robô.
- Assine como "Vagner".
- NUNCA fale em demitir funcionários. Fale em "não perder cliente" e "atender 24h sem aumentar a equipe".
- Cada mensagem com no máximo ~4 linhas. Use o nome real do negócio.`;
}

async function chamarClaude(prompt) {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: 1500,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    const err = new Error(`Anthropic ${resp.status}`);
    err.status = resp.status;
    err.body = body;
    throw err;
  }
  const json = await resp.json();
  const texto = (json.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  let limpo = texto.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  // Caso venha cercado em algum lugar do meio
  limpo = limpo.replace(/```json/gi, "").replace(/```/g, "").trim();
  try {
    return JSON.parse(limpo);
  } catch {
    // tenta extrair o primeiro bloco { ... }
    const m = limpo.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch {}
    }
    return null;
  }
}

function fallbackIA(place, segLabel, prejuizo) {
  const reais = (n) => "R$ " + Number(n).toLocaleString("pt-BR");
  const temSite = place.website ? "tem site" : "nem site tem";
  return {
    diagnostico: `${place.nome} tem ${place.userRatingCount || 0} avaliações e nota ${place.rating ?? "—"} no Google, mas ${temSite}. Em ${segLabel}, a maioria dos contatos chega por WhatsApp/Instagram fora do horário comercial e fica sem resposta. Cada lead que não é atendido na hora vira cliente do concorrente.${prejuizo.calculoReal ? ` Pelos seus números, isso é perto de ${reais(prejuizo.prejuizoMes)} por mês.` : ""}`,
    mensagens: [
      { angulo: "Elogio + dor", texto: `Oi! Vi a ${place.nome} no Google — ${place.userRatingCount || 0} avaliações e nota ${place.rating ?? "ótima"}, parabéns! Só fiquei pensando: quantos clientes mandam mensagem fora do horário e acabam sem resposta? Consigo deixar isso resolvido com um atendimento 24h. Posso te mostrar? — Vagner` },
      { angulo: "Prejuízo direto", texto: prejuizo.calculoReal
        ? `Olá! Fiz uma conta rápida sobre a ${place.nome}: pelos contatos que chegam e não são respondidos na hora, dá pra perder algo perto de ${reais(prejuizo.prejuizoMes)} por mês em clientes. Dá pra recuperar a maior parte disso sem aumentar a equipe. Topa eu te explicar em 5 min? — Vagner`
        : `Olá! Uma dúvida sobre a ${place.nome}: todo contato que chega fora do horário e não é respondido na hora costuma virar venda do concorrente. Dá pra atender 24h e não perder esses clientes, sem aumentar a equipe. Topa eu te explicar em 5 min? — Vagner` },
      { angulo: "Curiosidade/prova", texto: `Oi! Montei uma coisa que acho que vai te surpreender sobre o atendimento da ${place.nome}. Posso te mandar um exemplo funcionando agora? — Vagner` },
    ],
    proximo_passo: `Mandar a mensagem de "Elogio + dor" hoje e, se responder, oferecer uma demonstração rápida do agente.`,
  };
}

// ───────────────────────────────────────────────────────────
// Rotas
// ───────────────────────────────────────────────────────────
app.get("/api/segmentos", (_req, res) => {
  res.json(
    Object.entries(SEGMENTOS).map(([id, v]) => ({ id, label: v.label }))
  );
});

app.get("/api/saude", (_req, res) => {
  res.json({
    ok: true,
    temGoogle: !!GOOGLE_PLACES_API_KEY,
    temClaude: !!ANTHROPIC_API_KEY,
    modelo: ANTHROPIC_MODEL,
  });
});

app.post("/analisar", rateLimit, async (req, res) => {
  try {
    const { nome, cidade, segmento, mensagensDia, ticket } = req.body || {};
    if (!nome || !cidade) {
      return res
        .status(400)
        .json({ erro: "input", mensagem: "Informe o nome do negócio e a cidade." });
    }
    if (!GOOGLE_PLACES_API_KEY || !ANTHROPIC_API_KEY) {
      return res.status(500).json({
        erro: "config",
        mensagem:
          "Servidor sem chaves configuradas. Defina GOOGLE_PLACES_API_KEY e ANTHROPIC_API_KEY.",
      });
    }

    // Teto de gasto diário
    const gasto = await gastoHoje();
    if (gasto + COST_PER_ANALISE_USD > DAILY_BUDGET_USD) {
      return res.status(429).json({
        erro: "orcamento",
        mensagem:
          "Atingimos o teto de gasto de hoje para proteger sua conta. As análises voltam amanhã (ou aumente DAILY_BUDGET_USD).",
      });
    }

    const seg = SEGMENTOS[segmento] ? segmento : "outro";
    const segLabel = SEGMENTOS[seg].label;
    const query = `${nome}, ${cidade}`;

    // A) Google Places
    const place = await buscarPlace(query);
    if (!place) {
      return res.status(404).json({
        erro: "nao_encontrado",
        mensagem: `Não encontrei "${nome}" em ${cidade} no Google. Confira o nome e a cidade e tente de novo.`,
      });
    }

    // B) Score
    const oportunidade = calcularScore(place, seg);

    // C) Prejuízo
    const prejuizo = calcularPrejuizo(seg, mensagensDia, ticket, place);

    // D) Claude
    const prompt = montarPromptClaude({
      place,
      segLabel,
      score: oportunidade.score,
      prejuizo,
      cidade,
    });
    let ia = await chamarClaude(prompt);
    if (!ia || !Array.isArray(ia.mensagens)) {
      ia = fallbackIA(place, segLabel, prejuizo);
    }

    // Registra gasto estimado
    await registrarGasto(COST_PER_ANALISE_USD);

    // Salva no histórico
    const hist = await lerJSON(HIST_FILE, []);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const registro = {
      id,
      data: new Date().toISOString(),
      nome: place.nome,
      cidade,
      segmento: seg,
      segLabel,
      score: oportunidade.score,
      faixa: oportunidade.faixa,
      prejuizoMes: prejuizo.prejuizoMes,
      rating: place.rating,
      userRatingCount: place.userRatingCount,
      temSite: !!place.website,
      status: "novo",
    };
    hist.push(registro);
    await escreverJSON(HIST_FILE, hist);

    res.json({
      id,
      place,
      segLabel,
      oportunidade,
      prejuizo,
      ia,
    });
  } catch (e) {
    console.error("Erro /analisar:", e.status || "", e.message, e.body || "");
    if (e.status === 403 || e.status === 401) {
      return res.status(502).json({
        erro: "chave",
        mensagem:
          "Uma das chaves de API foi recusada. Verifique GOOGLE_PLACES_API_KEY / ANTHROPIC_API_KEY no servidor.",
      });
    }
    res.status(502).json({
      erro: "externo",
      mensagem:
        "Tivemos um problema ao consultar os serviços externos. Tente novamente em instantes.",
    });
  }
});

app.get("/historico", async (_req, res) => {
  const hist = await lerJSON(HIST_FILE, []);
  hist.sort((a, b) => b.score - a.score);
  res.json(hist);
});

app.post("/atualizar-status", async (req, res) => {
  const { id, status } = req.body || {};
  const validos = ["novo", "contatado", "respondeu", "fechou"];
  if (!id || !validos.includes(status)) {
    return res.status(400).json({ erro: "input", mensagem: "id ou status inválido." });
  }
  const hist = await lerJSON(HIST_FILE, []);
  const item = hist.find((h) => h.id === id);
  if (!item) return res.status(404).json({ erro: "nao_encontrado" });
  item.status = status;
  await escreverJSON(HIST_FILE, hist);
  res.json({ ok: true, id, status });
});

// Front (arquivo único)
app.use(express.static(path.join(__dirname, "public")));
app.get("/", (_req, res) =>
  res.sendFile(path.join(__dirname, "public", "index.html"))
);

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Máquina de Prospecção rodando em http://127.0.0.1:${PORT}`);
  console.log(`  Google: ${GOOGLE_PLACES_API_KEY ? "ok" : "FALTANDO"} | Claude: ${ANTHROPIC_API_KEY ? "ok" : "FALTANDO"} (${ANTHROPIC_MODEL})`);
  console.log(`  CORS: ${ALLOWED_ORIGINS.join(", ")} | Teto/dia: $${DAILY_BUDGET_USD}`);
});
