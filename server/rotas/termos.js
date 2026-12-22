import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { query, transacao } from '../db.js';
import { podeEditar, filialDoEscopo, garantirEscopo } from '../auth.js';
import { auditar } from '../auditoria.js';
import { caminhoUpload, emitirTermo, removerArquivo, salvarArquivo } from '../termo.js';
import { criarFiltros, erro, idNumerico, idOpcional, paginacao, termoBusca, termoBuscaImei } from '../util.js';

export const rotasTermos = express.Router();

const TAMANHO_MAXIMO = 10 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: TAMANHO_MAXIMO, files: 1 } });

// Tipo identificado pelo conteúdo do arquivo, nunca pelo nome enviado.
function tipoDoArquivo(buffer) {
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return { ext: 'pdf', mime: 'application/pdf' };
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ext: 'png', mime: 'image/png' };
  }
  return null;
}

const MIME_POR_EXTENSAO = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' };

rotasTermos.get('/', async (req, res) => {
  const { limite, deslocamento } = paginacao(req.query);
  const f = criarFiltros();
  const escopo = filialDoEscopo(req);
  if (escopo !== null) f.add('v.filial_id = ?', escopo);
  const filial = idOpcional(req.query.filial_id, 'filial');
  if (filial) f.add('v.filial_id = ?', filial);
  if (req.query.tipo) {
    if (!['entrega', 'devolucao'].includes(req.query.tipo)) throw erro(400, 'Tipo inválido.');
    f.add('t.tipo = ?', req.query.tipo);
  }
  if (req.query.assinado === 'true') f.fixo('t.arquivo_assinado IS NOT NULL');
  if (req.query.assinado === 'false') f.fixo('t.arquivo_assinado IS NULL');
  const busca = termoBusca(req.query.q);
  if (busca) {
    f.add('(t.numero ILIKE ? OR a.imei LIKE ? OR c.nome ILIKE ? OR c.matricula ILIKE ?)',
      busca, termoBuscaImei(req.query.q), busca, busca);
  }

  const from = `
    FROM termos t
    JOIN vinculos v ON v.id = t.vinculo_id
    JOIN aparelhos a ON a.id = v.aparelho_id
    JOIN colaboradores c ON c.id = v.colaborador_id
    JOIN filiais fi ON fi.id = v.filial_id
    LEFT JOIN usuarios u ON u.id = t.gerado_por
    ${f.where}`;
  const total = await query(`SELECT count(*)::int AS n ${from}`, f.params);
  const { rows } = await query(
    `SELECT t.id, t.numero, t.tipo, t.gerado_em, t.vinculo_id, (t.arquivo_assinado IS NOT NULL) AS assinado,
            t.assinado_enviado_em, a.imei AS aparelho_imei, c.nome AS colaborador_nome,
            c.matricula AS colaborador_matricula, fi.nome AS filial_nome, u.nome AS gerado_por_nome
       ${from}
      ORDER BY t.gerado_em DESC, t.id DESC
      LIMIT ${limite} OFFSET ${deslocamento}`,
    f.params,
  );
  res.json({ total: total.rows[0].n, itens: rows });
});

async function carregarTermo(req, id) {
  const { rows } = await query(
    'SELECT t.*, v.filial_id, v.status AS vinculo_status FROM termos t JOIN vinculos v ON v.id = t.vinculo_id WHERE t.id = $1',
    [id],
  );
  if (!rows[0]) throw erro(404, 'Termo não encontrado.');
  garantirEscopo(req, rows[0].filial_id);
  return rows[0];
}

