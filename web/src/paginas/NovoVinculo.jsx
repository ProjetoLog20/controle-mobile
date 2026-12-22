import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs, hojeIso, SITUACOES } from '../api.js';
import {
  useCarregar, useAtrasado, Aviso, Carregando, Campo, Selo, Imei,
} from '../componentes.jsx';
import { useSessao } from '../App.jsx';

const LIMITE_LISTA = 200;

const PASSOS = [
  { id: 'filial', rotulo: 'Filial' },
  { id: 'aparelho', rotulo: 'Aparelho' },
  { id: 'colaborador', rotulo: 'Colaborador' },
  { id: 'confirmar', rotulo: 'Confirmar' },
];

const FORMULARIO_VAZIO = {
  data_entrega: '',
  estado_entrega: '',
  acessorios: '',
  observacao_entrega: '',
  justificativa_excecao: '',
};

function proximoPasso({ filial, aparelho, colaborador }) {
  if (!filial) return 'filial';
  if (!aparelho) return 'aparelho';
  if (!colaborador) return 'colaborador';
  return 'confirmar';
}

function textoFilial(f) {
  if (!f) return '';
  return f.codigo ? `${f.codigo} – ${f.nome}` : f.nome;
}

// Passo 1: escolha da filial (só filiais ativas).
function EscolherFilial({ escolhida, aoEscolher }) {
  const { dados, erro, carregando } = useCarregar('/filiais?ativas=true');
  if (carregando && !dados) return <Carregando />;
  const filiais = dados || [];
  return (
    <>
      <Aviso>{erro}</Aviso>
      {!erro && filiais.length === 0 ? (
        <div className="vazio">Nenhuma filial ativa cadastrada.</div>
      ) : (
        <div className="lista-escolha">
          {filiais.map((f) => (
            <button
              type="button"
              key={f.id}
              className={escolhida?.id === f.id ? 'escolhido' : undefined}
              onClick={() => aoEscolher({ id: f.id, codigo: f.codigo, nome: f.nome })}
            >
              <span><strong>{f.codigo}</strong> – {f.nome}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// Passo 2: aparelhos disponíveis da filial.
function EscolherAparelho({ filialId, escolhido, aoEscolher }) {
  const [busca, setBusca] = useState('');
  const q = useAtrasado(busca.trim());
  const { dados, erro, carregando } = useCarregar(
    `/aparelhos${qs({ filial_id: filialId, situacao: 'disponivel', q, por_pagina: LIMITE_LISTA })}`,
  );
  const itens = dados?.itens || [];
  return (
    <>
      <div className="filtros">
        <Campo rotulo="Buscar por IMEI">
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Digite parte do IMEI"
            inputMode="numeric"
            maxLength={20}
            autoFocus
          />
        </Campo>
      </div>
      <Aviso>{erro}</Aviso>
      {carregando && !dados ? (
        <Carregando />
      ) : itens.length === 0 ? (
        !erro && (
          <div className="vazio">
            {q ? 'Nenhum aparelho disponível com este IMEI nesta filial.' : 'Nenhum aparelho disponível nesta filial.'}
          </div>
        )
      ) : (
        <>
          <div className="lista-escolha" style={carregando ? { opacity: 0.6 } : undefined}>
            {itens.map((a) => (
              <button
                type="button"
                key={a.id}
                className={escolhido?.id === a.id ? 'escolhido' : undefined}
                onClick={() => aoEscolher(a)}
              >
                <span>
                  <Imei valor={a.imei} />
                  {a.observacao && <span className="suave pequeno"> · {a.observacao}</span>}
                </span>
                <Selo tipo="sucesso">{SITUACOES.disponivel}</Selo>
              </button>
            ))}
          </div>
          {dados.total > itens.length && (
            <p className="suave pequeno">
              Mostrando {itens.length} de {dados.total} aparelhos. Use a busca para encontrar outro.
            </p>
          )}
        </>
      )}
    </>
  );
}

// Passo 3: colaboradores ativos da filial.
function EscolherColaborador({ filialId, escolhido, aoEscolher }) {
  const [busca, setBusca] = useState('');
  const q = useAtrasado(busca.trim());
  const { dados, erro, carregando } = useCarregar(
    `/colaboradores${qs({ filial_id: filialId, ativo: 'true', q, por_pagina: LIMITE_LISTA })}`,
  );
  const itens = dados?.itens || [];
  return (
    <>
      <div className="filtros">
        <Campo rotulo="Buscar colaborador">
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome, matrícula ou função"
            maxLength={100}
            autoFocus
          />
        </Campo>
      </div>
      <Aviso>{erro}</Aviso>
      {carregando && !dados ? (
        <Carregando />
      ) : itens.length === 0 ? (
        !erro && (
          <div className="vazio">
            {q ? 'Nenhum colaborador ativo encontrado com esta busca.' : 'Nenhum colaborador ativo nesta filial.'}
          </div>
        )
      ) : (
        <>
          <div className="lista-escolha" style={carregando ? { opacity: 0.6 } : undefined}>
            {itens.map((c) => (
              <button
                type="button"
                key={c.id}
                className={escolhido?.id === c.id ? 'escolhido' : undefined}
                onClick={() => aoEscolher(c)}
              >
                <span>
                  {c.nome}
                  <span className="suave pequeno">
                    {' '}· Matrícula {c.matricula}{c.funcao ? ` · ${c.funcao}` : ''}
                  </span>
                </span>
                {c.aparelhos_ativos > 0 && (
                  <Selo tipo="alerta">já possui aparelho (IMEI {c.imeis})</Selo>
                )}
              </button>
            ))}
          </div>
          {dados.total > itens.length && (
            <p className="suave pequeno">
              Mostrando {itens.length} de {dados.total} colaboradores. Use a busca para encontrar outro.
            </p>
          )}
        </>
      )}
    </>
  );
}

export default function NovoVinculo() {
  const { usuario } = useSessao();
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const restrito = Boolean(usuario.filial_id) && usuario.perfil !== 'admin';
  const filialDoUsuario = restrito ? { id: usuario.filial_id, nome: usuario.filial_nome } : null;

  const aparelhoParam = params.get('aparelho_id');
  const colaboradorParam = params.get('colaborador_id');

  const [filial, setFilial] = useState(filialDoUsuario);
  const [aparelho, setAparelho] = useState(null);
  const [colaborador, setColaborador] = useState(null);
  const [passo, setPasso] = useState(restrito ? 'aparelho' : 'filial');
  const [preparando, setPreparando] = useState(Boolean(aparelhoParam || colaboradorParam));
  const [avisoPre, setAvisoPre] = useState(null);

  const [form, setForm] = useState({ ...FORMULARIO_VAZIO, data_entrega: hojeIso() });
  const [exigirJustificativa, setExigirJustificativa] = useState(false);
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState(null);

  // Pré-seleção vinda de outras telas: ?aparelho_id=ID e/ou ?colaborador_id=ID.
  useEffect(() => {
    if (!aparelhoParam && !colaboradorParam) return undefined;
    let cancelado = false;
    (async () => {
      setPreparando(true);
      const avisos = [];
      let f = filialDoUsuario;
      let a = null;
      let c = null;
      if (aparelhoParam) {
        try {
          const dado = await api(`/aparelhos/${encodeURIComponent(aparelhoParam)}`);
          if (dado.situacao === 'disponivel') {
            a = dado;
            f = { id: dado.filial_id, codigo: dado.filial_codigo, nome: dado.filial_nome };
          } else {
            avisos.push(`O aparelho IMEI ${dado.imei} não está disponível (situação: ${SITUACOES[dado.situacao] || dado.situacao}).`);
          }
        } catch (e) {
          avisos.push(`Não foi possível carregar o aparelho: ${e.message}`);
        }
      }
      if (colaboradorParam) {
        try {
          const dado = await api(`/colaboradores/${encodeURIComponent(colaboradorParam)}`);
          const ativos = (dado.historico || []).filter((h) => h.status === 'ativo');
          const candidato = {
            ...dado,
            aparelhos_ativos: ativos.length,
            imeis: ativos.map((h) => h.aparelho_imei).join(', '),
          };
          if (!dado.ativo) {
            avisos.push(`O colaborador ${dado.nome} está desativado e não pode receber aparelho.`);
          } else if (a && dado.filial_id !== a.filial_id) {
            avisos.push(`O colaborador ${dado.nome} é de outra filial (${dado.filial_nome}). Aparelho e colaborador precisam ser da mesma filial.`);
          } else {
            c = candidato;
            if (!a) f = { id: dado.filial_id, codigo: dado.filial_codigo, nome: dado.filial_nome };
          }
        } catch (e) {
          avisos.push(`Não foi possível carregar o colaborador: ${e.message}`);
        }
      }
      if (cancelado) return;
      setFilial(f);
      setAparelho(a);
      setColaborador(c);
      setPasso(proximoPasso({ filial: f, aparelho: a, colaborador: c }));
      setAvisoPre(avisos.length ? avisos.join(' ') : null);
      setPreparando(false);
    })();
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aparelhoParam, colaboradorParam]);

  const passosVisiveis = restrito ? PASSOS.filter((p) => p.id !== 'filial') : PASSOS;
  const indiceAtual = PASSOS.findIndex((p) => p.id === passo);
  const temOutroAparelho = Boolean(colaborador && colaborador.aparelhos_ativos > 0);
  const pedirJustificativa = temOutroAparelho || exigirJustificativa;

  function campo(nome) {
    return {
      value: form[nome],
      onChange: (e) => setForm((f) => ({ ...f, [nome]: e.target.value })),
    };
  }

  function escolherFilial(f) {
    if (filial?.id !== f.id) {
      setAparelho(null);
      setColaborador(null);
      setExigirJustificativa(false);
    }
    setFilial(f);
    setAvisoPre(null);
    setPasso('aparelho');
  }

  function escolherAparelho(a) {
    setAparelho(a);
    setAvisoPre(null);
    setPasso(colaborador ? 'confirmar' : 'colaborador');
  }

  function escolherColaborador(c) {
    if (colaborador?.id !== c.id) setExigirJustificativa(false);
    setColaborador(c);
    setAvisoPre(null);
    setErro(null);
    setPasso('confirmar');
  }

  function irPara(id) {
    setErro(null);
    setPasso(id);
  }

  async function confirmar(e) {
    e.preventDefault();
    setErro(null);
    if (!form.data_entrega) return setErro('Informe a data de entrega.');
    if (pedirJustificativa && !form.justificativa_excecao.trim()) {
      return setErro('Informe a justificativa para entregar um segundo aparelho a este colaborador.');
    }
    setEnviando(true);
    try {
      const r = await api('/vinculos', {
        metodo: 'POST',
        corpo: {
          aparelho_id: aparelho.id,
          colaborador_id: colaborador.id,
          data_entrega: form.data_entrega,
          estado_entrega: form.estado_entrega,
          acessorios: form.acessorios,
          observacao_entrega: form.observacao_entrega,
          justificativa_excecao: pedirJustificativa ? form.justificativa_excecao : '',
        },
      });
      setResultado(r);
    } catch (falha) {
      if (falha.status === 409 && falha.codigo === 'COLABORADOR_COM_APARELHO') setExigirJustificativa(true);
      setErro(falha.message);
    } finally {
      setEnviando(false);
    }
  }

  function reiniciar() {
    setFilial(filialDoUsuario);
    setAparelho(null);
    setColaborador(null);
    setForm({ ...FORMULARIO_VAZIO, data_entrega: hojeIso() });
    setExigirJustificativa(false);
    setErro(null);
    setAvisoPre(null);
    setResultado(null);
    setPasso(restrito ? 'aparelho' : 'filial');
    if (aparelhoParam || colaboradorParam) navegar('/vinculos/novo', { replace: true });
  }

  if (resultado) {
    const { vinculo, termo } = resultado;
    return (
      <>
        <div className="cabecalho"><h1>Novo vínculo</h1></div>
        <div className="cartao" style={{ maxWidth: 640 }}>
          <Aviso tipo="sucesso">
            Vínculo registrado. Termo nº <strong>{termo.numero}</strong> gerado.
          </Aviso>
          <p>
            Imprima o termo de responsabilidade, colete a assinatura de <strong>{colaborador.nome}</strong> e
            depois envie a cópia assinada na tela do vínculo.
          </p>
          <div className="botoes" style={{ justifyContent: 'flex-start' }}>
            <a className="btn" href={`/api/termos/${termo.id}/pdf`} target="_blank" rel="noopener noreferrer">
              Abrir termo para imprimir
            </a>
            <Link className="btn secundario" to={`/vinculos/${vinculo.id}`}>Ver vínculo</Link>
            <button type="button" className="btn secundario" onClick={reiniciar}>Novo vínculo</button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Novo vínculo</h1>
          <div className="sub">Entrega de aparelho a um colaborador, com geração automática do termo de responsabilidade.</div>
        </div>
        <Link className="btn secundario" to="/vinculos">Voltar para vínculos</Link>
      </div>

      <div className="passos">
        {passosVisiveis.map((p, i) => {
          const indice = PASSOS.findIndex((x) => x.id === p.id);
          const estado = p.id === passo ? 'atual' : indice < indiceAtual ? 'feito' : '';
          return (
            <span key={p.id} className={`passo ${estado}`.trim()}>
              {i + 1}. {p.rotulo}
            </span>
          );
        })}
      </div>

      <Aviso tipo="alerta">{avisoPre}</Aviso>

      {preparando ? (
        <Carregando />
      ) : (
        <div className="cartao">
          {passo !== 'filial' && filial && passo !== 'confirmar' && (
            <p className="suave" style={{ marginTop: 0 }}>
              Filial: <strong>{textoFilial(filial)}</strong>
              {aparelho && passo === 'colaborador' && (
                <> · Aparelho: <strong><Imei valor={aparelho.imei} /></strong></>
              )}
            </p>
          )}

          {passo === 'filial' && (
            <>
              <h2>Escolha a filial</h2>
              <EscolherFilial escolhida={filial} aoEscolher={escolherFilial} />
            </>
          )}

          {passo === 'aparelho' && filial && (
            <>
              <h2>Escolha o aparelho disponível</h2>
              <EscolherAparelho filialId={filial.id} escolhido={aparelho} aoEscolher={escolherAparelho} />
              {!restrito && (
                <div className="botoes" style={{ justifyContent: 'flex-start', marginTop: 14 }}>
                  <button type="button" className="btn secundario" onClick={() => irPara('filial')}>Voltar</button>
                </div>
              )}
            </>
          )}

          {passo === 'colaborador' && filial && (
            <>
              <h2>Escolha o colaborador</h2>
              <EscolherColaborador filialId={filial.id} escolhido={colaborador} aoEscolher={escolherColaborador} />
              <div className="botoes" style={{ justifyContent: 'flex-start', marginTop: 14 }}>
                <button type="button" className="btn secundario" onClick={() => irPara('aparelho')}>Voltar</button>
              </div>
            </>
          )}

          {passo === 'confirmar' && filial && aparelho && colaborador && (
            <form onSubmit={confirmar}>
              <h2>Confirme a entrega</h2>
              <dl className="detalhes" style={{ marginBottom: 18 }}>
                <dt>Filial</dt>
                <dd>
                  {textoFilial(filial)}
                  {!restrito && (
                    <> <button type="button" className="btn link pequeno" onClick={() => irPara('filial')}>trocar</button></>
                  )}
                </dd>
                <dt>Aparelho</dt>
                <dd>
                  <Imei valor={aparelho.imei} />{' '}
                  <button type="button" className="btn link pequeno" onClick={() => irPara('aparelho')}>trocar</button>
                </dd>
                <dt>Colaborador</dt>
                <dd>
                  {colaborador.nome}
                  <span className="suave"> · Matrícula {colaborador.matricula}</span>
                  {colaborador.funcao && <span className="suave"> · {colaborador.funcao}</span>}{' '}
                  <button type="button" className="btn link pequeno" onClick={() => irPara('colaborador')}>trocar</button>
                </dd>
              </dl>

              {pedirJustificativa && (
                <Aviso tipo="alerta">
                  {temOutroAparelho
                    ? `${colaborador.nome} já possui aparelho vinculado (IMEI ${colaborador.imeis}). `
                    : 'Este colaborador já possui aparelho vinculado. '}
                  O normal é um aparelho por colaborador: para entregar outro, informe a justificativa.
                </Aviso>
              )}

              <Aviso>{erro}</Aviso>

              <div className="linha">
                <Campo rotulo="Data de entrega">
                  <input type="date" required max={hojeIso()} {...campo('data_entrega')} />
                </Campo>
                <Campo rotulo="Acessórios entregues" ajuda="Ex.: carregador, cabo, capa, película.">
                  <input type="text" maxLength={300} {...campo('acessorios')} />
                </Campo>
              </div>
              <Campo rotulo="Estado do aparelho na entrega" ajuda="Em branco, o termo registra “sem ressalvas”.">
                <textarea maxLength={500} rows={2} {...campo('estado_entrega')} placeholder="Ex.: novo, sem marcas de uso" />
              </Campo>
              <Campo rotulo="Observação">
                <textarea maxLength={1000} rows={2} {...campo('observacao_entrega')} />
              </Campo>
              {pedirJustificativa && (
                <Campo rotulo="Justificativa para o segundo aparelho (obrigatória)">
                  <textarea maxLength={500} rows={2} required {...campo('justificativa_excecao')} />
                </Campo>
              )}

              <div className="botoes" style={{ justifyContent: 'space-between' }}>
                <button type="button" className="btn secundario" onClick={() => irPara('colaborador')} disabled={enviando}>
                  Voltar
                </button>
                <button type="submit" className="btn" disabled={enviando}>
                  {enviando ? 'Registrando…' : 'Registrar entrega e gerar termo'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </>
  );
}
