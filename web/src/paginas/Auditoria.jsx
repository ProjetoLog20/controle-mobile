import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatarDataHora, qs } from '../api.js';
import { Aviso, Campo, Carregando, Paginacao, useAtrasado, useCarregar } from '../componentes.jsx';

const POR_PAGINA = 50;

const ENTIDADES = {
  filial: 'Filial',
  aparelho: 'Aparelho',
  colaborador: 'Colaborador',
  vinculo: 'Vínculo',
  termo: 'Termo',
  usuario: 'Usuário',
  modelo_termo: 'Modelo do termo',
};

const ACOES = {
  criar: 'Criou',
  alterar: 'Alterou',
  excluir: 'Excluiu',
  entregar: 'Entregou aparelho',
  devolver: 'Registrou devolução',
  baixar: 'Baixou termo',
  baixar_assinado: 'Baixou cópia assinada',
  enviar_assinado: 'Enviou cópia assinada',
  substituir_assinado: 'Substituiu cópia assinada',
  regerar: 'Regerou termo',
  login: 'Entrou no sistema',
  trocar_senha: 'Trocou a senha',
  redefinir_senha: 'Redefiniu a senha',
};

// Telas de detalhe existentes para abrir o registro.
const ROTAS_DETALHE = { aparelho: '/aparelhos', colaborador: '/colaboradores', vinculo: '/vinculos' };

function textoDetalhes(detalhes) {
  if (detalhes == null || detalhes === '') return '';
  if (typeof detalhes === 'string') {
    try { return JSON.stringify(JSON.parse(detalhes)); } catch { return detalhes; }
  }
  return JSON.stringify(detalhes);
}

function Detalhes({ valor }) {
  const [aberto, setAberto] = useState(false);
  const compacto = textoDetalhes(valor);
  if (!compacto) return <span className="suave">—</span>;
  const curto = compacto.length <= 90;
  if (aberto) {
    let formatado = compacto;
    try { formatado = JSON.stringify(JSON.parse(compacto), null, 2); } catch { /* texto simples */ }
    return (
      <div>
        <pre className="mono pequeno" style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxWidth: 520 }}>{formatado}</pre>
        <button type="button" className="btn link pequeno" onClick={() => setAberto(false)}>Recolher</button>
      </div>
    );
  }
  return (
    <div style={{ maxWidth: 520 }}>
      <span className="mono pequeno" style={{ wordBreak: 'break-word' }}>{curto ? compacto : `${compacto.slice(0, 90)}…`}</span>
      {!curto && (
        <>
          {' '}
          <button type="button" className="btn link pequeno" onClick={() => setAberto(true)}>Expandir</button>
        </>
      )}
    </div>
  );
}

function Registro({ entidade, id, acao }) {
  const nome = ENTIDADES[entidade] || entidade;
  if (!id) return <>{nome}</>;
  const base = ROTAS_DETALHE[entidade];
  if (base && acao !== 'excluir') return <Link to={`${base}/${id}`}>{nome} #{id}</Link>;
  return <>{nome} #{id}</>;
}

export default function Auditoria() {
  const [busca, setBusca] = useState('');
  const [entidade, setEntidade] = useState('');
  const q = useAtrasado(busca.trim());

  // A página vale só para a combinação de filtros em que foi escolhida:
  // filtro mudou, volta para a página 1 (sem pedir a página antiga à API).
  const chave = `${q}|${entidade}`;
  const [paginaEscolhida, setPaginaEscolhida] = useState({ chave, n: 1 });
  const pagina = paginaEscolhida.chave === chave ? paginaEscolhida.n : 1;
  const setPagina = (n) => setPaginaEscolhida({ chave, n });

  const { dados, erro, carregando } = useCarregar(
    `/auditoria${qs({ q, entidade, pagina, por_pagina: POR_PAGINA })}`,
  );
  const itens = dados?.itens || [];

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Auditoria</h1>
          <div className="sub">Quem fez o quê e quando. Registros só de leitura.</div>
        </div>
      </div>

      <div className="filtros">
        <Campo rotulo="Buscar">
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Usuário, ação, nº do registro ou detalhe"
          />
        </Campo>
        <Campo rotulo="Registro">
          <select value={entidade} onChange={(e) => setEntidade(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(ENTIDADES).map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
          </select>
        </Campo>
      </div>

      <Aviso>{erro}</Aviso>

      {carregando && !dados ? <Carregando /> : (
        <div className="tabela-wrap" style={carregando ? { opacity: 0.6 } : undefined}>
          {itens.length === 0 ? (
            <div className="vazio">{q || entidade ? 'Nenhum registro encontrado com esses filtros.' : 'Nenhum registro de auditoria ainda.'}</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Data/hora</th>
                  <th>Usuário</th>
                  <th>Ação</th>
                  <th>Registro</th>
                  <th>Detalhes</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((a) => (
                  <tr key={a.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatarDataHora(a.criado_em)}</td>
                    <td>
                      {a.usuario_login || <span className="suave">—</span>}
                      {a.usuario_portal && <div className="suave pequeno">Portal: {a.usuario_portal}</div>}
                    </td>
                    <td>{ACOES[a.acao] || a.acao}</td>
                    <td style={{ whiteSpace: 'nowrap' }}><Registro entidade={a.entidade} id={a.entidade_id} acao={a.acao} /></td>
                    <td><Detalhes valor={a.detalhes} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Paginacao total={dados?.total || 0} pagina={pagina} porPagina={POR_PAGINA} aoMudar={setPagina} />
        </div>
      )}
    </>
  );
}
