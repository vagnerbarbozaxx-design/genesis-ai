-- Migration 002 — Adiciona segmento médico (consultórios médicos particulares)
-- Pode ser aplicada em bancos novos OU existentes (idempotente)

ALTER TABLE clinicas
  ADD COLUMN IF NOT EXISTS segmento VARCHAR(40) DEFAULT 'estetica',
  ADD COLUMN IF NOT EXISTS especialidade_medica VARCHAR(120);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'clinicas_segmento_check'
  ) THEN
    ALTER TABLE clinicas
      ADD CONSTRAINT clinicas_segmento_check
      CHECK (segmento IN ('estetica', 'odontologia', 'dermatologia', 'medicina'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_clinicas_segmento ON clinicas(segmento);

-- Backfill: clínicas que tinham tipo_clinica preenchido viram segmento equivalente
UPDATE clinicas SET segmento = 'estetica'      WHERE tipo_clinica = 'estetica'      AND segmento IS NULL;
UPDATE clinicas SET segmento = 'odontologia'   WHERE tipo_clinica = 'odonto'        AND segmento IS NULL;
UPDATE clinicas SET segmento = 'dermatologia'  WHERE tipo_clinica = 'dermato'       AND segmento IS NULL;
UPDATE clinicas SET segmento = 'medicina'      WHERE tipo_clinica = 'medicina'      AND segmento IS NULL;
