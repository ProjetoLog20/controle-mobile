import express from 'express';
import { query } from '../db.js';
import { criarFiltros, paginacao, termoBusca } from '../util.js';

// Só administrador (aplicado em server/index.js).
export const rotasAuditoria = express.Router();

rotasAuditoria.get('/', async (req, res) => {
  const { limite, deslocamento } = paginacao(req.query);
  const f = criarFiltros();
  if (req.query.entidade) f.add('entidade = ?', String(req.query.entidade).slice(0, 40));
  const busca = termoBusca(req.query.q);
  if (busca) f.add('(usuario_login ILIKE ? OR acao ILIKE ? OR entidade_id ILIKE ? OR detalhes::text ILIKE ?)', busca);
  const total = await query(`SELECT count(*)::int AS n FROM auditoria ${f.where}`, f.params);
  const { rows } = await query(
    `SELECT id, usuario_login, usuario_portal, acao, entidade, entidade_id, detalhes, criado_em
       FROM auditoria ${f.where}
      ORDER BY criado_em DESC, id DESC
      LIMIT ${limite} OFFSET ${deslocamento}`,
    f.params,
  );
  res.json({ total: total.rows[0].n, itens: rows });
});
