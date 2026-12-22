import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSessao } from '../App.jsx';
import { formatarData, formatarDataHora, formatarReais, MOTIVOS_DESCONTO } from '../api.js';
import { Aviso, Carregando, Imei, Selo, useCarregar } from '../componentes.jsx';
import { ModalColaborador } from './Colaboradores.jsx';

export default function ColaboradorDetalhe() {
  const { id } = useParams();
  const { podeEditar } = useSessao();
  const { dados, erro, carregando, recarregar } = useCarregar(`/colaboradores/${id}`);
  const [editando, setEditando] = useState(false);
  const [mensagem, setMensagem] = useState(null);

  if (carregando && !dados) return <Carregando />;
  if (!dados) {
    return (
      <>
        <div className="cabecalho"><h1>Colaborador</h1></div>
        <Aviso>{erro || 'Colaborador não encontrado.'}</Aviso>
        <Link to="/colaboradores">Voltar para colaboradores</Link>
      </>
    );
  }

  const c = dados;
  const historico = c.historico || [];
  const ativos = historico.filter((v) => v.status === 'ativo');

  return (
    <>
      <div className="cabecalho">
        <div>
          <div className="pequeno"><Link to="/colaboradores">Colaboradores</Link></div>
          <h1>{c.nome}</h1>
          <div className="sub">Matrícula {c.matricula} · {c.filial_codigo} – {c.filial_nome}</div>
        </div>
        {podeEditar && (
          <div className="botoes">
            <button type="button" className="btn secundario" onClick={() => { setMensagem(null); setEditando(true); }}>
              Editar
            </button>
            {c.ativo && (
              <Link className="btn" to={`/vinculos/novo?colaborador_id=${c.id}`}>Entregar aparelho</Link>
            )}
          </div>
        )}
      </div>

      <Aviso tipo="sucesso">{mensagem}</Aviso>
      <Aviso>{erro}</Aviso>
      {podeEditar && c.ativo && ativos.length > 0 && (
        <Aviso tipo="alerta">
          Este colaborador já está com {ativos.length === 1 ? 'um aparelho' : `${ativos.length} aparelhos`}.
          A entrega de mais um aparelho exige justificativa.
        </Aviso>
      )}
      {!c.ativo && ativos.length > 0 && (
        <Aviso tipo="alerta">
          Colaborador desligado com {ativos.length === 1 ? 'aparelho em uso' : `${ativos.length} aparelhos em uso`}: recolha e registre a devolução.
        </Aviso>
      )}
      {!c.ativo && ativos.length === 0 && (
        <Aviso tipo="info">Colaborador inativo: não pode receber aparelho.</Aviso>
      )}

      <div className="cartao">
        <h2>Dados do colaborador</h2>
        <dl className="detalhes">
          <dt>Matrícula</dt>
          <dd className="mono">{c.matricula}</dd>
          <dt>Nome</dt>
          <dd>{c.nome}</dd>
          <dt>CPF</dt>
          <dd className="mono">{c.cpf_mascarado || <span className="suave">Não informado</span>}</dd>
          <dt>Função</dt>
          <dd>{c.funcao || <span className="suave">—</span>}</dd>
          <dt>Filial</dt>
          <dd>{c.filial_codigo} – {c.filial_nome}</dd>
          <dt>Situação</dt>
          <dd>
            {c.ativo ? <Selo tipo="sucesso">Ativo</Selo> : <Selo>Inativo</Selo>}
            {!c.ativo && c.desligado_em && <span className="suave"> desde {formatarDataHora(c.desligado_em)}</span>}
          </dd>
          <dt>Aparelhos em uso</dt>
          <dd>
            {ativos.length === 0 ? <span className="suave">Nenhum</span> : ativos.map((v) => (
              <div key={v.id}><Link to={`/aparelhos/${v.aparelho_id}`}><Imei valor={v.aparelho_imei} /></Link></div>
            ))}
          </dd>
          <dt>Cadastrado em</dt>
          <dd>{formatarDataHora(c.criado_em)}</dd>
          <dt>Atualizado em</dt>
          <dd>{formatarDataHora(c.atualizado_em)}</dd>
        </dl>
      </div>

      <div className="cartao">
        <h2>Histórico de aparelhos</h2>
        {historico.length === 0 ? (
          <div className="vazio">Este colaborador ainda não recebeu nenhum aparelho.</div>
        ) : (
          <div className="tabela-wrap">
            <table>
              <thead>
                <tr>
                  <th>IMEI</th>
                  <th>Filial</th>
                  <th>Entrega</th>
                  <th>Devolução</th>
                  <th>Desconto</th>
                  <th>Status</th>
                  <th className="acoes" aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {historico.map((v) => (
                  <tr key={v.id}>
                    <td><Link to={`/aparelhos/${v.aparelho_id}`}><Imei valor={v.aparelho_imei} /></Link></td>
                    <td>{v.filial_nome}</td>
                    <td>{formatarData(v.data_entrega)}</td>
                    <td>{formatarData(v.data_devolucao)}</td>
                    <td>
                      {v.desconto_valor ? (
                        <>{formatarReais(v.desconto_valor)}<div className="suave pequeno">{MOTIVOS_DESCONTO[v.desconto_motivo]}</div></>
                      ) : <span className="suave">—</span>}
                    </td>
                    <td>{v.status === 'ativo' ? <Selo tipo="info">Ativo</Selo> : <Selo>Encerrado</Selo>}</td>
                    <td className="acoes"><Link to={`/vinculos/${v.id}`}>Ver vínculo</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editando && (
        <ModalColaborador
          id={c.id}
          aoFechar={() => setEditando(false)}
          aoSalvar={(salvo) => {
            setEditando(false);
            setMensagem(`Colaborador ${salvo.nome} atualizado.`);
            recarregar();
          }}
        />
      )}
    </>
  );
}
