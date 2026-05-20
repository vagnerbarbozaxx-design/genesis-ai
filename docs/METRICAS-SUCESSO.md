# Métricas de Sucesso — KPIs que provam ROI

> Toda clínica é avaliada **mensalmente** contra esses KPIs.
> Se algum cair abaixo da meta por 7 dias seguidos, o time Genesis recebe alerta no Slack.

---

## KPIs principais (no dashboard da clínica)

### 1. Tempo de resposta da 1ª mensagem
**Meta:** < 30 segundos
**Como medimos:** `MIN(criado_em direcao=enviada) - MIN(criado_em direcao=recebida)` por conversa, agregado p50/p95.
**Por que importa:** Cada minuto de espera derruba a taxa de conversão.
**Onde aparece:** `metricas_diarias.taxa_resposta_seg_p50` e `_p95`.

---

### 2. Conversão lead → agendamento
**Meta:** ≥ 35% (média do mercado: 12-18%)
**Como medimos:** `agendamentos / leads_novos` por mês.
**Por que importa:** É o número que justifica a mensalidade.
**Onde aparece:** `metricas_diarias.conversao_lead_agendamento`.

---

### 3. Taxa de no-show
**Meta:** < 15% (média do mercado: 25-35%)
**Como medimos:** `agendamentos status='no-show' / agendamentos confirmados`.
**Por que importa:** O lembrete 24h do workflow `03-followup-noshow` deve atacar isso direto.

---

### 4. Reativação de lead frio (>30 dias)
**Meta:** ≥ 8% de reativados respondem
**Como medimos:** Leads que receberam mensagem de reativação e voltaram a conversar / total disparado.
**Por que importa:** Lead frio é dinheiro parado.

---

### 5. Tempo até o 1º agendamento
**Meta:** < 24h da 1ª mensagem
**Como medimos:** Δt entre `leads.primeiro_contato` e `agendamentos.criado_em`.

---

### 6. NPS da clínica (mensal)
**Meta:** ≥ 70
**Como medimos:** Survey 1 pergunta enviado dia 30 e 60.

---

## KPIs operacionais (uso interno Genesis)

| Métrica                          | Meta      |
|----------------------------------|-----------|
| Custo Claude por conversa        | < R$ 0,40 |
| % de escalações pra humano       | < 8%      |
| Uptime API (mês)                 | ≥ 99.5%   |
| Latência média Claude API        | < 4s      |
| Erros de webhook Meta            | < 1%      |
| Custo total por clínica/mês      | < R$ 60   |

---

## Gatilhos de intervenção

- **Conversão < 25% por 14 dias:** revisar prompt + 30min de coaching com a dona.
- **Tempo resposta p95 > 60s:** investigar Claude API/Postgres.
- **Escalação > 15%:** prompt ou overrides incorretos.
- **No-show > 25%:** investigar template WhatsApp.

---

## Cálculo da garantia (+30% em 60 dias)

```
baseline = média mensal de agendamentos nos 3 meses pré-Genesis
meta = baseline * 1.30
real = média mensal de agendamentos nos 2 meses pós-Genesis (dia 30 a 60)

se real >= meta: OK
se real <  meta: devolução integral (mensalidade + setup)
```

A baseline é coletada **antes do go-live** via export da agenda da clínica.
