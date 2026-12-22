// Validações e utilitários compartilhados.

export class ErroHttp extends Error {
  constructor(status, mensagem, extra = {}) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

export const erro = (status, mensagem, extra) => new ErroHttp(status, mensagem, extra);

export const somenteDigitos = (v) => String(v ?? '').replace(/\D/g, '');

// Texto opcional: aparado, vazio vira null, com tamanho máximo.
export function textoOpcional(v, max = 500) {
  if (v === undefined || v === null) return null;
  const t = String(v).trim();
  if (!t) return null;
  if (t.length > max) throw erro(400, `Texto com mais de ${max} caracteres.`);
  return t;
}

export function textoObrigatorio(v, campo, max = 200) {
  const t = textoOpcional(v, max);
  if (!t) throw erro(400, `Informe ${campo}.`);
  return t;
}

// IMEI: 15 dígitos com dígito verificador (algoritmo de Luhn).
export function imeiValido(imei) {
  if (!/^\d{15}$/.test(imei)) return false;
  let soma = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(imei[i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    soma += d;
  }
  return soma % 10 === 0;
}

// Trava de transação (pg_advisory_xact_lock) das importações e transferências: nunca rodam ao mesmo tempo.
export const TRAVA_CADASTRO = 2026122201;

export function normalizarImei(v) {
  const imei = somenteDigitos(v);
  if (imei.length !== 15) throw erro(400, 'O IMEI deve ter 15 dígitos.');
  if (!imeiValido(imei)) throw erro(400, 'IMEI inválido: o dígito verificador não confere.');
  return imei;
}

// Número de série do fabricante: sem espaços e caracteres invisíveis, em maiúsculas. Opcional (null).
export function normalizarSerial(v) {
  const s = String(v ?? '').replace(/[\u200b-\u200d\u2060\ufeff\s]/g, '').toUpperCase();
  if (!s) return null;
  if (s.length > 40 || !/^[A-Z0-9][A-Z0-9./-]*$/.test(s)) {
    throw erro(400, 'Número de série inválido: use letras, números, ponto, barra ou hífen (até 40 caracteres).');
  }
  return s;
}

export function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(cpf[i]) * (n + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

// CPF opcional: devolve 11 dígitos válidos ou null.
export function normalizarCpf(v) {
  const cpf = somenteDigitos(v);
  if (!cpf) return null;
  if (!cpfValido(cpf.padStart(11, '0'))) throw erro(400, 'CPF inválido.');
  return cpf.padStart(11, '0');
}

// Máscara para telas e listas (LGPD): ***.456.789-**
export function mascararCpf(cpf) {
  if (!cpf) return null;
  return `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`;
}

export function formatarCpf(cpf) {
  if (!cpf) return '';
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

export function idNumerico(v, campo = 'id') {
  const n = Number(v);
  // Limite da coluna integer do PostgreSQL: acima disso vira 400, não erro do banco.
  if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw erro(400, `${campo} inválido.`);
  return n;
}

export function idOpcional(v, campo) {
  if (v === undefined || v === null || v === '') return null;
  return idNumerico(v, campo);
}

// Data AAAA-MM-DD válida; padrão = hoje no fuso do servidor (TZ).
export function dataValida(v, campo) {
  if (v === undefined || v === null || v === '') return hojeIso();
  const s = String(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw erro(400, `${campo} inválida.`);
  // Confere se a data existe no calendário (o Date do JavaScript aceita 31/02 e "transborda").
  const [a, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d));
  if (a < 2000 || dt.getUTCFullYear() !== a || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw erro(400, `${campo} inválida.`);
  }
  return s;
}

export function hojeIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function formatarData(iso) {
  if (!iso) return '';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto',
  'setembro', 'outubro', 'novembro', 'dezembro'];

export function dataPorExtenso(iso) {
  const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${a}`;
}

// Paginação simples: ?pagina=1&por_pagina=50 (máximo 200).
export function paginacao(q) {
  // parseInt garante inteiro finito; os limites evitam OFFSET fora da faixa do banco.
  const porPagina = Math.min(Math.max(Number.parseInt(q.por_pagina, 10) || 50, 1), 200);
  const pagina = Math.min(Math.max(Number.parseInt(q.pagina, 10) || 1, 1), 100000);
  return { limite: porPagina, deslocamento: (pagina - 1) * porPagina, pagina, porPagina };
}

// Montador de WHERE parametrizado. Com um só valor, todos os "?" da condição usam o mesmo $n;
// com vários, cada "?" recebe o próximo valor.
export function criarFiltros() {
  const params = [];
  const condicoes = [];
  return {
    params,
    add(cond, ...valores) {
      if (valores.length === 1) {
        params.push(valores[0]);
        condicoes.push(cond.replaceAll('?', `$${params.length}`));
        return;
      }
      let i = 0;
      condicoes.push(cond.replace(/\?/g, () => {
        params.push(valores[i++]);
        return `$${params.length}`;
      }));
    },
    fixo(cond) {
      condicoes.push(cond);
    },
    get where() {
      return condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
    },
  };
}

// Busca por IMEI: quem digita o IMEI no formato exibido (35-123456-789012-4) procura só pelos dígitos.
export function termoBuscaImei(v) {
  const t = String(v ?? '').trim();
  if (/\d/.test(t) && /^[\d\s.-]+$/.test(t)) return termoBusca(t.replace(/\D/g, ''));
  return termoBusca(t);
}

// Termo de busca para ILIKE, com curingas escapados.
export function termoBusca(v) {
  const t = String(v ?? '').trim().slice(0, 100);
  if (!t) return null;
  return `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
