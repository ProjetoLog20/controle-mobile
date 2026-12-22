import express from 'express';
import { query } from '../db.js';
import { somenteAdmin } from '../auth.js';
import { auditar } from '../auditoria.js';
import { CAMPOS_MODELO, camposDesconhecidos, gerarPdf, montarDados } from '../termo.js';
import { erro, hojeIso, textoObrigatorio, textoOpcional } from '../util.js';

export const rotasModeloTermo = express.Router();

rotasModeloTermo.get('/', async (_req, res) => {
  const { rows } = await query(
    `SELECT m.*, u.nome AS atualizado_por_nome FROM modelo_termo m
       LEFT JOIN usuarios u ON u.id = m.atualizado_por WHERE m.id = 1`,
  );
  res.json({ modelo: rows[0], campos: CAMPOS_MODELO });
});

function lerModelo(b) {
  const m = {
    empresa_nome: textoOpcional(b.empresa_nome, 200) ?? '',
    empresa_cnpj: textoOpcional(b.empresa_cnpj, 30) ?? '',
    empresa_endereco: textoOpcional(b.empresa_endereco, 300) ?? '',
    cidade_assinatura: textoOpcional(b.cidade_assinatura, 100) ?? '',
    titulo_entrega: textoObrigatorio(b.titulo_entrega, 'o título do termo de entrega', 200),
    texto_entrega: textoObrigatorio(b.texto_entrega, 'o texto do termo de entrega', 20000),
    titulo_devolucao: textoObrigatorio(b.titulo_devolucao, 'o título do termo de devolução', 200),
    texto_devolucao: textoObrigatorio(b.texto_devolucao, 'o texto do termo de devolução', 20000),
  };
  const desconhecidos = camposDesconhecidos(`${m.texto_entrega}\n${m.texto_devolucao}`);
  if (desconhecidos.length) {
    throw erro(400, `Campos desconhecidos no texto: ${desconhecidos.map((c) => `{{${c}}}`).join(', ')}.`);
  }
  return m;
}

rotasModeloTermo.put('/', somenteAdmin, async (req, res) => {
  const m = lerModelo(req.body ?? {});
  const { rows } = await query(
    `UPDATE modelo_termo SET empresa_nome = $1, empresa_cnpj = $2, empresa_endereco = $3, cidade_assinatura = $4,
            titulo_entrega = $5, texto_entrega = $6, titulo_devolucao = $7, texto_devolucao = $8,
            atualizado_por = $9, atualizado_em = now()
      WHERE id = 1 RETURNING *, $10::text AS atualizado_por_nome`,
    [m.empresa_nome, m.empresa_cnpj, m.empresa_endereco, m.cidade_assinatura, m.titulo_entrega,
      m.texto_entrega, m.titulo_devolucao, m.texto_devolucao, req.usuario.id, req.usuario.nome],
  );
  await auditar(req, 'alterar', 'modelo_termo', 1);
  res.json(rows[0]);
});

// Pré-visualização com dados fictícios, usando o texto enviado (ainda não salvo).
rotasModeloTermo.post('/previa', somenteAdmin, async (req, res) => {
  const modelo = lerModelo(req.body ?? {});
  const tipo = req.body?.tipo === 'devolucao' ? 'devolucao' : 'entrega';
  const hoje = hojeIso();
  const vinculo = {
    colaborador_nome: 'NOME DO COLABORADOR (EXEMPLO)',
    colaborador_cpf: '00000000000',
    colaborador_matricula: '000000',
    colaborador_funcao: 'Motorista',
    filial_codigo: 'FIL',
    filial_nome: 'Filial de exemplo',
    aparelho_imei: '000000000000000',
    aparelho_serial: 'XXXX0000000',
    aparelho_modelo: 'Modelo de exemplo',
    // Exemplo de desconto, para a pré-visualização mostrar o quadro do termo de devolução.
    desconto_valor: tipo === 'devolucao' ? '350.00' : null,
    desconto_motivo: tipo === 'devolucao' ? 'dano' : null,
    desconto_descricao: tipo === 'devolucao' ? 'Exemplo: tela trincada' : null,
    data_entrega: hoje,
    data_devolucao: tipo === 'devolucao' ? hoje : null,
    estado_entrega: null,
    acessorios: 'Carregador e cabo USB',
    observacao_entrega: null,
    estado_devolucao: null,
    observacao_devolucao: null,
  };
  const numero = tipo === 'devolucao' ? 'TD-0000-00000' : 'TE-0000-00000';
  const dados = montarDados({ modelo, vinculo, numero, tipo, numeroEntrega: 'TE-0000-00000' });
  const pdf = await gerarPdf({ modelo, dados, tipo });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="previa-termo.pdf"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
});
