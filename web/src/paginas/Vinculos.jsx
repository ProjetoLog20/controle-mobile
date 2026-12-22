import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { qs, formatarData } from '../api.js';
import {
  useCarregar, useAtrasado, Aviso, Carregando, Campo, Selo, Paginacao, SeletorFilial, Imei,
} from '../componentes.jsx';
import { useSessao } from '../App.jsx';

const POR_PAGINA = 50;

// Valor do filtro de status na URL: ausente = ativos; "encerrado"; "todos".
const OPCOES_STATUS = [
  { valor: '', rotulo: 'Ativos' },
  { valor: 'encerrado', rotulo: 'Encerrados' },
  { valor: 'todos', rotulo: 'Todos' },
];

export default function Vinculos() {
  const { usuario, podeEditar } = useSessao();
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();

  const restrito = Boolean(usuario.filial_id) && usuario.perfil !== 'admin';
  const status = params.get('status') || '';
  const filial = restrito ? String(usuario.filial_id) : (params.get('filial_id') || '');
  const q = params.get('q') || '';
  const pagina = Math.max(1, Number(params.get('pagina')) || 1);

  const [busca, setBusca] = useState(q);
  const buscaAtrasada = useAtrasado(busca);

  // Atualiza um filtro na URL e volta para a página 1.
  function mudarFiltro(nome, valor) {
    setParams((atual) => {
      const p = new URLSearchParams(atual);
      if (valor) p.set(nome, valor);
      else p.delete(nome);
      p.delete('pagina');
      return p;
    }, { replace: true });
  }

  function mudarPagina(nova) {
    setParams((atual) => {
      const p = new URLSearchParams(atual);
      if (nova > 1) p.set('pagina', String(nova));
      else p.delete('pagina');
      return p;
    });
  }

  // Leva a busca digitada para a URL só depois da pausa na digitação.
  useEffect(() => {
    const termo = buscaAtrasada.trim();
    if (termo !== q) mudarFiltro('q', termo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buscaAtrasada]);

  // Se a URL mudar por fora (voltar do navegador), o campo acompanha.
  useEffect(() => {
    if (q !== buscaAtrasada.trim()) setBusca(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const caminho = `/vinculos${qs({
    status: status === 'todos' ? '' : (status || 'ativo'),
    filial_id: filial,
    q,
    pagina,
    por_pagina: POR_PAGINA,
  })}`;
  const { dados, erro, carregando } = useCarregar(caminho);
  const itens = dados?.itens || [];

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Vínculos</h1>
          <div className="sub">Entregas e devoluções de aparelhos aos colaboradores.</div>
        </div>
        {podeEditar && (
          <Link className="btn" to="/vinculos/novo">Novo vínculo</Link>
        )}
      </div>

      <div className="filtros">
        <Campo rotulo="Status">
          <select value={status} onChange={(e) => mudarFiltro('status', e.target.value)}>
            {OPCOES_STATUS.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
          </select>
        </Campo>
        <Campo rotulo="Filial">
          <SeletorFilial
            valor={filial}
            aoMudar={(v) => mudarFiltro('filial_id', v)}
            todas={!restrito}
            desabilitado={restrito}
          />
        </Campo>
        <Campo rotulo="Buscar">
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="IMEI, nome ou matrícula"
            maxLength={100}
          />
        </Campo>
      </div>

      <Aviso>{erro}</Aviso>

      <div className="tabela-wrap">
        {carregando && !dados ? (
          <Carregando />
        ) : itens.length === 0 ? (
          !erro && <div className="vazio">Nenhum vínculo encontrado com estes filtros.</div>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>IMEI</th>
                  <th>Colaborador</th>
                  <th>Filial</th>
                  <th>Entrega</th>
                  <th>Devolução</th>
                  <th>Termo de entrega</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody style={carregando ? { opacity: 0.6 } : undefined}>
                {itens.map((v) => (
                  <tr
                    key={v.id}
                    style={{ cursor: 'pointer' }}
                    onClick={(e) => { if (!e.target.closest('a, button')) navegar(`/vinculos/${v.id}`); }}
                  >
                    <td><Link to={`/vinculos/${v.id}`}><Imei valor={v.aparelho_imei} /></Link></td>
                    <td>
                      {v.colaborador_nome}
                      <div className="suave pequeno">
                        Matrícula {v.colaborador_matricula}
                        {v.colaborador_funcao ? ` · ${v.colaborador_funcao}` : ''}
                      </div>
                    </td>
                    <td>{v.filial_nome}</td>
                    <td>{formatarData(v.data_entrega)}</td>
                    <td>{v.data_devolucao ? formatarData(v.data_devolucao) : '—'}</td>
                    <td>
                      {v.termo_entrega_id ? (
                        <>
                          <span className="mono">{v.termo_entrega_numero}</span>{' '}
                          {v.termo_entrega_assinado
                            ? <Selo tipo="sucesso">Assinado</Selo>
                            : <Selo tipo="alerta">Pendente</Selo>}{' '}
                          <a
                            href={`/api/termos/${v.termo_entrega_id}/pdf`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="pequeno"
                          >
                            PDF
                          </a>
                        </>
                      ) : '—'}
                    </td>
                    <td>
                      {v.status === 'ativo'
                        ? <Selo tipo="info">Ativo</Selo>
                        : <Selo tipo="neutro">Encerrado</Selo>}
                      {v.justificativa_excecao && (
                        <>
                          {' '}
                          <span title={v.justificativa_excecao}><Selo tipo="alerta">Exceção</Selo></span>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Paginacao total={dados.total} pagina={pagina} porPagina={POR_PAGINA} aoMudar={mudarPagina} />
          </>
        )}
      </div>
    </>
  );
}
