// Transferência de aparelhos entre filiais, só pelo administrador (montado com somenteAdmin em index.js).
// O administrador cola uma lista de IMEIs ou números de série e escolhe a filial de destino. Sempre com prévia:
// a confirmação só grava se o plano for igual ao que a pessoa viu. Aparelho em uso nunca é transferido.
import crypto from 'node:crypto';
import express from 'express';
import { query, transacao } from '../db.js';
import { auditar } from '../auditoria.js';
import { TRAVA_CADASTRO, erro, idNumerico, imeiValido, paginacao, textoOpcional } from '../util.js';

export const rotasTransferencias = express.Router();

const MAX_TEXTO = 200000;
const MAX_ITENS = 3000;
const INVISIVEIS = /[\u00a0\u200b-\u200f\u2060\ufeff]/g;

/**
 * Lista colada -> itens { texto, imei } ou { texto, serial }. Aceita um por linha ou separados por espaço, vírgula,
 * ponto e vírgula ou tabulação, IMEI com traços ("35-788491-905520-8") e a célula do fornecedor
 * ("NS: RXGL709G6YP  IMEI: 357884919055208"), da qual usa o IMEI.
 */
export function lerItens(texto) {
  const itens = [];
  for (const bruta of String(texto ?? '').replace(INVISIVEIS, ' ').split(/\r?\n/)) {
    const linha = bruta.trim();
    if (!linha) continue;
    const rotulado = /IMEI\s*[:.\-]?\s*(\d+)/i.exec(linha);
    if (rotulado) { itens.push({ texto: linha.replace(/\s+/g, ' ').slice(0, 80), imei: rotulado[1] }); continue; }
    for (const pedaco of linha.split(/[\s,;|]+/)) {
      if (!pedaco) continue;
      if (/^[\d.-]+$/.test(pedaco) && /\d/.test(pedaco)) itens.push({ texto: pedaco.slice(0, 40), imei: pedaco.replace(/\D/g, '') });
      else itens.push({ texto: pedaco.slice(0, 40), serial: pedaco.toUpperCase().slice(0, 40) });
    }
  }
  return itens;
}

function lerEntrada(body) {
  const b = body ?? {};
  if (typeof b.itens !== 'string' || !b.itens.trim()) throw erro(400, 'Cole os IMEIs ou números de série dos aparelhos.');
  if (b.itens.length > MAX_TEXTO) throw erro(400, 'Lista grande demais: transfira em partes.');
  const itens = lerItens(b.itens);
  if (!itens.length) throw erro(400, 'Cole os IMEIs ou números de série dos aparelhos.');
  if (itens.length > MAX_ITENS) throw erro(400, `A lista passa de ${MAX_ITENS} aparelhos: transfira em partes.`);
  return {
    itens,
    destinoId: idNumerico(b.filial_destino_id, 'filial de destino'),
    observacao: textoOpcional(b.observacao, 500),
    assinatura: typeof b.assinatura === 'string' ? b.assinatura.slice(0, 64) : null,
  };
}

async function planejar(ex, entrada, { bloquear = false } = {}) {
  const { rows: [destino] } = await ex.query('SELECT id, codigo, nome, ativa FROM filiais WHERE id = $1', [entrada.destinoId]);
  if (!destino) throw erro(400, 'Filial de destino não encontrada.');
  if (!destino.ativa) throw erro(400, `A filial ${destino.nome} está desativada.`);

  const imeis = [...new Set(entrada.itens.filter((i) => i.imei?.length === 15).map((i) => i.imei))];
  const seriais = [...new Set(entrada.itens.filter((i) => i.serial).map((i) => i.serial))];
  const filtro = 'a.imei = ANY($1::text[]) OR upper(a.serial) = ANY($2::text[])';
  if (bloquear) await ex.query(`SELECT a.id FROM aparelhos a WHERE ${filtro} ORDER BY a.id FOR UPDATE`, [imeis, seriais]);
  const { rows: achados } = await ex.query(
    `SELECT a.id, a.imei, a.serial, a.modelo, a.situacao, a.filial_id, f.nome AS filial_nome
       FROM aparelhos a JOIN filiais f ON f.id = a.filial_id
      WHERE ${filtro}
      ORDER BY a.id`,
    [imeis, seriais],
  );
  const porImei = new Map(achados.map((a) => [a.imei, a]));
  const porSerial = new Map(achados.filter((a) => a.serial).map((a) => [a.serial.toUpperCase(), a]));

  const mover = [];
  const noDestino = [];
  const erros = [];
  const vistos = new Set();
  let repetidos = 0;
  for (const item of entrada.itens) {
    const falha = (motivo) => erros.push({ item: item.texto, motivo });
    let a;
    if (item.imei !== undefined) {
      if (item.imei.length !== 15) { falha(`IMEI com ${item.imei.length} dígitos (o correto são 15)`); continue; }
      if (!imeiValido(item.imei)) { falha('IMEI inválido: o dígito verificador não confere'); continue; }
      a = porImei.get(item.imei);
    } else {
      a = porSerial.get(item.serial);
    }
    if (!a) { falha(item.imei !== undefined ? 'IMEI não cadastrado' : 'Número de série não cadastrado'); continue; }
    if (vistos.has(a.id)) { repetidos++; continue; }
    vistos.add(a.id);
    const resumo = { aparelho_id: a.id, imei: a.imei, serial: a.serial, modelo: a.modelo, situacao: a.situacao,
      origem_id: a.filial_id, origem_nome: a.filial_nome };
    if (a.filial_id === destino.id) { noDestino.push(resumo); continue; }
    if (a.situacao === 'em_uso') {
      erros.push({ item: item.texto, motivo: `Em uso em ${a.filial_nome}: registre a devolução antes de transferir` });
      continue;
    }
    mover.push(resumo);
  }

  const plano = {
    destino: { id: destino.id, codigo: destino.codigo, nome: destino.nome },
    total_itens: entrada.itens.length,
    mover, no_destino: noDestino, erros, repetidos,
  };
  plano.assinatura = crypto.createHash('sha256')
    .update(JSON.stringify([destino.id, mover.map((m) => [m.aparelho_id, m.origem_id])])).digest('hex').slice(0, 32);
  return plano;
}

