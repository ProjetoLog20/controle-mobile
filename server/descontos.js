// Regras do desconto registrado na devolução (usadas pela devolução, pelo termo e pelo relatório do RH).
import { erro, textoOpcional } from './util.js';

export const MOTIVOS_DESCONTO = {
  dano: 'Dano / tela quebrada',
  perda: 'Perda ou extravio',
  roubo: 'Roubo ou furto',
  acessorio: 'Acessório não devolvido',
  mau_uso: 'Mau uso',
  outro: 'Outro',
};

const VALOR_MAXIMO = 100000;

// "350", "350,5", "1.234,56", "R$ 35,02" ou número -> "1234.56" (texto, para o numeric do PostgreSQL).
export function valorEmReais(v) {
  let s;
  if (typeof v === 'number') s = String(v);
  else {
    s = String(v ?? '').replace(/R\$|\s/gi, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  }
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw erro(400, 'Valor do desconto inválido: use reais e centavos, como 350,00.');
  const n = Number(s);
  if (n <= 0) throw erro(400, 'O valor do desconto deve ser maior que zero.');
  if (n > VALOR_MAXIMO) throw erro(400, 'Valor do desconto acima do limite (R$ 100.000,00).');
  return n.toFixed(2);
}

// Desconto informado na devolução, ou null quando não há desconto.
export function lerDesconto(b) {
  if (b?.gerar_desconto !== true) return null;
  const valor = valorEmReais(b.desconto_valor);
  const motivo = b.desconto_motivo;
  if (!Object.hasOwn(MOTIVOS_DESCONTO, motivo ?? '')) throw erro(400, 'Escolha o motivo do desconto.');
  const descricao = textoOpcional(b.desconto_descricao, 500);
  if (motivo === 'outro' && !descricao) throw erro(400, 'Descreva o motivo do desconto.');
  return { valor, motivo, descricao };
}

export const formatarReais = (v) => (v === null || v === undefined ? '' : new Intl.NumberFormat('pt-BR', {
  style: 'currency', currency: 'BRL',
}).format(Number(v)).replace(/\u00a0/g, ' '));
