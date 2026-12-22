import express from 'express';
import { query, transacao } from '../db.js';
import { podeEditar, somenteAdmin, filialDoEscopo, garantirEscopo } from '../auth.js';
import { auditar } from '../auditoria.js';
import {
  criarFiltros, erro, idNumerico, idOpcional, normalizarImei, normalizarSerial, paginacao, termoBusca, termoBuscaImei,
  textoOpcional,
} from '../util.js';

export const rotasAparelhos = express.Router();

export const SITUACOES = ['disponivel', 'em_uso', 'manutencao', 'baixado'];
// "em_uso" só muda pelo vínculo (entrega e devolução).
const SITUACOES_MANUAIS = ['disponivel', 'manutencao', 'baixado'];

rotasAparelhos.get('/', async (req, res) => {
  const { limite, deslocamento } = paginacao(req.query);
  const f = criarFiltros();
  const escopo = filialDoEscopo(req);
  if (escopo !== null) f.add('a.filial_id = ?', escopo);
  const filial = idOpcional(req.query.filial_id, 'filial');
  if (filial) f.add('a.filial_id = ?', filial);
  if (req.query.situacao) {
    if (!SITUACOES.includes(req.query.situacao)) throw erro(400, 'Situação inválida.');
    f.add('a.situacao = ?', req.query.situacao);
  }
  const busca = termoBusca(req.query.q);
  if (busca) {
    f.add('(a.imei LIKE ? OR a.serial ILIKE ? OR a.modelo ILIKE ? OR c.nome ILIKE ? OR c.matricula ILIKE ?)',
      termoBuscaImei(req.query.q), busca, busca, busca, busca);
  }
  const params = f.params;

  const sql = `
    FROM aparelhos a
    JOIN filiais f ON f.id = a.filial_id
    LEFT JOIN vinculos v ON v.aparelho_id = a.id AND v.status = 'ativo'
    LEFT JOIN colaboradores c ON c.id = v.colaborador_id
    ${f.where}`;
  const total = await query(`SELECT count(*)::int AS n ${sql}`, params);
  const { rows } = await query(
    `SELECT a.*, f.codigo AS filial_codigo, f.nome AS filial_nome,
            v.id AS vinculo_id, c.id AS colaborador_id, c.nome AS colaborador_nome, c.matricula AS colaborador_matricula
       ${sql}
      ORDER BY f.nome, a.imei
      LIMIT ${limite} OFFSET ${deslocamento}`,
    params,
  );
  res.json({ total: total.rows[0].n, itens: rows });
});

rotasAparelhos.get('/:id', async (req, res) => {
  const id = idNumerico(req.params.id);
  const { rows } = await query(
    `SELECT a.*, f.codigo AS filial_codigo, f.nome AS filial_nome
       FROM aparelhos a JOIN filiais f ON f.id = a.filial_id WHERE a.id = $1`,
    [id],
  );
  if (!rows[0]) throw erro(404, 'Aparelho não encontrado.');
  garantirEscopo(req, rows[0].filial_id);
  // Usuário restrito vê só os vínculos feitos na própria filial (o aparelho pode ter vindo de outra).
  const escopo = filialDoEscopo(req);
  const historico = await query(
    `SELECT v.id, v.status, v.data_entrega, v.data_devolucao, v.estado_entrega, v.estado_devolucao,
            c.id AS colaborador_id, c.nome AS colaborador_nome, c.matricula AS colaborador_matricula,
            f.nome AS filial_nome
       FROM vinculos v
       JOIN colaboradores c ON c.id = v.colaborador_id
       JOIN filiais f ON f.id = v.filial_id
      WHERE v.aparelho_id = $1 AND ($2::int IS NULL OR v.filial_id = $2)
      ORDER BY v.data_entrega DESC, v.id DESC`,
    [id, escopo],
  );
  const transferencias = await query(
    `SELECT t.id AS transferencia_id, t.criado_em, t.observacao, t.importacao_id, u.nome AS usuario_nome,
            fo.nome AS origem_nome, fd.nome AS destino_nome
       FROM transferencia_itens i
       JOIN transferencias t ON t.id = i.transferencia_id
       JOIN filiais fo ON fo.id = i.filial_origem_id
       JOIN filiais fd ON fd.id = i.filial_destino_id
       LEFT JOIN usuarios u ON u.id = t.usuario_id
      WHERE i.aparelho_id = $1
      ORDER BY t.criado_em DESC, t.id DESC`,
    [id],
  );
  res.json({ ...rows[0], historico: historico.rows, transferencias: transferencias.rows });
});

// ex: pool (padrão) ou client da transação em andamento.
const POOL = { query };

async function filialAtiva(filialId, ex = POOL) {
  const { rows } = await ex.query('SELECT ativa FROM filiais WHERE id = $1', [filialId]);
  if (!rows[0]) throw erro(400, 'Filial não encontrada.');
  if (!rows[0].ativa) throw erro(400, 'A filial está desativada.');
}

async function serialEmUso(serial, ignorarId = 0, ex = POOL) {
  if (!serial) return null;
  const { rows } = await ex.query(
    'SELECT a.imei FROM aparelhos a WHERE upper(a.serial) = upper($1) AND a.id <> $2',
    [serial, ignorarId],
  );
  return rows[0];
}

