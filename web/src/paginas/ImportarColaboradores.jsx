import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatarDataHora, qs } from '../api.js';
import { Aviso, Carregando, Imei, Modal, Paginacao, Selo, useCarregar } from '../componentes.jsx';
import { useSessao } from '../App.jsx';
import { extrairColaboradores, lerPlanilha } from '../planilha.js';

const MOTIVO_PENDENCIA = {
  desligado_com_aparelho: 'Desligado com aparelho',
  transferido_com_aparelho: 'Transferido com aparelho',
};

function textoMudancas(m = {}) {
  const partes = [];
  if (m.ativo) partes.push('reativado');
  if (m.filial) partes.push(`filial: ${m.filial.de} → ${m.filial.para}`);
  if (m.nome) partes.push(`nome: ${m.nome.de} → ${m.nome.para}`);
  if (m.funcao) partes.push(`função: ${m.funcao.de || '—'} → ${m.funcao.para}`);
  if (m.cpf) partes.push(`CPF ${m.cpf}`);
  return partes.join(' · ');
}

function Imeis({ lista }) {
  if (!lista?.length) return <span className="suave">—</span>;
  return lista.map((i) => <div key={i}><Imei valor={i} /></div>);
}

// Lista recolhível de uma categoria da prévia ou do resultado.
function Secao({ titulo, itens, colunas, aberta = false, vazio }) {
  if (!itens?.length) return vazio ? <p className="suave">{vazio}</p> : null;
  return (
    <details className="secao-importacao" open={aberta}>
      <summary>{titulo} ({itens.length})</summary>
      <div className="tabela-wrap">
        <table>
          <thead><tr>{colunas.map((c) => <th key={c.rotulo}>{c.rotulo}</th>)}</tr></thead>
          <tbody>
            {itens.map((item, i) => (
              <tr key={`${item.matricula ?? ''}-${item.linha ?? ''}-${i}`}>
                {colunas.map((c) => <td key={c.rotulo}>{c.valor(item)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const COL = {
  linha: { rotulo: 'Linha', valor: (i) => i.linha ?? '—' },
  matricula: { rotulo: 'Matrícula', valor: (i) => i.matricula ?? '—' },
  nome: { rotulo: 'Nome', valor: (i) => i.nome ?? '—' },
  funcao: { rotulo: 'Função', valor: (i) => i.funcao || '—' },
  filial: { rotulo: 'Filial', valor: (i) => i.filial_nome || i.filial || '—' },
  mudancas: { rotulo: 'O que muda', valor: (i) => textoMudancas(i.mudancas) },
  motivo: { rotulo: 'Motivo', valor: (i) => i.motivo },
  aparelho: { rotulo: 'Aparelho em uso', valor: (i) => <Imeis lista={i.imeis} /> },
};

function Resumo({ r }) {
  const cartoes = [
    ['Novos', r.novos.length],
    ['Alterados', r.alterados.length],
    ['Transferidos', r.transferidos.length],
    ['Reativados', r.reativados.length],
    ['Desligados', r.desligados.length],
    ['Sem alteração', r.sem_alteracao],
    ['Linhas com erro', r.erros.length],
  ];
  return (
    <div className="indicadores">
      {cartoes.map(([rotulo, valor]) => (
        <div className="indicador" key={rotulo}>
          <div className="rotulo">{rotulo}</div>
          <div className="valor">{valor}</div>
        </div>
      ))}
    </div>
  );
}

function Pendencias({ lista }) {
  if (!lista?.length) return null;
  return (
    <Aviso tipo="alerta">
      <strong>Aparelhos a acompanhar ({lista.length}):</strong>
      <ul className="lista-pendencias">
        {lista.map((p) => (
          <li key={`${p.tipo}-${p.matricula}`}>
            {MOTIVO_PENDENCIA[p.tipo] || p.tipo}: {p.nome} (matrícula {p.matricula}, {p.filial_nome}
            {p.para ? ` → ${p.para}` : ''}) — {p.imeis.map((i, n) => <span key={i}>{n ? ', ' : ''}<Imei valor={i} /></span>)}
          </li>
        ))}
      </ul>
      Os vínculos continuam ativos: registre a devolução quando o aparelho for recolhido.
    </Aviso>
  );
}

function Detalhes({ r }) {
  return (
    <>
      <Pendencias lista={r.pendencias} />
      {r.avisos?.map((a) => <Aviso key={a} tipo="info">{a}</Aviso>)}
      <Secao titulo="Desligados" itens={r.desligados} aberta colunas={[COL.matricula, COL.nome, COL.funcao, COL.filial, COL.motivo, COL.aparelho]} />
      <Secao titulo="Linhas com erro (não serão importadas)" itens={r.erros} aberta colunas={[COL.linha, COL.matricula, COL.nome, COL.motivo]} />
      <Secao titulo="Novos" itens={r.novos} colunas={[COL.linha, COL.matricula, COL.nome, COL.funcao, COL.filial]} />
      <Secao titulo="Transferidos de filial" itens={r.transferidos} colunas={[COL.linha, COL.matricula, COL.nome, COL.mudancas]} />
      <Secao titulo="Reativados" itens={r.reativados} colunas={[COL.linha, COL.matricula, COL.nome, COL.mudancas]} />
      <Secao titulo="Alterados" itens={r.alterados} colunas={[COL.linha, COL.matricula, COL.nome, COL.mudancas]} />
    </>
  );
}

function SituacaoFilial({ f, filiais, escolha, aoEscolher, ehAdmin, ocupado }) {
  if (f.situacao === 'encontrada' || f.situacao === 'escolhida') {
    return <><Selo tipo="sucesso">{f.situacao === 'encontrada' ? 'Encontrada' : 'Escolhida'}</Selo> {f.filial_nome}</>;
  }
  if (f.situacao === 'nova') return <><Selo tipo="info">Será cadastrada</Selo> {f.texto}</>;
  // Só o administrador associa a filial da planilha a outra do cadastro (ou cadastra uma nova).
  return (
    <div>
      <Selo tipo="perigo">Pendente</Selo> {f.problema}
      {ehAdmin && (
        <div style={{ marginTop: 6 }}>
          <select value={escolha ?? ''} onChange={(e) => aoEscolher(f.chave, e.target.value)} disabled={ocupado}>
            <option value="">Escolha a filial…</option>
            {filiais.filter((x) => x.ativa).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
            {ehAdmin && <option value="nova">Cadastrar a filial “{f.texto}”</option>}
          </select>
        </div>
      )}
    </div>
  );
}

function Historico({ versao }) {
  const [pagina, setPagina] = useState(1);
  const [aberta, setAberta] = useState(null);
  const { dados, erro, carregando } = useCarregar(`/importacoes${qs({ pagina, por_pagina: 20 })}`, [versao]);
  const detalhe = useCarregar(aberta ? `/importacoes/${aberta}` : null, [aberta]);
  const itens = dados?.itens || [];
  return (
    <div className="cartao">
      <h2>Importações anteriores</h2>
      <Aviso>{erro}</Aviso>
      {carregando && !dados ? <Carregando /> : (
        <div className="tabela-wrap">
          {itens.length === 0 ? <div className="vazio">Nenhuma importação ainda.</div> : (
            <table>
              <thead>
                <tr>
                  <th>Data</th><th>Por</th><th>Arquivo</th><th>Filiais</th>
                  <th className="num">Novos</th><th className="num">Atualizados</th><th className="num">Desligados</th><th className="num">Erros</th><th />
                </tr>
              </thead>
              <tbody>
                {itens.map((i) => (
                  <tr key={i.id}>
                    <td>{formatarDataHora(i.criado_em)}</td>
                    <td>{i.usuario_nome || '—'}</td>
                    <td>{i.nome_arquivo}</td>
                    <td>{i.filiais || '—'}</td>
                    <td className="num">{i.inseridas}</td>
                    <td className="num">{i.atualizadas}</td>
                    <td className="num">{i.desligados}</td>
                    <td className="num">{i.com_erro}</td>
                    <td className="acoes"><button type="button" className="btn secundario pequeno" onClick={() => setAberta(i.id)}>Ver</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      <Paginacao total={dados?.total} pagina={pagina} porPagina={20} aoMudar={setPagina} />
      {aberta && (
        <Modal titulo="Importação" largo aoFechar={() => setAberta(null)}>
          <Aviso>{detalhe.erro}</Aviso>
          {!detalhe.dados ? <Carregando /> : (
            <>
              <p>
                {formatarDataHora(detalhe.dados.criado_em)} · {detalhe.dados.usuario_nome || '—'} · {detalhe.dados.nome_arquivo}
                {' '}· {detalhe.dados.linhas_total} linhas
              </p>
              <Detalhes r={{
                pendencias: detalhe.dados.detalhes?.pendencias || [],
                avisos: detalhe.dados.detalhes?.avisos || [],
                desligados: detalhe.dados.detalhes?.desligados || [],
                erros: detalhe.dados.erros || [],
                novos: detalhe.dados.detalhes?.novos || [],
                transferidos: detalhe.dados.detalhes?.transferidos || [],
                reativados: detalhe.dados.detalhes?.reativados || [],
                alterados: detalhe.dados.detalhes?.alterados || [],
              }}
              />
            </>
          )}
        </Modal>
      )}
    </div>
  );
}

export default function ImportarColaboradores() {
  const { ehAdmin } = useSessao();
  const entradaArquivo = useRef(null);
  const [planilha, setPlanilha] = useState(null); // { nome_arquivo, aba, linhas, colunas, ignoradas }
  const [escolhas, setEscolhas] = useState({}); // chave da filial na planilha -> id | 'nova'
  const [previa, setPrevia] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [confirmaDesligamentos, setConfirmaDesligamentos] = useState(false);
  const [ocupado, setOcupado] = useState(null); // texto do que está acontecendo
  const [falha, setFalha] = useState(null);
  const [versaoHistorico, setVersaoHistorico] = useState(0);
  const { dados: filiais } = useCarregar('/filiais');
  const pedido = useRef(0); // só a resposta da prévia mais recente vale

  async function pedirPrevia(p, mapa) {
    const meu = ++pedido.current;
    setOcupado('Conferindo com o cadastro…');
    setFalha(null);
    try {
      const r = await api('/importacoes/colaboradores/previa', {
        metodo: 'POST', corpo: { nome_arquivo: p.nome_arquivo, linhas: p.linhas, filiais: mapa },
      });
      if (meu !== pedido.current) return;
      setPrevia(r);
      setConfirmaDesligamentos(false);
    } catch (e) {
      if (meu === pedido.current) setFalha(e.message);
    } finally {
      if (meu === pedido.current) setOcupado(null);
    }
  }

  async function aoEscolherArquivo(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;
    pedido.current++;
    setPlanilha(null); setPrevia(null); setResultado(null); setEscolhas({}); setFalha(null);
    if (!/\.xlsx$/i.test(arquivo.name)) {
      setFalha('Envie a planilha no formato .xlsx (no Excel: Salvar como → Pasta de Trabalho do Excel).');
      return;
    }
    setOcupado('Lendo a planilha no seu computador…');
    try {
      const { aba, linhas } = await lerPlanilha(await arquivo.arrayBuffer());
      const extraido = extrairColaboradores(linhas);
      if (!extraido.linhas.length) throw new Error('A planilha não tem colaboradores abaixo do cabeçalho.');
      const p = { nome_arquivo: arquivo.name, aba, ...extraido };
      setPlanilha(p);
      await pedirPrevia(p, {});
    } catch (erro) {
      setFalha(erro.message);
      setOcupado(null);
    }
  }

  function aoEscolherFilial(chave, valor) {
    const mapa = { ...escolhas };
    if (valor) mapa[chave] = valor === 'nova' ? 'nova' : Number(valor);
    else delete mapa[chave];
    setEscolhas(mapa);
    pedirPrevia(planilha, mapa);
  }

  async function confirmar() {
    setOcupado('Gravando a importação…');
    setFalha(null);
    try {
      const r = await api('/importacoes/colaboradores', {
        metodo: 'POST',
        corpo: {
          nome_arquivo: planilha.nome_arquivo, linhas: planilha.linhas, filiais: escolhas,
          confirmar_desligamentos: confirmaDesligamentos, assinatura: previa.assinatura,
        },
      });
      setResultado(r);
      setPrevia(null);
      setPlanilha(null);
      setVersaoHistorico((v) => v + 1);
      setOcupado(null);
    } catch (e) {
      setOcupado(null);
      // A situação pode ter mudado desde a prévia (outra importação ou edição): mostra a prévia nova.
      if (e.status === 409 && planilha) await pedirPrevia(planilha, escolhas);
      setFalha(e.message);
    }
  }

  function recomecar() {
    pedido.current++;
    setPlanilha(null); setPrevia(null); setResultado(null); setEscolhas({}); setFalha(null);
  }

  const mudancas = previa
    ? previa.novos.length + previa.alterados.length + previa.transferidos.length + previa.reativados.length + previa.desligados.length
    : 0;
  const filiaisPendentes = previa?.filiais.filter((f) => f.situacao === 'pendente') || [];
  const podeConfirmar = previa && !ocupado && mudancas > 0 && (!previa.exige_confirmacao_desligamentos || confirmaDesligamentos);

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Importar colaboradores</h1>
          <div className="sub">Planilha de colaboradores do RH (.xlsx), sincronizada pela matrícula.</div>
        </div>
        <Link to="/colaboradores" className="btn secundario">Ver colaboradores</Link>
      </div>

      <div className="cartao">
        <h2>1. Planilha</h2>
        <p className="suave" style={{ marginTop: 0 }}>
          Use a planilha completa da filial, com todos os colaboradores que estão trabalhando. Quem estiver ativo no sistema e não
          constar na planilha da filial é <strong>desligado</strong> (o cadastro, o histórico e os termos são mantidos). Só as colunas
          MATR, COLABORADOR, CPF, FUNCAO e FILIAL são usadas; as demais (salário, endereço, dados bancários…) não saem do seu computador.
        </p>
        <input ref={entradaArquivo} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={aoEscolherArquivo} hidden />
        <div className="botoes" style={{ justifyContent: 'flex-start' }}>
          <button type="button" className="btn" onClick={() => entradaArquivo.current?.click()} disabled={Boolean(ocupado)}>
            {planilha || previa ? 'Escolher outra planilha' : 'Escolher planilha'}
          </button>
          {(planilha || resultado) && <button type="button" className="btn secundario" onClick={recomecar} disabled={Boolean(ocupado)}>Cancelar</button>}
        </div>
        {ocupado && <p className="suave">{ocupado}</p>}
        <div style={{ marginTop: 12 }}><Aviso>{falha}</Aviso></div>
        {planilha && (
          <p className="suave">
            <strong>{planilha.nome_arquivo}</strong> · aba {planilha.aba} · {planilha.linhas.length} colaboradores ·
            colunas usadas: {Object.values(planilha.colunas).join(', ')} · {planilha.ignoradas} colunas ignoradas
          </p>
        )}
      </div>

      {previa && (
        <div className="cartao">
          <h2>2. Prévia: confira antes de gravar</h2>
          <div className="tabela-wrap" style={{ marginBottom: 16 }}>
            <table>
              <thead><tr><th>Filial na planilha</th><th className="num">Linhas</th><th>No sistema</th></tr></thead>
              <tbody>
                {previa.filiais.map((f) => (
                  <tr key={f.chave}>
                    <td>{f.texto}</td>
                    <td className="num">{f.linhas}</td>
                    <td>
                      <SituacaoFilial f={f} filiais={filiais || []} escolha={escolhas[f.chave]} aoEscolher={aoEscolherFilial} ehAdmin={ehAdmin} ocupado={Boolean(ocupado)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filiaisPendentes.length > 0 && (
            <Aviso tipo="alerta">
              {previa.aguardando_filial} linha(s) de filial pendente ficam de fora desta importação
              {ehAdmin ? ' até você escolher ou cadastrar a filial.' : '.'}
            </Aviso>
          )}
          <Resumo r={previa} />
          <Detalhes r={previa} />
          {previa.exige_confirmacao_desligamentos && (
            <Aviso tipo="erro">
              <strong>Muitos desligamentos.</strong> {previa.alertas_desligamento.join(' ')} Confira se a planilha está completa e é da filial certa.
              <label className="check" style={{ marginTop: 8 }}>
                <input type="checkbox" checked={confirmaDesligamentos} onChange={(e) => setConfirmaDesligamentos(e.target.checked)} />
                Conferi: esses colaboradores devem mesmo ser desligados.
              </label>
            </Aviso>
          )}
          <div className="botoes" style={{ marginTop: 16 }}>
            {mudancas === 0 && <span className="suave" style={{ alignSelf: 'center' }}>Nada a alterar: o cadastro já está igual à planilha.</span>}
            <button type="button" className="btn" onClick={confirmar} disabled={!podeConfirmar}>
              {ocupado === 'Gravando a importação…' ? 'Gravando…' : 'Confirmar importação'}
            </button>
          </div>
        </div>
      )}

      {resultado && (
        <div className="cartao">
          <h2>Importação concluída</h2>
          <Aviso tipo="sucesso">
            {resultado.novos.length} novos, {resultado.alterados.length + resultado.transferidos.length + resultado.reativados.length} atualizados,
            {' '}{resultado.desligados.length} desligados{resultado.erros.length ? `, ${resultado.erros.length} ${resultado.erros.length === 1 ? 'linha' : 'linhas'} com erro (não importadas)` : ''}.
          </Aviso>
          <Resumo r={resultado} />
          <Detalhes r={resultado} />
        </div>
      )}

      <Historico versao={versaoHistorico} />
    </>
  );
}
