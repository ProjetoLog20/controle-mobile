-- Estrutura inicial do Controle de Celulares (R6: versionada, só para frente).
-- Roda dentro de uma transação aplicada por scripts/migrate.js.

CREATE TABLE IF NOT EXISTS filiais (
  id            serial PRIMARY KEY,
  codigo        text NOT NULL,
  nome          text NOT NULL,
  cidade        text,
  uf            char(2),
  ativa         boolean NOT NULL DEFAULT true,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS filiais_codigo_uk ON filiais (upper(codigo));

CREATE TABLE IF NOT EXISTS usuarios (
  id                serial PRIMARY KEY,
  login             text NOT NULL,
  nome              text NOT NULL,
  senha_hash        text NOT NULL,
  perfil            text NOT NULL CHECK (perfil IN ('admin', 'gestor', 'consulta')),
  filial_id         integer REFERENCES filiais (id),
  ativo             boolean NOT NULL DEFAULT true,
  deve_trocar_senha boolean NOT NULL DEFAULT true,
  ultimo_acesso     timestamptz,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS usuarios_login_uk ON usuarios (lower(login));

CREATE TABLE IF NOT EXISTS aparelhos (
  id            serial PRIMARY KEY,
  imei          text NOT NULL CHECK (imei ~ '^[0-9]{15}$'),
  filial_id     integer NOT NULL REFERENCES filiais (id),
  situacao      text NOT NULL DEFAULT 'disponivel'
                CHECK (situacao IN ('disponivel', 'em_uso', 'manutencao', 'baixado')),
  observacao    text,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS aparelhos_imei_uk ON aparelhos (imei);
CREATE INDEX IF NOT EXISTS aparelhos_filial_situacao_ix ON aparelhos (filial_id, situacao);

CREATE TABLE IF NOT EXISTS colaboradores (
  id            serial PRIMARY KEY,
  matricula     text NOT NULL,
  nome          text NOT NULL,
  cpf           text CHECK (cpf ~ '^[0-9]{11}$'),
  funcao        text,
  filial_id     integer NOT NULL REFERENCES filiais (id),
  ativo         boolean NOT NULL DEFAULT true,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS colaboradores_matricula_uk ON colaboradores (upper(matricula));
CREATE UNIQUE INDEX IF NOT EXISTS colaboradores_cpf_uk ON colaboradores (cpf) WHERE cpf IS NOT NULL;
CREATE INDEX IF NOT EXISTS colaboradores_filial_ix ON colaboradores (filial_id, ativo);

CREATE TABLE IF NOT EXISTS vinculos (
  id                      serial PRIMARY KEY,
  aparelho_id             integer NOT NULL REFERENCES aparelhos (id),
  colaborador_id          integer NOT NULL REFERENCES colaboradores (id),
  filial_id               integer NOT NULL REFERENCES filiais (id),
  status                  text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'encerrado')),
  data_entrega            date NOT NULL,
  estado_entrega          text,
  acessorios              text,
  observacao_entrega      text,
  justificativa_excecao   text,
  data_devolucao          date,
  estado_devolucao        text,
  observacao_devolucao    text,
  situacao_apos_devolucao text CHECK (situacao_apos_devolucao IN ('disponivel', 'manutencao', 'baixado')),
  criado_por              integer REFERENCES usuarios (id),
  encerrado_por           integer REFERENCES usuarios (id),
  criado_em               timestamptz NOT NULL DEFAULT now(),
  encerrado_em            timestamptz,
  CHECK (status = 'ativo' OR data_devolucao IS NOT NULL)
);
-- Um aparelho só pode estar em um vínculo ativo por vez.
CREATE UNIQUE INDEX IF NOT EXISTS vinculos_aparelho_ativo_uk ON vinculos (aparelho_id) WHERE status = 'ativo';
CREATE INDEX IF NOT EXISTS vinculos_colaborador_ix ON vinculos (colaborador_id, status);
CREATE INDEX IF NOT EXISTS vinculos_filial_status_ix ON vinculos (filial_id, status);

CREATE SEQUENCE IF NOT EXISTS termos_numero_seq;

CREATE TABLE IF NOT EXISTS termos (
  id                   serial PRIMARY KEY,
  numero               text NOT NULL UNIQUE,
  vinculo_id           integer NOT NULL REFERENCES vinculos (id),
  tipo                 text NOT NULL CHECK (tipo IN ('entrega', 'devolucao')),
  arquivo              text NOT NULL,
  hash_sha256          text NOT NULL,
  gerado_por           integer REFERENCES usuarios (id),
  gerado_em            timestamptz NOT NULL DEFAULT now(),
  arquivo_assinado     text,
  assinado_enviado_por integer REFERENCES usuarios (id),
  assinado_enviado_em  timestamptz,
  UNIQUE (vinculo_id, tipo)
);
CREATE INDEX IF NOT EXISTS termos_pendentes_ix ON termos (gerado_em) WHERE arquivo_assinado IS NULL;

-- Modelo único (id = 1) do termo, editável pelo administrador.
CREATE TABLE IF NOT EXISTS modelo_termo (
  id                smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  empresa_nome      text NOT NULL DEFAULT '',
  empresa_cnpj      text NOT NULL DEFAULT '',
  empresa_endereco  text NOT NULL DEFAULT '',
  cidade_assinatura text NOT NULL DEFAULT '',
  titulo_entrega    text NOT NULL,
  texto_entrega     text NOT NULL,
  titulo_devolucao  text NOT NULL,
  texto_devolucao   text NOT NULL,
  atualizado_por    integer REFERENCES usuarios (id),
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);

INSERT INTO modelo_termo (id, titulo_entrega, texto_entrega, titulo_devolucao, texto_devolucao)
VALUES (
  1,
  'TERMO DE RESPONSABILIDADE E USO DE APARELHO CELULAR CORPORATIVO',
  $termo$Pelo presente termo, eu, {{colaborador.nome}}, inscrito(a) no CPF sob o nº {{colaborador.cpf}}, matrícula {{colaborador.matricula}}, função {{colaborador.funcao}}, lotado(a) na filial {{filial.nome}}, declaro ter recebido de {{empresa.nome}}, CNPJ {{empresa.cnpj}}, em {{vinculo.data_entrega}}, o aparelho celular de IMEI {{aparelho.imei}}, de propriedade da empresa, em perfeito estado de funcionamento, salvo o registrado a seguir: {{vinculo.estado_entrega}}. Acessórios entregues: {{vinculo.acessorios}}.

1. O aparelho é cedido exclusivamente para uso profissional, como ferramenta de trabalho, não constituindo salário ou benefício de qualquer natureza.

2. O aparelho é gerenciado remotamente por solução de gerenciamento de dispositivos (MDM) contratada pela empresa, que pode localizar, bloquear, configurar, instalar ou remover aplicativos e apagar os dados do aparelho. Comprometo-me a não remover, desativar ou tentar contornar esse gerenciamento, nem a alterar configurações de segurança.

3. Estou ciente de que o aparelho e seus dados corporativos podem ser monitorados pela empresa, nos limites da lei e da política interna, e de que não devo armazenar nele informações pessoais que não queira compartilhar.

4. Comprometo-me a zelar pela guarda e conservação do aparelho e dos acessórios, a não emprestá-los, cedê-los ou entregá-los a terceiros, e a comunicar imediatamente ao meu gestor qualquer perda, furto, roubo ou defeito, apresentando boletim de ocorrência nos casos de furto ou roubo.

5. Em caso de dano, perda ou extravio decorrentes de dolo ou culpa (negligência, imprudência ou imperícia) de minha parte, autorizo o desconto do valor correspondente ao reparo ou à reposição em minha remuneração, nos termos do art. 462, § 1º, da CLT, respeitados os limites legais.

6. Comprometo-me a devolver o aparelho e os acessórios, no estado em que os recebi, ressalvado o desgaste natural pelo uso normal, sempre que solicitado pela empresa, em caso de transferência de função ou filial e no desligamento, por qualquer motivo.

Declaro que li e compreendi as condições acima e com elas concordo.$termo$,
  'TERMO DE DEVOLUÇÃO DE APARELHO CELULAR CORPORATIVO',
  $termo$Pelo presente termo, {{empresa.nome}}, CNPJ {{empresa.cnpj}}, declara ter recebido de {{colaborador.nome}}, CPF {{colaborador.cpf}}, matrícula {{colaborador.matricula}}, lotado(a) na filial {{filial.nome}}, em {{vinculo.data_devolucao}}, a devolução do aparelho celular de IMEI {{aparelho.imei}}, entregue em {{vinculo.data_entrega}} pelo termo nº {{termo.numero_entrega}}.

Estado do aparelho na devolução: {{vinculo.estado_devolucao}}.

Observações: {{vinculo.observacao_devolucao}}.

As partes registram a devolução nas condições acima descritas.$termo$
)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS auditoria (
  id             bigserial PRIMARY KEY,
  usuario_id     integer REFERENCES usuarios (id),
  usuario_login  text,
  usuario_portal text,
  acao           text NOT NULL,
  entidade       text NOT NULL,
  entidade_id    text,
  detalhes       jsonb,
  criado_em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auditoria_criado_ix ON auditoria (criado_em DESC);
CREATE INDEX IF NOT EXISTS auditoria_entidade_ix ON auditoria (entidade, entidade_id);

-- Registro das importações de planilhas (usado na etapa de importação).
CREATE TABLE IF NOT EXISTS importacoes (
  id              serial PRIMARY KEY,
  tipo            text NOT NULL CHECK (tipo IN ('aparelhos', 'colaboradores')),
  nome_arquivo    text NOT NULL,
  linhas_total    integer NOT NULL DEFAULT 0,
  inseridas       integer NOT NULL DEFAULT 0,
  atualizadas     integer NOT NULL DEFAULT 0,
  com_erro        integer NOT NULL DEFAULT 0,
  erros           jsonb,
  usuario_id      integer REFERENCES usuarios (id),
  criado_em       timestamptz NOT NULL DEFAULT now()
);

-- Sessões do login próprio (connect-pg-simple).
CREATE TABLE IF NOT EXISTS sessoes (
  sid    varchar NOT NULL PRIMARY KEY,
  sess   json NOT NULL,
  expire timestamp(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS sessoes_expire_ix ON sessoes (expire);
