// Importação da planilha de colaboradores do RH: sincronização por matrícula, sempre com prévia.
// A planilha é lida no navegador; aqui chegam só matrícula, nome, CPF, função, filial e se consta demissão.
// Nunca apaga: quem some da planilha da filial é desligado (ativo = false), com histórico e termos preservados.
import crypto from 'node:crypto';
import express from 'express';
import { query, transacao } from '../db.js';
import { filialDoEscopo, somenteAdmin } from '../auth.js';
import { auditar } from '../auditoria.js';
import {
  TRAVA_CADASTRO, cpfValido, erro, idNumerico, imeiValido, normalizarSerial, paginacao, somenteDigitos, textoOpcional,
} from '../util.js';
import { gravarTransferencia } from './transferencias.js';

export const rotasImportacoes = express.Router();

const MAX_LINHAS = 5000;
// Desligar mais que isso da filial numa importação exige confirmação explícita (planilha errada ou incompleta).
const DESLIGAMENTO_MINIMO_ALERTA = 5;
const DESLIGAMENTO_PROPORCAO_ALERTA = 0.2;

// "CDL Camaçari - Internalização" e "CDL CAMACARI-INTERNALIZACAO" viram a mesma chave.
export const chaveTexto = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/[^A-Z0-9]/g, '');

// Matrícula numérica sem zeros à esquerda (o Excel os remove de células numéricas): "01234" e "1234" são a mesma.
export function chaveMatricula(m) {
  const s = String(m).trim().toUpperCase();
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
}
const SQL_CHAVE_MATRICULA = "CASE WHEN c.matricula ~ '^[0-9]+$' THEN regexp_replace(c.matricula, '^0+([0-9])', '\\1') ELSE upper(c.matricula) END";

// Resumo do que a confirmação vai gravar. A confirmação só grava se for igual ao da prévia que a pessoa viu.
function assinaturaDoPlano(p) {
  const ids = (lista) => lista.map((i) => [i.colaborador_id ?? i.matricula, i.novo ?? i.filial_id ?? null]);
  const conteudo = JSON.stringify([
    p.filiais.map((f) => [f.chave, f.situacao, f.filial_id]), ids(p.novos.map((n) => ({ matricula: n.matricula, filial_id: n.filial_id, novo: [n.nome, n.cpf, n.funcao] }))),
    ids(p.alterados), ids(p.transferidos), ids(p.reativados), p.desligados.map((d) => d.colaborador_id),
  ]);
  return crypto.createHash('sha256').update(conteudo).digest('hex').slice(0, 32);
}

// Valor de célula como texto; null quando a coluna não veio na planilha.
function celula(v, max) {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).replace(/\s+/g, ' ').trim().replace(/^(\d+)\.0+$/, '$1');
  return s.slice(0, max);
}

// CPF da planilha: tira pontos e traços; com 9 ou 10 dígitos, o Excel comeu os zeros à esquerda.
export function cpfDaPlanilha(v) {
  const bruto = celula(v, 40);
  const digitos = somenteDigitos(bruto);
  if (!digitos) return { cpf: null };
  if (digitos.length > 11 || digitos.length < 9) return { erro: `CPF com ${digitos.length} dígitos` };
  const cpf = digitos.padStart(11, '0');
  if (!cpfValido(cpf)) return { erro: 'CPF inválido (dígitos verificadores não conferem)' };
  return { cpf };
}

function lerEntrada(body) {
  const b = body ?? {};
  if (!Array.isArray(b.linhas) || !b.linhas.length) throw erro(400, 'A planilha não tem linhas de colaboradores.');
  if (b.linhas.length > MAX_LINHAS) throw erro(400, `A planilha passa de ${MAX_LINHAS} linhas.`);
  const linhas = b.linhas.map((l, i) => {
    const x = l && typeof l === 'object' ? l : {};
    const n = Number(x.linha);
    return {
      linha: Number.isInteger(n) && n > 0 && n < 1e7 ? n : i + 2,
      matricula: celula(x.matricula, 60),
      nome: celula(x.nome, 300),
      cpf: x.cpf,
      funcao: celula(x.funcao, 200),
      filial: celula(x.filial, 200),
      demitido: x.demitido === true,
    };
  });
  const filiais = {};
  if (b.filiais && typeof b.filiais === 'object') {
    for (const [chave, valor] of Object.entries(b.filiais).slice(0, 100)) {
      if (valor === 'nova') filiais[chaveTexto(chave)] = 'nova';
      else if (valor !== null && valor !== '' && valor !== undefined) filiais[chaveTexto(chave)] = idNumerico(valor, 'filial');
    }
  }
  return {
    nome_arquivo: textoOpcional(b.nome_arquivo, 200) || 'planilha.xlsx',
    linhas,
    filiais,
    confirmar_desligamentos: b.confirmar_desligamentos === true,
    assinatura: typeof b.assinatura === 'string' ? b.assinatura.slice(0, 64) : null,
  };
}

// Código curto e único para filial criada pela importação (limite de 20 do cadastro).
function codigoNovo(nome, existentes) {
  const base = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  let codigo = base.slice(0, 20).trim();
  for (let i = 2; existentes.has(codigo); i++) codigo = `${base.slice(0, 20 - String(i).length - 1).trim()}-${i}`;
  existentes.add(codigo);
  return codigo;
}

