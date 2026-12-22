// Toda configuração vem de variáveis de ambiente (R8). Lista completa em .env.example.
import path from 'node:path';
import { opcoesBanco } from './conexao.js';

function obrigatoria(nome) {
  const valor = process.env[nome];
  if (!valor) {
    console.error(`Variável de ambiente obrigatória ausente: ${nome}`);
    process.exit(1);
  }
  return valor;
}

function banco() {
  try {
    return opcoesBanco();
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

const booleano = (nome) => String(process.env[nome] || 'false').trim().toLowerCase() === 'true';

// Horas de sessão: valor inválido (ex.: "10h") volta ao padrão em vez de quebrar o cookie de login.
function horasSessao() {
  const bruto = String(process.env.SESSAO_HORAS ?? '').trim();
  if (!bruto) return 10;
  const horas = Number(bruto.replace(',', '.'));
  if (Number.isFinite(horas) && horas >= 0.25 && horas <= 24) return horas;
  console.warn(`SESSAO_HORAS inválido ("${bruto}"): usando 10 horas. Informe um número entre 0.25 e 24.`);
  return 10;
}

export const config = {
  porta: Number(process.env.PORT || 8080),
  banco: banco(),
  sessionSecret: obrigatoria('SESSION_SECRET'),
  cookieSeguro: booleano('COOKIE_SEGURO'),
  confiarUsuarioPortal: booleano('CONFIAR_USUARIO_PORTAL'),
  sessaoHoras: horasSessao(),
  uploadsDir: path.resolve(process.env.UPLOADS_DIR || '/app/uploads'),
  // Faixa exibida no topo das telas para diferenciar ambientes (ex.: "HOMOLOGAÇÃO"). Vazio = sem faixa.
  ambienteRotulo: (process.env.AMBIENTE_ROTULO || '').trim().slice(0, 40),
  adminInicial: {
    login: (process.env.ADMIN_INICIAL_LOGIN || '').trim(),
    nome: (process.env.ADMIN_INICIAL_NOME || '').trim(),
    senha: process.env.ADMIN_INICIAL_SENHA || '',
  },
};

// Cookie de sessão com o nome próprio da solução (R11).
export const NOME_COOKIE_SESSAO = 'controle-mobile_sessao';