async function enviarArquivo(res, relativo, nomeDownload, mime) {
  let conteudo;
  try {
    conteudo = await fs.readFile(caminhoUpload(relativo));
  } catch {
    throw erro(404, 'Arquivo não encontrado no servidor.');
  }
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `inline; filename="${nomeDownload}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(conteudo);
}

rotasTermos.get('/:id/pdf', async (req, res) => {
  const termo = await carregarTermo(req, idNumerico(req.params.id));
  await auditar(req, 'baixar', 'termo', termo.id, { numero: termo.numero });
  await enviarArquivo(res, termo.arquivo, `${termo.numero}.pdf`, 'application/pdf');
});

rotasTermos.get('/:id/assinado', async (req, res) => {
  const termo = await carregarTermo(req, idNumerico(req.params.id));
  if (!termo.arquivo_assinado) throw erro(404, 'A cópia assinada ainda não foi enviada.');
  const ext = path.extname(termo.arquivo_assinado).slice(1);
  await auditar(req, 'baixar_assinado', 'termo', termo.id, { numero: termo.numero });
  await enviarArquivo(res, termo.arquivo_assinado, `${termo.numero}-assinado.${ext}`, MIME_POR_EXTENSAO[ext] || 'application/octet-stream');
});

// Envio da cópia assinada (PDF, JPG ou PNG digitalizado), até 10 MB.
rotasTermos.post('/:id/assinado', podeEditar, (req, res, next) => {
  upload.single('arquivo')(req, res, (e) => {
    if (e?.code === 'LIMIT_FILE_SIZE') return next(erro(400, 'Arquivo maior que 10 MB.'));
    if (e) return next(erro(400, 'Não foi possível receber o arquivo.'));
    next();
  });
}, async (req, res) => {
  const termo = await carregarTermo(req, idNumerico(req.params.id));
  if (!req.file?.buffer?.length) throw erro(400, 'Selecione o arquivo do termo assinado.');
  const tipo = tipoDoArquivo(req.file.buffer);
  if (!tipo) throw erro(400, 'Envie um arquivo PDF, JPG ou PNG.');

  const ano = termo.numero.split('-')[1];
  const relativo = path.posix.join('termos-assinados', ano, `${termo.numero}-${Date.now()}.${tipo.ext}`);
  await salvarArquivo(relativo, req.file.buffer);
  try {
    await query(
      `UPDATE termos SET arquivo_assinado = $1, assinado_enviado_por = $2, assinado_enviado_em = now()
        WHERE id = $3`,
      [relativo, req.usuario.id, termo.id],
    );
  } catch (e) {
    await removerArquivo(relativo);
    throw e;
  }
  // A cópia anterior (substituída) é mantida no volume como histórico; só o caminho muda.
  await auditar(req, termo.arquivo_assinado ? 'substituir_assinado' : 'enviar_assinado', 'termo', termo.id, {
    numero: termo.numero, tamanho: req.file.size, tipo: tipo.ext, anterior: termo.arquivo_assinado || undefined,
  });
  res.json({ ok: true });
});

// Gera de novo o PDF (ex.: depois de corrigir o modelo ou um cadastro), mantendo o número.
// Só enquanto a cópia assinada não tiver sido enviada.
rotasTermos.post('/:id/regerar', podeEditar, async (req, res) => {
  const termoAtual = await carregarTermo(req, idNumerico(req.params.id));
  if (termoAtual.arquivo_assinado) throw erro(409, 'O termo já tem cópia assinada e não pode ser gerado de novo.');
  let novo = null;
  let arquivoAnterior = null;
  try {
    await transacao(async (client) => {
      const { rows: [travado] } = await client.query(
        'SELECT arquivo, arquivo_assinado FROM termos WHERE id = $1 FOR UPDATE',
        [termoAtual.id],
      );
      if (travado.arquivo_assinado) throw erro(409, 'O termo já tem cópia assinada e não pode ser gerado de novo.');
      arquivoAnterior = travado.arquivo;
      const r = await emitirTermo(client, {
        vinculoId: termoAtual.vinculo_id, tipo: termoAtual.tipo, usuarioId: req.usuario.id, numeroExistente: termoAtual.numero,
      });
      novo = r.arquivoNovo;
      await auditar(req, 'regerar', 'termo', termoAtual.id, { numero: termoAtual.numero }, client);
    });
  } catch (e) {
    await removerArquivo(novo);
    throw e;
  }
  await removerArquivo(arquivoAnterior);
  res.json({ ok: true });
});