/**
 * Filiais da planilha: pelo nome ou código cadastrado, sem diferenciar maiúsculas, acentos, espaços e hífens,
 * ou pela escolha do administrador na tela (id de filial ou 'nova'). Linhas sem filial (chave vazia) só valem
 * com escolha. Devolve o mapa chave -> { chave, texto, linhas, situacao, filial_id, filial_nome, nova, problema }.
 */
async function resolverFiliais(ex, linhas, escolhas, { ehAdmin, foraDoEscopo }) {
  const { rows: todasFiliais } = await ex.query('SELECT id, codigo, nome, ativa FROM filiais ORDER BY id');
  const porChave = new Map();
  for (const f of todasFiliais) if (!porChave.has(chaveTexto(f.nome))) porChave.set(chaveTexto(f.nome), f);
  for (const f of todasFiliais) if (!porChave.has(chaveTexto(f.codigo))) porChave.set(chaveTexto(f.codigo), f);
  const filiaisPlanilha = new Map();
  for (const v of linhas) {
    const chave = chaveTexto(v.filialTexto);
    if (!filiaisPlanilha.has(chave)) {
      filiaisPlanilha.set(chave, { chave, texto: v.filialTexto || 'Sem filial na planilha', linhas: 0, trabalhando: 0, semNome: !chave });
    }
    filiaisPlanilha.get(chave).linhas++;
  }
  for (const f of filiaisPlanilha.values()) {
    const escolha = escolhas[f.chave];
    let alvo = null;
    if (escolha === 'nova') {
      if (!ehAdmin) f.problema = 'Só o administrador cadastra filiais.';
      else if (f.semNome) f.problema = 'Escolha a filial destas linhas.';
      else f.nova = true;
    } else if (escolha) {
      alvo = todasFiliais.find((x) => x.id === escolha);
      if (!alvo) f.problema = 'A filial escolhida não existe mais.';
    } else if (f.semNome) {
      f.problema = 'A planilha não informa a filial destas linhas: escolha a filial.';
    } else {
      alvo = porChave.get(f.chave) || null;
      if (!alvo) f.problema = ehAdmin ? 'Filial não cadastrada: escolha uma filial ou cadastre esta.' : 'Filial não cadastrada no sistema. Fale com o administrador.';
    }
    if (alvo) {
      f.filial_id = alvo.id;
      f.filial_nome = alvo.nome;
      if (!alvo.ativa) f.problema = `A filial ${alvo.nome} está desativada.`;
      else if (foraDoEscopo(alvo.id)) f.problema = `A planilha é da filial ${alvo.nome}, fora do seu acesso.`;
    }
    f.situacao = f.problema ? 'pendente' : f.nova ? 'nova' : escolha ? 'escolhida' : 'encontrada';
  }
  return { todasFiliais, filiaisPlanilha };
}

const resumoFiliais = (filiaisPlanilha) => [...filiaisPlanilha.values()].map(({ chave, texto, linhas: n, filial_id, filial_nome, situacao, problema, semNome }) => (
  { chave, texto, linhas: n, filial_id: filial_id ?? null, filial_nome: filial_nome ?? null, situacao, problema: problema ?? null, sem_nome: Boolean(semNome) }));

// Cria as filiais marcadas como 'nova' na prévia (só o administrador chega aqui com elas).
async function criarFiliaisNovas(client, req, filiais) {
  const idsNovas = new Map();
  const novas = filiais.filter((f) => f.situacao === 'nova');
  if (!novas.length) return idsNovas;
  const { rows } = await client.query('SELECT upper(codigo) AS codigo FROM filiais');
  const codigos = new Set(rows.map((r) => r.codigo));
  for (const f of novas) {
    const nome = f.texto.slice(0, 120);
    const { rows: [criada] } = await client.query(
      'INSERT INTO filiais (codigo, nome) VALUES ($1, $2) RETURNING id, codigo', [codigoNovo(nome, codigos), nome]);
    idsNovas.set(`nova:${f.chave}`, criada.id);
    f.filial_id = criada.id;
    f.filial_nome = nome;
    await auditar(req, 'criar', 'filial', criada.id, { codigo: criada.codigo, nome, origem: 'importação' }, client);
  }
  return idsNovas;
}

/**
 * Monta o plano da importação sem gravar nada. Com bloquear = true (dentro da transação da confirmação),
 * trava os colaboradores envolvidos: uma entrega simultânea espera a importação terminar.
 */
