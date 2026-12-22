// Leitura de planilhas .xlsx no navegador, sem biblioteca externa: o .xlsx é um ZIP com XML dentro.
// Roda também no Node 22 (mesmas APIs: DecompressionStream, TextDecoder), o que permite testar.
// A planilha inteira fica no computador de quem importa; só as colunas necessárias vão para o servidor (LGPD).

const LIMITE_ARQUIVO = 50 * 1024 * 1024; // tamanho máximo de cada XML descompactado
const LIMITE_LINHAS = 20000;

export class ErroPlanilha extends Error {}

// ---------------------------------------------------------------- ZIP

function lerZip(buffer) {
  const dados = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  // Fim do diretório central: assinatura 0x06054b50 nos últimos 22 + 65535 bytes.
  let fim = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (dados.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  }
  if (fim < 0) throw new ErroPlanilha('O arquivo não é uma planilha .xlsx válida.');
  const total = dados.getUint16(fim + 10, true);
  let pos = dados.getUint32(fim + 16, true);
  if (pos === 0xffffffff) throw new ErroPlanilha('Planilha grande demais (formato ZIP64 não suportado).');
  const entradas = new Map();
  const nomeTexto = new TextDecoder();
  for (let n = 0; n < total; n++) {
    if (pos + 46 > bytes.length || dados.getUint32(pos, true) !== 0x02014b50) {
      throw new ErroPlanilha('O arquivo .xlsx está corrompido.');
    }
    const metodo = dados.getUint16(pos + 10, true);
    const compactado = dados.getUint32(pos + 20, true);
    const tamanho = dados.getUint32(pos + 24, true);
    const tamNome = dados.getUint16(pos + 28, true);
    const tamExtra = dados.getUint16(pos + 30, true);
    const tamComentario = dados.getUint16(pos + 32, true);
    const local = dados.getUint32(pos + 42, true);
    const nome = nomeTexto.decode(bytes.subarray(pos + 46, pos + 46 + tamNome));
    entradas.set(nome, { metodo, compactado, tamanho, local });
    pos += 46 + tamNome + tamExtra + tamComentario;
  }
  return { bytes, dados, entradas };
}

async function extrair(zip, nome) {
  const e = zip.entradas.get(nome);
  if (!e) return null;
  if (e.tamanho > LIMITE_ARQUIVO) throw new ErroPlanilha('Planilha grande demais para importar.');
  const { dados, bytes } = zip;
  if (dados.getUint32(e.local, true) !== 0x04034b50) throw new ErroPlanilha('O arquivo .xlsx está corrompido.');
  const inicio = e.local + 30 + dados.getUint16(e.local + 26, true) + dados.getUint16(e.local + 28, true);
  const bruto = bytes.subarray(inicio, inicio + e.compactado);
  if (e.metodo === 0) return new TextDecoder().decode(bruto);
  if (e.metodo !== 8) throw new ErroPlanilha('Compactação da planilha não suportada. Salve de novo como .xlsx.');
  // Descompacta em partes, parando se passar do limite (o tamanho declarado no ZIP pode mentir).
  const leitor = new Blob([bruto]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const partes = [];
  let soma = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    soma += value.length;
    if (soma > LIMITE_ARQUIVO) {
      await leitor.cancel();
      throw new ErroPlanilha('Planilha grande demais para importar.');
    }
    partes.push(value);
  }
  const junto = new Uint8Array(soma);
  let p = 0;
  for (const parte of partes) { junto.set(parte, p); p += parte.length; }
  return new TextDecoder().decode(junto);
}

// ---------------------------------------------------------------- XML (SpreadsheetML)