async function imeiEmUso(imei, ignorarId = 0, ex = POOL) {
  const { rows } = await ex.query(
    'SELECT a.id, f.nome AS filial FROM aparelhos a JOIN filiais f ON f.id = a.filial_id WHERE a.imei = $1 AND a.id <> $2',
    [imei, ignorarId],
  );
  return rows[0];
}

rotasAparelhos.post('/', podeEditar, async (req, res) => {
  const b = req.body ?? {};
  const imei = normalizarImei(b.imei);
  const filialId = idNumerico(b.filial_id, 'filial');
  garantirEscopo(req, filialId);
  await filialAtiva(filialId);
  const situacao = b.situacao || 'disponivel';
  if (!SITUACOES_MANUAIS.includes(situacao)) throw erro(400, 'Situação inválida para um aparelho novo.');
  const serial = normalizarSerial(b.serial);
  const modelo = textoOpcional(b.modelo, 80);
  const existente = await imeiEmUso(imei);
  if (existente) throw erro(409, `IMEI já cadastrado na filial ${existente.filial}.`);
  const outro = await serialEmUso(serial);
  if (outro) throw erro(409, `Número de série já cadastrado no aparelho de IMEI ${outro.imei}.`);
  const { rows } = await query(
    'INSERT INTO aparelhos (imei, serial, modelo, filial_id, situacao, observacao) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
    [imei, serial, modelo, filialId, situacao, textoOpcional(b.observacao, 500)],
  );
  await auditar(req, 'criar', 'aparelho', rows[0].id, { imei, serial, modelo, filial_id: filialId, situacao });
  res.status(201).json(rows[0]);
});

rotasAparelhos.put('/:id', podeEditar, async (req, res) => {
  const id = idNumerico(req.params.id);
  const b = req.body ?? {};
  // Transação com a linha bloqueada: uma entrega simultânea não pode ser sobrescrita por esta edição.
  const resultado = await transacao(async (client) => {
    const { rows: [atual] } = await client.query('SELECT * FROM aparelhos WHERE id = $1 FOR UPDATE', [id]);
    if (!atual) throw erro(404, 'Aparelho não encontrado.');
    garantirEscopo(req, atual.filial_id);

    const imei = normalizarImei(b.imei ?? atual.imei);
    const serial = b.serial === undefined ? atual.serial : normalizarSerial(b.serial);
    const modelo = b.modelo === undefined ? atual.modelo : textoOpcional(b.modelo, 80);
    const filialId = idNumerico(b.filial_id ?? atual.filial_id, 'filial');
    const situacao = b.situacao ?? atual.situacao;
    const observacao = b.observacao === undefined ? atual.observacao : textoOpcional(b.observacao, 500);

    if (atual.situacao === 'em_uso') {
      if (filialId !== atual.filial_id) throw erro(409, 'Aparelho em uso: registre a devolução antes de trocar de filial.');
      if (situacao !== 'em_uso') throw erro(409, 'Aparelho em uso: a situação muda pela devolução.');
    } else if (!SITUACOES_MANUAIS.includes(situacao)) {
      throw erro(400, 'Para colocar o aparelho em uso, faça um vínculo.');
    }
    // A troca de filial é feita só pela transferência (administrador), que guarda o histórico.
    if (filialId !== atual.filial_id && atual.situacao !== 'em_uso') {
      throw erro(409, 'Para mudar o aparelho de filial, use "Transferir aparelhos" (administrador).');
    }
    if (imei !== atual.imei) {
      const existente = await imeiEmUso(imei, id, client);
      if (existente) throw erro(409, `IMEI já cadastrado na filial ${existente.filial}.`);
    }
    if (serial && serial !== atual.serial) {
      const outro = await serialEmUso(serial, id, client);
      if (outro) throw erro(409, `Número de série já cadastrado no aparelho de IMEI ${outro.imei}.`);
    }
    const { rows } = await client.query(
      `UPDATE aparelhos SET imei = $1, serial = $2, modelo = $3, filial_id = $4, situacao = $5, observacao = $6,
              atualizado_em = now()
        WHERE id = $7 RETURNING *`,
      [imei, serial, modelo, filialId, situacao, observacao, id],
    );
    const mudancas = {};
    for (const [campo, valor] of Object.entries({ imei, serial, modelo, filial_id: filialId, situacao, observacao })) {
      if (valor !== atual[campo]) mudancas[campo] = { de: atual[campo], para: valor };
    }
    if (Object.keys(mudancas).length) await auditar(req, 'alterar', 'aparelho', id, mudancas, client);
    return rows[0];
  });
  res.json(resultado);
});

// Exclusão só para corrigir cadastro errado: aparelho que nunca teve vínculo.
rotasAparelhos.delete('/:id', somenteAdmin, async (req, res) => {
  const id = idNumerico(req.params.id);
  const { rowCount: temVinculo } = await query('SELECT 1 FROM vinculos WHERE aparelho_id = $1 LIMIT 1', [id]);
  if (temVinculo) throw erro(409, 'O aparelho já teve vínculos e não pode ser excluído. Use a situação "baixado".');
  const { rows } = await query('DELETE FROM aparelhos WHERE id = $1 RETURNING imei, filial_id', [id]);
  if (!rows[0]) throw erro(404, 'Aparelho não encontrado.');
  await auditar(req, 'excluir', 'aparelho', id, rows[0]);
  res.json({ ok: true });
});