async function planejar(ex, req, entrada, { bloquear = false } = {}) {
  const escopo = filialDoEscopo(req);
  const ehAdmin = req.usuario.perfil === 'admin';
  const erros = [];
  const avisos = [];
  const foraDoEscopo = (filialId) => escopo !== null && filialId !== escopo;

  // 1. Linhas. Quem está na planilha não é desligado, mesmo com erro na linha: a matrícula e o CPF válido
  //    de toda linha protegem o cadastro correspondente.
  const linhas = entrada.linhas.map((l) => ({ ...l, chave: l.matricula ? chaveMatricula(l.matricula) : null, doc: cpfDaPlanilha(l.cpf) }));
  const matriculasNaPlanilha = new Set();
  const cpfsNaPlanilha = new Set();
  const linhasPorMatricula = new Map();
  const linhasPorCpf = new Map();
  for (const l of linhas) {
    if (l.chave) {
      matriculasNaPlanilha.add(l.chave);
      linhasPorMatricula.set(l.chave, [...(linhasPorMatricula.get(l.chave) || []), l.linha]);
    }
    if (l.doc.cpf) {
      cpfsNaPlanilha.add(l.doc.cpf);
      linhasPorCpf.set(l.doc.cpf, [...(linhasPorCpf.get(l.doc.cpf) || []), l.linha]);
    }
  }
  const validas = [];
  let semCpf = 0;
  for (const l of linhas) {
    const falha = (motivo) => erros.push({ linha: l.linha, matricula: l.matricula || null, nome: l.nome || null, motivo });
    if (!l.matricula) { falha('Sem matrícula'); continue; }
    if (l.matricula.length > 30) { falha('Matrícula com mais de 30 caracteres'); continue; }
    // Repetida: nenhuma das linhas vale (não dá para saber qual está certa).
    const repetidas = linhasPorMatricula.get(l.chave);
    if (repetidas.length > 1) { falha(`Matrícula repetida na planilha (linhas ${repetidas.join(', ')})`); continue; }
    if (!l.nome) { falha('Sem nome do colaborador'); continue; }
    if (!l.filial) { falha('Sem filial'); continue; }
    if (l.doc.erro) { falha(l.doc.erro); continue; }
    if (l.doc.cpf && linhasPorCpf.get(l.doc.cpf).length > 1) {
      falha(`CPF repetido na planilha (linhas ${linhasPorCpf.get(l.doc.cpf).join(', ')})`);
      continue;
    }
    if (!l.doc.cpf && !l.demitido) semCpf++;
    validas.push({
      linha: l.linha,
      matricula: l.matricula,
      chave: l.chave,
      nome: l.nome.slice(0, 150),
      cpf: l.doc.cpf,
      funcao: l.funcao ? l.funcao.slice(0, 80) : null,
      filialTexto: l.filial,
      demitido: l.demitido,
    });
  }
  if (semCpf) avisos.push(`${semCpf} colaborador(es) sem CPF na planilha: o CPF cadastrado (se houver) é mantido.`);

  // 2. Filiais.
  const { todasFiliais, filiaisPlanilha } = await resolverFiliais(ex, validas, entrada.filiais, { ehAdmin, foraDoEscopo });
  for (const v of validas) if (!v.demitido) filiaisPlanilha.get(chaveTexto(v.filialTexto)).trabalhando++;
  const destino = (v) => {
    const f = filiaisPlanilha.get(chaveTexto(v.filialTexto));
    if (f.problema) return null;
    return f.nova ? { id: `nova:${f.chave}`, nome: f.texto } : { id: f.filial_id, nome: f.filial_nome };
  };
  // Filiais sincronizadas (quem não está na planilha é desligado): as já cadastradas com ao menos um colaborador
  // trabalhando na planilha. Linha de demitido não torna a planilha "a lista completa" daquela filial.
  const filiaisAlvo = [...filiaisPlanilha.values()].filter((f) => !f.problema && !f.nova && f.trabalhando > 0).map((f) => f.filial_id);

  // 3. Colaboradores já cadastrados que a planilha alcança.
  const filtro = `${SQL_CHAVE_MATRICULA} = ANY($1::text[]) OR c.cpf = ANY($2::text[]) OR (c.filial_id = ANY($3::int[]) AND c.ativo)`;
  const params = [[...matriculasNaPlanilha], [...cpfsNaPlanilha], filiaisAlvo];
  if (bloquear) await ex.query(`SELECT c.id FROM colaboradores c WHERE ${filtro} ORDER BY c.id FOR UPDATE`, params);
  const { rows: existentes } = await ex.query(
    `SELECT c.id, c.matricula, c.nome, c.cpf, c.funcao, c.filial_id, c.ativo, f.nome AS filial_nome,
            va.imeis
       FROM colaboradores c
       JOIN filiais f ON f.id = c.filial_id
       LEFT JOIN LATERAL (
         SELECT array_agg(a.imei ORDER BY a.imei) AS imeis
           FROM vinculos vi JOIN aparelhos a ON a.id = vi.aparelho_id
          WHERE vi.colaborador_id = c.id AND vi.status = 'ativo'
       ) va ON true
      WHERE ${filtro}
      ORDER BY c.id`,
    params,
  );
  const porMatricula = new Map(existentes.map((c) => [chaveMatricula(c.matricula), c]));
  const porCpf = new Map(existentes.filter((c) => c.cpf).map((c) => [c.cpf, c]));

  // 4. Cada linha: novo, alterado, transferido, reativado, sem alteração ou demitido.
  const novos = [];
  const alterados = [];
  const transferidos = [];
  const reativados = [];
  const desligados = [];
  const pendencias = [];
  let semAlteracao = 0;
  let aguardandoFilial = 0;
  const desligar = (c, motivo) => {
    desligados.push({ colaborador_id: c.id, matricula: c.matricula, nome: c.nome, funcao: c.funcao,
      filial_id: c.filial_id, filial_nome: c.filial_nome, motivo, imeis: c.imeis || [] });
    if (c.imeis?.length) {
      pendencias.push({ tipo: 'desligado_com_aparelho', colaborador_id: c.id, matricula: c.matricula, nome: c.nome,
        filial_nome: c.filial_nome, imeis: c.imeis });
    }
  };
  const jaDesligados = new Set();
  for (const v of validas) {
    const erroLinha = (motivo) => erros.push({ linha: v.linha, matricula: v.matricula, nome: v.nome, motivo });
    const d = destino(v);
    if (!d) { aguardandoFilial++; continue; }
    const atual = porMatricula.get(v.chave);
    if (v.demitido) {
      if (!atual || !atual.ativo) continue; // já desligado ou nunca cadastrado: nada a fazer
      if (foraDoEscopo(atual.filial_id)) { erroLinha('Consta como demitido, mas está cadastrado em outra filial (fora do seu acesso)'); continue; }
      desligar(atual, 'Consta com data de demissão na planilha');
      jaDesligados.add(atual.id);
      continue;
    }
    if (v.cpf) {
      const dono = porCpf.get(v.cpf);
      if (dono && dono.id !== atual?.id) {
        erroLinha(foraDoEscopo(dono.filial_id) ? 'CPF já cadastrado em colaborador de outra filial' : `CPF já cadastrado para a matrícula ${dono.matricula}`);
        continue;
      }
    }
    // O gestor não tira ninguém de outra filial: só traz quem já foi desligado lá e não está com aparelho.
    if (atual && foraDoEscopo(atual.filial_id) && (atual.ativo || atual.imeis?.length)) {
      erroLinha(atual.ativo
        ? `Cadastrado e ativo em outra filial (${atual.filial_nome}): a transferência é feita pela importação daquela filial ou pelo administrador`
        : `Cadastrado em outra filial (${atual.filial_nome}) com aparelho em uso: fale com o administrador`);
      continue;
    }
    const base = { linha: v.linha, matricula: v.matricula, nome: v.nome, funcao: v.funcao, filial_nome: d.nome };
    if (!atual) {
      novos.push({ ...base, cpf: v.cpf, filial_id: d.id });
      continue;
    }
    const mudancas = {};
    if (v.nome !== atual.nome) mudancas.nome = { de: atual.nome, para: v.nome };
    if (v.funcao && v.funcao !== atual.funcao) mudancas.funcao = { de: atual.funcao, para: v.funcao };
    if (v.cpf && v.cpf !== atual.cpf) mudancas.cpf = atual.cpf ? 'alterado' : 'incluído';
    const transferido = d.id !== atual.filial_id;
    if (transferido) mudancas.filial = { de: atual.filial_nome, para: d.nome };
    if (!atual.ativo) mudancas.ativo = { de: false, para: true };
    const item = {
      ...base, colaborador_id: atual.id, mudancas,
      novo: { nome: v.nome, cpf: v.cpf || atual.cpf, funcao: v.funcao || atual.funcao, filial_id: d.id },
    };
    if (!atual.ativo) reativados.push(item);
    else if (transferido) transferidos.push(item);
    else if (Object.keys(mudancas).length) alterados.push(item);
    else semAlteracao++;
    if (transferido && atual.imeis?.length) {
      pendencias.push({ tipo: 'transferido_com_aparelho', colaborador_id: atual.id, matricula: atual.matricula, nome: v.nome,
        filial_nome: atual.filial_nome, para: d.nome, imeis: atual.imeis });
    }
  }

  // 5. Desligamentos: ativos das filiais sincronizadas cuja matrícula e CPF não aparecem em nenhuma linha.
  for (const c of existentes) {
    if (c.ativo && !jaDesligados.has(c.id) && filiaisAlvo.includes(c.filial_id)
        && !matriculasNaPlanilha.has(chaveMatricula(c.matricula)) && !(c.cpf && cpfsNaPlanilha.has(c.cpf))) {
      desligar(c, 'Não consta na planilha da filial');
    }
  }

  // 6. Proteção contra planilha errada ou incompleta: desligamento em massa precisa de confirmação.
  const alertas = [];
  const filiaisComDesligados = [...new Set(desligados.map((d) => d.filial_id))];
  for (const id of filiaisComDesligados) {
    const ativosAntes = existentes.filter((c) => c.ativo && c.filial_id === id).length;
    const n = desligados.filter((d) => d.filial_id === id).length;
    if ((n >= DESLIGAMENTO_MINIMO_ALERTA && n > ativosAntes * DESLIGAMENTO_PROPORCAO_ALERTA) || (n > 1 && n === ativosAntes)) {
      const nome = todasFiliais.find((f) => f.id === id).nome;
      alertas.push(`${n} de ${ativosAntes} colaboradores ativos de ${nome} serão desligados.`);
    }
  }

  const filiais = resumoFiliais(filiaisPlanilha);
  const plano = {
    nome_arquivo: entrada.nome_arquivo,
    linhas_total: entrada.linhas.length,
    filiais,
    novos, alterados, transferidos, reativados, desligados, pendencias, erros, avisos,
    sem_alteracao: semAlteracao,
    aguardando_filial: aguardandoFilial,
    alertas_desligamento: alertas,
    exige_confirmacao_desligamentos: alertas.length > 0,
  };
  plano.assinatura = assinaturaDoPlano(plano);
  return plano;
}

