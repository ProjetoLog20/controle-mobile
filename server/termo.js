// Geração dos termos de entrega e devolução em PDF, a partir do modelo editável.
// Arquivos gravados só em UPLOADS_DIR (R10); o banco guarda caminho e hash.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import { config } from './config.js';
import { formatarCpf, formatarData, dataPorExtenso, hojeIso } from './util.js';
import { MOTIVOS_DESCONTO, formatarReais } from './descontos.js';

// Campos que podem ser usados no texto do modelo, com a descrição exibida na tela de edição.
const NAO_INFORMADO = 'não informado';

export const CAMPOS_MODELO = {
  'empresa.nome': 'Razão social da empresa',
  'empresa.cnpj': 'CNPJ da empresa',
  'empresa.endereco': 'Endereço da empresa',
  'colaborador.nome': 'Nome do colaborador',
  'colaborador.cpf': 'CPF completo do colaborador',
  'colaborador.matricula': 'Matrícula',
  'colaborador.funcao': 'Função',
  'filial.codigo': 'Código da filial',
  'filial.nome': 'Nome da filial',
  'aparelho.imei': 'IMEI do aparelho',
  'aparelho.serial': 'Número de série do aparelho',
  'aparelho.modelo': 'Modelo do aparelho',
  'vinculo.data_entrega': 'Data de entrega (dd/mm/aaaa)',
  'vinculo.estado_entrega': 'Estado do aparelho na entrega',
  'vinculo.acessorios': 'Acessórios entregues',
  'vinculo.observacao_entrega': 'Observação da entrega',
  'vinculo.data_devolucao': 'Data de devolução (dd/mm/aaaa)',
  'vinculo.estado_devolucao': 'Estado do aparelho na devolução',
  'vinculo.observacao_devolucao': 'Observação da devolução',
  'vinculo.desconto_valor': 'Valor do desconto na devolução (R$)',
  'vinculo.desconto_motivo': 'Motivo do desconto',
  'vinculo.desconto_descricao': 'Descrição do desconto',
  'termo.numero': 'Número deste termo',
  'termo.numero_entrega': 'Número do termo de entrega (no termo de devolução)',
  cidade: 'Cidade da assinatura',
  data_extenso: 'Data do termo por extenso',
};

// Monta os valores dos campos a partir do vínculo (com colaborador, filial e aparelho).
export function montarDados({ modelo, vinculo, numero, tipo, numeroEntrega }) {
  const dataTermo = tipo === 'devolucao' ? vinculo.data_devolucao : vinculo.data_entrega;
  return {
    'empresa.nome': modelo.empresa_nome,
    'empresa.cnpj': modelo.empresa_cnpj,
    'empresa.endereco': modelo.empresa_endereco,
    'colaborador.nome': vinculo.colaborador_nome,
    'colaborador.cpf': vinculo.colaborador_cpf ? formatarCpf(vinculo.colaborador_cpf) : 'não informado',
    'colaborador.matricula': vinculo.colaborador_matricula,
    'colaborador.funcao': vinculo.colaborador_funcao || 'não informada',
    'filial.codigo': vinculo.filial_codigo,
    'filial.nome': vinculo.filial_nome,
    'aparelho.imei': vinculo.aparelho_imei,
    'aparelho.serial': vinculo.aparelho_serial || NAO_INFORMADO,
    'aparelho.modelo': vinculo.aparelho_modelo || NAO_INFORMADO,
    'vinculo.data_entrega': formatarData(vinculo.data_entrega),
    'vinculo.estado_entrega': vinculo.estado_entrega || 'sem ressalvas',
    'vinculo.acessorios': vinculo.acessorios || 'nenhum',
    'vinculo.observacao_entrega': vinculo.observacao_entrega || 'nenhuma',
    'vinculo.data_devolucao': formatarData(vinculo.data_devolucao),
    'vinculo.estado_devolucao': vinculo.estado_devolucao || 'sem ressalvas',
    'vinculo.observacao_devolucao': vinculo.observacao_devolucao || 'nenhuma',
    'vinculo.desconto_valor': vinculo.desconto_valor ? formatarReais(vinculo.desconto_valor) : 'sem desconto',
    'vinculo.desconto_motivo': vinculo.desconto_motivo ? MOTIVOS_DESCONTO[vinculo.desconto_motivo] : 'sem desconto',
    'vinculo.desconto_descricao': vinculo.desconto_descricao || '',
    // Não é campo do modelo: o quadro do desconto, impresso no termo de devolução.
    _desconto: tipo === 'devolucao' && vinculo.desconto_valor ? {
      valor: formatarReais(vinculo.desconto_valor),
      motivo: MOTIVOS_DESCONTO[vinculo.desconto_motivo] || vinculo.desconto_motivo,
      descricao: vinculo.desconto_descricao,
    } : null,
    'termo.numero': numero,
    'termo.numero_entrega': numeroEntrega || '',
    cidade: modelo.cidade_assinatura,
    data_extenso: dataPorExtenso(dataTermo || hojeIso()),
  };
}

