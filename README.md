# Controle de Celulares

Controle dos celulares corporativos da LOG20 por filial e por colaborador. O sistema gera automaticamente o termo de responsabilidade na entrega e o termo de devolução.

- Cadastro de **aparelhos** (IMEI, número de série do fabricante e modelo; os aparelhos são gerenciados por MDM de terceiro) e de **colaboradores**, por filial.
- **Vínculo** de aparelho com colaborador da mesma filial: na entrega gera o **termo de responsabilidade** em PDF; na devolução gera o **termo de devolução**.
- Envio da **cópia assinada** (PDF, JPG ou PNG digitalizado) e acompanhamento dos termos pendentes.
- **Modelo do termo** editável pelo administrador, com campos automáticos (`{{colaborador.nome}}`, `{{aparelho.imei}}`…) e pré-visualização.
- **Auditoria** de todas as alterações importantes.
- **Importação da planilha de colaboradores do RH** (.xlsx), sincronizada pela matrícula, com prévia antes de gravar e histórico.
- **Importação da planilha de aparelhos do fornecedor** (.xlsx), sincronizada pelo IMEI, só para o administrador.
- **Transferência de aparelhos entre filiais** pelo administrador, colando IMEIs ou números de série, com histórico.
- **Desconto na devolução** (valor, motivo e descrição), impresso no termo de devolução, e **relatório de descontos** para o RH, com exportação em planilha.

## Tecnologia (R1)

Escolha do criador: **Node.js 22 + Express 5**, com frontend **React + Vite** compilado no build e servido pelo mesmo processo: um container e uma porta. Banco **PostgreSQL 17** do servidor (R5). Termos em PDF gerados com `pdfkit`.

## Perfis e permissões (R3)

| Ação | Administrador | Gestor | Consulta |
| --- | :-: | :-: | :-: |
| Ver painel, aparelhos, colaboradores, vínculos e termos | ✔ | ✔ | ✔ |
| Baixar PDF do termo e cópia assinada | ✔ | ✔ | ✔ |
| Ver o relatório de descontos e exportar a planilha (gestor e consulta com filial: só a própria) | ✔ | ✔ | ✔ |
| Cadastrar e editar aparelhos e colaboradores (a filial do aparelho só muda pela transferência) | ✔ | ✔ | — |
| Registrar entrega (vínculo) e devolução, com desconto | ✔ | ✔ | — |
| Enviar cópia assinada e gerar o termo de novo (se ainda não assinado) | ✔ | ✔ | — |
| Importar a planilha de colaboradores (gestor com filial: só a da própria filial) | ✔ | ✔ | — |
| Na importação, associar filial da planilha a outra do cadastro ou cadastrar filial nova | ✔ | — | — |
| Importar a planilha de aparelhos | ✔ | — | — |
| Transferir aparelhos entre filiais | ✔ | — | — |
| Corrigir, incluir ou retirar o desconto depois da devolução | ✔ | — | — |
| Excluir aparelho ou colaborador que **nunca** teve vínculo | ✔ | — | — |
| Cadastrar e editar filiais | ✔ | — | — |
| Usuários, modelo do termo e auditoria | ✔ | — | — |

**Restrição por filial:** um usuário Gestor ou Consulta com filial definida vê e altera só os dados da própria filial. Sem filial definida, vê todas. O Administrador sempre vê todas.

**CPF (LGPD):** listas e telas mostram o CPF mascarado (`***.456.789-**`). O CPF completo aparece só no formulário de edição (Administrador e Gestor) e no termo em PDF, que é o documento assinado.

## Regras de negócio

- Aparelho e colaborador precisam ser da **mesma filial**.
- Um aparelho só pode ter **um vínculo ativo**.
- Em regra, **um aparelho por colaborador**. Entregar um segundo aparelho exige justificativa, que fica registrada no vínculo e na auditoria.
- A situação **Em uso** muda só pelo vínculo. Na devolução, escolhe-se a nova situação: Disponível, Manutenção ou Baixado.
- Aparelho em uso não troca de filial. Na edição manual, colaborador com aparelho não troca de filial nem pode ser desativado: registre a devolução antes. A importação da planilha do RH é a exceção, porque reflete o que já aconteceu (veja "Importação de colaboradores").
- Termos numerados: `TE-AAAA-NNNNN` (entrega) e `TD-AAAA-NNNNN` (devolução). A numeração é sequencial, mas pode pular números quando uma operação é recusada.
- Mudanças no modelo valem para os termos novos. Um termo ainda sem cópia assinada pode ser **gerado de novo** com o modelo atual, mantendo o número.
- O IMEI é validado (15 dígitos e dígito verificador). O número de série é opcional e, quando informado, não se repete entre aparelhos e aparece no termo. O CPF é opcional e, quando informado, também é validado.