// O que a tela recebe na prévia e no resultado: nunca o CPF (LGPD).
function paraTela(plano) {
  const semCpf = ({ cpf, novo, ...resto }) => resto;
  return {
    ...plano,
    novos: plano.novos.map(semCpf),
    alterados: plano.alterados.map(semCpf),
    transferidos: plano.transferidos.map(semCpf),
    reativados: plano.reativados.map(semCpf),
  };
}

function resumoGravado(plano) {
  const enxuto = (i) => ({ matricula: i.matricula, nome: i.nome, filial: i.filial_nome, ...(i.mudancas ? { mudancas: i.mudancas } : {}) });
  return {
    filiais: plano.filiais.map(({ texto, filial_nome, situacao }) => ({ texto, filial: filial_nome, situacao })),
    novos: plano.novos.map(enxuto),
    alterados: plano.alterados.map(enxuto),
    transferidos: plano.transferidos.map(enxuto),
    reativados: plano.reativados.map(enxuto),
    desligados: plano.desligados.map((d) => ({ matricula: d.matricula, nome: d.nome, filial: d.filial_nome, motivo: d.motivo, imeis: d.imeis })),
    pendencias: plano.pendencias.map(({ colaborador_id, ...p }) => p),
    avisos: plano.avisos,
  };
}

