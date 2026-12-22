import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatarData, formatarDataHora } from '../api.js';
import { Aviso, Carregando, Imei, Selo, SeloSituacao, useCarregar } from '../componentes.jsx';
import { useSessao } from '../App.jsx';
import { ModalAparelho } from './Aparelhos.jsx';

export default function AparelhoDetalhe() {
  const { id } = useParams();
  const { podeEditar, ehAdmin } = useSessao();
  const { dados: aparelho, erro, carregando, recarregar } = useCarregar(`/aparelhos/${encodeURIComponent(id)}`);
  const [editando, setEditando] = useState(false);
  const [aviso, setAviso] = useState(null);

  async function aoSalvar() {
    setEditando(false);
    setAviso('Aparelho atualizado.');
    await recarregar();
  }

  const voltar = <Link to="/aparelhos">← Voltar para aparelhos</Link>;

  if (carregando && !aparelho) return <Carregando />;
  if (!aparelho) {
    return (
      <>
        <Aviso>{erro || 'Aparelho não encontrado.'}</Aviso>
        {voltar}
      </>
    );
  }

  const historico = aparelho.historico || [];
  const ativo = historico.find((v) => v.status === 'ativo');

  return (
    <>
      <div style={{ marginBottom: 12 }}>{voltar}</div>
      <div className="cabecalho">
        <div>
          <h1>Aparelho <Imei valor={aparelho.imei} /></h1>
          <div className="sub">{aparelho.filial_codigo} – {aparelho.filial_nome}</div>
        </div>
        <div className="botoes">
          {podeEditar && aparelho.situacao === 'disponivel' && (
            <Link className="btn" to={`/vinculos/novo?aparelho_id=${aparelho.id}`}>Entregar a um colaborador</Link>
          )}
          {ehAdmin && aparelho.situacao !== 'em_uso' && (
            <Link className="btn secundario" to={`/transferencias?itens=${aparelho.imei}`}>Transferir</Link>
          )}
          {podeEditar && (
            <button type="button" className="btn secundario" onClick={() => { setAviso(null); setEditando(true); }}>
              Editar
            </button>
          )}
        </div>
      </div>

      <Aviso tipo="sucesso">{aviso}</Aviso>
      <Aviso>{erro}</Aviso>

      <div className="cartao">
        <h2>Dados do aparelho</h2>
        <dl className="detalhes">
          <dt>IMEI</dt>
          <dd><Imei valor={aparelho.imei} /></dd>
          <dt>Número de série</dt>
          <dd className="mono">{aparelho.serial || <span className="suave">não informado</span>}</dd>
          <dt>Modelo</dt>
          <dd>{aparelho.modelo || <span className="suave">não informado</span>}</dd>
          <dt>Filial</dt>
          <dd>{aparelho.filial_codigo} – {aparelho.filial_nome}</dd>
          <dt>Situação</dt>
          <dd><SeloSituacao situacao={aparelho.situacao} /></dd>
          {aparelho.situacao === 'em_uso' && (
            <>
              <dt>Com</dt>
              <dd>
                {ativo ? (
                  <>
                    <Link to={`/colaboradores/${ativo.colaborador_id}`}>{ativo.colaborador_nome}</Link>
                    {ativo.colaborador_matricula && <span className="suave"> · matrícula {ativo.colaborador_matricula}</span>}
                    {' · '}
                    <Link to={`/vinculos/${ativo.id}`}>ver vínculo ativo</Link>
                    <span className="suave"> (desde {formatarData(ativo.data_entrega)})</span>
                  </>
                ) : <span className="suave">Vínculo ativo não encontrado.</span>}
              </dd>
            </>
          )}
          <dt>Observação</dt>
          <dd style={{ whiteSpace: 'pre-wrap' }}>{aparelho.observacao || <span className="suave">—</span>}</dd>
          <dt>Cadastrado em</dt>
          <dd>{formatarDataHora(aparelho.criado_em)}</dd>
          <dt>Atualizado em</dt>
          <dd>{formatarDataHora(aparelho.atualizado_em)}</dd>
        </dl>
      </div>

      <div className="cartao">
        <h2>Histórico de vínculos</h2>
        {historico.length === 0 ? (
          <div className="vazio">Este aparelho ainda não foi entregue a nenhum colaborador.</div>
        ) : (
          <div className="tabela-wrap">
            <table>
              <thead>
                <tr>
                  <th>Colaborador</th>
                  <th>Filial</th>
                  <th>Entrega</th>
                  <th>Devolução</th>
                  <th>Estado na entrega</th>
                  <th>Estado na devolução</th>
                  <th>Status</th>
                  <th className="acoes" aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {historico.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <Link to={`/colaboradores/${v.colaborador_id}`}>{v.colaborador_nome}</Link>
                      {v.colaborador_matricula && <div className="suave pequeno">Matrícula {v.colaborador_matricula}</div>}
                    </td>
                    <td>{v.filial_nome}</td>
                    <td>{formatarData(v.data_entrega)}</td>
                    <td>{formatarData(v.data_devolucao)}</td>
                    <td className="suave">{v.estado_entrega || '—'}</td>
                    <td className="suave">{v.estado_devolucao || '—'}</td>
                    <td>
                      {v.status === 'ativo' ? <Selo tipo="info">Ativo</Selo> : <Selo tipo="neutro">Encerrado</Selo>}
                    </td>
                    <td className="acoes">
                      <Link to={`/vinculos/${v.id}`}>Ver vínculo</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="cartao">
        <h2>Transferências entre filiais</h2>
        {(aparelho.transferencias || []).length === 0 ? (
          <div className="vazio">Este aparelho nunca mudou de filial.</div>
        ) : (
          <div className="tabela-wrap">
            <table>
              <thead><tr><th>Data</th><th>De</th><th>Para</th><th>Por</th><th>Motivo</th></tr></thead>
              <tbody>
                {aparelho.transferencias.map((t) => (
                  <tr key={t.transferencia_id}>
                    <td>{formatarDataHora(t.criado_em)}</td>
                    <td>{t.origem_nome}</td>
                    <td>{t.destino_nome}</td>
                    <td>{t.usuario_nome || '—'}</td>
                    <td className="suave">{t.observacao || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editando && (
        <ModalAparelho aparelho={aparelho} aoFechar={() => setEditando(false)} aoSalvar={aoSalvar} />
      )}
    </>
  );
}
