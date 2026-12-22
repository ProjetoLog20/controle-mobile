// Servidor único: API em /api e frontend compilado (dist/) no mesmo processo e porta (R1, R4).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { pool, aguardarBanco } from './db.js';
import {
  carregarUsuario, criarAdminInicial, exigirLogin, middlewareSessao, podeEditar, protecaoCsrf, rotasAuth, somenteAdmin,
} from './auth.js';
import { ErroHttp } from './util.js';
import { rotasFiliais } from './rotas/filiais.js';
import { rotasAparelhos } from './rotas/aparelhos.js';
import { rotasColaboradores } from './rotas/colaboradores.js';
import { rotasImportacoes } from './rotas/importacoes.js';
import { rotasTransferencias } from './rotas/transferencias.js';
import { rotasDescontos } from './rotas/descontos.js';
import { rotasVinculos } from './rotas/vinculos.js';
import { rotasTermos } from './rotas/termos.js';
import { rotasModeloTermo } from './rotas/modelo-termo.js';
import { rotasUsuarios } from './rotas/usuarios.js';
import { rotasAuditoria } from './rotas/auditoria.js';
import { rotasPainel } from './rotas/painel.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pastaDist = path.join(raiz, 'dist');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Sem HSTS nem upgrade-insecure-requests: o sistema precisa abrir em http://IP:porta (R11).
app.use(helmet({
  hsts: false,
  contentSecurityPolicy: {
    directives: {
      upgradeInsecureRequests: null,
      // Permite exibir os PDFs dos termos num <iframe> da própria página.
      frameSrc: ["'self'", 'blob:'],
      objectSrc: ["'self'", 'blob:'],
    },
  },
}));

// Saúde sem login, antes da sessão (R12).
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

// A importação recebe as linhas da planilha (só as colunas usadas): ela lê o corpo, com limite maior, depois
// do login e da permissão; as demais rotas, aqui, com 1 MB.
const jsonPadrao = express.json({ limit: '1mb' });
app.use((req, res, next) => (req.path.toLowerCase().startsWith('/api/importacoes') ? next() : jsonPadrao(req, res, next)));
app.use('/api', middlewareSessao(), protecaoCsrf, carregarUsuario);

// Conta do portal conectada: usada só na auditoria. O login próprio continua obrigatório (R2).
app.use('/api', (req, _res, next) => {
  req.usuarioPortal = config.confiarUsuarioPortal ? (req.get('X-Portal-Usuario') || null) : null;
  next();
});

app.use('/api/auth', rotasAuth);
app.use('/api', exigirLogin);
app.use('/api/painel', rotasPainel);
app.use('/api/filiais', rotasFiliais);
app.use('/api/aparelhos', rotasAparelhos);
app.use('/api/colaboradores', rotasColaboradores);
app.use('/api/vinculos', rotasVinculos);
app.use('/api/termos', rotasTermos);
app.use('/api/modelo-termo', rotasModeloTermo);
app.use('/api/importacoes', podeEditar, express.json({ limit: '5mb' }), rotasImportacoes);
app.use('/api/transferencias', somenteAdmin, rotasTransferencias);
app.use('/api/descontos', rotasDescontos);
app.use('/api/usuarios', somenteAdmin, rotasUsuarios);
app.use('/api/auditoria', somenteAdmin, rotasAuditoria);
app.use('/api', (_req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));

// Frontend compilado; qualquer outra rota GET devolve o index.html (navegação do React).
// O index.html recebe o rótulo do ambiente (AMBIENTE_ROTULO) numa <meta>, lido pelo frontend.
if (fs.existsSync(pastaDist)) {
  const escaparHtml = (t) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const indexHtml = fs.readFileSync(path.join(pastaDist, 'index.html'), 'utf8')
    .replace('</head>', `  <meta name="ambiente" content="${escaparHtml(config.ambienteRotulo)}" />\n  </head>`);
  app.get('/index.html', (_req, res) => res.redirect(301, '/'));
  app.use(express.static(pastaDist, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(indexHtml);
  });
}

// Erros: mensagem clara para o usuário; detalhes técnicos só no log (sem dados sensíveis).
// eslint-disable-next-line no-unused-vars
app.use((e, req, res, _next) => {
  if (e instanceof ErroHttp) return res.status(e.status).json({ erro: e.message, ...e.extra });
  if (e.type === 'entity.parse.failed') return res.status(400).json({ erro: 'Conteúdo inválido.' });
  if (e.type === 'entity.too.large') return res.status(413).json({ erro: 'Conteúdo grande demais.' });
  if (e.code === '23503') return res.status(400).json({ erro: 'Registro relacionado não encontrado.' });
  if (e.code === '23505') return res.status(409).json({ erro: 'Registro duplicado.' });
  if (['22007', '22008', '22003', '22P02'].includes(e.code)) return res.status(400).json({ erro: 'Valor inválido.' });
  console.error(`Erro em ${req.method} ${req.path}: ${e.message}`);
  res.status(500).json({ erro: 'Erro interno. Tente novamente.' });
});

// A pasta dos termos (volume /app/uploads, R10) precisa aceitar gravação: sem ela nenhum termo é gerado.
try {
  await fsp.mkdir(config.uploadsDir, { recursive: true });
  const teste = path.join(config.uploadsDir, `.teste-gravacao-${process.pid}`);
  await fsp.writeFile(teste, 'ok');
  await fsp.rm(teste, { force: true });
} catch (e) {
  console.error(`A pasta de arquivos ${config.uploadsDir} não aceita gravação (${e.code || e.message}). `
    + 'Confira o volume "uploads" e a permissão do usuário node.');
  process.exit(1);
}

await aguardarBanco();
await criarAdminInicial();

const servidor = app.listen(config.porta, '0.0.0.0', () => {
  console.log(`Controle de Celulares escutando em 0.0.0.0:${config.porta}`);
});

// Parada limpa (o portal envia SIGTERM ao trocar o container).
for (const sinal of ['SIGTERM', 'SIGINT']) {
  process.on(sinal, () => {
    servidor.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 8000).unref();
  });
}