/**
 * Grava uma transferência já conferida (também usada pela importação de aparelhos).
 * itens: [{ aparelho_id, origem_id, destino_id }]. Atualiza a filial dos aparelhos e registra a auditoria.
 */
export async function gravarTransferencia(client, req, { itens, observacao = null, importacaoId = null }) {
  const { rows: [t] } = await client.query(
    'INSERT INTO transferencias (usuario_id, observacao, importacao_id) VALUES ($1, $2, $3) RETURNING id, criado_em',
    [req.usuario.id, observacao, importacaoId],
  );
  await client.query(
    `INSERT INTO transferencia_itens (transferencia_id, aparelho_id, filial_origem_id, filial_destino_id)
     SELECT $1, x.aparelho, x.origem, x.destino
       FROM unnest($2::int[], $3::int[], $4::int[]) AS x(aparelho, origem, destino)`,
    [t.id, itens.map((i) => i.aparelho_id), itens.map((i) => i.origem_id), itens.map((i) => i.destino_id)],
  );
  if (!importacaoId) {
    await client.query(
      `UPDATE aparelhos a SET filial_id = x.destino, atualizado_em = now()
         FROM unnest($1::int[], $2::int[]) AS x(aparelho, destino)
        WHERE a.id = x.aparelho`,
      [itens.map((i) => i.aparelho_id), itens.map((i) => i.destino_id)],
    );
  }
  await auditar(req, 'transferir', 'transferencia', t.id, {
    aparelhos: itens.length, destinos: [...new Set(itens.map((i) => i.destino_id))], observacao, importacao_id: importacaoId,
  }, client);
  return t;
}

rotasTransferencias.post('/previa', async (req, res) => {
  res.json(await planejar({ query }, lerEntrada(req.body)));
});

rotasTransferencias.post('/', async (req, res) => {
  const entrada = lerEntrada(req.body);
  const resultado = await transacao(async (client) => {
    // A mesma trava da importação: transferência e importação de aparelhos nunca rodam juntas.
    await client.query('SELECT pg_advisory_xact_lock($1)', [TRAVA_CADASTRO]);
    const plano = await planejar(client, entrada, { bloquear: true });
    if (entrada.assinatura !== plano.assinatura) {
      throw erro(409, 'Os aparelhos mudaram desde a prévia (outra transferência, entrega ou edição). Confira a nova prévia antes de confirmar.', { codigo: 'PREVIA_DESATUALIZADA' });
    }
    if (!plano.mover.length) throw erro(400, 'Nenhum aparelho da lista pode ser transferido.');
    const t = await gravarTransferencia(client, req, {
      itens: plano.mover.map((m) => ({ aparelho_id: m.aparelho_id, origem_id: m.origem_id, destino_id: plano.destino.id })),
      observacao: entrada.observacao,
    });
    return { id: t.id, criado_em: t.criado_em, ...plano };
  });
  res.status(201).json(resultado);
});

rotasTransferencias.get('/', async (req, res) => {
  const { limite, deslocamento } = paginacao(req.query);
  const total = await query('SELECT count(*)::int AS n FROM transferencias');
  const { rows } = await query(
    `SELECT t.id, t.criado_em, t.observacao, t.importacao_id, u.nome AS usuario_nome,
            (SELECT count(*)::int FROM transferencia_itens i WHERE i.transferencia_id = t.id) AS aparelhos,
            (SELECT string_agg(DISTINCT f.nome, ', ') FROM transferencia_itens i JOIN filiais f ON f.id = i.filial_origem_id
              WHERE i.transferencia_id = t.id) AS origens,
            (SELECT string_agg(DISTINCT f.nome, ', ') FROM transferencia_itens i JOIN filiais f ON f.id = i.filial_destino_id
              WHERE i.transferencia_id = t.id) AS destinos
       FROM transferencias t LEFT JOIN usuarios u ON u.id = t.usuario_id
      ORDER BY t.criado_em DESC, t.id DESC
      LIMIT ${limite} OFFSET ${deslocamento}`,
  );
  res.json({ total: total.rows[0].n, itens: rows });
});

rotasTransferencias.get('/:id', async (req, res) => {
  const id = idNumerico(req.params.id);
  const { rows: [t] } = await query(
    `SELECT t.id, t.criado_em, t.observacao, t.importacao_id, u.nome AS usuario_nome
       FROM transferencias t LEFT JOIN usuarios u ON u.id = t.usuario_id WHERE t.id = $1`,
    [id],
  );
  if (!t) throw erro(404, 'Transferência não encontrada.');
  const { rows: itens } = await query(
    `SELECT i.aparelho_id, a.imei, a.serial, a.modelo, fo.nome AS origem_nome, fd.nome AS destino_nome
       FROM transferencia_itens i
       JOIN aparelhos a ON a.id = i.aparelho_id
       JOIN filiais fo ON fo.id = i.filial_origem_id
       JOIN filiais fd ON fd.id = i.filial_destino_id
      WHERE i.transferencia_id = $1
      ORDER BY fo.nome, a.imei`,
    [id],
  );
  res.json({ ...t, itens });
});
