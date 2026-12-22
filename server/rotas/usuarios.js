import crypto from 'node:crypto';
import express from 'express';
import { query } from '../db.js';
import { PERFIS, gerarHash, validarSenha } from '../auth.js';
import { auditar } from '../auditoria.js';
import { erro, idNumerico, idOpcional, textoObrigatorio } from '../util.js';

// Todas as rotas deste arquivo são só do administrador (aplicado em server/index.js).
export const rotasUsuarios = express.Router();

rotasUsuarios.get('/', async (_req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.login, u.nome, u.perfil, u.filial_id, f.nome AS filial_nome, u.ativo,
            u.deve_trocar_senha, u.ultimo_acesso, u.criado_em
       FROM usuarios u LEFT JOIN filiais f ON f.id = u.filial_id
      ORDER BY u.ativo DESC, u.nome`,
  );
  res.json(rows);
});

function lerUsuario(b) {
  const login = textoObrigatorio(b.login, 'o login', 60);
  if (!/^[A-Za-z0-9._@-]+$/.test(login)) throw erro(400, 'O login aceita letras, números e . _ @ -');
  const perfil = b.perfil;
  if (!PERFIS.includes(perfil)) throw erro(400, 'Perfil inválido.');
  return {
    login,
    nome: textoObrigatorio(b.nome, 'o nome', 150),
    perfil,
    // Administrador sempre vê todas as filiais.
    filial_id: perfil === 'admin' ? null : idOpcional(b.filial_id, 'filial'),
    ativo: b.ativo === undefined ? true : Boolean(b.ativo),
  };
}

async function loginEmUso(login, ignorarId = 0) {
  const { rowCount } = await query('SELECT 1 FROM usuarios WHERE lower(login) = lower($1) AND id <> $2', [login, ignorarId]);
  return rowCount > 0;
}

// Senha temporária legível (sem caracteres ambíguos), trocada no primeiro acesso.
function senhaTemporaria() {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(12), (b) => alfabeto[b % alfabeto.length]).join('');
}

rotasUsuarios.post('/', async (req, res) => {
  const u = lerUsuario(req.body ?? {});
  if (await loginEmUso(u.login)) throw erro(409, 'Login já em uso.');
  const senha = req.body?.senha ? String(req.body.senha) : senhaTemporaria();
  validarSenha(senha);
  const { rows } = await query(
    `INSERT INTO usuarios (login, nome, senha_hash, perfil, filial_id, ativo, deve_trocar_senha)
     VALUES ($1, $2, $3, $4, $5, $6, true) RETURNING id`,
    [u.login, u.nome, await gerarHash(senha), u.perfil, u.filial_id, u.ativo],
  );
  await auditar(req, 'criar', 'usuario', rows[0].id, { login: u.login, perfil: u.perfil, filial_id: u.filial_id });
  // A senha volta uma única vez, para o administrador repassar; nunca vai para o log.
  res.status(201).json({ id: rows[0].id, senha_temporaria: req.body?.senha ? null : senha });
});

rotasUsuarios.put('/:id', async (req, res) => {
  const id = idNumerico(req.params.id);
  const u = lerUsuario(req.body ?? {});
  const { rows: [atual] } = await query('SELECT * FROM usuarios WHERE id = $1', [id]);
  if (!atual) throw erro(404, 'Usuário não encontrado.');
  if (id === req.usuario.id && (u.perfil !== 'admin' || !u.ativo)) {
    throw erro(409, 'Você não pode remover o próprio perfil de administrador nem se desativar.');
  }
  if (await loginEmUso(u.login, id)) throw erro(409, 'Login já em uso.');
  await query(
    `UPDATE usuarios SET login = $1, nome = $2, perfil = $3, filial_id = $4, ativo = $5, atualizado_em = now()
      WHERE id = $6`,
    [u.login, u.nome, u.perfil, u.filial_id, u.ativo, id],
  );
  if (!u.ativo) await query("DELETE FROM sessoes WHERE (sess->>'usuarioId')::int = $1", [id]);
  const mudancas = {};
  for (const campo of ['login', 'nome', 'perfil', 'filial_id', 'ativo']) {
    if (u[campo] !== atual[campo]) mudancas[campo] = { de: atual[campo], para: u[campo] };
  }
  if (Object.keys(mudancas).length) await auditar(req, 'alterar', 'usuario', id, mudancas);
  res.json({ ok: true });
});

rotasUsuarios.post('/:id/redefinir-senha', async (req, res) => {
  const id = idNumerico(req.params.id);
  const senha = senhaTemporaria();
  const { rowCount } = await query(
    'UPDATE usuarios SET senha_hash = $1, deve_trocar_senha = true, atualizado_em = now() WHERE id = $2',
    [await gerarHash(senha), id],
  );
  if (!rowCount) throw erro(404, 'Usuário não encontrado.');
  await query("DELETE FROM sessoes WHERE (sess->>'usuarioId')::int = $1 AND sid <> $2", [id, req.sessionID]);
  await auditar(req, 'redefinir_senha', 'usuario', id);
  res.json({ senha_temporaria: senha });
});
