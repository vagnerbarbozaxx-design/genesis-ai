# Como Customizar o Prompt por Clínica

> O prompt mestre está em `prompts/recepcionista-master.md`. **Nunca edite o mestre por clínica.** Cada clínica tem um campo `prompt_overrides` (JSONB no Postgres) que **complementa** o mestre.
> Regras invioláveis (LGPD, sem diagnóstico, sem promessa clínica) **nunca** podem ser sobrescritas.

---

## Estrutura do JSON de overrides

```json
{
  "personalidade_extra": "Use linguagem ainda mais formal, atendimento de luxo no Itaim.",
  "procedimentos_destaque": ["Ultraformer MPT", "Sculptra"],
  "objection_handling": {
    "preco_alto": "Reforce o resultado e o nível das profissionais (Dra. X, doutora pela USP).",
    "ja_fui_em_outro_lugar": "Reconheça e ofereça avaliação gratuita pra ver o resultado atual."
  },
  "frase_assinatura": "Atendimento exclusivo para mulheres que valorizam excelência.",
  "regiao_atendida": "Itaim Bibi e Jardins, SP",
  "descontos_autorizados": [
    { "nome": "pacote_3_sessoes", "desconto_pct": 10 }
  ],
  "link_portfolio": "https://drive.google.com/drive/folders/XXX",
  "link_google_reviews": "https://g.page/r/CDXxxxx/review",
  "evitar_palavras": ["barato", "promoção"],
  "casos_referencia": [
    { "procedimento": "Botox", "cliente": "Maria T.", "depoimento": "Resultado natural, todo mundo elogiou." }
  ]
}
```

---

## Campos suportados

| Campo                      | Tipo     | Uso                                                                 |
|----------------------------|----------|----------------------------------------------------------------------|
| `personalidade_extra`      | string   | Adiciona ao tom base (formalidade, regionalismo, etc.)              |
| `procedimentos_destaque`   | array    | O que recomendar primeiro quando lead estiver em dúvida.            |
| `objection_handling`       | objeto   | Mapa objeção → resposta sugerida.                                   |
| `frase_assinatura`         | string   | Frase que pode aparecer no fim de mensagens-chave.                  |
| `descontos_autorizados`    | array    | Descontos que o agente pode oferecer **sem** escalar.               |
| `link_portfolio`           | url      | Usado na ação `enviar_portfolio`.                                   |
| `link_google_reviews`      | url      | Usado no workflow `05-coleta-review-google`.                        |
| `evitar_palavras`          | array    | Palavras proibidas (ex: "barato").                                  |
| `casos_referencia`         | array    | Reviews que o agente pode citar (com permissão do cliente!).        |
| `pause_horarios`           | array    | Janelas em que o agente NÃO responde (deixa pra humana).            |

---

## Boas práticas

1. **Comece minimalista.** Só adicione override se for resolver problema observado em conversa real.
2. **Teste antes de ativar.** Use `npm run testar-clinica <id>`.
3. **Não duplique o mestre.** Se a regra já está no mestre, não repita.
4. **Cuidado com LGPD em `casos_referencia`.** Só use depoimentos com autorização escrita do cliente.

---

## O que NÃO usar override pra fazer

- ❌ Tirar a regra "nunca dê diagnóstico".
- ❌ Permitir desconto irrestrito.
- ❌ Trocar "WhatsApp" por canal não suportado.
- ❌ Mudar o output JSON.

Tentativas disso são bloqueadas pelo `seguranca-guardrails.md`.

---

## Como editar

Pelo dashboard: **Configurações > Prompt overrides** (editor JSON com validação).
Pelo banco: `UPDATE clinicas SET prompt_overrides = $1 WHERE id = $2`.
