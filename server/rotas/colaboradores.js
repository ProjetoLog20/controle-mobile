import express from 'express';
import { query, transacao } from '../db.js';
import { podeEditar, somenteAdmin, filialDoEscopo, garantirEscopo } from '../auth.js';
import { auditar } from '../auditoria.js';
import {
  criarFiltros, erro, idNumerico, idOpcional, mascararCpf, normalizarCpf, paginacao, somenteDigitos,
  termoBusca, textoObrigatorio, textoOpcional,
} from '../util.js';

export const rotasColaboradores = express.Router();

// CPF completo só para quem edita; nas listas e para consulta, sempre mascarado (LGPD).
const podeVerCpf = (req) => ['admin', 'gestor'].includes(req.usuario.perfil);

function exibir(req, c, completo = false) {
  const { cpf, ...resto } = c;
  return { ...resto, cpf_mascarado: mascararCpf(cpf), ...(completo && podeVerCpf(req) ? { cpf } : {}) };
}

rotasColaboradores.get('/', async (req, res) => {
  const { limite, deslocamento } = paginacao(req.query);
  const f = criarFiltros();
  const escopo = filialDoEscopo(req);
  if (escopo !== null) f.add('c.filial_id = ?', escopo);
  const filial = idOpcional(req.query.filial_id, 'filial');
  if (filial) f.add('c.filial_id = ?', filial);
  if (req.query.ativo === 'true') f.fixo('c.ativo');
  if (req.query.ativo === 'false') f.fixo('NOT c.ativo');
  if (req.query.com_aparelho === 'true') f.fixo('va.n > 0');
  if (req.query.com_aparelho === 'false') f.fixo('coalesce(va.n, 0) = 0');
  const busca = termoBusca(req.query.q);
  if (busca) {
    const digitos = somenteDigitos(req.query.q);
    // Busca por CPF exato só para quem pode ver o CPF: para "consulta", confirmar CPFs um a um
    // permitiria reconstruir o CPF mascarado.
    if (digitos.length === 11 && podeVerCpf(req)) f.add('(c.nome ILIKE ? OR c.matricula ILIKE ? OR c.funcao ILIKE ? OR c.cpf = ?)', busca, busca, busca, digitos);
    else f.add('(c.nome ILIKE ? OR c.matricula ILIKE ? OR c.funcao ILIKE ?)', busca);
  }

  const sql = `
    FROM colaboradores c
    JOIN filiais fi ON fi.id = c.filial_id
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS n, string_agg(a.imei, ', ' ORDER BY a.imei) AS imeis
        FROM vinculos v JOIN aparelhos a ON a.id = v.aparelho_id
       WHERE v.colaborador_id = c.id AND v.status = 'ativo'
    ) va ON true
    ${f.where}`;
  const total = await query(`SELECT count(*)::int AS n ${sql}`, f.params);
  const { rows } = await query(
    `SELECT c.*, fi.codigo AS filial_codigo, fi.nome AS filial_nome,
            coalesce(va.n, 0) AS aparelhos_ativos, va.imeis
       ${sql}
      ORDER BY c.nome
      LIMIT ${limite} OFFSET ${deslocamento}`,
    f.params,
  );
  res.json({ total: total.rows[0].n, itens: rows.map((c) => exibir(req, c)) });
});

rotasColaboradores.get('/:id', async (req, res) => {
  const id = idNumerico(req.params.id);
  const { rows } = await query(
    `SELECT c.*, f.codigo AS filial_codigo, f.nome AS filial_nome
       FROM colaboradores c JOIN filiais f ON f.id = c.filial_id WHERE c.id = $1`,
    [id],
  );
  if (!rows[0]) throw erro(404, 'Colaborador não encontrado.');
  garantirEscopo(req, rows[0].filial_id);
  // Usuário restrito vê só os vínculos feitos na própria filial (o colaborador pode ter sido transferido).
  const escopo = filialDoEscopo(req);
  const historico = await query(
    `SELECT v.id, v.status, v.data_entrega, v.data_devolucao, v.estado_entrega, v.estado_devolucao,
            v.desconto_valor, v.desconto_motivo,
            a.id AS aparelho_id, a.imei AS aparelho_imei, f.nome AS filial_nome
       FROM vinculos v
       JOIN aparelhos a ON a.id = v.aparelho_id
       JOIN filiais f ON f.id = v.filial_id
      WHERE v.colaborador_id = $1 AND ($2::int IS NULL OR v.filial_id = $2)
      ORDER BY v.data_entrega DESC, v.id DESC`,
    [id, escopo],
  );
  res.json({ ...exibir(req, rows[0], true), historico: historico.rows });
});

function lerColaborador(body, atual = {}) {
  const valor = (campo) => (body[campo] === undefined ? atual[campo] : body[campo]);
  return {
    matricula: textoObrigatorio(valor('matricula'), 'a matrícula', 30),
    nome: textoObrigatorio(valor('nome'), 'o nome', 150),
    cpf: body.cpf === undefined ? (atual.cpf ?? null) : normalizarCpf(body.cpf),
    funcao: textoOpcional(valor('funcao'), 80),
    filial_id: idNumerico(valor('filial_id'), 'filial'),
    ativo: valor('ativo') === undefined ? true : Boolean(valor('ativo')),
  };
}

