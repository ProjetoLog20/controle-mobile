// Registro de autoria das alterações importantes.
import { query } from './db.js';

// executor: pool (padrão) ou client de uma transação em andamento.
export async function auditar(req, acao, entidade, entidadeId, detalhes = null, executor = null) {
  const u = req.usuario;
  const sql = `INSERT INTO auditoria (usuario_id, usuario_login, usuario_portal, acao, entidade, entidade_id, detalhes)
               VALUES ($1, $2, $3, $4, $5, $6, $7)`;
  const params = [u?.id ?? null, u?.login ?? null, req.usuarioPortal ?? null, acao, entidade,
    entidadeId == null ? null : String(entidadeId), detalhes ? JSON.stringify(detalhes) : null];
  if (executor) await executor.query(sql, params);
  else await query(sql, params);
}
