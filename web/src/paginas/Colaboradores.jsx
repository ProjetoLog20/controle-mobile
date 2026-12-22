import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSessao } from '../App.jsx';
import { api, qs } from '../api.js';
import {
  Aviso, Campo, Carregando, Imei, Modal, Paginacao, SeletorFilial, Selo, useAtrasado, useCarregar,
} from '../componentes.jsx';

const POR_PAGINA = 50;
export const FUNCOES = ['Motorista', 'Ajudante', 'Conferente', 'Supervisor'];

const somenteDigitos = (v) => String(v ?? '').replace(/\D/g, '');

// Mesma regra do servidor (server/util.js): 11 dígitos, não repetidos, dígitos verificadores corretos.
export function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(cpf[i]) * (n + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

function formatarCpf(cpf) {
  if (!cpf || cpf.length !== 11) return cpf || '';
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

// Usuário preso a uma filial (gestor ou consulta com filial_id).
export function filialTravada(usuario) {
  return usuario.filial_id && usuario.perfil !== 'admin' ? String(usuario.filial_id) : null;
}

// Modal de cadastro e edição. id = null para novo colaborador.
export function ModalColaborador({ id = null, aoFechar, aoSalvar }) {
  const { usuario } = useSessao();
  const travada = filialTravada(usuario);
  const [form, setForm] = useState({
    matricula: '', nome: '', cpf: '', funcao: '', filial_id: travada || '', ativo: true,
  });
  const [carregando, setCarregando] = useState(Boolean(id));
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!id) return undefined;
    let vivo = true;
    (async () => {
      try {
        const c = await api(`/colaboradores/${id}`);
        if (!vivo) return;
        setForm({
          matricula: c.matricula || '',
          nome: c.nome || '',
          cpf: formatarCpf(c.cpf || ''),
          funcao: c.funcao || '',
          filial_id: String(c.filial_id),
          ativo: Boolean(c.ativo),
        });
      } catch (e) {
        if (vivo) setErro(e.message);
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => { vivo = false; };
  }, [id]);

  const mudar = (campo) => (e) => {
    const valor = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [campo]: valor }));
  };

  async function salvar(e) {
    e.preventDefault();
    setErro(null);
    const cpf = somenteDigitos(form.cpf);
    if (cpf && (cpf.length > 11 || !cpfValido(cpf.padStart(11, '0')))) {
      return setErro('CPF inválido. Confira os números digitados.');
    }
    if (!form.filial_id) return setErro('Selecione a filial.');
    const corpo = {
      matricula: form.matricula.trim(),
      nome: form.nome.trim(),
      cpf: cpf ? cpf.padStart(11, '0') : '',
      funcao: form.funcao.trim(),
      filial_id: Number(form.filial_id),
      ativo: form.ativo,
    };
    setEnviando(true);
    try {
      const salvo = id
        ? await api(`/colaboradores/${id}`, { metodo: 'PUT', corpo })
        : await api('/colaboradores', { metodo: 'POST', corpo });
      aoSalvar(salvo);
    } catch (falha) {
      setErro(falha.message);
      setEnviando(false);
    }
  }

  return (
    <Modal
      titulo={id ? 'Editar colaborador' : 'Novo colaborador'}
      aoFechar={aoFechar}
      rodape={(
        <div className="botoes">
          <button type="button" className="btn secundario" onClick={aoFechar}>Cancelar</button>
          <button type="submit" form="form-colaborador" className="btn" disabled={enviando || carregando}>
            {enviando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      )}
    >
      <Aviso>{erro}</Aviso>
      {carregando ? <Carregando /> : (
        <form id="form-colaborador" onSubmit={salvar}>
          <div className="linha">
            <Campo rotulo="Matrícula">
              <input value={form.matricula} onChange={mudar('matricula')} maxLength={30} required autoFocus />
            </Campo>
            <Campo rotulo="CPF" ajuda="Opcional. Pode digitar com ou sem pontuação.">
              <input value={form.cpf} onChange={mudar('cpf')} inputMode="numeric" maxLength={14} placeholder="000.000.000-00" autoComplete="off" />
            </Campo>
          </div>
          <Campo rotulo="Nome">
            <input value={form.nome} onChange={mudar('nome')} maxLength={150} required />
          </Campo>
          <div className="linha">
            <Campo rotulo="Função">
              <input value={form.funcao} onChange={mudar('funcao')} maxLength={80} list="lista-funcoes" />
              <datalist id="lista-funcoes">
                {FUNCOES.map((f) => <option key={f} value={f} />)}
              </datalist>
            </Campo>
            <Campo rotulo="Filial">
              <SeletorFilial
                valor={form.filial_id}
                aoMudar={(v) => setForm((f) => ({ ...f, filial_id: v }))}
                todas={false}
                somenteAtivas={!id}
                desabilitado={Boolean(travada)}
                obrigatorio
              />
            </Campo>
          </div>
          <label className="check">
            <input type="checkbox" checked={form.ativo} onChange={mudar('ativo')} />
            Ativo
          </label>
          {id && (
            <p className="suave pequeno" style={{ margin: 0 }}>
              Colaborador com aparelho vinculado não pode trocar de filial nem ser desativado antes da devolução.
            </p>
          )}
        </form>
      )}
    </Modal>
  );
}