## Importação de colaboradores

A planilha de colaboradores do RH vem sempre completa: todos os que estão trabalhando na filial. Por isso a importação **sincroniza**: não apaga a tabela nem recarrega tudo do zero, o que destruiria o histórico de vínculos e termos.

- **Leitura no navegador (LGPD):** o arquivo é lido no computador de quem importa. Ao servidor vão só as colunas `MATR`, `COLABORADOR`, `CPF`, `FUNCAO` e `FILIAL`, e se `DEMISSAO` está preenchida. Salário, endereço, dados bancários, filiação etc. não saem do computador, e o arquivo não é guardado.
- **Cabeçalho:** procurado nas primeiras 30 linhas, sem diferenciar maiúsculas e acentos. Também aceita `MATRICULA`, `NOME`, `CARGO` e `UNIDADE`.
- **CPF:** pontos, traços e espaços são removidos. Com 9 ou 10 dígitos, completa com zeros à esquerda (o Excel "come" o zero quando a célula é número). O CPF é validado pelos dígitos verificadores.
- **Por matrícula** (única por colaborador), dentro das filiais da planilha:

| Situação | O que acontece |
| --- | --- |
| Matrícula nova | Cadastra o colaborador. |
| Matrícula existente | Atualiza nome, CPF e função; se veio em outra filial, transfere. Célula vazia não apaga o que já está cadastrado. |
| Ativo na filial e fora da planilha, ou com `DEMISSAO` preenchida | **Desliga** (inativo, com data de desligamento). Cadastro, vínculos e termos são mantidos. |
| Desligado que volta na planilha | Reativa. |
| Linha com problema (sem matrícula, CPF inválido, matrícula ou CPF repetidos, CPF de outra matrícula) | Fica de fora e aparece na lista de erros. A matrícula dela não é desligada. |

- **Filial:** reconhecida pelo nome ou pelo código cadastrado, sem diferenciar maiúsculas, acentos, espaços e hífens. Filial não reconhecida fica pendente: o administrador a associa a uma filial do cadastro ou a cadastra ali mesmo, e o gestor pede ao administrador.
- **Aparelhos:** desligado ou transferido com aparelho em uso aparece em **Aparelhos a acompanhar**. O vínculo continua ativo até alguém registrar a devolução com o termo.
- **Proteção contra planilha errada:** tudo passa por uma prévia. Se a importação for desligar 5 ou mais colaboradores e mais de 20% dos ativos de uma filial, exige uma confirmação a mais.
- **Histórico:** cada importação registra quem, quando, o arquivo e as listas de novos, alterados, transferidos, reativados e desligados (sem CPF), além da auditoria. O gestor vê o histórico da própria filial.
- **Filiais iniciais:** CDR BAHIA, CDD SALVADOR, CDD SAO CRISTOVAO, CDD FOZ DO IGUACU, CDD PRAIA GRANDE, CDS FCO BELTRAO, CDL CAMAÇARI-INTERNALIZAÇÃO (código `CDL CAMACARI`), CDD CASCAVEL, CDD PETROPOLIS, CDD LONDRINA e CDD ARACAJU (migração 002) e CDD DIADEMA (migração 003). Uma filial já cadastrada com o mesmo nome ou código não é duplicada.

## Transferência de aparelhos entre filiais

Só o administrador transfere (menu **Transferir aparelhos**, ou o botão **Transferir** na lista e no detalhe do aparelho).

- Cole os IMEIs ou números de série, um por linha ou separados por espaço, vírgula ou ponto e vírgula. Aceita IMEI com traços e a célula do fornecedor (`NS: … IMEI: …`).
- Escolha a filial de destino e, se quiser, o motivo. A prévia mostra o que será transferido, o que já está no destino e os itens com problema (não cadastrado, IMEI inválido, **aparelho em uso**). Aparelho em uso nunca é transferido: registre a devolução antes.
- A situação do aparelho (disponível, manutenção, baixado) não muda. Cada transferência guarda quem fez, quando, o motivo e a origem e o destino de cada aparelho, e aparece no detalhe do aparelho.
- A edição do aparelho não troca mais a filial; a importação de aparelhos que muda a filial também entra no histórico de transferências.

