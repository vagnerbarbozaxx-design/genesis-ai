# Genesis AI

**Recepcionista Digital 24/7 para clínicas de estética avançada, odontologia estética e dermatologia.**

Genesis AI é uma plataforma multi-tenant que vende para clínicas brasileiras um agente de IA que atende leads pelo WhatsApp e Instagram 24h por dia, qualifica em conversa natural, agenda diretamente no Google Calendar da clínica, faz follow-up de no-show e reativa leads frios. O agente usa Claude (Sonnet 4.5 para casos complexos, Haiku 4.5 para volume) com prompt customizado por clínica, memória persistente em Postgres, e está orquestrado em n8n self-hosted.

A promessa comercial é objetiva: **+30% de agendamentos em 60 dias ou devolvemos o investimento.** O sistema substitui a recepcionista humana nas horas mortas (noite, fim de semana, feriado) — que é exatamente quando a maioria dos leads de estética chega no Instagram. Cada conversa fica registrada no CRM e a dona da clínica vê tudo em tempo real num dashboard.

A stack foi escolhida para ser barata de operar e fácil de escalar horizontalmente: uma VPS Hostinger roda n8n + Postgres + Redis + API Node + dashboard React, e a única despesa variável é o consumo da Claude API (estimado em R$ 15-40 por clínica por mês em volume médio). Multi-tenant desde o dia 1 — uma única instalação atende N clínicas sem fork de código.

---

## Arquitetura

```
┌─────────────────────────────────────────────────────────────────┐
│                       USUÁRIA FINAL (lead)                      │
│                  WhatsApp  /  Instagram DM                      │
└──────────────────────────────┬──────────────────────────────────┘
                               │ (webhook)
                               ▼
┌─────────────────────────────────────────────────────────────────┐
│                       Meta Cloud API                            │
└──────────────────────────────┬──────────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────────┐
│          Node.js API  (Express, JWT, webhooks signature)        │
│   /webhook/whatsapp   /webhook/instagram   /api/dashboard/*     │
└──────┬────────────────────────┬──────────────────────────┬──────┘
       │                        │                          │
       ▼                        ▼                          ▼
┌────────────────┐   ┌──────────────────┐    ┌──────────────────┐
│   n8n          │   │   Postgres       │    │   Redis          │
│  (workflows:   │   │ clinicas, leads, │    │  sessões, cache, │
│  recepcionista,│   │ conversas,       │    │  rate limit      │
│  followup,     │   │ agendamentos,    │    │                  │
│  reativação)   │   │ metricas         │    │                  │
└──────┬─────────┘   └──────────────────┘    └──────────────────┘
       │
       ├──────────────────────────────┐
       ▼                              ▼
┌──────────────────┐         ┌────────────────────┐
│  Claude API      │         │ Google Calendar    │
│  Sonnet 4.5      │         │ (cria, atualiza,   │
│  Haiku 4.5       │         │ cancela eventos)   │
└──────────────────┘         └────────────────────┘
                               │
                               ▼
                  ┌──────────────────────────────┐
                  │  Dashboard React (Vite+Tail) │
                  │  Login / Conversas / Agenda  │
                  │  Leads (Kanban) / Configs    │
                  └──────────────────────────────┘
```

---

## Quickstart (15 minutos)

**Pré-requisitos:** Docker + Docker Compose, conta Meta Developer, conta Anthropic, domínio apontando pra VPS.

```bash
# 1. Clonar e configurar
git clone <repo> genesis-ai
cd genesis-ai
cp .env.example .env
# Editar .env com suas chaves (Anthropic, Meta, Google, etc.)

# 2. Subir tudo
docker compose up -d

# 3. Criar schema do banco
docker compose exec api npm run db:migrate

# 4. Criar primeira clínica de teste
docker compose exec api npm run clinica:criar

# 5. Configurar webhook Meta apontando pra:
# https://<seu-dominio>/webhook/whatsapp
```

Dashboard sobe em `https://<seu-dominio>/dashboard`. n8n em `https://<seu-dominio>/n8n` (basic auth).

---

