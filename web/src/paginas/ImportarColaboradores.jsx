import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Aviso, Imei, useCarregar } from '../componentes.jsx';
import { useSessao } from '../App.jsx';
import { extrairColaboradores, lerPlanilha } from '../planilha.js';
import { HistoricoImportacoes, Indicadores, Secao, TabelaFiliais } from './importacaoComum.jsx';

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
  return (
    <Indicadores itens={[
      ['Novos', r.novos.length],
      ['Alterados', r.alterados.length],
      ['Transferidos', r.transferidos.length],
      ['Reativados', r.reativados.length],
      ['Desligados', r.desligados.length],
      ['Sem alteração', r.sem_alteracao],
      ['Linhas com erro', r.erros.length],
    ]}
    />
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

const COLUNAS_HISTORICO = [
  { rotulo: 'Novos', valor: (i) => i.inseridas },
  { rotulo: 'Atualizados', valor: (i) => i.atualizadas },
  { rotulo: 'Desligados', valor: (i) => i.desligados },
  { rotulo: 'Erros', valor: (i) => i.com_erro },
];

function DetalheGravado({ imp }) {
  return (
    <Detalhes r={{
      pendencias: imp.detalhes?.pendencias || [],
      avisos: imp.detalhes?.avisos || [],
      desligados: imp.detalhes?.desligados || [],
      erros: imp.erros || [],
      novos: imp.detalhes?.novos || [],
      transferidos: imp.detalhes?.transferidos || [],
      reativados: imp.detalhes?.reativados || [],
      alterados: imp.detalhes?.alterados || [],
    }}
    />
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
          <TabelaFiliais
            lista={previa.filiais} filiais={filiais || []} escolhas={escolhas} aoEscolher={aoEscolherFilial}
            ehAdmin={ehAdmin} ocupado={Boolean(ocupado)}
          />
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

      <HistoricoImportacoes tipo="colaboradores" versao={versaoHistorico} colunas={COLUNAS_HISTORICO} detalhe={(imp) => <DetalheGravado imp={imp} />} />
    </>
  );
}
