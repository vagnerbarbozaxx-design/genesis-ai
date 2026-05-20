-- ============================================================
-- GENESIS AI — Schema Postgres
-- Multi-tenant desde o dia 1: cada clínica é um tenant isolado
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- 1. CLÍNICAS (tenants)
-- ============================================================
CREATE TABLE IF NOT EXISTS clinicas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome VARCHAR(255) NOT NULL,
  cnpj VARCHAR(18) UNIQUE,
  email_contato VARCHAR(255),
  whatsapp_numero VARCHAR(20) UNIQUE,            -- E.164: +5511999999999
  whatsapp_phone_id VARCHAR(50),                 -- ID da Meta Cloud API
  instagram_handle VARCHAR(100),
  instagram_page_id VARCHAR(50),
  google_calendar_id VARCHAR(255),
  endereco TEXT,
  cidade VARCHAR(100),
  estado VARCHAR(2),
  tipo_clinica VARCHAR(50),                      -- estetica, odonto, dermato, medicina
  segmento VARCHAR(40) DEFAULT 'estetica' CHECK (segmento IN ('estetica', 'odontologia', 'dermatologia', 'medicina')),
  especialidade_medica VARCHAR(120),             -- só preenchido quando segmento = 'medicina'
  nome_recepcionista VARCHAR(100) DEFAULT 'Sofia',
  prompt_overrides JSONB DEFAULT '{}'::jsonb,
  procedimentos JSONB DEFAULT '[]'::jsonb,       -- [{nome, preco_min, preco_max, duracao_min}]
  horarios JSONB DEFAULT '{}'::jsonb,            -- {segunda: "09:00-19:00", ...}
  profissionais JSONB DEFAULT '[]'::jsonb,
  formas_pagamento TEXT[],
  diferenciais TEXT[],
  telefone_emergencia VARCHAR(20),
  plano VARCHAR(20) DEFAULT 'essencial',         -- essencial, pro, premium
  ativo BOOLEAN DEFAULT true,
  criado_em TIMESTAMPTZ DEFAULT NOW(),
  atualizado_em TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clinicas_whatsapp ON clinicas(whatsapp_numero);
CREATE INDEX IF NOT EXISTS idx_clinicas_instagram ON clinicas(instagram_page_id);
CREATE INDEX IF NOT EXISTS idx_clinicas_ativo ON clinicas(ativo);
CREATE INDEX IF NOT EXISTS idx_clinicas_segmento ON clinicas(segmento);

-- ============================================================
-- 2. USUÁRIOS DO DASHBOARD (donas + atendentes humanas)
-- ============================================================
CREATE TABLE IF NOT EXISTS usuarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinica_id UUID REFERENCES clinicas(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL UNIQUE,
  senha_hash VARCHAR(255) NOT NULL,
  nome VARCHAR(255),
  papel VARCHAR(20) DEFAULT 'dona',              -- dona, atendente, super_admin
  ativo BOOLEAN DEFAULT true,
  ultimo_login TIMESTAMPTZ,
  criado_em TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usuarios_email ON usuarios(email);
CREATE INDEX IF NOT EXISTS idx_usuarios_clinica ON usuarios(clinica_id);

-- ============================================================
-- 3. LEADS (pessoas que falam com o agente)
-- ============================================================
CREATE TABLE IF NOT EXISTS leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinica_id UUID NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE,
  nome VARCHAR(255),
  telefone VARCHAR(20),                          -- E.164
  email VARCHAR(255),
  instagram_handle VARCHAR(100),
  origem VARCHAR(50),                            -- whatsapp, instagram, site, indicacao
  estado VARCHAR(20) DEFAULT 'novo',             -- novo, qualificado, agendado, cliente, perdido
  score_intencao INT DEFAULT 0,                  -- 0-100
  tags TEXT[] DEFAULT ARRAY[]::TEXT[],
  procedimento_interesse VARCHAR(100),
  ltv_estimado DECIMAL(10,2),
  notas_humano TEXT,                             -- anotações da dona
  primeiro_contato TIMESTAMPTZ DEFAULT NOW(),
  ultimo_contato TIMESTAMPTZ DEFAULT NOW(),
  atualizado_em TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(clinica_id, telefone),
  UNIQUE(clinica_id, instagram_handle)
);