rotasImportacoes.post('/colaboradores/previa', async (req, res) => {
  const entrada = lerEntrada(req.body);
  res.json(paraTela(await planejar({ query }, req, entrada)));
});

rotasImportacoes.post('/colaboradores', async (req, res) => {
  const entrada = lerEntrada(req.body);
  const resultado = await transacao(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [TRAVA_CADASTRO]);
    const plano = await planejar(client, req, entrada, { bloquear: true });
    if (entrada.assinatura !== plano.assinatura) {
      throw erro(409, 'O cadastro mudou desde a prévia (outra importação ou edição). Confira a nova prévia antes de confirmar.', { codigo: 'PREVIA_DESATUALIZADA' });
    }
    if (!plano.filiais.some((f) => f.situacao !== 'pendente')) {
      throw erro(400, 'Nenhuma linha da planilha pode ser importada: confira as filiais pendentes.');
    }
    if (plano.exige_confirmacao_desligamentos && !entrada.confirmar_desligamentos) {
      throw erro(409, `Confira os desligamentos antes de importar: ${plano.alertas_desligamento.join(' ')}`, { codigo: 'CONFIRMAR_DESLIGAMENTOS' });
    }

    const idsNovas = await criarFiliaisNovas(client, req, plano.filiais);
    const filialReal = (id) => (typeof id === 'string' ? idsNovas.get(id) : id);

    for (const n of plano.novos) {
      await client.query(
        'INSERT INTO colaboradores (matricula, nome, cpf, funcao, filial_id, ativo) VALUES ($1, $2, $3, $4, $5, true)',
        [n.matricula, n.nome, n.cpf, n.funcao, filialReal(n.filial_id)],
      );
    }
    for (const a of [...plano.alterados, ...plano.transferidos, ...plano.reativados]) {
      await client.query(
        `UPDATE colaboradores SET nome = $1, cpf = $2, funcao = $3, filial_id = $4, ativo = true, desligado_em = NULL,
                atualizado_em = now()
          WHERE id = $5`,
        [a.novo.nome, a.novo.cpf, a.novo.funcao, filialReal(a.novo.filial_id), a.colaborador_id],
      );
    }
    for (const d of plano.desligados) {
      await client.query(
        'UPDATE colaboradores SET ativo = false, desligado_em = now(), atualizado_em = now() WHERE id = $1',
        [d.colaborador_id],
      );
    }

    const filialIds = [...new Set(plano.filiais.filter((f) => f.filial_id && f.situacao !== 'pendente').map((f) => f.filial_id))];
    const atualizadas = plano.alterados.length + plano.transferidos.length + plano.reativados.length;
    const { rows: [imp] } = await client.query(
      `INSERT INTO importacoes (tipo, nome_arquivo, linhas_total, inseridas, atualizadas, com_erro, erros, usuario_id,
                                filial_ids, desligados, reativados, transferidos, sem_alteracao, detalhes)
       VALUES ('colaboradores', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id, criado_em`,
      [plano.nome_arquivo, plano.linhas_total, plano.novos.length, atualizadas, plano.erros.length,
        JSON.stringify(plano.erros), req.usuario.id, filialIds, plano.desligados.length, plano.reativados.length,
        plano.transferidos.length, plano.sem_alteracao, JSON.stringify(resumoGravado(plano))],
    );
    await auditar(req, 'importar', 'importacao', imp.id, {
      arquivo: plano.nome_arquivo, filiais: plano.filiais.map((f) => f.filial_nome || f.texto),
      novos: plano.novos.length, atualizados: atualizadas, desligados: plano.desligados.length, erros: plano.erros.length,
    }, client);
    return { id: imp.id, criado_em: imp.criado_em, ...paraTela(plano) };
  });
  res.status(201).json(resultado);
});

