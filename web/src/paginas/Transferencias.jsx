// Transferência de aparelhos entre filiais (só administrador): cola IMEIs ou números de série, escolhe o destino,
// confere a prévia e confirma. Aparelho em uso não é transferido.
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, formatarDataHora, qs } from '../api.js';
import { Aviso, Campo, Carregando, Imei, Modal, Paginacao, SeletorFilial, SeloSituacao, useCarregar } from '../componentes.jsx';
import { Indicadores, Secao } from './importacaoComum.jsx';

const COL = {
  imei: { rotulo: 'IMEI', valor: (i) => <Link to={`/aparelhos/${i.aparelho_id}`}><Imei valor={i.imei} /></Link> },
  serial: { rotulo: 'Número de série', valor: (i) => <span className="mono">{i.serial || '—'}</span> },
  modelo: { rotulo: 'Modelo', valor: (i) => i.modelo || '—' },
  situacao: { rotulo: 'Situação', valor: (i) => <SeloSituacao situacao={i.situacao} /> },
  origem: { rotulo: 'Filial atual', valor: (i) => i.origem_nome },
  item: { rotulo: 'Item colado', valor: (i) => <span className="mono">{i.item}</span> },
  motivo: { rotulo: 'Motivo', valor: (i) => i.motivo },
};

