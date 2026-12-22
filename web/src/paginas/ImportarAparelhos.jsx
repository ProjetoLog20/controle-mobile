// Importação da planilha de aparelhos do fornecedor (só administrador): sincroniza pelo IMEI e grava o número de série.
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Aviso, Imei, SeloSituacao, useCarregar } from '../componentes.jsx';
import { extrairAparelhos, lerPlanilha } from '../planilha.js';
import { HistoricoImportacoes, Indicadores, Secao, TabelaFiliais } from './importacaoComum.jsx';

function textoMudancas(m = {}) {
  const partes = [];
  if (m.filial) partes.push(`filial: ${m.filial.de} → ${m.filial.para}`);
  if (m.serial) partes.push(`série: ${m.serial.de || '—'} → ${m.serial.para}`);
  if (m.modelo) partes.push(`modelo: ${m.modelo.de || '—'} → ${m.modelo.para}`);
  return partes.join(' · ');
}

const COL = {
  linha: { rotulo: 'Linha', valor: (i) => i.linha ?? '—' },
  imei: { rotulo: 'IMEI', valor: (i) => (i.imei ? <Imei valor={i.imei} /> : '—') },
  imeiBruto: { rotulo: 'IMEI na planilha', valor: (i) => <span className="mono">{i.imei || '—'}</span> },
  serial: { rotulo: 'Número de série', valor: (i) => <span className="mono">{i.serial || '—'}</span> },
  modelo: { rotulo: 'Modelo', valor: (i) => i.modelo || '—' },
  filial: { rotulo: 'Filial', valor: (i) => i.filial_nome || i.filial || '—' },
  situacao: { rotulo: 'Situação', valor: (i) => <SeloSituacao situacao={i.situacao} /> },
  mudancas: { rotulo: 'O que muda', valor: (i) => textoMudancas(i.mudancas) },
  motivo: { rotulo: 'Motivo', valor: (i) => i.motivo },
};

function Resumo({ r }) {
  return (
    <Indicadores itens={[
      ['Novos', r.novos.length],
      ['Série ou modelo gravado', r.alterados.length],
      ['Mudam de filial', r.transferidos.length],
      ['Sem alteração', r.sem_alteracao],
      ['Fora da planilha', r.ausentes.length],
      ['Linhas com erro', r.erros.length],
    ]}
    />
  );
}

function Detalhes({ r }) {
  return (
    <>
      <Secao titulo="Linhas com erro (não serão importadas)" itens={r.erros} aberta colunas={[COL.linha, COL.imeiBruto, COL.serial, COL.motivo]} />
      <Secao titulo="Novos (entram como disponíveis)" itens={r.novos} colunas={[COL.linha, COL.imei, COL.serial, COL.modelo, COL.filial]} />
      <Secao titulo="Mudam de filial" itens={r.transferidos} colunas={[COL.linha, COL.imei, COL.serial, COL.mudancas]} />
      <Secao titulo="Número de série ou modelo gravado" itens={r.alterados} colunas={[COL.linha, COL.imei, COL.mudancas]} />
      {r.ausentes?.length > 0 && (
        <>
          <Aviso tipo="info">
            {r.ausentes.length} aparelho(s) cadastrado(s) nas filiais da planilha não constam nela. Nada muda neles: confira
            se foram devolvidos ao fornecedor e, se for o caso, dê baixa no cadastro do aparelho.
          </Aviso>
          <Secao titulo="Cadastrados e fora da planilha (nada muda)" itens={r.ausentes} colunas={[COL.imei, COL.serial, COL.modelo, COL.filial, COL.situacao]} />
        </>
      )}
    </>
  );
}

const COLUNAS_HISTORICO = [
  { rotulo: 'Novos', valor: (i) => i.inseridas },
  { rotulo: 'Atualizados', valor: (i) => i.atualizadas },
  { rotulo: 'Erros', valor: (i) => i.com_erro },
];

function DetalheGravado({ imp }) {
  return (
    <Detalhes r={{
      erros: imp.erros || [],
      novos: imp.detalhes?.novos || [],
      transferidos: imp.detalhes?.transferidos || [],
      alterados: imp.detalhes?.alterados || [],
      ausentes: imp.detalhes?.ausentes || [],
    }}
    />
  );
}

