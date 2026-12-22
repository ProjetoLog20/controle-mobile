import express from 'express';
import { query, transacao } from '../db.js';
import { podeEditar, somenteAdmin, filialDoEscopo, garantirEscopo } from '../auth.js';
import { auditar } from '../auditoria.js';
import { emitirTermo, removerArquivo } from '../termo.js';
import { lerDesconto } from '../descontos.js';
import {
  criarFiltros, dataValida, erro, formatarData, hojeIso, idNumerico, idOpcional, mascararCpf, paginacao, termoBusca,
  termoBuscaImei, textoOpcional,
} from '../util.js';

export const rotasVinculos = express.Router();

const SELECT_LISTA = `
  SELECT v.id, v.status, v.data_entrega, v.data_devolucao, v.filial_id, v.justificativa_excecao,
         a.id AS aparelho_id, a.imei AS aparelho_imei,
         c.id AS colaborador_id, c.nome AS colaborador_nome, c.matricula AS colaborador_matricula,
         c.funcao AS colaborador_funcao,
         f.codigo AS filial_codigo, f.nome AS filial_nome,
         te.id AS termo_entrega_id, te.numero AS termo_entrega_numero,
         (te.arquivo_assinado IS NOT NULL) AS termo_entrega_assinado,
         td.id AS termo_devolucao_id, td.numero AS termo_devolucao_numero,
         (td.arquivo_assinado IS NOT NULL) AS termo_devolucao_assinado`;

const FROM_LISTA = `
  FROM vinculos v
  JOIN aparelhos a ON a.id = v.aparelho_id
  JOIN colaboradores c ON c.id = v.colaborador_id
  JOIN filiais f ON f.id = v.filial_id
  LEFT JOIN termos te ON te.vinculo_id = v.id AND te.tipo = 'entrega'
  LEFT JOIN termos td ON td.vinculo_id = v.id AND td.tipo = 'devolucao'`;

rotasVinculos.get('/', async (req, res) => {
  const { limite, deslocamento } = paginacao(req.query);
  const f = criarFiltros();
  const escopo = filialDoEscopo(req);
  if (escopo !== null) f.add('v.filial_id = ?', escopo);
  const filial = idOpcional(req.query.filial_id, 'filial');
  if (filial) f.add('v.filial_id = ?', filial);
  if (req.query.status) {
    if (!['ativo', 'encerrado'].includes(req.query.status)) throw erro(400, 'Status inválido.');
    f.add('v.status = ?', req.query.status);
  }
  const busca = termoBusca(req.query.q);
  if (busca) f.add('(a.imei LIKE ? OR c.nome ILIKE ? OR c.matricula ILIKE ?)', termoBuscaImei(req.query.q), busca, busca);

  const total = await query(`SELECT count(*)::int AS n ${FROM_LISTA} ${f.where}`, f.params);
  const { rows } = await query(
    `${SELECT_LISTA} ${FROM_LISTA} ${f.where}
      ORDER BY v.status, coalesce(v.data_devolucao, v.data_entrega) DESC, v.id DESC
      LIMIT ${limite} OFFSET ${deslocamento}`,
    f.params,
  );
  res.json({ total: total.rows[0].n, itens: rows });
});

rotasVinculos.get('/:id', async (req, res) => {
  const id = idNumerico(req.params.id);
  const { rows } = await query(
    `SELECT v.*, a.imei AS aparelho_imei, c.nome AS colaborador_nome, c.matricula AS colaborador_matricula,
            c.cpf AS colaborador_cpf, c.funcao AS colaborador_funcao,
            f.codigo AS filial_codigo, f.nome AS filial_nome,
            uc.nome AS criado_por_nome, ue.nome AS encerrado_por_nome, ud.nome AS desconto_corrigido_por_nome
       FROM vinculos v
       JOIN aparelhos a ON a.id = v.aparelho_id
       JOIN colaboradores c ON c.id = v.colaborador_id
       JOIN filiais f ON f.id = v.filial_id
       LEFT JOIN usuarios uc ON uc.id = v.criado_por
       LEFT JOIN usuarios ue ON ue.id = v.encerrado_por
       LEFT JOIN usuarios ud ON ud.id = v.desconto_corrigido_por
      WHERE v.id = $1`,
    [id],
  );
  if (!rows[0]) throw erro(404, 'Vínculo não encontrado.');
  garantirEscopo(req, rows[0].filial_id);
  const { colaborador_cpf: cpf, ...vinculo } = rows[0];
  const termos = await query(
    `SELECT id, numero, tipo, gerado_em, (arquivo_assinado IS NOT NULL) AS assinado, assinado_enviado_em
       FROM termos WHERE vinculo_id = $1 ORDER BY tipo DESC`,
    [id],
  );
  res.json({ ...vinculo, colaborador_cpf_mascarado: mascararCpf(cpf), termos: termos.rows });
});

// Executa a transação que grava o PDF; se algo falhar, apaga o arquivo já gravado.
async function comArquivo(fn) {
  const gravados = [];
  try {
    return await transacao((client) => fn(client, (arquivo) => gravados.push(arquivo)));
  } catch (e) {
    await Promise.all(gravados.map(removerArquivo));
    if (e.code === '23505') throw erro(409, 'O aparelho já está vinculado a outro colaborador.');
    throw e;
  }
}

