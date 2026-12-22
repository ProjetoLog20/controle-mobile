-- Desconto registrado na devolução do aparelho: valor em reais, motivo (lista fixa) e descrição.
-- Sem desconto, as três colunas ficam vazias. Só o administrador corrige depois da devolução; a última correção
-- fica no vínculo (quem, quando e por quê) e todas ficam na auditoria.
ALTER TABLE vinculos ADD COLUMN IF NOT EXISTS desconto_valor numeric(10, 2);
ALTER TABLE vinculos ADD COLUMN IF NOT EXISTS desconto_motivo text;
ALTER TABLE vinculos ADD COLUMN IF NOT EXISTS desconto_descricao text;
ALTER TABLE vinculos ADD COLUMN IF NOT EXISTS desconto_corrigido_em timestamptz;
ALTER TABLE vinculos ADD COLUMN IF NOT EXISTS desconto_corrigido_por integer REFERENCES usuarios (id);
ALTER TABLE vinculos ADD COLUMN IF NOT EXISTS desconto_correcao text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vinculos_desconto_ck') THEN
    ALTER TABLE vinculos ADD CONSTRAINT vinculos_desconto_ck CHECK (
      (desconto_valor IS NULL AND desconto_motivo IS NULL AND desconto_descricao IS NULL)
      OR (desconto_valor > 0 AND status = 'encerrado'
          AND desconto_motivo IN ('dano', 'perda', 'roubo', 'acessorio', 'mau_uso', 'outro'))
    );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS vinculos_desconto_ix ON vinculos (data_devolucao) WHERE desconto_valor IS NOT NULL;