## Desconto na devolução

Ao registrar a devolução, marque **Gerar desconto para o colaborador** e informe o valor (R$), o motivo (Dano / tela quebrada, Perda ou extravio, Roubo ou furto, Acessório não devolvido, Mau uso ou Outro) e a descrição (obrigatória em "Outro").

- O termo de devolução sai com o quadro **Desconto** (valor, motivo, descrição e a frase "O(A) colaborador(a) declara estar ciente do desconto acima"), para o colaborador assinar. Os campos `{{vinculo.desconto_valor}}`, `{{vinculo.desconto_motivo}}` e `{{vinculo.desconto_descricao}}` também podem ser usados no texto do modelo.
- O desconto aparece no vínculo, no histórico do colaborador e no menu **Descontos**, com filtros por filial, período, motivo e colaborador, total em R$ e **Exportar planilha** (CSV para o Excel, sem CPF).
- **Correção, só pelo administrador** (botão **Corrigir desconto** ou **Incluir desconto** no vínculo devolvido): altera, inclui ou retira o desconto, sempre com justificativa. O vínculo mostra quem corrigiu, quando e por quê; a auditoria guarda o valor anterior e o novo; o relatório e a planilha marcam o desconto corrigido.
  - Termo de devolução **sem** cópia assinada: é gerado de novo, com o mesmo número e o desconto corrigido (imprima e colha a assinatura).
  - Termo de devolução **com** cópia assinada: não muda (é o documento assinado) e o sistema avisa que ele mostra o desconto anterior.
- A frase de ciência é provisória: o termo ainda será validado pela LOG20, como a cláusula de desconto em folha do modelo (**RH/Jurídico**).

## Importação de aparelhos

Só o administrador importa a planilha de aparelhos do fornecedor (menu **Importar aparelhos**). Ela pode ter todas as filiais juntas ou uma filial por vez.

- **Colunas:** `IMEI` ou `Número Série Fabricante` com os dois juntos (`NS: RXGL709G6YP  IMEI: 357884919055208`; aceita também `NS :`, `SN` e `S/N`), a filial em `Nome Fantasia do Cliente` ou `Filial` e, se houver, o modelo em `Produto`. Se não houver coluna de filial, o administrador escolhe a filial na prévia. Caracteres invisíveis que o sistema do fornecedor deixa nas células são removidos. As demais colunas (patrimônio, contrato, valor) não são enviadas ao servidor.
- **Sincroniza pelo IMEI:** aparelho novo entra como **disponível** com o número de série; o que já existe recebe o número de série e o modelo, e muda de filial se a planilha disser outra filial e ele **não estiver em uso** (em uso, a linha vai para os erros: registre a devolução antes).
- **Linhas com erro** ficam de fora: IMEI sem 15 dígitos ou com dígito verificador errado (confira no aparelho com `*#06#`), IMEI ou número de série repetidos na planilha (todas as linhas repetidas) e número de série que já pertence a outro aparelho.
- **Nada é baixado nem excluído:** aparelhos cadastrados nas filiais da planilha que não constam nela aparecem só no relatório **Fora da planilha**.
- Mesma prévia, confirmação e histórico da importação de colaboradores.

> **Modelo do termo:** o texto inicial é provisório, até a LOG20 enviar o modelo oficial. Ele inclui uma cláusula de desconto em folha (art. 462, § 1º, da CLT) que **deve ser validada pelo RH/Jurídico**. Para trocar o texto, entre como administrador e use **Modelo do termo**. Antes do primeiro uso, preencha também os dados da empresa (razão social, CNPJ, endereço, cidade).

## Primeiro acesso (R7)

No primeiro início, o sistema cria o administrador a partir de `ADMIN_INICIAL_LOGIN`, `ADMIN_INICIAL_NOME` e `ADMIN_INICIAL_SENHA`, mas só se ainda não houver administrador. No portal, preencha essas configurações antes de iniciar. No primeiro login, o sistema exige a troca da senha. Os demais usuários são criados em **Usuários**, com senha temporária e troca obrigatória no primeiro acesso.

Para entrar no sistema são necessários dois logins (R2): primeiro o do portal LOG20, que libera o acesso, e depois o login próprio do sistema.

## Variáveis de ambiente (R8)

Todas estão em [.env.example](.env.example).

