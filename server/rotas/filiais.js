import express from 'express';
import { query, transacao } from '../db.js';
import { somenteAdmin, filialDoEscopo } from '../auth.js';
import { auditar } from '../auditoria.js';
import { erro, idNumerico, textoObrigatorio, textoOpcional } from '../util.js';

export const rotasFiliais = express.Router();

rotasFiliais.get('/', async (req, res) => {
  const escopo = filialDoEscopo(req);
  const params = [];
  const filtros = [];
  if (escopo !== null) {
    params.push(escopo);
    filtros.push(`f.id = $${params.length}`);
  }
  if (req.query.ativas === 'true') filtros.push('f.ativa');
  const { rows } = await query(
    `SELECT f.*,
            (SELECT count(*)::int FROM aparelhos a WHERE a.filial_id = f.id AND a.situacao <> 'baixado') AS aparelhos,
            (SELECT count(*)::int FROM colaboradores c WHERE c.filial_id = f.id AND c.ativo) AS colaboradores,
            (SELECT count(*)::int FROM vinculos v WHERE v.filial_id = f.id AND v.status = 'ativo') AS vinculos_ativos
       FROM filiais f
      ${filtros.length ? `WHERE ${filtros.join(' AND ')}` : ''}
      ORDER BY f.nome`,
    params,
  );
  res.json(rows);
});

function lerFilial(body) {
  const uf = textoOpcional(body.uf, 2);
  if (uf && !/^[A-Za-z]{2}$/.test(uf)) throw erro(400, 'UF deve ter 2 letras.');
  return {
    codigo: textoObrigatorio(body.codigo, 'o código da filial', 20).toUpperCase(),
    nome: textoObrigatorio(body.nome, 'o nome da filial', 120),
    cidade: textoOpcional(body.cidade, 120),
    uf: uf ? uf.toUpperCase() : null,
    ativa: body.ativa === undefined ? true : Boolean(body.ativa),
  };
}

async function codigoEmUso(codigo, ignorarId = 0) {
  const { rowCount } = await query('SELECT 1 FROM filiais WHERE upper(codigo) = upper($1) AND id <> $2', [codigo, ignorarId]);
  return rowCount > 0;
}

rotasFiliais.post('/', somenteAdmin, async (req, res) => {
  const f = lerFilial(req.body ?? {});
  if (await codigoEmUso(f.codigo)) throw erro(409, `Já existe filial com o código ${f.codigo}.`);
  const { rows } = await query(
    'INSERT INTO filiais (codigo, nome, cidade, uf, ativa) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [f.codigo, f.nome, f.cidade, f.uf, f.ativa],
  );
  await auditar(req, 'criar', 'filial', rows[0].id, f);
  res.status(201).json(rows[0]);
});

rotasFiliais.put('/:id', somenteAdmin, async (req, res) => {
  const id = idNumerico(req.params.id);
  const f = lerFilial(req.body ?? {});
  if (await codigoEmUso(f.codigo, id)) throw erro(409, `Já existe filial com o código ${f.codigo}.`);
  // A filial fica bloqueada: uma entrega simultânea (que lê a filial com FOR SHARE) espera esta transação.
  const filial = await transacao(async (client) => {
    const { rows: [atual] } = await client.query('SELECT id FROM filiais WHERE id = $1 FOR UPDATE', [id]);
    if (!atual) throw erro(404, 'Filial não encontrada.');
    if (!f.ativa) {
      const { rows } = await client.query(
        "SELECT count(*)::int AS n FROM vinculos WHERE filial_id = $1 AND status = 'ativo'",
        [id],
      );
      if (rows[0].n) throw erro(409, `A filial tem ${rows[0].n} vínculo(s) ativo(s). Encerre-os antes de desativá-la.`);
    }
    const { rows } = await client.query(
      `UPDATE filiais SET codigo = $1, nome = $2, cidade = $3, uf = $4, ativa = $5, atualizado_em = now()
        WHERE id = $6 RETURNING *`,
      [f.codigo, f.nome, f.cidade, f.uf, f.ativa, id],
    );
    await auditar(req, 'alterar', 'filial', id, f, client);
    return rows[0];
  });
  res.json(filial);
});