const ENTIDADES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
function texto(xml) {
  return xml
    .replace(/&(lt|gt|amp|quot|apos);|&#(\d+);|&#x([0-9a-fA-F]+);/g, (_, nome, dec, hex) => (
      nome ? ENTIDADES[nome] : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))))
    // Caracteres escapados pelo próprio Excel, ex.: _x000D_ (quebra de linha).
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function atributos(tag) {
  const attrs = {};
  for (const m of tag.matchAll(/([\w:]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    const valor = texto(m[3] ?? m[4]);
    attrs[m[1]] = valor; // nome completo (ex.: r:id)
    const local = m[1].replace(/^\w+:/, '');
    if (!(local in attrs)) attrs[local] = valor; // e sem prefixo (ex.: x:r -> r)
  }
  return attrs;
}

// Texto de um <si> ou <is>: junta os <t>, sem as anotações fonéticas (<rPh>).
function textoRico(xml) {
  const limpo = xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
  let s = '';
  for (const m of limpo.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)) s += texto(m[1]);
  return s;
}

function indiceColuna(ref) {
  const letras = /^[A-Z]+/.exec(ref || '')?.[0];
  if (!letras) return -1;
  let n = 0;
  for (const c of letras) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function caminhoAba(workbook, rels) {
  const primeira = /<(?:\w+:)?sheet\b[^>]*>/.exec(workbook);
  if (!primeira) throw new ErroPlanilha('A planilha não tem abas.');
  const attrsAba = atributos(primeira[0]);
  const name = attrsAba.name;
  const id = attrsAba['r:id'] ?? Object.entries(attrsAba).find(([k]) => /:id$/.test(k))?.[1];
  let alvo = null;
  for (const m of rels.matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)) {
    const a = atributos(m[0]);
    if (a.Id === id) alvo = a.Target;
  }
  if (!alvo) throw new ErroPlanilha('Não foi possível achar a primeira aba da planilha.');
  alvo = alvo.startsWith('/') ? alvo.slice(1) : `xl/${alvo.replace(/^\.\//, '')}`;
  return { nome: name || 'Planilha', caminho: alvo };
}

/**
 * Lê a primeira aba de um .xlsx.
 * Devolve { aba, linhas: [{ numero, celulas: [texto | número | booleano | null] }] }, com o número da linha do Excel.
 */
export async function lerPlanilha(buffer) {
  if (typeof DecompressionStream === 'undefined') {
    throw new ErroPlanilha('Este navegador não consegue ler planilhas. Use o Edge ou o Chrome atualizados.');
  }
  const zip = lerZip(buffer);
  const workbook = await extrair(zip, 'xl/workbook.xml');
  const rels = await extrair(zip, 'xl/_rels/workbook.xml.rels');
  if (!workbook || !rels) throw new ErroPlanilha('O arquivo não é uma planilha .xlsx (o formato .xls antigo não é aceito).');
  const aba = caminhoAba(workbook, rels);
  const xml = await extrair(zip, aba.caminho);
  if (!xml) throw new ErroPlanilha('Não foi possível ler a primeira aba da planilha.');
  const compartilhadas = [];
  const sst = await extrair(zip, 'xl/sharedStrings.xml');
  // <si/> (texto vazio) também conta: pular um deslocaria todos os textos seguintes.
  if (sst) for (const m of sst.matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)) compartilhadas.push(textoRico(m[1] || ''));

  const linhas = [];
  let numeroAnterior = 0;
  for (const m of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const numero = Number(atributos(m[1]).r) || numeroAnterior + 1;
    numeroAnterior = numero;
    if (linhas.length >= LIMITE_LINHAS) throw new ErroPlanilha(`A planilha passa de ${LIMITE_LINHAS} linhas.`);
    const celulas = [];
    let proxima = 0;
    for (const c of (m[2] || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const a = atributos(c[1]);
      const col = a.r ? indiceColuna(a.r) : proxima;
      proxima = col + 1;
      const corpo = c[2] || '';
      const v = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(corpo)?.[1];
      let valor = null;
      if (a.t === 's') valor = v === undefined ? null : (compartilhadas[Number(v)] ?? null);
      else if (a.t === 'inlineStr') valor = textoRico(/<(?:\w+:)?is\b[^>]*>([\s\S]*?)<\/(?:\w+:)?is>/.exec(corpo)?.[1] || '');
      else if (a.t === 'str') valor = v === undefined ? null : texto(v);
      else if (a.t === 'b') valor = v === '1';
      else if (a.t === 'e') valor = null;
      else if (v !== undefined && v !== '') valor = Number(v);
      if (col >= 0 && col < 1000) celulas[col] = valor;
    }
    linhas.push({ numero, celulas: Array.from(celulas, (x) => (x === undefined ? null : x)) });
  }
  return { aba: aba.nome, linhas };
}

// ---------------------------------------------------------------- colaboradores

// Cabeçalho sem acento, maiúsculo e só com letras e números: "Função" -> "FUNCAO".
export const chaveTexto = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/[^A-Z0-9]/g, '');