function ListaImeis({ imeis }) {
  if (!imeis) return <span className="suave">—</span>;
  return imeis.split(',').map((i, n) => (
    <div key={n}><Imei valor={i.trim()} /></div>
  ));
}

export default function Colaboradores() {
  const { usuario, podeEditar, ehAdmin } = useSessao();
  const travada = filialTravada(usuario);
  const [params] = useSearchParams();
  const [filial, setFilial] = useState(travada || params.get('filial_id') || '');
  const [ativo, setAtivo] = useState(params.has('ativo') ? params.get('ativo') : 'true');
  const [comAparelho, setComAparelho] = useState(params.get('com_aparelho') || '');
  const [busca, setBusca] = useState(params.get('q') || '');
  const [pagina, setPagina] = useState(1);
  const buscaAtrasada = useAtrasado(busca.trim());

  const [editando, setEditando] = useState(null); // null = fechado; 'novo' ou id
  const [excluindo, setExcluindo] = useState(null);
  const [erroExcluir, setErroExcluir] = useState(null);
  const [enviandoExcluir, setEnviandoExcluir] = useState(false);
  const [mensagem, setMensagem] = useState(null);

  // Volta à primeira página quando um filtro muda.
  useEffect(() => { setPagina(1); }, [filial, ativo, comAparelho, buscaAtrasada]);

  const caminho = `/colaboradores${qs({
    filial_id: filial, ativo, com_aparelho: comAparelho, q: buscaAtrasada, pagina, por_pagina: POR_PAGINA,
  })}`;
  const { dados, erro, carregando, recarregar } = useCarregar(caminho);
  const itens = dados?.itens || [];

  async function excluir() {
    setErroExcluir(null);
    setEnviandoExcluir(true);
    try {
      await api(`/colaboradores/${excluindo.id}`, { metodo: 'DELETE' });
      setMensagem(`Colaborador ${excluindo.nome} excluído.`);
      setExcluindo(null);
      recarregar();
    } catch (e) {
      setErroExcluir(e.message);
    } finally {
      setEnviandoExcluir(false);
    }
  }

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Colaboradores</h1>
          <div className="sub">Motoristas e demais colaboradores que podem receber aparelho.</div>
        </div>
        {podeEditar && (
          <div className="botoes">
            <Link to="/importacoes/colaboradores" className="btn secundario">Importar planilha</Link>
            <button type="button" className="btn" onClick={() => { setMensagem(null); setEditando('novo'); }}>
              Novo colaborador
            </button>
          </div>
        )}
      </div>

      <div className="filtros">
        <Campo rotulo="Filial">
          <SeletorFilial valor={filial} aoMudar={setFilial} desabilitado={Boolean(travada)} />
        </Campo>
        <Campo rotulo="Situação">
          <select value={ativo} onChange={(e) => setAtivo(e.target.value)}>
            <option value="true">Ativos</option>
            <option value="false">Inativos</option>
            <option value="">Todos</option>
          </select>
        </Campo>
        <Campo rotulo="Aparelho">
          <select value={comAparelho} onChange={(e) => setComAparelho(e.target.value)}>
            <option value="">Todos</option>
            <option value="true">Com aparelho</option>
            <option value="false">Sem aparelho</option>
          </select>
        </Campo>
        <Campo rotulo="Buscar">
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome, matrícula, função ou CPF completo"
          />
        </Campo>
      </div>

      <Aviso tipo="sucesso">{mensagem}</Aviso>
      <Aviso>{erro}</Aviso>

      {carregando && !dados ? <Carregando /> : (
        <div className="tabela-wrap">
          {itens.length === 0 ? (
            <div className="vazio">
              {carregando ? 'Carregando…' : 'Nenhum colaborador encontrado com estes filtros.'}
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Matrícula</th>
                  <th>Nome</th>
                  <th>CPF</th>
                  <th>Função</th>
                  <th>Filial</th>
                  <th>Aparelho</th>
                  <th>Situação</th>
                  {(podeEditar || ehAdmin) && <th className="acoes" aria-label="Ações" />}
                </tr>
              </thead>
              <tbody>
                {itens.map((c) => (
                  <tr key={c.id}>
                    <td className="mono">{c.matricula}</td>
                    <td><Link to={`/colaboradores/${c.id}`}>{c.nome}</Link></td>
                    <td className="mono">{c.cpf_mascarado || <span className="suave">—</span>}</td>
                    <td>{c.funcao || <span className="suave">—</span>}</td>
                    <td>{c.filial_codigo} – {c.filial_nome}</td>
                    <td><ListaImeis imeis={c.imeis} /></td>
                    <td>{c.ativo ? <Selo tipo="sucesso">Ativo</Selo> : <Selo>Inativo</Selo>}</td>
                    {(podeEditar || ehAdmin) && (
                      <td className="acoes">
                        {podeEditar && (
                          <button type="button" className="btn secundario pequeno" onClick={() => { setMensagem(null); setEditando(c.id); }}>
                            Editar
                          </button>
                        )}
                        {ehAdmin && (
                          <button type="button" className="btn perigo pequeno" onClick={() => { setErroExcluir(null); setExcluindo(c); }}>
                            Excluir
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Paginacao total={dados?.total || 0} pagina={pagina} porPagina={POR_PAGINA} aoMudar={setPagina} />
        </div>
      )}

      {editando !== null && (
        <ModalColaborador
          id={editando === 'novo' ? null : editando}
          aoFechar={() => setEditando(null)}
          aoSalvar={(c) => {
            setMensagem(editando === 'novo' ? `Colaborador ${c.nome} cadastrado.` : `Colaborador ${c.nome} atualizado.`);
            setEditando(null);
            recarregar();
          }}
        />
      )}

      {excluindo && (
        <Modal
          titulo="Excluir colaborador"
          aoFechar={() => setExcluindo(null)}
          rodape={(
            <div className="botoes">
              <button type="button" className="btn secundario" onClick={() => setExcluindo(null)}>Cancelar</button>
              <button type="button" className="btn perigo" onClick={excluir} disabled={enviandoExcluir}>
                {enviandoExcluir ? 'Excluindo…' : 'Excluir'}
              </button>
            </div>
          )}
        >
          <Aviso>{erroExcluir}</Aviso>
          <p style={{ marginTop: 0 }}>
            Excluir <strong>{excluindo.nome}</strong> (matrícula {excluindo.matricula})?
          </p>
          <p className="suave pequeno" style={{ marginBottom: 0 }}>
            A exclusão serve só para corrigir cadastro errado. Colaborador que já teve aparelho vinculado
            não pode ser excluído: desative o cadastro.
          </p>
        </Modal>
      )}
    </>
  );
}
