// Login próprio do sistema (R2), sessão no PostgreSQL, perfis (R3) e primeiro administrador (R7).
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { config, NOME_COOKIE_SESSAO } from './config.js';
import { pool, query } from './db.js';
import { auditar } from './auditoria.js';
import { erro } from './util.js';

export const PERFIS = ['admin', 'gestor', 'consulta'];
export const SENHA_MINIMA = 8;
const CUSTO_BCRYPT = 12;
// Hash usado quando o login não existe, para o tempo de resposta não revelar isso.
const HASH_FICTICIO = bcrypt.hashSync('senha-ficticia-para-tempo-constante', CUSTO_BCRYPT);

export function middlewareSessao() {
  const PgStore = connectPgSimple(session);
  return session({
    name: NOME_COOKIE_SESSAO,
    secret: config.sessionSecret,
    store: new PgStore({ pool, tableName: 'sessoes', createTableIfMissing: false, pruneSessionInterval: 900 }),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSeguro,
      maxAge: config.sessaoHoras * 60 * 60 * 1000,
    },
  });
}

// Pedidos que alteram dados precisam do cabeçalho X-Requested-With, que um site de outra
// origem não consegue enviar sem CORS: proteção contra CSRF somada ao cookie sameSite=lax.
export function protecaoCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'fetch') {
    return res.status(403).json({ erro: 'Pedido recusado (origem não confirmada).' });
  }
  next();
}

// Carrega o usuário da sessão a cada pedido, para refletir na hora desativação ou troca de perfil.
export async function carregarUsuario(req, _res, next) {
  req.usuario = null;
  const id = req.session?.usuarioId;
  if (id) {
    const { rows } = await query(
      `SELECT u.id, u.login, u.nome, u.perfil, u.filial_id, u.deve_trocar_senha, f.nome AS filial_nome
         FROM usuarios u LEFT JOIN filiais f ON f.id = u.filial_id
        WHERE u.id = $1 AND u.ativo`,
      [id],
    );
    if (rows[0]) req.usuario = rows[0];
    else req.session.usuarioId = null;
  }
  next();
}

const LIVRES_COM_TROCA_PENDENTE = new Set(['/api/auth/me', '/api/auth/trocar-senha', '/api/auth/logout']);

export function exigirLogin(req, res, next) {
  // codigo LOGIN_SISTEMA: o frontend distingue este 401 do 401 do portal (sessão do portal vencida).
  if (!req.usuario) return res.status(401).json({ erro: 'Sessão expirada. Entre novamente.', codigo: 'LOGIN_SISTEMA' });
  if (req.usuario.deve_trocar_senha && !LIVRES_COM_TROCA_PENDENTE.has(req.originalUrl.split('?')[0])) {
    return res.status(403).json({ erro: 'Troque sua senha para continuar.', codigo: 'TROCAR_SENHA' });
  }
  next();
}

export const exigirPerfil = (...perfis) => (req, res, next) => {
  if (!perfis.includes(req.usuario?.perfil)) {
    return res.status(403).json({ erro: 'Seu perfil não tem permissão para esta ação.' });
  }
  next();
};

export const podeEditar = exigirPerfil('admin', 'gestor');
export const somenteAdmin = exigirPerfil('admin');

// Filial a que o usuário está restrito, ou null quando vê todas.
// Administrador vê todas; gestor e consulta com filial definida veem só a sua.
export function filialDoEscopo(req) {
  if (req.usuario.perfil === 'admin') return null;
  return req.usuario.filial_id ?? null;
}

export function garantirEscopo(req, filialId) {
  const escopo = filialDoEscopo(req);
  if (escopo !== null && Number(filialId) !== escopo) {
    throw erro(403, 'Registro de outra filial: fora do seu acesso.');
  }
}

export function validarSenha(senha) {
  if (typeof senha !== 'string' || senha.length < SENHA_MINIMA) {
    throw erro(400, `A senha deve ter pelo menos ${SENHA_MINIMA} caracteres.`);
  }
  if (senha.length > 72) throw erro(400, 'A senha deve ter no máximo 72 caracteres.');
}

