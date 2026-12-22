// Relatório de descontos registrados nas devoluções, para o RH lançar na folha.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatarData, formatarReais, MOTIVOS_DESCONTO, qs } from '../api.js';
import { Aviso, Campo, Carregando, Imei, Paginacao, SeletorFilial, Selo, useCarregar } from '../componentes.jsx';
import { useSessao } from '../App.jsx';

const POR_PAGINA = 50;

export default function Descontos() {
  const { usuario } = useSessao();
  const restrito = Boolean(usuario.filial_id) && usuario.perfil !== 'admin';
  const [filtro, setFiltro] = useState({ filial_id: '', de: '', ate: '', motivo: '', q: '' });
  const [pagina, setPagina] = useState(1);
  const mudar = (campo) => (v) => { setFiltro((f) => ({ ...f, [campo]: typeof v === 'string' ? v : v.target.value })); setPagina(1); };

  const filtros = {
    filial_id: filtro.filial_id, de: filtro.de, ate: filtro.ate, motivo: filtro.motivo, q: filtro.q.trim(),
  };
  const { dados, erro, carregando } = useCarregar(`/descontos${qs({ ...filtros, pagina, por_pagina: POR_PAGINA })}`);
  const itens = dados?.itens || [];
  const periodoInvalido = filtro.de && filtro.ate && filtro.de > filtro.ate;

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Descontos</h1>
          <div className="sub">Descontos registrados na devolução dos aparelhos, para o RH lançar na folha.</div>
        </div>
        <a className="btn" href={`/api/descontos/exportar${qs(filtros)}`} download>Exportar planilha</a>
      </div>

      <div className="filtros">
        <Campo rotulo="Filial">
          <SeletorFilial valor={filtro.filial_id} aoMudar={mudar('filial_id')} desabilitado={restrito} />
        </Campo>
        <Campo rotulo="Devolução de">
          <input type="date" value={filtro.de} onChange={mudar('de')} />
        </Campo>
        <Campo rotulo="até">
          <input type="date" value={filtro.ate} onChange={mudar('ate')} />
        </Campo>
        <Campo rotulo="Motivo">
          <select value={filtro.motivo} onChange={mudar('motivo')}>
            <option value="">Todos</option>
            {Object.entries(MOTIVOS_DESCONTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Campo>
        <Campo rotulo="Buscar">
          <input type="search" value={filtro.q} onChange={mudar('q')} placeholder="Nome ou matrícula" />
        </Campo>
      </div>

      {periodoInvalido && <Aviso tipo="alerta">A data inicial é posterior à final.</Aviso>}
      <Aviso>{erro}</Aviso>

      {dados && (
        <div className="indicadores">
          <div className="indicador"><div className="rotulo">Descontos</div><div className="valor">{dados.total}</div></div>
          <div className="indicador"><div className="rotulo">Valor total</div><div className="valor">{formatarReais(dados.soma)}</div></div>
        </div>
      )}

      {carregando && !dados ? <Carregando /> : dados && (
        <div className="tabela-wrap">
          {itens.length === 0 ? (
            <div className="vazio">Nenhum desconto encontrado com estes filtros.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Devolução</th>
                  <th>Colaborador</th>
                  <th>Filial</th>
                  <th>Aparelho</th>
                  <th>Motivo</th>
                  <th className="num">Valor</th>
                  <th>Termo de devolução</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((d) => (
                  <tr key={d.vinculo_id}>
                    <td><Link to={`/vinculos/${d.vinculo_id}`}>{formatarData(d.data_devolucao)}</Link></td>
                    <td>
                      <Link to={`/colaboradores/${d.colaborador_id}`}>{d.colaborador_nome}</Link>
                      <div className="suave pequeno">
                        Matrícula {d.matricula}{!d.colaborador_ativo && ' · desligado'}
                      </div>
                    </td>
                    <td>{d.filial_nome}</td>
                    <td>
                      <Link to={`/aparelhos/${d.aparelho_id}`}><Imei valor={d.imei} /></Link>
                      {d.modelo && <div className="suave pequeno">{d.modelo}</div>}
                    </td>
                    <td>
                      {MOTIVOS_DESCONTO[d.desconto_motivo] || d.desconto_motivo}
                      {d.desconto_descricao && <div className="suave pequeno">{d.desconto_descricao}</div>}
                    </td>
                    <td className="num">
                      <strong>{formatarReais(d.desconto_valor)}</strong>
                      {d.desconto_corrigido_em && <div><Selo tipo="info">Corrigido</Selo></div>}
                    </td>
                    <td>
                      {d.termo_numero ? (
                        <>
                          {d.termo_numero}{' '}
                          {d.termo_assinado ? <Selo tipo="sucesso">Assinado</Selo> : <Selo tipo="alerta">Sem assinatura</Selo>}
                        </>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Paginacao total={dados.total} pagina={pagina} porPagina={POR_PAGINA} aoMudar={setPagina} />
        </div>
      )}
    </>
  );
}