// ex: pool (padrão) ou client da transação em andamento.
const POOL = { query };

async function conferirDuplicidade(c, ignorarId = 0, ex = POOL) {
  const { rows } = await ex.query(
    `SELECT matricula, cpf FROM colaboradores
      WHERE id <> $1 AND (upper(matricula) = upper($2) OR ($3::text IS NOT NULL AND cpf = $3))`,
    [ignorarId, c.matricula, c.cpf],
  );
  if (rows.some((r) => r.matricula.toUpperCase() === c.matricula.toUpperCase())) {
    throw erro(409, `Já existe colaborador com a matrícula ${c.matricula}.`);
  }
  if (rows.length) throw erro(409, 'Já existe colaborador com este CPF.');
}

async function filialAtiva(filialId, ex = POOL) {
  const { rows } = await ex.query('SELECT ativa FROM filiais WHERE id = $1', [filialId]);
  if (!rows[0]) throw erro(400, 'Filial não encontrada.');
  if (!rows[0].ativa) throw erro(400, 'A filial está desativada.');
}

rotasColaboradores.post('/', podeEditar, async (req, res) => {
  const c = lerColaborador(req.body ?? {});
  garantirEscopo(req, c.filial_id);
  await filialAtiva(c.filial_id);
  await conferirDuplicidade(c);
  const { rows } = await query(
    `INSERT INTO colaboradores (matricula, nome, cpf, funcao, filial_id, ativo)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [c.matricula, c.nome, c.cpf, c.funcao, c.filial_id, c.ativo],
  );
  await auditar(req, 'criar', 'colaborador', rows[0].id, { matricula: c.matricula, nome: c.nome, filial_id: c.filial_id });
  res.status(201).json(exibir(req, rows[0], true));
});

rotasColaboradores.put('/:id', podeEditar, async (req, res) => {
  const id = idNumerico(req.params.id);
  // Transação com o colaborador bloqueado (a entrega também o bloqueia): edição e entrega
  // simultâneas não conseguem quebrar a regra de mesma filial nem desativar quem recebeu aparelho.
  const resultado = await transacao(async (client) => {
    const { rows: [atual] } = await client.query('SELECT * FROM colaboradores WHERE id = $1 FOR UPDATE', [id]);
    if (!atual) throw erro(404, 'Colaborador não encontrado.');
    garantirEscopo(req, atual.filial_id);
    const c = lerColaborador(req.body ?? {}, atual);

    const { rows: [ativos] } = await client.query(
      "SELECT count(*)::int AS n FROM vinculos WHERE colaborador_id = $1 AND status = 'ativo'",
      [id],
    );
    if (ativos.n && c.filial_id !== atual.filial_id) {
      throw erro(409, 'O colaborador tem aparelho vinculado: registre a devolução antes de trocar de filial.');
    }
    if (ativos.n && !c.ativo) {
      throw erro(409, 'O colaborador tem aparelho vinculado: registre a devolução antes de desativá-lo.');
    }
    if (c.filial_id !== atual.filial_id) {
      garantirEscopo(req, c.filial_id);
      await filialAtiva(c.filial_id, client);
    }
    await conferirDuplicidade(c, id, client);
    const { rows } = await client.query(
      `UPDATE colaboradores SET matricula = $1, nome = $2, cpf = $3, funcao = $4, filial_id = $5, ativo = $6,
              desligado_em = CASE WHEN $6 THEN NULL ELSE coalesce(desligado_em, now()) END, atualizado_em = now()
        WHERE id = $7 RETURNING *`,
      [c.matricula, c.nome, c.cpf, c.funcao, c.filial_id, c.ativo, id],
    );
    const mudancas = {};
    for (const campo of ['matricula', 'nome', 'funcao', 'filial_id', 'ativo']) {
      if (c[campo] !== atual[campo]) mudancas[campo] = { de: atual[campo], para: c[campo] };
    }
    if (c.cpf !== atual.cpf) mudancas.cpf = 'alterado';
    if (Object.keys(mudancas).length) await auditar(req, 'alterar', 'colaborador', id, mudancas, client);
    return rows[0];
  });
  res.json(exibir(req, resultado, true));
});

// Exclusão só para corrigir cadastro errado: colaborador que nunca teve vínculo.
rotasColaboradores.delete('/:id', somenteAdmin, async (req, res) => {
  const id = idNumerico(req.params.id);
  const { rowCount: temVinculo } = await query('SELECT 1 FROM vinculos WHERE colaborador_id = $1 LIMIT 1', [id]);
  if (temVinculo) throw erro(409, 'O colaborador já teve vínculos e não pode ser excluído. Desative o cadastro.');
  const { rows } = await query('DELETE FROM colaboradores WHERE id = $1 RETURNING matricula, filial_id', [id]);
  if (!rows[0]) throw erro(404, 'Colaborador não encontrado.');
  await auditar(req, 'excluir', 'colaborador', id, rows[0]);
  res.json({ ok: true });
});