CREATE INDEX IF NOT EXISTS idx_leads_clinica ON leads(clinica_id);
CREATE INDEX IF NOT EXISTS idx_leads_estado ON leads(estado);
CREATE INDEX IF NOT EXISTS idx_leads_telefone ON leads(telefone);
CREATE INDEX IF NOT EXISTS idx_leads_ultimo_contato ON leads(ultimo_contato);

-- ============================================================
-- 4. CONVERSAS (mensagens individuais)
-- ============================================================
CREATE TABLE IF NOT EXISTS conversas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  clinica_id UUID NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE,
  canal VARCHAR(20) NOT NULL,                    -- whatsapp, instagram
  direcao VARCHAR(10) NOT NULL,                  -- recebida, enviada
  conteudo TEXT,
  midia_url TEXT,
  midia_tipo VARCHAR(20),                        -- image, audio, video, document
  metadados JSONB DEFAULT '{}'::jsonb,           -- meta_message_id, score_claude, modelo_usado, custo_tokens
  enviado_por VARCHAR(20) DEFAULT 'agente',      -- agente, humano
  usuario_id UUID REFERENCES usuarios(id),       -- preenchido se enviado_por = humano
  criado_em TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversas_lead ON conversas(lead_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_conversas_clinica ON conversas(clinica_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_conversas_direcao ON conversas(direcao);

-- ============================================================
-- 5. AGENDAMENTOS
-- ============================================================
CREATE TABLE IF NOT EXISTS agendamentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  clinica_id UUID NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE,
  procedimento VARCHAR(100) NOT NULL,
  profissional VARCHAR(100),
  data_hora TIMESTAMPTZ NOT NULL,
  duracao_min INT DEFAULT 60,
  status VARCHAR(20) DEFAULT 'agendado',         -- agendado, confirmado, realizado, no-show, cancelado
  google_event_id VARCHAR(255),
  valor DECIMAL(10,2),
  observacoes TEXT,
  motivo_cancelamento TEXT,
  confirmado_em TIMESTAMPTZ,
  realizado_em TIMESTAMPTZ,
  criado_em TIMESTAMPTZ DEFAULT NOW(),
  atualizado_em TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agendamentos_clinica_data ON agendamentos(clinica_id, data_hora);
CREATE INDEX IF NOT EXISTS idx_agendamentos_lead ON agendamentos(lead_id);
CREATE INDEX IF NOT EXISTS idx_agendamentos_status ON agendamentos(status);

-- ============================================================
-- 6. ESCALAÇÕES (quando o agente passa pra humano)
-- ============================================================
CREATE TABLE IF NOT EXISTS escalacoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  clinica_id UUID NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE,
  motivo TEXT,
  urgencia VARCHAR(20),                          -- baixa, media, alta
  resumo TEXT,
  sugestao_resposta TEXT,
  resolvido BOOLEAN DEFAULT false,
  resolvido_por UUID REFERENCES usuarios(id),
  resolvido_em TIMESTAMPTZ,
  criado_em TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_escalacoes_clinica_resolvido ON escalacoes(clinica_id, resolvido);

-- ============================================================
-- 7. MÉTRICAS DIÁRIAS (agregadas, populadas por cron)
-- ============================================================
CREATE TABLE IF NOT EXISTS metricas_diarias (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinica_id UUID NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE,
  data DATE NOT NULL,
  leads_novos INT DEFAULT 0,
  conversas_total INT DEFAULT 0,
  mensagens_recebidas INT DEFAULT 0,
  mensagens_enviadas INT DEFAULT 0,
  agendamentos_criados INT DEFAULT 0,
  agendamentos_confirmados INT DEFAULT 0,
  no_shows INT DEFAULT 0,
  escalacoes INT DEFAULT 0,
  taxa_resposta_seg_p50 INT,
  taxa_resposta_seg_p95 INT,
  conversao_lead_agendamento DECIMAL(5,2),
  custo_claude_brl DECIMAL(8,2),
  UNIQUE(clinica_id, data)
);

CREATE INDEX IF NOT EXISTS idx_metricas_clinica_data ON metricas_diarias(clinica_id, data DESC);

-- ============================================================
-- 8. PROSPECTS (clínicas-alvo na prospecção Genesis -> clínicas)
-- ============================================================
CREATE TABLE IF NOT EXISTS prospects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome VARCHAR(255) NOT NULL,
  cidade VARCHAR(100),
  estado VARCHAR(2),
  endereco TEXT,
  telefone VARCHAR(20),
  email VARCHAR(255),
  site VARCHAR(255),
  instagram_handle VARCHAR(100),
  instagram_seguidores INT,
  instagram_bio TEXT,
  instagram_ultimo_post_em TIMESTAMPTZ,
  google_rating DECIMAL(2,1),
  google_reviews INT,
  segmento VARCHAR(50),                          -- estetica, odonto, dermato
  score_qualificacao INT,                        -- 0-100 (Claude)
  diagnostico_dor TEXT,                          -- frase única gerada por Claude
  outreach_mensagem TEXT,                        -- DM gerada
  outreach_status VARCHAR(20) DEFAULT 'pendente',-- pendente, enviado, respondido, agendado, fechado, perdido
  outreach_enviado_em TIMESTAMPTZ,
  respondeu BOOLEAN DEFAULT false,
  virou_cliente_clinica_id UUID REFERENCES clinicas(id),
  notas TEXT,
  criado_em TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prospects_score ON prospects(score_qualificacao DESC);
CREATE INDEX IF NOT EXISTS idx_prospects_status ON prospects(outreach_status);

-- ============================================================
-- TRIGGERS — manter atualizado_em
-- ============================================================
CREATE OR REPLACE FUNCTION trg_atualizar_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.atualizado_em = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS t_clinicas_atualizado ON clinicas;
CREATE TRIGGER t_clinicas_atualizado BEFORE UPDATE ON clinicas
  FOR EACH ROW EXECUTE FUNCTION trg_atualizar_timestamp();

DROP TRIGGER IF EXISTS t_leads_atualizado ON leads;
CREATE TRIGGER t_leads_atualizado BEFORE UPDATE ON leads
  FOR EACH ROW EXECUTE FUNCTION trg_atualizar_timestamp();

DROP TRIGGER IF EXISTS t_agendamentos_atualizado ON agendamentos;
CREATE TRIGGER t_agendamentos_atualizado BEFORE UPDATE ON agendamentos
  FOR EACH ROW EXECUTE FUNCTION trg_atualizar_timestamp();

-- ============================================================
-- VIEWS úteis
-- ============================================================

-- Leads com último contato + contagem de mensagens (para Conversas no dashboard)
CREATE OR REPLACE VIEW v_leads_resumo AS
SELECT
  l.id, l.clinica_id, l.nome, l.telefone, l.estado, l.score_intencao,
  l.procedimento_interesse, l.tags, l.ultimo_contato,
  COUNT(c.id) AS total_mensagens,
  MAX(c.criado_em) FILTER (WHERE c.direcao = 'recebida') AS ultima_recebida_em
FROM leads l
LEFT JOIN conversas c ON c.lead_id = l.id
GROUP BY l.id;

-- Funil de conversão por clínica (últimos 30 dias)
CREATE OR REPLACE VIEW v_funil_30d AS
SELECT
  clinica_id,
  COUNT(*) FILTER (WHERE estado = 'novo')        AS novos,
  COUNT(*) FILTER (WHERE estado = 'qualificado') AS qualificados,
  COUNT(*) FILTER (WHERE estado = 'agendado')    AS agendados,
  COUNT(*) FILTER (WHERE estado = 'cliente')     AS clientes,
  COUNT(*) FILTER (WHERE estado = 'perdido')     AS perdidos
FROM leads
WHERE primeiro_contato >= NOW() - INTERVAL '30 days'
GROUP BY clinica_id;