// ---------------------------------------------------------------- aparelhos
// Planilha de aparelhos do fornecedor, só pelo administrador. Sincroniza pelo IMEI: aparelho novo entra como
// disponível; o que já existe recebe o número de série e o modelo, e muda de filial se não estiver em uso. Nada é baixado nem
// apagado: os aparelhos da filial que não constam na planilha só aparecem no relatório.

function lerEntradaAparelhos(body) {
  const b = body ?? {};
  if (!Array.isArray(b.linhas) || !b.linhas.length) throw erro(400, 'A planilha não tem linhas de aparelhos.');
  if (b.linhas.length > MAX_LINHAS) throw erro(400, `A planilha passa de ${MAX_LINHAS} linhas.`);
  const linhas = b.linhas.map((l, i) => {
    const x = l && typeof l === 'object' ? l : {};
    const n = Number(x.linha);
    return {
      linha: Number.isInteger(n) && n > 0 && n < 1e7 ? n : i + 2,
      imei: celula(x.imei, 60),
      serial: celula(x.serial, 80),
      modelo: celula(x.modelo, 80),
      filial: celula(x.filial, 200),
    };
  });
  const filiais = {};
  if (b.filiais && typeof b.filiais === 'object') {
    for (const [chave, valor] of Object.entries(b.filiais).slice(0, 100)) {
      if (valor === 'nova') filiais[chaveTexto(chave)] = 'nova';
      else if (valor !== null && valor !== '' && valor !== undefined) filiais[chaveTexto(chave)] = idNumerico(valor, 'filial');
    }
  }
  return {
    nome_arquivo: textoOpcional(b.nome_arquivo, 200) || 'planilha.xlsx',
    linhas,
    filiais,
    assinatura: typeof b.assinatura === 'string' ? b.assinatura.slice(0, 64) : null,
  };
}

function assinaturaAparelhos(p) {
  const conteudo = JSON.stringify([
    p.filiais.map((f) => [f.chave, f.situacao, f.filial_id]),
    p.novos.map((n) => [n.imei, n.serial, n.modelo, n.filial_id]),
    [...p.alterados, ...p.transferidos].map((a) => [a.aparelho_id, a.novo.serial, a.novo.modelo, a.novo.filial_id]),
  ]);
  return crypto.createHash('sha256').update(conteudo).digest('hex').slice(0, 32);
}