// Nomes aceitos para cada coluna, em ordem de preferência.
export const COLUNAS_COLABORADORES = {
  matricula: ['MATR', 'MATRICULA', 'MAT'],
  nome: ['COLABORADOR', 'NOME', 'NOMEDOCOLABORADOR', 'NOMECOLABORADOR', 'FUNCIONARIO'],
  cpf: ['CPF'],
  funcao: ['FUNCAO', 'CARGO'],
  filial: ['FILIAL', 'UNIDADE'],
  demissao: ['DEMISSAO', 'DATADEDEMISSAO', 'DATADEMISSAO'],
};
const OBRIGATORIAS = ['matricula', 'nome', 'filial'];

// Data de demissão de verdade: número de data do Excel (a partir de 1960) ou texto dd/mm/aaaa ou aaaa-mm-dd.
// Traço, zero ou "N/A" na coluna não desligam ninguém.
export function pareceData(v) {
  if (typeof v === 'number') return v >= 21916 && v < 2958466;
  const s = String(v ?? '').trim();
  return /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(s) || /^\d{4}-\d{2}-\d{2}/.test(s);
}

// Célula como texto: número inteiro sem ".0" (o Excel guarda matrícula e CPF como número).
export function textoCelula(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? BigInt(v).toString() : String(v);
  return String(v).replace(/\s+/g, ' ').trim().replace(/^(\d+)\.0+$/, '$1');
}

/**
 * Separa da planilha só as colunas usadas: matrícula, colaborador, CPF, função, filial e demissão.
 * Devolve { linhas: [{ linha, matricula, nome, cpf, funcao, filial, demitido }], colunas, ignoradas }.
 */
export function extrairColaboradores(linhas) {
  let cab = null;
  for (const l of linhas.slice(0, 30)) {
    const chaves = l.celulas.map(chaveTexto);
    const colunas = {};
    for (const [campo, nomes] of Object.entries(COLUNAS_COLABORADORES)) {
      for (const nome of nomes) {
        const i = chaves.indexOf(nome);
        if (i >= 0) { colunas[campo] = i; break; }
      }
    }
    if (OBRIGATORIAS.every((c) => colunas[c] !== undefined)) { cab = { linha: l, colunas }; break; }
  }
  if (!cab) {
    throw new ErroPlanilha('Não encontrei o cabeçalho com as colunas MATR (matrícula), COLABORADOR e FILIAL nas primeiras linhas da planilha.');
  }
  const { colunas } = cab;
  const pegar = (l, campo) => (colunas[campo] === undefined ? '' : textoCelula(l.celulas[colunas[campo]]));
  const saida = [];
  for (const l of linhas) {
    if (l.numero <= cab.linha.numero) continue;
    const item = {
      linha: l.numero,
      matricula: pegar(l, 'matricula'),
      nome: pegar(l, 'nome'),
      cpf: pegar(l, 'cpf'),
      funcao: pegar(l, 'funcao'),
      filial: pegar(l, 'filial'),
      demitido: colunas.demissao !== undefined && pareceData(l.celulas[colunas.demissao]),
    };
    if (!item.matricula && !item.nome && !item.cpf && !item.filial) continue; // linha vazia
    saida.push(item);
  }
  const usadas = Object.fromEntries(Object.entries(colunas).map(([campo, i]) => [campo, textoCelula(cab.linha.celulas[i])]));
  const ignoradas = cab.linha.celulas.filter((c, i) => textoCelula(c) && !Object.values(colunas).includes(i)).length;
  return { linhas: saida, colunas: usadas, ignoradas };
}

// ---------------------------------------------------------------- aparelhos

