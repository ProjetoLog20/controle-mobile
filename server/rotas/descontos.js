// Relatório de descontos registrados nas devoluções, para o RH lançar na folha. Respeita a filial do usuário.
import express from 'express';
import { query } from '../db.js';
import { filialDoEscopo } from '../auth.js';
import { MOTIVOS_DESCONTO } from '../descontos.js';
import { criarFiltros, dataValida, erro, formatarData, hojeIso, idOpcional, paginacao, termoBusca } from '../util.js';

export const rotasDescontos = express.Router();

const FROM = `
  FROM vinculos v
  JOIN colaboradores c ON c.id = v.colaborador_id
  JOIN aparelhos a ON a.id = v.aparelho_id
  JOIN filiais f ON f.id = v.filial_id
  LEFT JOIN termos td ON td.vinculo_id = v.id AND td.tipo = 'devolucao'`;

const SELECT = `
  SELECT v.id AS vinculo_id, v.data_devolucao, v.desconto_valor, v.desconto_motivo, v.desconto_descricao,
         v.desconto_corrigido_em, v.desconto_correcao,
         to_char(v.desconto_corrigido_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') AS corrigido_em_texto,
         c.id AS colaborador_id, c.matricula, c.nome AS colaborador_nome, c.funcao, c.ativo AS colaborador_ativo,
         a.id AS aparelho_id, a.imei, a.serial, a.modelo, f.nome AS filial_nome,
         td.id AS termo_id, td.numero AS termo_numero, (td.arquivo_assinado IS NOT NULL) AS termo_assinado`;

function filtros(req) {
  const f = criarFiltros();
  f.fixo('v.desconto_valor IS NOT NULL');
  const escopo = filialDoEscopo(req);
  if (escopo !== null) f.add('v.filial_id = ?', escopo);
  const filial = idOpcional(req.query.filial_id, 'filial');
  if (filial) f.add('v.filial_id = ?', filial);
  if (req.query.de) f.add('v.data_devolucao >= ?', dataValida(req.query.de, 'Data inicial'));
  if (req.query.ate) f.add('v.data_devolucao <= ?', dataValida(req.query.ate, 'Data final'));
  if (req.query.motivo) {
    if (!Object.hasOwn(MOTIVOS_DESCONTO, req.query.motivo)) throw erro(400, 'Motivo inválido.');
    f.add('v.desconto_motivo = ?', req.query.motivo);
  }
  const busca = termoBusca(req.query.q);
  if (busca) f.add('(c.nome ILIKE ? OR c.matricula ILIKE ?)', busca, busca);
  return f;
}

rotasDescontos.get('/', async (req, res) => {
  const { limite, deslocamento } = paginacao(req.query);
  const f = filtros(req);
  const total = await query(`SELECT count(*)::int AS n, coalesce(sum(v.desconto_valor), 0)::text AS soma ${FROM} ${f.where}`, f.params);
  const { rows } = await query(
    `${SELECT} ${FROM} ${f.where} ORDER BY v.data_devolucao DESC, v.id DESC LIMIT ${limite} OFFSET ${deslocamento}`,
    f.params,
  );
  res.json({ total: total.rows[0].n, soma: total.rows[0].soma, itens: rows });
});

// Célula do CSV: entre aspas, e texto que começa com = + - @ vira texto (o Excel não executa como fórmula).
const celulaCsv = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

// Planilha (CSV para o Excel em português: separador ";", vírgula decimal, UTF-8 com BOM).
rotasDescontos.get('/exportar', async (req, res) => {
  const f = filtros(req);
  const { rows } = await query(`${SELECT} ${FROM} ${f.where} ORDER BY f.nome, v.data_devolucao, c.nome LIMIT 50000`, f.params);
  const cabecalho = ['Data da devolução', 'Matrícula', 'Colaborador', 'Função', 'Situação do colaborador', 'Filial', 'IMEI',
    'Número de série', 'Modelo', 'Motivo', 'Descrição', 'Valor (R$)', 'Termo de devolução', 'Termo assinado',
    'Corrigido em', 'Justificativa da correção'];
  const linhas = rows.map((r) => [
    formatarData(r.data_devolucao), r.matricula, r.colaborador_nome, r.funcao, r.colaborador_ativo ? 'Ativo' : 'Desligado',
    r.filial_nome, r.imei, r.serial, r.modelo, MOTIVOS_DESCONTO[r.desconto_motivo] || r.desconto_motivo, r.desconto_descricao,
    Number(r.desconto_valor).toFixed(2).replace('.', ','), r.termo_numero, r.termo_assinado ? 'Sim' : 'Não',
    r.corrigido_em_texto, r.desconto_correcao,
  ]);
  const csv = `\ufeff${[cabecalho, ...linhas].map((l) => l.map(celulaCsv).join(';')).join('\r\n')}\r\n`;
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="descontos-${hojeIso()}.csv"`);
  res.send(csv);
});