async function planejarAparelhos(ex, entrada, { bloquear = false } = {}) {
  const erros = [];
  const linhas = entrada.linhas.map((l) => {
    const imei = somenteDigitos(l.imei);
    let serial = null;
    let erroSerial = null;
    try { serial = normalizarSerial(l.serial); } catch (e) { erroSerial = e.message; }
    return { ...l, imei, serial, erroSerial };
  });
  const contar = (campo) => {
    const mapa = new Map();
    for (const l of linhas) if (l[campo]) mapa.set(l[campo], [...(mapa.get(l[campo]) || []), l.linha]);
    return mapa;
  };
  const linhasPorImei = contar('imei');
  const linhasPorSerial = contar('serial');
  const validas = [];
  for (const l of linhas) {
    const falha = (motivo) => erros.push({ linha: l.linha, imei: l.imei || null, serial: l.serial, motivo });
    if (!l.imei) { falha('Sem IMEI'); continue; }
    if (l.imei.length !== 15) { falha(`IMEI com ${l.imei.length} dígitos (o correto são 15): confira no aparelho com *#06#`); continue; }
    if (!imeiValido(l.imei)) { falha('IMEI inválido: o dígito verificador não confere (confira no aparelho com *#06#)'); continue; }
    if (linhasPorImei.get(l.imei).length > 1) { falha(`IMEI repetido na planilha (linhas ${linhasPorImei.get(l.imei).join(', ')})`); continue; }
    if (l.erroSerial) { falha(l.erroSerial); continue; }
    if (l.serial && linhasPorSerial.get(l.serial).length > 1) {
      falha(`Número de série repetido na planilha (linhas ${linhasPorSerial.get(l.serial).join(', ')})`);
      continue;
    }
    validas.push({ linha: l.linha, imei: l.imei, serial: l.serial, modelo: l.modelo || null, filialTexto: l.filial || '' });
  }

  const { filiaisPlanilha } = await resolverFiliais(ex, validas, entrada.filiais, {
    ehAdmin: true, foraDoEscopo: () => false,
  });
  const destino = (v) => {
    const f = filiaisPlanilha.get(chaveTexto(v.filialTexto));
    if (f.problema) return null;
    return f.nova ? { id: `nova:${f.chave}`, nome: f.texto } : { id: f.filial_id, nome: f.filial_nome };
  };
  const filiaisAlvo = [...filiaisPlanilha.values()].filter((f) => !f.problema && !f.nova).map((f) => f.filial_id);

  // Aparelhos já cadastrados que a planilha alcança (pelo IMEI ou pelo número de série) e os das filiais da planilha.
  const imeisNaPlanilha = [...linhasPorImei.keys()].filter((i) => i.length === 15);
  const seriais = [...linhasPorSerial.keys()];
  const filtro = 'a.imei = ANY($1::text[]) OR upper(a.serial) = ANY($2::text[]) OR a.filial_id = ANY($3::int[])';
  const params = [imeisNaPlanilha, seriais, filiaisAlvo];
  if (bloquear) await ex.query(`SELECT a.id FROM aparelhos a WHERE ${filtro} ORDER BY a.id FOR UPDATE`, params);
  const { rows: existentes } = await ex.query(
    `SELECT a.id, a.imei, a.serial, a.modelo, a.filial_id, a.situacao, f.nome AS filial_nome
       FROM aparelhos a JOIN filiais f ON f.id = a.filial_id
      WHERE ${filtro}
      ORDER BY a.id`,
    params,
  );
  const porImei = new Map(existentes.map((a) => [a.imei, a]));
  const porSerial = new Map(existentes.filter((a) => a.serial).map((a) => [a.serial.toUpperCase(), a]));

  const novos = [];
  const alterados = [];
  const transferidos = [];
  let semAlteracao = 0;
  let aguardandoFilial = 0;
  for (const v of validas) {
    const erroLinha = (motivo) => erros.push({ linha: v.linha, imei: v.imei, serial: v.serial, motivo });
    const d = destino(v);
    if (!d) { aguardandoFilial++; continue; }
    const atual = porImei.get(v.imei);
    if (v.serial) {
      const dono = porSerial.get(v.serial);
      if (dono && dono.id !== atual?.id) { erroLinha(`Número de série já cadastrado no aparelho de IMEI ${dono.imei}`); continue; }
    }
    const base = { linha: v.linha, imei: v.imei, serial: v.serial, modelo: v.modelo, filial_nome: d.nome };
    if (!atual) {
      novos.push({ ...base, filial_id: d.id });
      continue;
    }
    const transferido = d.id !== atual.filial_id;
    if (transferido && atual.situacao === 'em_uso') {
      erroLinha(`Aparelho em uso em ${atual.filial_nome}: registre a devolução antes de mudar de filial`);
      continue;
    }
    const mudancas = {};
    if (v.serial && v.serial !== atual.serial) mudancas.serial = { de: atual.serial, para: v.serial };
    if (v.modelo && v.modelo !== atual.modelo) mudancas.modelo = { de: atual.modelo, para: v.modelo };
    if (transferido) mudancas.filial = { de: atual.filial_nome, para: d.nome };
    const item = {
      ...base, serial: v.serial || atual.serial, modelo: v.modelo || atual.modelo, aparelho_id: atual.id, origem_id: atual.filial_id,
      situacao: atual.situacao, mudancas,
      novo: { serial: v.serial || atual.serial, modelo: v.modelo || atual.modelo, filial_id: d.id },
    };
    if (transferido) transferidos.push(item);
    else if (Object.keys(mudancas).length) alterados.push(item);
    else semAlteracao++;
  }

  // Cadastrados nas filiais da planilha que não aparecem nela: só relatório (nenhuma baixa automática).
  const imeisTodos = new Set(linhasPorImei.keys());
  const ausentes = existentes
    .filter((a) => filiaisAlvo.includes(a.filial_id) && a.situacao !== 'baixado' && !imeisTodos.has(a.imei))
    .map((a) => ({ aparelho_id: a.id, imei: a.imei, serial: a.serial, modelo: a.modelo, situacao: a.situacao, filial_nome: a.filial_nome }));

  const plano = {
    nome_arquivo: entrada.nome_arquivo,
    linhas_total: entrada.linhas.length,
    filiais: resumoFiliais(filiaisPlanilha),
    novos, alterados, transferidos, ausentes, erros,
    sem_alteracao: semAlteracao,
    aguardando_filial: aguardandoFilial,
  };
  plano.assinatura = assinaturaAparelhos(plano);
  return plano;
}

const paraTelaAparelhos = ({ novos, alterados, transferidos, ...resto }) => ({
  ...resto,
  novos,
  alterados: alterados.map(({ novo, ...i }) => i),
  transferidos: transferidos.map(({ novo, ...i }) => i),
});

rotasImportacoes.post('/aparelhos/previa', somenteAdmin, async (req, res) => {
  const entrada = lerEntradaAparelhos(req.body);
  res.json(paraTelaAparelhos(await planejarAparelhos({ query }, entrada)));
});

