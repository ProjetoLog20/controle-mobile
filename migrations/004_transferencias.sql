-- Transferência de aparelhos entre filiais (só o administrador). Cada transferência guarda quem fez, quando,
-- o motivo e, por aparelho, a filial de origem e a de destino. A importação de aparelhos que muda a filial
-- também registra uma transferência (importacao_id).

CREATE TABLE IF NOT EXISTS transferencias (
  id             serial PRIMARY KEY,
  usuario_id     integer REFERENCES usuarios (id),
  observacao     text,
  importacao_id  integer REFERENCES importacoes (id),
  criado_em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transferencias_criado_ix ON transferencias (criado_em DESC, id DESC);

CREATE TABLE IF NOT EXISTS transferencia_itens (
  id                 serial PRIMARY KEY,
  transferencia_id   integer NOT NULL REFERENCES transferencias (id) ON DELETE CASCADE,
  -- A exclusão de aparelho (só cadastro errado, nunca vinculado) leva junto o seu histórico de transferências.
  aparelho_id        integer NOT NULL REFERENCES aparelhos (id) ON DELETE CASCADE,
  filial_origem_id   integer NOT NULL REFERENCES filiais (id),
  filial_destino_id  integer NOT NULL REFERENCES filiais (id),
  CHECK (filial_origem_id <> filial_destino_id)
);
CREATE INDEX IF NOT EXISTS transferencia_itens_transferencia_ix ON transferencia_itens (transferencia_id);
CREATE INDEX IF NOT EXISTS transferencia_itens_aparelho_ix ON transferencia_itens (aparelho_id);