export function preencher(texto, dados) {
  return String(texto).replace(/\{\{\s*([a-z_.]+)\s*\}\}/gi, (original, chave) => {
    const valor = dados[chave];
    return valor === undefined || valor === null || valor === '' ? (chave in dados ? '—' : original) : String(valor);
  });
}

// Campos {{...}} do texto que não existem: avisados na tela antes de salvar o modelo.
export function camposDesconhecidos(texto) {
  const achados = new Set();
  for (const [, chave] of String(texto).matchAll(/\{\{\s*([a-z_.]+)\s*\}\}/gi)) {
    if (!(chave in CAMPOS_MODELO)) achados.add(chave);
  }
  return [...achados];
}

const MARGEM = 50;

export function gerarPdf({ modelo, dados, tipo }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 40, bottom: MARGEM, left: MARGEM, right: MARGEM },
      bufferPages: true,
      info: { Title: `${tipo === 'devolucao' ? 'Termo de devolução' : 'Termo de responsabilidade'} ${dados['termo.numero']}` },
    });
    const partes = [];
    doc.on('data', (p) => partes.push(p));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    const largura = doc.page.width - MARGEM * 2;

    // Cabeçalho: empresa à esquerda, número do termo à direita.
    const topo = doc.y;
    doc.font('Helvetica-Bold').fontSize(11).text(modelo.empresa_nome || ' ', MARGEM, topo, { width: largura * 0.68 });
    doc.font('Helvetica').fontSize(8.5).fillColor('#444');
    if (modelo.empresa_cnpj) doc.text(`CNPJ ${modelo.empresa_cnpj}`, { width: largura * 0.68 });
    if (modelo.empresa_endereco) doc.text(modelo.empresa_endereco, { width: largura * 0.68 });
    const fimEmpresa = doc.y;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000')
      .text(`Nº ${dados['termo.numero']}`, MARGEM, topo, { width: largura, align: 'right' });
    doc.y = Math.max(fimEmpresa, doc.y) + 8;
    doc.moveTo(MARGEM, doc.y).lineTo(MARGEM + largura, doc.y).lineWidth(0.7).strokeColor('#999').stroke();
    doc.moveDown(0.9);

    // Título.
    const titulo = tipo === 'devolucao' ? modelo.titulo_devolucao : modelo.titulo_entrega;
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#000').text(titulo, MARGEM, doc.y, { width: largura, align: 'center' });
    doc.moveDown(0.9);

    // Quadro de identificação.
    const linhas = [
      ['Colaborador(a)', dados['colaborador.nome']],
      ['CPF', dados['colaborador.cpf']],
      ['Matrícula', dados['colaborador.matricula']],
      ['Função', dados['colaborador.funcao']],
      ['Filial', `${dados['filial.codigo']} – ${dados['filial.nome']}`],
      ['IMEI do aparelho', dados['aparelho.imei']],
      ...(dados['aparelho.modelo'] && dados['aparelho.modelo'] !== NAO_INFORMADO ? [['Modelo', dados['aparelho.modelo']]] : []),
      ...(dados['aparelho.serial'] && dados['aparelho.serial'] !== NAO_INFORMADO ? [['Número de série', dados['aparelho.serial']]] : []),
      tipo === 'devolucao'
        ? ['Data da devolução', dados['vinculo.data_devolucao']]
        : ['Data da entrega', dados['vinculo.data_entrega']],
    ];
    // Cada linha do quadro tem a altura do seu texto: valores longos quebram linha sem sobrepor a seguinte.
    const rotuloL = 120;
    const larguraValor = largura - rotuloL - 20;
    const alturaMinima = 15;
    doc.font('Helvetica').fontSize(9.5);
    const alturas = linhas.map(([, valor]) => Math.max(alturaMinima,
      doc.heightOfString(String(valor ?? ''), { width: larguraValor }) + 4));
    const alturaQuadro = alturas.reduce((t, a) => t + a, 0) + 8;
    const yQuadro = doc.y;
    doc.rect(MARGEM, yQuadro, largura, alturaQuadro).lineWidth(0.6).strokeColor('#bbb').stroke();
    let yLinha = yQuadro + 6;
    linhas.forEach(([rotulo, valor], i) => {
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#333').text(rotulo, MARGEM + 10, yLinha, { width: rotuloL });
      doc.font('Helvetica').fontSize(9.5).fillColor('#000')
        .text(String(valor ?? ''), MARGEM + 10 + rotuloL, yLinha, { width: larguraValor });
      yLinha += alturas[i];
    });
    doc.y = yQuadro + alturaQuadro + 14;
    doc.x = MARGEM;

    // Corpo: parágrafos separados por linha em branco.
    const texto = preencher(tipo === 'devolucao' ? modelo.texto_devolucao : modelo.texto_entrega, dados);
    doc.font('Helvetica').fontSize(10).fillColor('#000');
    for (const paragrafo of texto.split(/\r?\n\s*\r?\n/)) {
      const p = paragrafo.replace(/\s*\r?\n\s*/g, ' ').trim();
      if (!p) continue;
      doc.text(p, MARGEM, doc.y, { width: largura, align: 'justify', lineGap: 1.8 });
      doc.moveDown(0.55);
    }

    // Desconto registrado na devolução: quadro próprio, para o colaborador assinar ciente.
    if (dados._desconto) {
      const d = dados._desconto;
      const linhasDesconto = [['Valor', d.valor], ['Motivo', d.motivo], ...(d.descricao ? [['Descrição', d.descricao]] : [])];
      doc.font('Helvetica').fontSize(9.5);
      const alturasD = linhasDesconto.map(([, v]) => Math.max(15, doc.heightOfString(String(v), { width: larguraValor }) + 4));
      const ciente = 'O(A) colaborador(a) declara estar ciente do desconto acima.';
      const alturaCiente = doc.heightOfString(ciente, { width: largura - 20 }) + 6;
      const alturaD = 22 + alturasD.reduce((t, a) => t + a, 0) + alturaCiente + 6;
      if (doc.y + alturaD > doc.page.height - doc.page.margins.bottom) doc.addPage();
      const yD = doc.y + 4;
      doc.rect(MARGEM, yD, largura, alturaD).lineWidth(0.8).strokeColor('#999').stroke();
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text('Desconto', MARGEM + 10, yD + 6, { width: largura - 20 });
      let yl = yD + 22;
      linhasDesconto.forEach(([rotulo, valor], i) => {
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#333').text(rotulo, MARGEM + 10, yl, { width: rotuloL });
        doc.font('Helvetica').fontSize(9.5).fillColor('#000').text(String(valor), MARGEM + 10 + rotuloL, yl, { width: larguraValor });
        yl += alturasD[i];
      });
      doc.font('Helvetica').fontSize(9.5).fillColor('#000').text(ciente, MARGEM + 10, yl + 2, { width: largura - 20 });
      doc.y = yD + alturaD + 10;
      doc.x = MARGEM;
      doc.font('Helvetica').fontSize(10).fillColor('#000');
    }

    // Local e data.
    doc.moveDown(0.3);
    const local = [dados.cidade, dados.data_extenso].filter(Boolean).join(', ');
    doc.text(`${local}.`, MARGEM, doc.y, { width: largura, align: 'right' });

    // Assinaturas (nova página se não couberem).
    // Espaço das assinaturas medido pelo nome mais longo (pode quebrar em várias linhas).
    const col = (largura - 40) / 2;
    doc.font('Helvetica').fontSize(9);
    const alturaNome = doc.heightOfString(String(dados['colaborador.nome'] ?? ''), { width: col });
    const alturaAssinaturas = 36 + 5 + alturaNome + 14;
    if (doc.y + alturaAssinaturas > doc.page.height - doc.page.margins.bottom) doc.addPage();
    doc.y += 36;
    const yAss = doc.y;
    const assinaturas = tipo === 'devolucao'
      ? [[dados['colaborador.nome'], 'Colaborador(a)'], ['Nome:', 'Responsável pelo recebimento']]
      : [[dados['colaborador.nome'], 'Colaborador(a)'], ['Nome:', 'Responsável pela entrega']];
    assinaturas.forEach(([nome, papel], i) => {
      const x = MARGEM + i * (col + 40);
      doc.moveTo(x, yAss).lineTo(x + col, yAss).lineWidth(0.7).strokeColor('#000').stroke();
      doc.font('Helvetica').fontSize(9).fillColor('#000').text(nome, x, yAss + 5, { width: col, align: 'center' });
      doc.font('Helvetica').fontSize(8).fillColor('#555').text(papel, x, doc.y + 1, { width: col, align: 'center' });
    });

    // Rodapé em todas as páginas.
    const intervalo = doc.bufferedPageRange();
    for (let i = intervalo.start; i < intervalo.start + intervalo.count; i++) {
      doc.switchToPage(i);
      const margemInferior = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(7.5).fillColor('#777').text(
        `Termo nº ${dados['termo.numero']} · gerado pelo Controle de Celulares · página ${i + 1} de ${intervalo.count}`,
        MARGEM, doc.page.height - MARGEM + 22, { width: largura, align: 'center', lineBreak: false },
      );
      doc.page.margins.bottom = margemInferior;
    }
    doc.end();
  });
}

