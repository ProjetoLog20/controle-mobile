import { Link } from 'react-router-dom';
import { formatarData, qs } from '../api.js';
import { Aviso, Carregando, Imei, Selo, useCarregar } from '../componentes.jsx';
import { useSessao } from '../App.jsx';

// Links para as listas já filtradas (as telas de lista leem estes parâmetros da URL).
const linkAparelhos = (filialId, situacao) => `/aparelhos${qs({ filial_id: filialId, situacao })}`;
const linkColaboradores = (filialId, semAparelho = false) =>
  `/colaboradores${qs({ filial_id: filialId, ativo: 'true', com_aparelho: semAparelho ? 'false' : '' })}`;
const linkPendentes = (filialId) => `/termos${qs({ filial_id: filialId, assinado: 'false' })}`;

// Número que vira link só quando há algo a mostrar.
function Numero({ valor, para }) {
  if (!valor) return <span className="suave">0</span>;
  return <Link to={para}>{valor}</Link>;
}

function Indicador({ rotulo, valor, para }) {
  return (
    <div className="indicador">
      <div className="rotulo">{rotulo}</div>
      <div className="valor">{para ? <Link to={para} style={{ color: 'inherit' }}>{valor ?? 0}</Link> : (valor ?? 0)}</div>
    </div>
  );
}

function AvisoModelo() {
  const { dados } = useCarregar('/modelo-termo');
  if (!dados?.modelo || String(dados.modelo.empresa_nome || '').trim()) return null;
  return (
    <Aviso tipo="alerta">
      Os dados da empresa ainda não foram preenchidos no <Link to="/modelo-termo">Modelo do termo</Link>.
      Eles aparecem nos termos de responsabilidade e de devolução: preencha antes de gerar os primeiros termos.
    </Aviso>
  );
}

export default function Painel() {
  const { usuario, ehAdmin, podeEditar } = useSessao();
  const { dados, erro, carregando } = useCarregar('/painel');

  const totais = dados?.totais || {};
  const filiais = dados?.filiais || [];
  const recentes = dados?.recentes || [];
  // Usuário restrito a uma filial: os links dos indicadores já levam a filial dele.
  const filialUsuario = usuario.perfil !== 'admin' && usuario.filial_id ? usuario.filial_id : '';

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Painel</h1>
          <div className="sub">{usuario.filial_nome ? `Filial ${usuario.filial_nome}` : 'Todas as filiais ativas'}</div>
        </div>
        {podeEditar && <Link className="btn" to="/vinculos/novo">Novo vínculo</Link>}
      </div>

      {ehAdmin && <AvisoModelo />}
      <Aviso>{erro}</Aviso>

      {carregando && !dados ? <Carregando /> : dados && (
        <>
          <div className="indicadores">
            <Indicador rotulo="Disponíveis" valor={totais.disponivel} para={linkAparelhos(filialUsuario, 'disponivel')} />
            <Indicador rotulo="Em uso" valor={totais.em_uso} para={linkAparelhos(filialUsuario, 'em_uso')} />
            <Indicador rotulo="Em manutenção" valor={totais.manutencao} para={linkAparelhos(filialUsuario, 'manutencao')} />
            <Indicador rotulo="Colaboradores sem aparelho" valor={totais.colaboradores_sem_aparelho} para={linkColaboradores(filialUsuario, true)} />
            <Indicador rotulo="Termos aguardando assinatura" valor={totais.termos_pendentes} para={linkPendentes(filialUsuario)} />
          </div>

          <div className="cartao" style={{ padding: 0 }}>
            <h2 style={{ padding: '16px 18px 0' }}>Por filial</h2>
            {filiais.length === 0 ? (
              <div className="vazio">Nenhuma filial ativa cadastrada.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Filial</th>
                      <th className="num">Disponível</th>
                      <th className="num">Em uso</th>
                      <th className="num">Manutenção</th>
                      <th className="num">Baixado</th>
                      <th className="num">Colaboradores</th>
                      <th className="num">Sem aparelho</th>
                      <th className="num">Termos pendentes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filiais.map((f) => (
                      <tr key={f.id}>
                        <td>{f.codigo} – {f.nome}</td>
                        <td className="num"><Numero valor={f.disponivel} para={linkAparelhos(f.id, 'disponivel')} /></td>
                        <td className="num"><Numero valor={f.em_uso} para={linkAparelhos(f.id, 'em_uso')} /></td>
                        <td className="num"><Numero valor={f.manutencao} para={linkAparelhos(f.id, 'manutencao')} /></td>
                        <td className="num"><Numero valor={f.baixado} para={linkAparelhos(f.id, 'baixado')} /></td>
                        <td className="num"><Numero valor={f.colaboradores} para={linkColaboradores(f.id)} /></td>
                        <td className="num"><Numero valor={f.colaboradores_sem_aparelho} para={linkColaboradores(f.id, true)} /></td>
                        <td className="num"><Numero valor={f.termos_pendentes} para={linkPendentes(f.id)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="cartao" style={{ padding: 0 }}>
            <div className="cabecalho" style={{ padding: '16px 18px 0', marginBottom: 8 }}>
              <h2 style={{ margin: 0 }}>Movimentações recentes</h2>
              <Link to="/vinculos">Ver todos os vínculos</Link>
            </div>
            {recentes.length === 0 ? (
              <div className="vazio">Nenhuma entrega ou devolução registrada ainda.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Movimento</th>
                      <th>Data</th>
                      <th>Colaborador</th>
                      <th>Aparelho (IMEI)</th>
                      <th>Filial</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {recentes.map((v) => {
                      const devolvido = v.status === 'encerrado';
                      return (
                        <tr key={v.id}>
                          <td>{devolvido ? <Selo tipo="neutro">Devolução</Selo> : <Selo tipo="info">Entrega</Selo>}</td>
                          <td>{formatarData(devolvido ? v.data_devolucao : v.data_entrega)}</td>
                          <td>{v.colaborador_nome}</td>
                          <td><Imei valor={v.aparelho_imei} /></td>
                          <td>{v.filial_nome}</td>
                          <td className="acoes"><Link to={`/vinculos/${v.id}`}>Abrir</Link></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