export const COLUNAS_APARELHOS = {
  imei: ['IMEI', 'IMEI1', 'NUMEROIMEI', 'NUMERODOIMEI'],
  serial: ['SERIAL', 'NUMERODESERIE', 'NUMEROSERIE', 'NS', 'SN', 'SERIE'],
  // Coluna do fornecedor com os dois juntos: "NS: RXGL709G6YP  IMEI: 357884919055208".
  combinado: ['NUMEROSERIEFABRICANTE', 'NUMERODESERIEFABRICANTE', 'SERIEFABRICANTE', 'NSIMEI', 'SERIALIMEI'],
  filial: ['NOMEFANTASIADOCLIENTE', 'NOMEFANTASIACLIENTE', 'NOMEFANTASIA', 'FILIAL', 'UNIDADE', 'CLIENTE', 'CDD'],
  modelo: ['PRODUTO', 'MODELO', 'APARELHO', 'DESCRICAODOPRODUTO', 'DESCRICAOPRODUTO'],
};

// Espaços invisíveis que o sistema do fornecedor deixa no texto (o U+200C vem no começo de toda célula).
const INVISIVEIS = /[\u00a0\u200b-\u200f\u2060\ufeff]/g;

/** Separa NS e IMEI de um texto como "NS: RXGL709G6YP  IMEI: 357884919055208" (aceita "NS :X", "SN", "S/N"). */
export function separarSerialImei(texto) {
  const s = String(texto ?? '').replace(INVISIVEIS, ' ');
  const imei = /IMEI\s*[:.\-]?\s*(\d+)/i.exec(s)?.[1]
    // Sem o rótulo, o IMEI é a sequência longa de dígitos do texto.
    ?? (/(?:^|\D)(\d{14,17})(?!\d)/.exec(s)?.[1] || '');
  const serial = /(?:^|[^A-Z0-9])(?:NS|SN|S\/N|SERIAL)\s*[:.\-]?\s*([A-Z0-9][A-Z0-9./-]*)/i.exec(s)?.[1] || '';
  return { imei, serial };
}

/**
 * Lê da planilha de aparelhos só o IMEI, o número de série, o modelo e a filial.
 * Devolve { linhas: [{ linha, imei, serial, modelo, filial }], colunas, ignoradas, sem_filial }.
 */
export function extrairAparelhos(linhas) {
  let cab = null;
  for (const l of linhas.slice(0, 30)) {
    const chaves = l.celulas.map((c) => chaveTexto(String(c ?? '').replace(INVISIVEIS, '')));
    const colunas = {};
    for (const [campo, nomes] of Object.entries(COLUNAS_APARELHOS)) {
      for (const nome of nomes) {
        const i = chaves.indexOf(nome);
        if (i >= 0 && !Object.values(colunas).includes(i)) { colunas[campo] = i; break; }
      }
    }
    if (colunas.imei !== undefined || colunas.combinado !== undefined) { cab = { linha: l, colunas }; break; }
  }
  if (!cab) {
    throw new ErroPlanilha('Não encontrei o cabeçalho com a coluna IMEI (ou "Número Série Fabricante", com NS e IMEI juntos) nas primeiras linhas da planilha.');
  }
  const { colunas } = cab;
  const pegar = (l, campo) => (colunas[campo] === undefined ? '' : textoCelula(l.celulas[colunas[campo]]).replace(INVISIVEIS, ' ').trim());
  const saida = [];
  for (const l of linhas) {
    if (l.numero <= cab.linha.numero) continue;
    const junto = colunas.combinado !== undefined ? separarSerialImei(pegar(l, 'combinado')) : { imei: '', serial: '' };
    const item = {
      linha: l.numero,
      imei: (pegar(l, 'imei') || junto.imei).replace(/[\s.-]/g, ''),
      serial: pegar(l, 'serial') || junto.serial,
      modelo: pegar(l, 'modelo'),
      filial: pegar(l, 'filial'),
    };
    if (!item.imei && !item.serial && !(colunas.combinado !== undefined && pegar(l, 'combinado'))) continue; // linha vazia
    saida.push(item);
  }
  const usadas = Object.fromEntries(Object.entries(colunas).map(([campo, i]) => [campo, textoCelula(cab.linha.celulas[i]).replace(INVISIVEIS, '')]));
  const ignoradas = cab.linha.celulas.filter((c, i) => textoCelula(c) && !Object.values(colunas).includes(i)).length;
  return { linhas: saida, colunas: usadas, ignoradas, sem_filial: colunas.filial === undefined };
}