// Caminho absoluto dentro de UPLOADS_DIR; recusa qualquer caminho que saia da pasta.
export function caminhoUpload(relativo) {
  const absoluto = path.resolve(config.uploadsDir, relativo);
  if (absoluto !== config.uploadsDir && !absoluto.startsWith(config.uploadsDir + path.sep)) {
    throw new Error('Caminho fora da pasta de arquivos.');
  }
  return absoluto;
}

// Grava de forma atômica (arquivo temporário + rename) e devolve o hash SHA-256.
export async function salvarArquivo(relativo, buffer) {
  const destino = caminhoUpload(relativo);
  await fs.mkdir(path.dirname(destino), { recursive: true });
  const temporario = `${destino}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(temporario, buffer);
  await fs.rename(temporario, destino);
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export async function removerArquivo(relativo) {
  if (!relativo) return;
  await fs.rm(caminhoUpload(relativo), { force: true }).catch(() => {});
}

// Número sequencial: TE-2026-00001 (entrega) e TD-2026-00002 (devolução).
export async function proximoNumero(client, tipo) {
  const { rows } = await client.query("SELECT nextval('termos_numero_seq') AS n");
  const ano = new Date().getFullYear();
  return `${tipo === 'devolucao' ? 'TD' : 'TE'}-${ano}-${String(rows[0].n).padStart(5, '0')}`;
}

// Consulta do vínculo com todos os dados que o termo usa.
export const SQL_VINCULO_COMPLETO = `
  SELECT v.*, a.imei AS aparelho_imei, a.serial AS aparelho_serial, a.modelo AS aparelho_modelo,
         c.nome AS colaborador_nome, c.cpf AS colaborador_cpf, c.matricula AS colaborador_matricula,
         c.funcao AS colaborador_funcao, f.codigo AS filial_codigo, f.nome AS filial_nome
    FROM vinculos v
    JOIN aparelhos a ON a.id = v.aparelho_id
    JOIN colaboradores c ON c.id = v.colaborador_id
    JOIN filiais f ON f.id = v.filial_id
   WHERE v.id = $1`;

// Gera o PDF de um termo do vínculo, grava o arquivo e registra (ou atualiza) a linha em termos.
// Deve ser chamada dentro de uma transação; devolve { termo, arquivoNovo } para limpeza em caso de erro.
export async function emitirTermo(client, { vinculoId, tipo, usuarioId, numeroExistente = null }) {
  const { rows: [modelo] } = await client.query('SELECT * FROM modelo_termo WHERE id = 1');
  const { rows: [vinculo] } = await client.query(SQL_VINCULO_COMPLETO, [vinculoId]);
  let numeroEntrega = null;
  if (tipo === 'devolucao') {
    const { rows } = await client.query("SELECT numero FROM termos WHERE vinculo_id = $1 AND tipo = 'entrega'", [vinculoId]);
    numeroEntrega = rows[0]?.numero ?? null;
  }
  const numero = numeroExistente ?? (await proximoNumero(client, tipo));
  const dados = montarDados({ modelo, vinculo, numero, tipo, numeroEntrega });
  const pdf = await gerarPdf({ modelo, dados, tipo });
  const ano = numero.split('-')[1];
  // Nome com sufixo aleatório: uma nova emissão nunca sobrescreve o arquivo anterior antes do COMMIT.
  const relativo = path.posix.join('termos', ano, `${numero}-${crypto.randomBytes(4).toString('hex')}.pdf`);
  const hash = await salvarArquivo(relativo, pdf);
  let termo;
  try {
    ({ rows: [termo] } = await client.query(
    `INSERT INTO termos (numero, vinculo_id, tipo, arquivo, hash_sha256, gerado_por)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (vinculo_id, tipo) DO UPDATE
       SET arquivo = EXCLUDED.arquivo, hash_sha256 = EXCLUDED.hash_sha256,
           gerado_por = EXCLUDED.gerado_por, gerado_em = now()
     RETURNING *`,
      [numero, vinculoId, tipo, relativo, hash, usuarioId],
    ));
  } catch (e) {
    await removerArquivo(relativo);
    throw e;
  }
  return { termo, arquivoNovo: relativo };
}
