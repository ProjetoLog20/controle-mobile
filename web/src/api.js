// Cliente da API. Sempre caminhos relativos (/api/...), nunca URL absoluta (R11).

export class ErroApi extends Error {
  constructor(status, corpo) {
    super(corpo?.erro || `Erro ${status}`);
    this.status = status;
    this.codigo = corpo?.codigo;
    this.corpo = corpo;
  }
}

// Ouvintes avisados quando a sessão cai (401) ou a troca de senha é exigida.
const ouvintes = new Set();
export const aoPerderSessao = (fn) => {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
};

export async function api(caminho, { metodo = 'GET', corpo, formulario, blob = false } = {}) {
  const opcoes = {
    method: metodo,
    credentials: 'same-origin',
    // Cabeçalho exigido pelo servidor em pedidos que alteram dados (proteção CSRF).
    headers: { 'X-Requested-With': 'fetch' },
  };
  if (formulario) opcoes.body = formulario;
  else if (corpo !== undefined) {
    opcoes.headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(corpo);
  }
  let resposta;
  try {
    resposta = await fetch(`/api${caminho}`, opcoes);
  } catch {
    throw new ErroApi(0, { erro: 'Sem conexão com o servidor.' });
  }
  if (resposta.ok) {
    if (blob) return resposta.blob();
    return resposta.status === 204 ? null : resposta.json();
  }
  let dados = null;
  try {
    dados = await resposta.json();
  } catch {
    dados = { erro: resposta.status === 401 ? 'Sessão expirada. Entre novamente.' : `Erro ${resposta.status}` };
  }
  const e = new ErroApi(resposta.status, dados);
  if (resposta.status === 401) {
    // 401 sem o código do sistema vem do portal (Caddy): a sessão do portal venceu. Recarregar a página
    // faz o portal pedir o login dele e trazer a pessoa de volta.
    if (dados?.codigo !== 'LOGIN_SISTEMA') {
      // Proteção contra laço: no máximo um recarregamento a cada 30 s.
      const ultimo = Number(sessionStorage.getItem('controle-mobile_recarga') || 0);
      if (Date.now() - ultimo > 30000) {
        sessionStorage.setItem('controle-mobile_recarga', String(Date.now()));
        window.location.reload();
      }
      throw new ErroApi(401, { erro: 'Sua sessão no portal expirou. Recarregue a página (F5) para entrar de novo.' });
    }
    // /auth/me sem sessão é a verificação inicial (ainda não houve login): não é "sessão expirada".
    if (caminho !== '/auth/login' && caminho !== '/auth/me') ouvintes.forEach((fn) => fn('sessao'));
  }
  if (resposta.status === 403 && dados?.codigo === 'TROCAR_SENHA') ouvintes.forEach((fn) => fn('trocar-senha'));
  throw e;
}

// Monta ?a=1&b=2 ignorando valores vazios.
export function qs(params) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') p.set(k, v);
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

// Abre um PDF gerado na hora (blob) numa nova aba.
export async function abrirBlob(promessa) {
  const janela = window.open('', '_blank');
  try {
    const b = await promessa;
    const url = URL.createObjectURL(b);
    if (janela) janela.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    if (janela) janela.close();
    throw e;
  }
}

// Rótulo do ambiente (ex.: HOMOLOGAÇÃO), injetado pelo servidor no index.html a partir de AMBIENTE_ROTULO.
export const AMBIENTE = document.querySelector('meta[name="ambiente"]')?.content?.trim() || '';

export const SITUACOES = {
  disponivel: 'Disponível',
  em_uso: 'Em uso',
  manutencao: 'Manutenção',
  baixado: 'Baixado',
};

// Motivos do desconto na devolução (iguais aos do servidor, server/descontos.js).
export const MOTIVOS_DESCONTO = {
  dano: 'Dano / tela quebrada',
  perda: 'Perda ou extravio',
  roubo: 'Roubo ou furto',
  acessorio: 'Acessório não devolvido',
  mau_uso: 'Mau uso',
  outro: 'Outro',
};

export const formatarReais = (v) => (v === null || v === undefined || v === ''
  ? '—'
  : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v)));

export const PERFIS = {
  admin: 'Administrador',
  gestor: 'Gestor',
  consulta: 'Consulta',
};

export function formatarData(iso) {
  if (!iso) return '—';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

export function formatarDataHora(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function hojeIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
