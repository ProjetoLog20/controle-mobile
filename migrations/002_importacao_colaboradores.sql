-- Importação da planilha de colaboradores do RH (sincronização por matrícula).

-- Quando o colaborador deixou de constar na planilha (ou foi desativado à mão). Volta a NULL se reativado.
ALTER TABLE colaboradores ADD COLUMN IF NOT EXISTS desligado_em timestamptz;
UPDATE colaboradores SET desligado_em = atualizado_em WHERE NOT ativo AND desligado_em IS NULL;

-- Filiais alcançadas pela importação (escopo do gestor) e resumo do que mudou.
ALTER TABLE importacoes ADD COLUMN IF NOT EXISTS filial_ids integer[] NOT NULL DEFAULT '{}';
ALTER TABLE importacoes ADD COLUMN IF NOT EXISTS desligados integer NOT NULL DEFAULT 0;
ALTER TABLE importacoes ADD COLUMN IF NOT EXISTS reativados integer NOT NULL DEFAULT 0;
ALTER TABLE importacoes ADD COLUMN IF NOT EXISTS transferidos integer NOT NULL DEFAULT 0;
ALTER TABLE importacoes ADD COLUMN IF NOT EXISTS sem_alteracao integer NOT NULL DEFAULT 0;
-- Listas por matrícula e nome (sem CPF) do que foi incluído, alterado, desligado e das pendências.
ALTER TABLE importacoes ADD COLUMN IF NOT EXISTS detalhes jsonb;
CREATE INDEX IF NOT EXISTS importacoes_criado_ix ON importacoes (criado_em DESC);

-- Filiais da operação. O nome é o que vem na coluna FILIAL da planilha do RH; o código é curto (até 20).
-- Não duplica filial já cadastrada com o mesmo código ou nome.
INSERT INTO filiais (codigo, nome)
SELECT t.codigo, t.nome
  FROM (VALUES
    ('CDR BAHIA', 'CDR BAHIA'),
    ('CDD SALVADOR', 'CDD SALVADOR'),
    ('CDD SAO CRISTOVAO', 'CDD SAO CRISTOVAO'),
    ('CDD FOZ DO IGUACU', 'CDD FOZ DO IGUACU'),
    ('CDD PRAIA GRANDE', 'CDD PRAIA GRANDE'),
    ('CDS FCO BELTRAO', 'CDS FCO BELTRAO'),
    ('CDL CAMACARI', 'CDL CAMAÇARI-INTERNALIZAÇÃO'),
    ('CDD CASCAVEL', 'CDD CASCAVEL'),
    ('CDD PETROPOLIS', 'CDD PETROPOLIS'),
    ('CDD LONDRINA', 'CDD LONDRINA'),
    ('CDD ARACAJU', 'CDD ARACAJU')
  ) AS t (codigo, nome)
 WHERE NOT EXISTS (
   SELECT 1 FROM filiais f WHERE upper(f.codigo) = upper(t.codigo) OR upper(f.nome) = upper(t.nome)
 );