## Adicionar uma nova clínica

1. Acesse o dashboard como super-admin.
2. Vá em **Configurações > Nova Clínica**.
3. Preencha:
   - Nome, CNPJ, endereço
   - Número WhatsApp Business (precisa estar verificado no Meta)
   - Handle do Instagram
   - Google Calendar ID (a dona compartilha o calendário com a service account)
   - Procedimentos oferecidos (nome, faixa de preço, duração)
   - Horários de funcionamento
   - Profissionais
   - Diferenciais da clínica (3-5 frases curtas)
4. O sistema gera automaticamente o prompt customizado a partir do prompt mestre + overrides da clínica.
5. Rode `npm run testar-clinica <id>` localmente para simular 5 conversas antes de ativar.
6. Marque **Ativo** no dashboard. Pronto.

Tempo total estimado: **1h30 a 2h por clínica** (com dados em mãos).

---

## Customizar prompt para uma clínica

O prompt mestre fica em `prompts/recepcionista-master.md`. Cada clínica tem um campo `prompt_overrides` (JSONB) no Postgres que **adiciona** ao prompt mestre — nunca substitui as regras invioláveis (LGPD, sem diagnóstico, sem promessa clínica, etc.).

Exemplos comuns de override:

```json
{
  "personalidade_extra": "Use linguagem ainda mais formal — clínica de luxo no Itaim.",
  "procedimentos_destaque": ["Ultraformer MPT", "Sculptra"],
  "objection_handling": {
    "preco_alto": "Reforce o resultado e o nível dos profissionais (Dra. X, doutora pela USP)."
  },
  "frase_assinatura": "Atendimento exclusivo para mulheres que valorizam excelência."
}
```

Documentação completa em [docs/PROMPT-CUSTOMIZACAO.md](docs/PROMPT-CUSTOMIZACAO.md).

---

## Métricas de sucesso (KPIs que provam ROI)

| Métrica                              | Meta             | Como medimos                       |
|--------------------------------------|------------------|------------------------------------|
| Tempo de resposta da 1ª mensagem     | < 30s            | timestamp_recebida vs enviada      |
| Conversão lead → agendamento         | ≥ 35%            | agendamentos / leads únicos        |
| Taxa de no-show                      | < 15%            | no-shows / agendamentos confirmados|
| Reativação de lead frio (>30 dias)   | ≥ 8%             | reativados / disparados            |
| NPS da clínica (mensal)              | ≥ 70             | survey no dashboard                |

Tudo isso aparece no dashboard da clínica em tempo real e a equipe Genesis recebe alerta no Slack se algum KPI cair abaixo da meta por 7 dias seguidos.

---

## Troubleshooting

**Webhook Meta não chega:** confira `META_VERIFY_TOKEN` no `.env` e na configuração do app Meta. Cheque logs com `docker compose logs api -f | grep webhook`.

**Claude API retorna 429 (rate limit):** o wrapper em `api/services/claude.js` já tem retry exponencial e fallback Sonnet → Haiku. Se persistir, suba o limite de tokens/min na conta Anthropic.

**Mensagem demora >10s pra ser respondida:** olhe o n8n executions. Geralmente é Claude API com latência alta — fallback para Haiku acelera.

**Google Calendar não cria evento:** confira se a service account tem permissão de escrita no calendário da clínica. `gcloud auth list` na VPS.

**Postgres lento:** verifique índices em `leads(clinica_id)` e `conversas(lead_id)`. Já criados no schema, mas conferir com `\di` no psql.

---

## Estrutura do repositório

```
genesis-ai/
├── workflows/        # JSON exportável de cada workflow n8n
├── prompts/          # Prompt mestre + variantes
├── api/              # Node.js (Express) — webhooks + dashboard backend
├── dashboard/        # React + Vite + Tailwind
├── prospeccao/       # Scripts de scraping + qualificação de leads (clínicas)
├── copy/             # DMs, emails, landing — todo o material de vendas
└── docs/             # Onboarding, customização, métricas
```

---

## Licença

Proprietário. Genesis AI © 2026.