export const gerarHash = (senha) => bcrypt.hash(senha, CUSTO_BCRYPT);

const limiteLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { erro: 'Muitas tentativas de login. Aguarde alguns minutos.' },
});

const regenerar = (req) => new Promise((ok, falha) => req.session.regenerate((e) => (e ? falha(e) : ok())));

export const rotasAuth = express.Router();

rotasAuth.post('/login', limiteLogin, async (req, res) => {
  const login = String(req.body?.login ?? '').trim();
  const senha = String(req.body?.senha ?? '');
  if (!login || !senha) throw erro(400, 'Informe login e senha.');

  const { rows } = await query(
    'SELECT id, login, senha_hash, ativo FROM usuarios WHERE lower(login) = lower($1)',
    [login],
  );
  const u = rows[0];
  const confere = await bcrypt.compare(senha, u?.senha_hash ?? HASH_FICTICIO);
  if (!u || !u.ativo || !confere) {
    console.log('Login recusado');
    throw erro(401, 'Login ou senha incorretos.', { codigo: 'LOGIN_SISTEMA' });
  }
  await regenerar(req);
  req.session.usuarioId = u.id;
  await query('UPDATE usuarios SET ultimo_acesso = now() WHERE id = $1', [u.id]);
  req.usuario = { id: u.id, login: u.login };
  await auditar(req, 'login', 'usuario', u.id);
  res.json({ ok: true });
});

rotasAuth.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie(NOME_COOKIE_SESSAO);
    res.json({ ok: true });
  });
});

rotasAuth.get('/me', exigirLogin, (req, res) => {
  res.json(req.usuario);
});

rotasAuth.post('/trocar-senha', exigirLogin, async (req, res) => {
  const { senha_atual: senhaAtual, nova_senha: novaSenha } = req.body ?? {};
  validarSenha(novaSenha);
  const { rows } = await query('SELECT senha_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
  if (!(await bcrypt.compare(String(senhaAtual ?? ''), rows[0].senha_hash))) {
    throw erro(400, 'Senha atual incorreta.');
  }
  if (await bcrypt.compare(novaSenha, rows[0].senha_hash)) {
    throw erro(400, 'A nova senha deve ser diferente da atual.');
  }
  await query(
    'UPDATE usuarios SET senha_hash = $1, deve_trocar_senha = false, atualizado_em = now() WHERE id = $2',
    [await gerarHash(novaSenha), req.usuario.id],
  );
  // Encerra outras sessões do mesmo usuário.
  await query("DELETE FROM sessoes WHERE sid <> $1 AND (sess->>'usuarioId')::int = $2", [req.sessionID, req.usuario.id]);
  await auditar(req, 'trocar_senha', 'usuario', req.usuario.id);
  res.json({ ok: true });
});

// R7: cria o primeiro administrador a partir de ADMIN_INICIAL_*, só se ainda não existir.
// Não recria se o login já existe nem se já houver algum administrador cadastrado.
export async function criarAdminInicial() {
  const { login, nome, senha } = config.adminInicial;
  if (!login || !senha) {
    console.log('ADMIN_INICIAL_LOGIN/ADMIN_INICIAL_SENHA não definidos: primeiro administrador não criado.');
    return;
  }
  const { rows } = await query(
    "SELECT EXISTS (SELECT 1 FROM usuarios WHERE lower(login) = lower($1) OR perfil = 'admin') AS existe",
    [login],
  );
  if (rows[0].existe) return;
  await query(
    `INSERT INTO usuarios (login, nome, senha_hash, perfil, deve_trocar_senha)
     VALUES ($1, $2, $3, 'admin', true) ON CONFLICT DO NOTHING`,
    [login, nome || login, await gerarHash(senha)],
  );
  console.log('Primeiro administrador criado a partir de ADMIN_INICIAL_LOGIN.');
}