rotasImportacoes.post('/aparelhos', somenteAdmin, async (req, res) => {
  const entrada = lerEntradaAparelhos(req.body);
  const resultado = await transacao(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [TRAVA_CADASTRO]);
    const plano = await planejarAparelhos(client, entrada, { bloquear: true });
    if (entrada.assinatura !== plano.assinatura) {
      throw erro(409, 'O cadastro mudou desde a prévia (outra importação ou edição). Confira a nova prévia antes de confirmar.', { codigo: 'PREVIA_DESATUALIZADA' });
    }
    if (!plano.novos.length && !plano.alterados.length && !plano.transferidos.length) {
      throw erro(400, 'Nada a importar: confira as filiais pendentes e as linhas com erro.');
    }
    const idsNovas = await criarFiliaisNovas(client, req, plano.filiais);
    const filialReal = (id) => (typeof id === 'string' ? idsNovas.get(id) : id);
    for (const n of plano.novos) {
      await client.query(
        "INSERT INTO aparelhos (imei, serial, modelo, filial_id, situacao) VALUES ($1, $2, $3, $4, 'disponivel')",
        [n.imei, n.serial, n.modelo, filialReal(n.filial_id)],
      );
    }
    for (const a of [...plano.alterados, ...plano.transferidos]) {
      await client.query(
        'UPDATE aparelhos SET serial = $1, modelo = $2, filial_id = $3, atualizado_em = now() WHERE id = $4',
        [a.novo.serial, a.novo.modelo, filialReal(a.novo.filial_id), a.aparelho_id],
      );
    }
    const filialIds = [...new Set(plano.filiais.filter((f) => f.filial_id && f.situacao !== 'pendente').map((f) => f.filial_id))];
    const enxuto = (i) => ({ imei: i.imei, serial: i.serial, modelo: i.modelo, filial: i.filial_nome, ...(i.mudancas ? { mudancas: i.mudancas } : {}) });
    const detalhes = {
      filiais: plano.filiais.map(({ texto, filial_nome, situacao }) => ({ texto, filial: filial_nome, situacao })),
      novos: plano.novos.map(enxuto),
      alterados: plano.alterados.map(enxuto),
      transferidos: plano.transferidos.map(enxuto),
      ausentes: plano.ausentes.map(({ aparelho_id, ...a }) => a),
    };
    const { rows: [imp] } = await client.query(
      `INSERT INTO importacoes (tipo, nome_arquivo, linhas_total, inseridas, atualizadas, com_erro, erros, usuario_id,
                                filial_ids, transferidos, sem_alteracao, detalhes)
       VALUES ('aparelhos', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, criado_em`,
      [plano.nome_arquivo, plano.linhas_total, plano.novos.length, plano.alterados.length + plano.transferidos.length,
        plano.erros.length, JSON.stringify(plano.erros), req.usuario.id, filialIds, plano.transferidos.length,
        plano.sem_alteracao, JSON.stringify(detalhes)],
    );
    // A mudança de filial pela planilha também entra no histórico de transferências do aparelho.
    if (plano.transferidos.length) {
      await gravarTransferencia(client, req, {
        itens: plano.transferidos.map((a) => ({ aparelho_id: a.aparelho_id, origem_id: a.origem_id, destino_id: filialReal(a.novo.filial_id) })),
        observacao: `Importação da planilha ${plano.nome_arquivo}`,
        importacaoId: imp.id,
      });
    }
    await auditar(req, 'importar', 'importacao', imp.id, {
      tipo: 'aparelhos', arquivo: plano.nome_arquivo, filiais: plano.filiais.map((f) => f.filial_nome || f.texto),
      novos: plano.novos.length, atualizados: plano.alterados.length + plano.transferidos.length, erros: plano.erros.length,
    }, client);
    return { id: imp.id, criado_em: imp.criado_em, ...paraTelaAparelhos(plano) };
  });
  res.status(201).json(resultado);
});

// Histórico. O gestor de uma filial vê só as importações que tocaram apenas a filial dele.
rotasImportacoes.get('/', async (req, res) => {
  const { limite, deslocamento } = paginacao(req.query);
  const escopo = filialDoEscopo(req);
  const condicoes = [];
  const params = [];
  if (escopo !== null) {
    params.push(escopo);
    condicoes.push(`i.filial_ids <@ ARRAY[$${params.length}]::int[] AND cardinality(i.filial_ids) > 0`);
  }
  if (req.query.tipo === 'aparelhos' || req.query.tipo === 'colaboradores') {
    params.push(req.query.tipo);
    condicoes.push(`i.tipo = $${params.length}`);
  }
  const where = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
  const total = await query(`SELECT count(*)::int AS n FROM importacoes i ${where}`, params);
  const { rows } = await query(
    `SELECT i.id, i.tipo, i.nome_arquivo, i.linhas_total, i.inseridas, i.atualizadas, i.com_erro, i.desligados,
            i.reativados, i.transferidos, i.sem_alteracao, i.criado_em, u.nome AS usuario_nome,
            (SELECT string_agg(f.nome, ', ' ORDER BY f.nome) FROM filiais f WHERE f.id = ANY(i.filial_ids)) AS filiais
       FROM importacoes i LEFT JOIN usuarios u ON u.id = i.usuario_id
      ${where}
      ORDER BY i.criado_em DESC, i.id DESC
      LIMIT ${limite} OFFSET ${deslocamento}`,
    params,
  );
  res.json({ total: total.rows[0].n, itens: rows });
});

rotasImportacoes.get('/:id', async (req, res) => {
  const id = idNumerico(req.params.id);
  const { rows: [imp] } = await query(
    `SELECT i.*, u.nome AS usuario_nome FROM importacoes i LEFT JOIN usuarios u ON u.id = i.usuario_id WHERE i.id = $1`, [id]);
  if (!imp) throw erro(404, 'Importação não encontrada.');
  const escopo = filialDoEscopo(req);
  if (escopo !== null && (!imp.filial_ids.length || imp.filial_ids.some((f) => f !== escopo))) {
    throw erro(403, 'Importação de outra filial: fora do seu acesso.');
  }
  res.json(imp);
});