| Variável | Obrigatória | Descrição |
| --- | :-: | --- |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | ✔ (ou `DATABASE_URL`) | PostgreSQL em partes, sem SSL. No portal, preenchidas automaticamente com o banco do servidor. `DB_PORT` padrão 5432. |
| `DATABASE_URL` | — | Alternativa às `DB_*`: URL completa, com prioridade quando preenchida. SSL só com `sslmode=require` (use para banco fora do servidor). |
| `SESSION_SECRET` | ✔ | Segredo da sessão; no portal, gerado em `segredos`. |
| `ADMIN_INICIAL_LOGIN`, `ADMIN_INICIAL_NOME`, `ADMIN_INICIAL_SENHA` | ✔ no 1º início | Primeiro administrador. |
| `PORT` | — | Porta interna (padrão 8080). |
| `COOKIE_SEGURO` | — | `true` só se o acesso for exclusivamente por HTTPS (padrão `false`). |
| `CONFIAR_USUARIO_PORTAL` | — | `true` grava na auditoria a conta do portal (`X-Portal-Usuario`). |
| `SESSAO_HORAS` | — | Horas de inatividade até a sessão expirar (padrão 10; de 0.25 a 24; valor inválido usa 10). |
| `AMBIENTE_ROTULO` | — | Faixa no topo das telas para identificar o ambiente, ex.: `HOMOLOGAÇÃO`. Vazio em produção. |
| `UPLOADS_DIR` | — | Pasta dos PDFs e cópias assinadas (padrão `/app/uploads`, volume `uploads`). |
| `TZ` | — | Fuso horário. A imagem já define `America/Sao_Paulo`; se for informado no portal, use o mesmo valor. |

## Rodar localmente

Requisitos: Node.js 22 e Docker (para o PostgreSQL 17).

```bash
# 1. PostgreSQL 17 com um usuário comum (não superusuário), como no servidor
PG_SENHA="$(openssl rand -hex 16)"   # senha só desta máquina; anote para o .env
docker run -d --name pg-controle-mobile -e POSTGRES_PASSWORD="$PG_SENHA" -p 5432:5432 postgres:17
docker exec pg-controle-mobile psql -U postgres -c "CREATE ROLE app_controle_mobile LOGIN PASSWORD '$PG_SENHA'"
docker exec pg-controle-mobile psql -U postgres -c "CREATE DATABASE controle_mobile OWNER app_controle_mobile ENCODING 'UTF8' TEMPLATE template0"

# 2. Configuração local (o .env não vai para o Git)
cp .env.example .env
#    DB_HOST=127.0.0.1  DB_NAME=controle_mobile  DB_USER=app_controle_mobile  DB_PASSWORD=<senha do passo 1>
#    (ou DATABASE_URL=postgresql://app_controle_mobile:{PG_SENHA}@127.0.0.1:5432/controle_mobile?sslmode=disable)
#    SESSION_SECRET=<texto aleatório longo>
#    ADMIN_INICIAL_SENHA=<senha temporária>
#    UPLOADS_DIR=./uploads

# 3. Dependências, migrações e servidor
npm install
npm run dev:migrate
npm run dev:api          # API em http://127.0.0.1:8080
npm run dev:web          # outro terminal: frontend com recarga em http://127.0.0.1:5173
```

Para testar como em produção: `npm run build` e depois `npm run dev:api`, que passa a servir o frontend compilado na mesma porta.

### Testar a imagem Docker

```bash
docker build -t controle-mobile .
docker run --rm -p 8080:8080 \
  -e DB_HOST=host.docker.internal -e DB_NAME=controle_mobile -e DB_USER=app_controle_mobile -e DB_PASSWORD="$PG_SENHA" \
  -e SESSION_SECRET="$(openssl rand -hex 32)" \
  -e ADMIN_INICIAL_LOGIN=admin -e ADMIN_INICIAL_NOME=Administrador -e ADMIN_INICIAL_SENHA=TrocarNoPrimeiroAcesso \
  -v controle-mobile-uploads:/app/uploads \
  controle-mobile
curl -i http://127.0.0.1:8080/api/health
```

## Publicação no portal (homologação e produção)