export default function ImportarAparelhos() {
  const entradaArquivo = useRef(null);
  const [planilha, setPlanilha] = useState(null); // { nome_arquivo, aba, linhas, colunas, ignoradas, sem_filial }
  const [escolhas, setEscolhas] = useState({}); // chave da filial na planilha -> id | 'nova'
  const [previa, setPrevia] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  const [falha, setFalha] = useState(null);
  const [versaoHistorico, setVersaoHistorico] = useState(0);
  const { dados: filiais } = useCarregar('/filiais');
  const pedido = useRef(0); // só a resposta da prévia mais recente vale

  async function pedirPrevia(p, mapa) {
    const meu = ++pedido.current;
    setOcupado('Conferindo com o cadastro…');
    setFalha(null);
    try {
      const r = await api('/importacoes/aparelhos/previa', {
        metodo: 'POST', corpo: { nome_arquivo: p.nome_arquivo, linhas: p.linhas, filiais: mapa },
      });
      if (meu !== pedido.current) return;
      setPrevia(r);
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
      const extraido = extrairAparelhos(linhas);
      if (!extraido.linhas.length) throw new Error('A planilha não tem aparelhos abaixo do cabeçalho.');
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
      const r = await api('/importacoes/aparelhos', {
        metodo: 'POST',
        corpo: { nome_arquivo: planilha.nome_arquivo, linhas: planilha.linhas, filiais: escolhas, assinatura: previa.assinatura },
      });
      setResultado(r);
      setPrevia(null);
      setPlanilha(null);
      setVersaoHistorico((v) => v + 1);
      setOcupado(null);
    } catch (e) {
      setOcupado(null);
      if (e.status === 409 && planilha) await pedirPrevia(planilha, escolhas);
      setFalha(e.message);
    }
  }

  function recomecar() {
    pedido.current++;
    setPlanilha(null); setPrevia(null); setResultado(null); setEscolhas({}); setFalha(null);
  }

  const mudancas = previa ? previa.novos.length + previa.alterados.length + previa.transferidos.length : 0;
  const filiaisPendentes = previa?.filiais.filter((f) => f.situacao === 'pendente') || [];
  const podeConfirmar = previa && !ocupado && mudancas > 0;

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Importar aparelhos</h1>
          <div className="sub">Planilha de aparelhos do fornecedor (.xlsx), sincronizada pelo IMEI.</div>
        </div>
        <Link to="/aparelhos" className="btn secundario">Ver aparelhos</Link>
      </div>

      <div className="cartao">
        <h2>1. Planilha</h2>
        <p className="suave" style={{ marginTop: 0 }}>
          A planilha precisa da coluna <strong>IMEI</strong> ou da coluna <strong>Número Série Fabricante</strong> no formato
          “NS: RXGL709G6YP IMEI: 357884919055208”, e da filial (<strong>Nome Fantasia do Cliente</strong> ou <strong>Filial</strong>). O modelo vem da coluna <strong>Produto</strong>, se houver.
          Aparelho novo entra como disponível; o que já existe recebe o número de série e o modelo, e muda de filial se não estiver em uso.
          Nenhum aparelho é baixado ou excluído pela importação.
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
            <strong>{planilha.nome_arquivo}</strong> · aba {planilha.aba} · {planilha.linhas.length} aparelhos ·
            colunas usadas: {Object.values(planilha.colunas).join(', ')} · {planilha.ignoradas} colunas ignoradas
          </p>
        )}
        {planilha?.sem_filial && (
          <Aviso tipo="info">A planilha não tem coluna de filial: escolha abaixo a filial de todos os aparelhos.</Aviso>
        )}
      </div>

      {previa && (
        <div className="cartao">
          <h2>2. Prévia: confira antes de gravar</h2>
          <TabelaFiliais
            lista={previa.filiais} filiais={filiais || []} escolhas={escolhas} aoEscolher={aoEscolherFilial}
            ehAdmin ocupado={Boolean(ocupado)}
          />
          {filiaisPendentes.length > 0 && (
            <Aviso tipo="alerta">
              {previa.aguardando_filial} linha(s) de filial pendente ficam de fora desta importação até você escolher ou cadastrar a filial.
            </Aviso>
          )}
          <Resumo r={previa} />
          <Detalhes r={previa} />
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
            {resultado.novos.length} novos, {resultado.alterados.length + resultado.transferidos.length} atualizados
            {resultado.erros.length ? `, ${resultado.erros.length} ${resultado.erros.length === 1 ? 'linha' : 'linhas'} com erro (não importadas)` : ''}.
          </Aviso>
          <Resumo r={resultado} />
          <Detalhes r={resultado} />
        </div>
      )}

      <HistoricoImportacoes tipo="aparelhos" versao={versaoHistorico} colunas={COLUNAS_HISTORICO} detalhe={(imp) => <DetalheGravado imp={imp} />} />
    </>
  );
}