// Entrega: cria o vínculo, marca o aparelho "em uso" e gera o termo de responsabilidade.
rotasVinculos.post('/', podeEditar, async (req, res) => {
  const b = req.body ?? {};
  const aparelhoId = idNumerico(b.aparelho_id, 'aparelho');
  const colaboradorId = idNumerico(b.colaborador_id, 'colaborador');
  const dataEntrega = dataValida(b.data_entrega, 'Data de entrega');
  if (dataEntrega > hojeIso()) throw erro(400, 'A data de entrega não pode ser futura.');
  const estadoEntrega = textoOpcional(b.estado_entrega, 500);
  const acessorios = textoOpcional(b.acessorios, 300);
  const observacao = textoOpcional(b.observacao_entrega, 1000);
  const justificativa = textoOpcional(b.justificativa_excecao, 500);

  const resultado = await comArquivo(async (client, registrarArquivo) => {
    const { rows: [aparelho] } = await client.query('SELECT * FROM aparelhos WHERE id = $1 FOR UPDATE', [aparelhoId]);
    if (!aparelho) throw erro(404, 'Aparelho não encontrado.');
    garantirEscopo(req, aparelho.filial_id);
    if (aparelho.situacao !== 'disponivel') {
      throw erro(409, `O aparelho não está disponível (situação atual: ${aparelho.situacao.replace('_', ' ')}).`);
    }
    const { rows: [ultima] } = await client.query(
      "SELECT max(data_devolucao) AS data FROM vinculos WHERE aparelho_id = $1 AND status = 'encerrado'",
      [aparelhoId],
    );
    if (ultima.data && dataEntrega < ultima.data) {
      throw erro(400, `A entrega não pode ser anterior à última devolução do aparelho (${formatarData(ultima.data)}).`);
    }
    // Bloqueia o colaborador para que dois vínculos simultâneos não passem pela regra de um aparelho.
    const { rows: [colaborador] } = await client.query(
      `SELECT c.*, f.ativa AS filial_ativa FROM colaboradores c JOIN filiais f ON f.id = c.filial_id
        WHERE c.id = $1 FOR UPDATE OF c FOR SHARE OF f`,
      [colaboradorId],
    );
    if (!colaborador) throw erro(404, 'Colaborador não encontrado.');
    if (!colaborador.ativo) throw erro(409, 'O colaborador está desativado.');
    if (!colaborador.filial_ativa) throw erro(409, 'A filial está desativada.');
    if (colaborador.filial_id !== aparelho.filial_id) {
      throw erro(409, 'Aparelho e colaborador precisam ser da mesma filial.');
    }
    // Regra: normalmente um aparelho por colaborador; um segundo exige justificativa.
    const { rows: atuais } = await client.query(
      `SELECT a.imei FROM vinculos v JOIN aparelhos a ON a.id = v.aparelho_id
        WHERE v.colaborador_id = $1 AND v.status = 'ativo'`,
      [colaboradorId],
    );
    if (atuais.length && !justificativa) {
      throw erro(409, `O colaborador já possui aparelho vinculado (IMEI ${atuais.map((r) => r.imei).join(', ')}). `
        + 'Para entregar outro, informe a justificativa.', { codigo: 'COLABORADOR_COM_APARELHO', imeis: atuais.map((r) => r.imei) });
    }

    const { rows: [vinculo] } = await client.query(
      `INSERT INTO vinculos (aparelho_id, colaborador_id, filial_id, data_entrega, estado_entrega, acessorios,
                             observacao_entrega, justificativa_excecao, criado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [aparelhoId, colaboradorId, aparelho.filial_id, dataEntrega, estadoEntrega, acessorios, observacao,
        atuais.length ? justificativa : null, req.usuario.id],
    );
    await client.query("UPDATE aparelhos SET situacao = 'em_uso', atualizado_em = now() WHERE id = $1", [aparelhoId]);
    const { termo, arquivoNovo } = await emitirTermo(client, { vinculoId: vinculo.id, tipo: 'entrega', usuarioId: req.usuario.id });
    registrarArquivo(arquivoNovo);
    await auditar(req, 'entregar', 'vinculo', vinculo.id, {
      imei: aparelho.imei, colaborador_id: colaboradorId, termo: termo.numero,
      ...(atuais.length ? { excecao: justificativa } : {}),
    }, client);
    return { vinculo, termo: { id: termo.id, numero: termo.numero } };
  });
  res.status(201).json(resultado);
});

// Devolução: encerra o vínculo, define a nova situação do aparelho e gera o termo de devolução.
rotasVinculos.post('/:id/devolucao', podeEditar, async (req, res) => {
  const id = idNumerico(req.params.id);
  const b = req.body ?? {};
  const dataDevolucao = dataValida(b.data_devolucao, 'Data de devolução');
  if (dataDevolucao > hojeIso()) throw erro(400, 'A data de devolução não pode ser futura.');
  const estado = textoOpcional(b.estado_devolucao, 500);
  const observacao = textoOpcional(b.observacao_devolucao, 1000);
  const situacaoApos = b.situacao_apos_devolucao || 'disponivel';
  if (!['disponivel', 'manutencao', 'baixado'].includes(situacaoApos)) {
    throw erro(400, 'Situação do aparelho após a devolução inválida.');
  }
  const desconto = lerDesconto(b);

  const resultado = await comArquivo(async (client, registrarArquivo) => {
    const { rows: [vinculo] } = await client.query('SELECT * FROM vinculos WHERE id = $1 FOR UPDATE', [id]);
    if (!vinculo) throw erro(404, 'Vínculo não encontrado.');
    garantirEscopo(req, vinculo.filial_id);
    if (vinculo.status !== 'ativo') throw erro(409, 'Este vínculo já foi encerrado.');
    if (dataDevolucao < vinculo.data_entrega) throw erro(400, 'A devolução não pode ser anterior à entrega.');

    await client.query(
      `UPDATE vinculos SET status = 'encerrado', data_devolucao = $1, estado_devolucao = $2,
              observacao_devolucao = $3, situacao_apos_devolucao = $4, encerrado_por = $5, encerrado_em = now(),
              desconto_valor = $7, desconto_motivo = $8, desconto_descricao = $9
        WHERE id = $6`,
      [dataDevolucao, estado, observacao, situacaoApos, req.usuario.id, id,
        desconto?.valor ?? null, desconto?.motivo ?? null, desconto?.descricao ?? null],
    );
    await client.query('UPDATE aparelhos SET situacao = $1, atualizado_em = now() WHERE id = $2', [situacaoApos, vinculo.aparelho_id]);
    const { termo, arquivoNovo } = await emitirTermo(client, { vinculoId: id, tipo: 'devolucao', usuarioId: req.usuario.id });
    registrarArquivo(arquivoNovo);
    await auditar(req, 'devolver', 'vinculo', id, {
      situacao_apos: situacaoApos, termo: termo.numero,
      ...(desconto ? { desconto_valor: desconto.valor, desconto_motivo: desconto.motivo } : {}),
    }, client);
    return { termo: { id: termo.id, numero: termo.numero } };
  });
  res.json(resultado);
});

// Correção do desconto depois da devolução: só o administrador, com justificativa. Pode incluir, alterar ou retirar.
// O termo de devolução ainda sem cópia assinada é gerado de novo (mesmo número); o assinado não muda.
rotasVinculos.post('/:id/desconto', somenteAdmin, async (req, res) => {
  const id = idNumerico(req.params.id);
  const b = req.body ?? {};
  const desconto = lerDesconto(b);
  const justificativa = textoOpcional(b.justificativa, 500);
  if (!justificativa || justificativa.length < 5) throw erro(400, 'Informe a justificativa da correção.');

  let arquivoAnterior = null;
  const resultado = await comArquivo(async (client, registrarArquivo) => {
    const { rows: [v] } = await client.query('SELECT * FROM vinculos WHERE id = $1 FOR UPDATE', [id]);
    if (!v) throw erro(404, 'Vínculo não encontrado.');
    if (v.status !== 'encerrado') throw erro(409, 'O desconto é registrado na devolução: este vínculo ainda está ativo.');
    const antes = { valor: v.desconto_valor, motivo: v.desconto_motivo, descricao: v.desconto_descricao };
    const depois = { valor: desconto?.valor ?? null, motivo: desconto?.motivo ?? null, descricao: desconto?.descricao ?? null };
    if (JSON.stringify(antes) === JSON.stringify(depois)) throw erro(400, 'Nada mudou no desconto.');

    await client.query(
      `UPDATE vinculos SET desconto_valor = $1, desconto_motivo = $2, desconto_descricao = $3,
              desconto_corrigido_em = now(), desconto_corrigido_por = $4, desconto_correcao = $5
        WHERE id = $6`,
      [depois.valor, depois.motivo, depois.descricao, req.usuario.id, justificativa, id],
    );
    const { rows: [termo] } = await client.query(
      "SELECT id, numero, arquivo, arquivo_assinado FROM termos WHERE vinculo_id = $1 AND tipo = 'devolucao' FOR UPDATE", [id]);
    let termoRegerado = false;
    if (termo && !termo.arquivo_assinado) {
      const r = await emitirTermo(client, { vinculoId: id, tipo: 'devolucao', usuarioId: req.usuario.id, numeroExistente: termo.numero });
      registrarArquivo(r.arquivoNovo);
      arquivoAnterior = termo.arquivo;
      termoRegerado = true;
    }
    await auditar(req, 'corrigir_desconto', 'vinculo', id, {
      antes, depois, justificativa, termo: termo?.numero, termo_regerado: termoRegerado,
    }, client);
    return {
      ok: true,
      termo_regerado: termoRegerado,
      termo_assinado_desatualizado: Boolean(termo?.arquivo_assinado),
    };
  });
  await removerArquivo(arquivoAnterior);
  res.json(resultado);
});
