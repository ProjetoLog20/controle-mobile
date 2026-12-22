-- Número de série do fabricante e modelo no aparelho, e a filial CDD DIADEMA.

-- Opcional; quando informado, único (sem diferenciar maiúsculas). O IMEI continua sendo a identificação principal.
ALTER TABLE aparelhos ADD COLUMN IF NOT EXISTS serial text;
CREATE UNIQUE INDEX IF NOT EXISTS aparelhos_serial_uk ON aparelhos (upper(serial)) WHERE serial IS NOT NULL;

-- Nome do aparelho, como vem do fornecedor (ex.: GALAXY A17 - 128GB). Opcional.
ALTER TABLE aparelhos ADD COLUMN IF NOT EXISTS modelo text;

INSERT INTO filiais (codigo, nome)
SELECT 'CDD DIADEMA', 'CDD DIADEMA'
 WHERE NOT EXISTS (SELECT 1 FROM filiais WHERE upper(codigo) = 'CDD DIADEMA' OR upper(nome) = 'CDD DIADEMA');