1. **Repositório (R13):** código no GitHub do criador, branch `main` sempre publicável (sem `git push --force`), com `fatura.ti@log20.com.br` como colaborador. A LOG20 faz o fork na conta dela; o portal instala a partir do fork.
2. **Nova solução:** no portal, **Soluções → Nova solução**, informe o repositório (o fork). O assistente lê o Dockerfile e o `.env.example` e monta o manifesto. O sugerido está em [docs/portal-solucao.toml](docs/portal-solucao.toml); a porta pública é definida pelo assistente.
   - Marque **Usar o banco PostgreSQL do servidor** (aparece porque o sistema lê `DB_HOST`, `DB_NAME`, `DB_USER` e `DB_PASSWORD`). Deixe `DATABASE_URL` vazia.
   - Em **Variáveis fixas, volumes e segredos gerados**, preencha o campo de volumes com `uploads=/app/uploads`. Num repositório com Dockerfile o assistente não detecta volumes, e sem essa linha os termos em PDF se perdem a cada atualização.
   - O aviso **Força HTTPS** é esperado: aparece em todo código que usa o helmet, e aqui o helmet já está sem HSTS e sem `upgrade-insecure-requests` (R11).
3. **Configurações antes de iniciar:**
   - `ADMIN_INICIAL_LOGIN`, `ADMIN_INICIAL_NOME`, `ADMIN_INICIAL_SENHA` (mínimo 8 caracteres; troca obrigatória no primeiro acesso);
   - na homologação, `AMBIENTE_ROTULO = HOMOLOGAÇÃO`; em produção, vazio;
   - confira que o ambiente tem `TZ = America/Sao_Paulo` (ou nenhum `TZ`) e o volume `uploads` em `/app/uploads`.
   O banco (`DB_*`), o `SESSION_SECRET` e o volume são criados pelo portal e entram no backup diário.
4. **Instalar e iniciar.** Acompanhe a aba **Logs**: devem aparecer `Migração aplicada: 001_inicial.sql`, `Primeiro administrador criado…` e `Controle de Celulares escutando em 0.0.0.0:8080`.
5. **Primeiro acesso:** libere o sistema para seu usuário em **Acessos**, abra pelo botão Acessar (login do portal e depois o login do sistema), troque a senha e preencha os dados da empresa em **Modelo do termo**.
6. **Roteiro de teste sugerido:** criar uma filial, um aparelho e um colaborador; fazer uma entrega e abrir o termo; enviar uma cópia assinada; registrar a devolução; clicar em **Reiniciar** e em **Atualizar** no portal e conferir que os termos continuam lá (volume) e que o admin não foi recriado.

**Se algo falhar:**

| Sintoma no portal | O que verificar |
| --- | --- |
| Falha na construção | Log da construção (`npm ci`/`vite build`). Não houve `docker build` antes da primeira publicação. |
| Container reinicia com `A pasta de arquivos … não aceita gravação` | Volume `uploads` montado em `/app/uploads`. |
| `Banco não configurado: preencha DATABASE_URL ou DB_HOST…` | A caixa **Usar o banco PostgreSQL do servidor** não foi marcada; edite a solução, marque e inicie de novo. |
| `Variável de ambiente obrigatória ausente: SESSION_SECRET` | `SESSION_SECRET` em **Segredos gerados pelo portal**. |
| Login do sistema não aceita senha e nunca entra | Veja o log: `SESSAO_HORAS inválido` usa 10 h; senha do admin inicial vem de `ADMIN_INICIAL_SENHA` só no primeiro início. |
| Tela pede para recarregar (F5) | A sessão do portal venceu; recarregar leva ao login do portal. |

## Estrutura

```
server/index.js        Express: /api, sessão, saúde, frontend compilado
server/conexao.js      conexão com o PostgreSQL (DATABASE_URL ou DB_*), usada pelo servidor e pelas migrações
server/rotas/importacoes.js  importação de colaboradores e de aparelhos: prévia, confirmação e histórico
server/rotas/transferencias.js  transferência de aparelhos entre filiais
server/rotas/descontos.js  relatório e planilha de descontos; regras do desconto em server/descontos.js
web/src/planilha.js    leitura do .xlsx no navegador, sem biblioteca externa, e extração das colunas usadas
server/auth.js         login próprio, perfis, escopo por filial, primeiro administrador
server/termo.js        geração dos termos em PDF a partir do modelo
server/rotas/          filiais, aparelhos, colaboradores, vínculos, termos, modelo, usuários, auditoria, painel
migrations/            estrutura do banco (aplicada por scripts/migrate.js no início do container)
web/src/               frontend React (telas em web/src/paginas)
docs/                  manifesto sugerido para o portal
```

## API

Todas as rotas de `/api` exigem o login do sistema, exceto `GET /api/health` e `POST /api/auth/login`. Sem login, respondem **401**. Pedidos que alteram dados precisam do cabeçalho `X-Requested-With: fetch`, como proteção contra CSRF; o frontend já envia esse cabeçalho.