function Historico({ versao }) {
  const [pagina, setPagina] = useState(1);
  const [aberta, setAberta] = useState(null);
  const { dados, erro, carregando } = useCarregar(`/transferencias${qs({ pagina, por_pagina: 20 })}`, [versao]);
  const detalhe = useCarregar(aberta ? `/transferencias/${aberta}` : null, [aberta]);
  const itens = dados?.itens || [];
  return (
    <div className="cartao">
      <h2>Transferências anteriores</h2>
      <Aviso>{erro}</Aviso>
      {carregando && !dados ? <Carregando /> : (
        <div className="tabela-wrap">
          {itens.length === 0 ? <div className="vazio">Nenhuma transferência ainda.</div> : (
            <table>
              <thead>
                <tr><th>Data</th><th>Por</th><th>De</th><th>Para</th><th className="num">Aparelhos</th><th>Motivo</th><th /></tr>
              </thead>
              <tbody>
                {itens.map((t) => (
                  <tr key={t.id}>
                    <td>{formatarDataHora(t.criado_em)}</td>
                    <td>{t.usuario_nome || '—'}</td>
                    <td>{t.origens}</td>
                    <td>{t.destinos}</td>
                    <td className="num">{t.aparelhos}</td>
                    <td className="suave">{t.observacao || '—'}</td>
                    <td className="acoes"><button type="button" className="btn secundario pequeno" onClick={() => setAberta(t.id)}>Ver</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      <Paginacao total={dados?.total} pagina={pagina} porPagina={20} aoMudar={setPagina} />
      {aberta && (
        <Modal titulo="Transferência" largo aoFechar={() => setAberta(null)}>
          <Aviso>{detalhe.erro}</Aviso>
          {!detalhe.dados ? <Carregando /> : (
            <>
              <p>
                {formatarDataHora(detalhe.dados.criado_em)} · {detalhe.dados.usuario_nome || '—'} · {detalhe.dados.itens.length} aparelho(s)
                {detalhe.dados.observacao && <> · {detalhe.dados.observacao}</>}
              </p>
              <div className="tabela-wrap">
                <table>
                  <thead><tr><th>IMEI</th><th>Número de série</th><th>Modelo</th><th>De</th><th>Para</th></tr></thead>
                  <tbody>
                    {detalhe.dados.itens.map((i) => (
                      <tr key={i.aparelho_id}>
                        <td><Link to={`/aparelhos/${i.aparelho_id}`}><Imei valor={i.imei} /></Link></td>
                        <td className="mono">{i.serial || '—'}</td>
                        <td>{i.modelo || '—'}</td>
                        <td>{i.origem_nome}</td>
                        <td>{i.destino_nome}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}

export default function Transferencias() {
  const [params] = useSearchParams();
  const [texto, setTexto] = useState(params.get('itens') || '');
  const [destino, setDestino] = useState('');
  const [observacao, setObservacao] = useState('');
  const [previa, setPrevia] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  const [falha, setFalha] = useState(null);
  const [versao, setVersao] = useState(0);
  const pedido = useRef(0);

  const corpo = () => ({ itens: texto, filial_destino_id: Number(destino), observacao: observacao.trim() });

  // Qualquer mudança no formulário invalida a prévia.
  const mudou = (fn) => (v) => { fn(v); setPrevia(null); pedido.current++; };

  async function conferir(e) {
    e.preventDefault();
    setFalha(null); setResultado(null);
    if (!texto.trim()) return setFalha('Cole os IMEIs ou números de série dos aparelhos.');
    if (!destino) return setFalha('Escolha a filial de destino.');
    const meu = ++pedido.current;
    setOcupado('Conferindo os aparelhos…');
    try {
      const r = await api('/transferencias/previa', { metodo: 'POST', corpo: corpo() });
      if (meu === pedido.current) setPrevia(r);
    } catch (erro) {
      if (meu === pedido.current) setFalha(erro.message);
    } finally {
      if (meu === pedido.current) setOcupado(null);
    }
  }

  async function confirmar() {
    setFalha(null);
    setOcupado('Transferindo…');
    try {
      const r = await api('/transferencias', { metodo: 'POST', corpo: { ...corpo(), assinatura: previa.assinatura } });
      setResultado(r);
      setPrevia(null);
      setTexto(''); setObservacao('');
      setVersao((v) => v + 1);
    } catch (erro) {
      setFalha(erro.message);
      // Os aparelhos mudaram desde a prévia: mostra a prévia nova.
      if (erro.status === 409) {
        try { setPrevia(await api('/transferencias/previa', { metodo: 'POST', corpo: corpo() })); } catch { /* mantém a mensagem */ }
      }
    } finally {
      setOcupado(null);
    }
  }

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Transferir aparelhos</h1>
          <div className="sub">Muda aparelhos de filial, com registro de quem transferiu, quando e por quê.</div>
        </div>
        <Link to="/aparelhos" className="btn secundario">Ver aparelhos</Link>
      </div>

      <div className="cartao">
        <h2>1. Aparelhos e destino</h2>
        <form onSubmit={conferir}>
          <Campo
            rotulo="IMEIs ou números de série"
            ajuda="Um por linha, ou separados por espaço, vírgula ou ponto e vírgula. Pode colar direto da planilha, inclusive a coluna “NS: … IMEI: …”."
          >
            <textarea
              className="mono"
              rows={8}
              value={texto}
              onChange={(e) => mudou(setTexto)(e.target.value)}
              placeholder={'357884919055208\nRXGL709G6YP'}
              autoFocus
            />
          </Campo>
          <div className="linha">
            <Campo rotulo="Filial de destino">
              <SeletorFilial valor={destino} aoMudar={mudou(setDestino)} todas={false} somenteAtivas obrigatorio />
            </Campo>
            <Campo rotulo="Motivo (opcional)">
              <input value={observacao} onChange={(e) => mudou(setObservacao)(e.target.value)} maxLength={500} placeholder="Ex.: remanejamento de frota" />
            </Campo>
          </div>
          <Aviso>{falha}</Aviso>
          <div className="botoes" style={{ justifyContent: 'flex-start' }}>
            <button type="submit" className="btn" disabled={Boolean(ocupado)}>
              {ocupado === 'Conferindo os aparelhos…' ? 'Conferindo…' : 'Conferir'}
            </button>
          </div>
        </form>
      </div>

      {previa && (
        <div className="cartao">
          <h2>2. Prévia: confira antes de transferir para {previa.destino.nome}</h2>
          <Indicadores itens={[
            ['Serão transferidos', previa.mover.length],
            ['Já estão no destino', previa.no_destino.length],
            ['Com problema', previa.erros.length],
            ['Repetidos na lista', previa.repetidos],
          ]}
          />
          <Secao titulo="Com problema (não serão transferidos)" itens={previa.erros} aberta colunas={[COL.item, COL.motivo]} />
          <Secao titulo={`Serão transferidos para ${previa.destino.nome}`} itens={previa.mover} aberta colunas={[COL.imei, COL.serial, COL.modelo, COL.situacao, COL.origem]} />
          <Secao titulo="Já estão no destino (nada muda)" itens={previa.no_destino} colunas={[COL.imei, COL.serial, COL.modelo, COL.situacao]} />
          <div className="botoes" style={{ marginTop: 16 }}>
            {previa.mover.length === 0 && <span className="suave" style={{ alignSelf: 'center' }}>Nenhum aparelho da lista pode ser transferido.</span>}
            <button type="button" className="btn" onClick={confirmar} disabled={Boolean(ocupado) || previa.mover.length === 0}>
              {ocupado === 'Transferindo…' ? 'Transferindo…' : `Transferir ${previa.mover.length} aparelho(s)`}
            </button>
          </div>
        </div>
      )}

      {resultado && (
        <div className="cartao">
          <h2>Transferência concluída</h2>
          <Aviso tipo="sucesso">
            {resultado.mover.length} aparelho(s) transferido(s) para {resultado.destino.nome}
            {resultado.erros.length ? `; ${resultado.erros.length} item(ns) com problema não foram transferidos` : ''}.
          </Aviso>
          <Secao titulo="Transferidos" itens={resultado.mover} colunas={[COL.imei, COL.serial, COL.modelo, COL.origem]} />
          <Secao titulo="Com problema (não transferidos)" itens={resultado.erros} aberta colunas={[COL.item, COL.motivo]} />
        </div>
      )}

      <Historico versao={versao} />
    </>
  );
}
