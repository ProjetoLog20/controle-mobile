import { useRef, useState } from 'react';
import { api, formatarDataHora, PERFIS } from '../api.js';
import { useSessao } from '../App.jsx';
import { Aviso, Campo, Carregando, Modal, Selo, SeletorFilial, useCarregar } from '../componentes.jsx';

const SENHA_MINIMA = 8;

const VAZIO = { login: '', nome: '', perfil: 'gestor', filial_id: '', ativo: true, senha: '' };

// Formulário de criação (sem id) ou edição (com id).
function FormularioUsuario({ inicial, ehProprio, aoFechar, aoSalvar }) {
  const editando = Boolean(inicial.id);
  const [f, setF] = useState(inicial);
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const mudar = (campo) => (valor) => setF((x) => ({ ...x, [campo]: valor }));

  async function enviar(e) {
    e.preventDefault();
    setErro(null);
    if (!editando && f.senha && f.senha.length < SENHA_MINIMA) {
      setErro(`A senha inicial deve ter pelo menos ${SENHA_MINIMA} caracteres, ou deixe em branco para gerar uma.`);
      return;
    }
    const corpo = {
      login: f.login.trim(),
      nome: f.nome.trim(),
      perfil: f.perfil,
      filial_id: f.perfil === 'admin' || !f.filial_id ? null : Number(f.filial_id),
      ativo: f.ativo,
    };
    setEnviando(true);
    try {
      if (editando) {
        await api(`/usuarios/${f.id}`, { metodo: 'PUT', corpo });
        await aoSalvar({ mensagem: `Usuário ${corpo.login} atualizado.` });
      } else {
        if (f.senha) corpo.senha = f.senha;
        const r = await api('/usuarios', { metodo: 'POST', corpo });
        await aoSalvar({
          mensagem: `Usuário ${corpo.login} criado.`,
          senha: r?.senha_temporaria ? { login: corpo.login, valor: r.senha_temporaria } : null,
        });
      }
    } catch (falha) {
      setErro(falha.message);
      setEnviando(false);
    }
  }

  return (
    <Modal
      titulo={editando ? `Editar usuário ${inicial.login}` : 'Novo usuário'}
      aoFechar={aoFechar}
      rodape={(
        <div className="botoes">
          <button type="button" className="btn secundario" onClick={aoFechar} disabled={enviando}>Cancelar</button>
          <button type="submit" form="form-usuario" className="btn" disabled={enviando}>
            {enviando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      )}
    >
      <form id="form-usuario" onSubmit={enviar}>
        <Aviso>{erro}</Aviso>
        <div className="linha">
          <Campo rotulo="Login" ajuda="Letras, números e . _ @ -">
            <input
              value={f.login}
              onChange={(e) => mudar('login')(e.target.value)}
              maxLength={60}
              pattern="[A-Za-z0-9._@\-]+"
              autoComplete="off"
              required
              autoFocus
            />
          </Campo>
          <Campo rotulo="Nome">
            <input value={f.nome} onChange={(e) => mudar('nome')(e.target.value)} maxLength={150} required />
          </Campo>
        </div>
        <div className="linha">
          <Campo rotulo="Perfil" ajuda={ehProprio ? 'Você não pode alterar o próprio perfil.' : undefined}>
            <select value={f.perfil} onChange={(e) => mudar('perfil')(e.target.value)} disabled={ehProprio}>
              {Object.entries(PERFIS).map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
            </select>
          </Campo>
          {f.perfil !== 'admin' && (
            <Campo rotulo="Filial" ajuda="Com uma filial, o usuário só vê e altera os registros dela.">
              <SeletorFilial valor={f.filial_id} aoMudar={mudar('filial_id')} />
            </Campo>
          )}
        </div>
        {f.perfil === 'admin' && (
          <p className="suave pequeno" style={{ marginTop: 0 }}>O administrador sempre tem acesso a todas as filiais.</p>
        )}
        {!editando && (
          <Campo rotulo="Senha inicial (opcional)" ajuda="Deixe em branco para o sistema gerar uma senha temporária. O usuário troca a senha no primeiro acesso.">
            <input
              type="password"
              value={f.senha}
              onChange={(e) => mudar('senha')(e.target.value)}
              minLength={SENHA_MINIMA}
              maxLength={72}
              autoComplete="new-password"
            />
          </Campo>
        )}
        {editando && (
          <label className="check">
            <input type="checkbox" checked={f.ativo} onChange={(e) => mudar('ativo')(e.target.checked)} disabled={ehProprio} />
            Usuário ativo {ehProprio && <span className="suave pequeno">(você não pode se desativar)</span>}
          </label>
        )}
      </form>
    </Modal>
  );
}

// Mostra a senha temporária uma única vez.
function SenhaTemporaria({ login, valor, aoFechar }) {
  const campo = useRef(null);
  const [copiado, setCopiado] = useState(null);

  async function copiar() {
    try {
      // A API de área de transferência só existe em contexto seguro (HTTPS); em http://IP:porta usa o método antigo.
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(valor);
      } else {
        campo.current.select();
        if (!document.execCommand('copy')) throw new Error();
      }
      setCopiado('Senha copiada.');
    } catch {
      campo.current?.select();
      setCopiado('Não foi possível copiar automaticamente. A senha está selecionada: use Ctrl+C.');
    }
  }

  return (
    <Modal
      titulo="Senha temporária"
      aoFechar={aoFechar}
      rodape={<div className="botoes"><button type="button" className="btn" onClick={aoFechar}>Já anotei</button></div>}
    >
      <p style={{ marginTop: 0 }}>Senha temporária do usuário <strong>{login}</strong>:</p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <input
          ref={campo}
          readOnly
          value={valor}
          className="mono"
          style={{ flex: 1, fontSize: 16 }}
          onFocus={(e) => e.target.select()}
        />
        <button type="button" className="btn secundario" onClick={copiar}>Copiar</button>
      </div>
      {copiado && <Aviso tipo="sucesso">{copiado}</Aviso>}
      <Aviso tipo="alerta">
        Esta senha aparece só agora. Repasse-a ao usuário por um canal seguro (pessoalmente ou mensagem direta), nunca em grupo
        ou e-mail coletivo. Ele deverá trocá-la no primeiro acesso.
      </Aviso>
    </Modal>
  );
}

export default function Usuarios() {
  const { usuario, recarregarUsuario } = useSessao();
  const { dados, erro, carregando, recarregar } = useCarregar('/usuarios');
  const [formulario, setFormulario] = useState(null);
  const [senha, setSenha] = useState(null);
  const [confirmarRedefinir, setConfirmarRedefinir] = useState(null);
  const [redefinindo, setRedefinindo] = useState(false);
  const [mensagem, setMensagem] = useState(null);
  const [erroAcao, setErroAcao] = useState(null);

  function abrirNovo() {
    setMensagem(null);
    setErroAcao(null);
    setFormulario({ ...VAZIO });
  }

  function abrirEdicao(u) {
    setMensagem(null);
    setErroAcao(null);
    setFormulario({
      id: u.id, login: u.login, nome: u.nome, perfil: u.perfil,
      filial_id: u.filial_id ? String(u.filial_id) : '', ativo: u.ativo, senha: '',
    });
  }

  async function aoSalvar({ mensagem: texto, senha: nova }) {
    const editadoId = formulario?.id;
    setFormulario(null);
    setMensagem(texto);
    if (nova) setSenha(nova);
    await recarregar();
    // Editou o próprio cadastro: atualiza nome/login exibidos no menu.
    if (editadoId === usuario.id) await recarregarUsuario();
  }

  async function redefinir() {
    const alvo = confirmarRedefinir;
    setRedefinindo(true);
    setErroAcao(null);
    try {
      const r = await api(`/usuarios/${alvo.id}/redefinir-senha`, { metodo: 'POST' });
      setConfirmarRedefinir(null);
      setMensagem(`Senha de ${alvo.login} redefinida. As sessões abertas dele foram encerradas.`);
      setSenha({ login: alvo.login, valor: r.senha_temporaria });
      await recarregar();
    } catch (falha) {
      setConfirmarRedefinir(null);
      setErroAcao(falha.message);
    } finally {
      setRedefinindo(false);
    }
  }

  const lista = dados ?? [];

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Usuários</h1>
          <div className="sub">Acesso ao sistema. Gestor e consulta com filial ficam restritos a ela.</div>
        </div>
        <button type="button" className="btn" onClick={abrirNovo}>Novo usuário</button>
      </div>

      <Aviso tipo="sucesso">{mensagem}</Aviso>
      <Aviso>{erroAcao}</Aviso>
      <Aviso>{erro}</Aviso>

      <div className="tabela-wrap">
        {carregando && !dados ? (
          <Carregando />
        ) : !lista.length ? (
          <div className="vazio">{erro ? 'Não foi possível carregar os usuários.' : 'Nenhum usuário cadastrado.'}</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Login</th>
                <th>Perfil</th>
                <th>Filial</th>
                <th>Situação</th>
                <th>Último acesso</th>
                <th className="acoes">Ações</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((u) => (
                <tr key={u.id}>
                  <td>
                    {u.nome}
                    {u.id === usuario.id && <span className="suave pequeno"> (você)</span>}
                  </td>
                  <td className="mono">{u.login}</td>
                  <td>{PERFIS[u.perfil] || u.perfil}</td>
                  <td>{u.perfil === 'admin' || !u.filial_id ? <span className="suave">Todas</span> : u.filial_nome}</td>
                  <td>
                    {u.ativo ? <Selo tipo="sucesso">Ativo</Selo> : <Selo tipo="neutro">Inativo</Selo>}
                    {u.deve_trocar_senha && (
                      <>
                        {' '}
                        <Selo tipo="alerta">Troca de senha pendente</Selo>
                      </>
                    )}
                  </td>
                  <td>{u.ultimo_acesso ? formatarDataHora(u.ultimo_acesso) : <span className="suave">Nunca</span>}</td>
                  <td className="acoes">
                    <button type="button" className="btn secundario pequeno" onClick={() => abrirEdicao(u)}>Editar</button>
                    {/* A própria senha se troca em "Trocar senha", no menu. */}
                    {u.id !== usuario.id && (
                      <button
                        type="button"
                        className="btn secundario pequeno"
                        onClick={() => { setMensagem(null); setErroAcao(null); setConfirmarRedefinir(u); }}
                      >
                        Redefinir senha
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {formulario && (
        <FormularioUsuario
          inicial={formulario}
          ehProprio={Boolean(formulario.id) && formulario.id === usuario.id}
          aoFechar={() => setFormulario(null)}
          aoSalvar={aoSalvar}
        />
      )}

      {confirmarRedefinir && (
        <Modal
          titulo="Redefinir senha"
          aoFechar={() => { if (!redefinindo) setConfirmarRedefinir(null); }}
          rodape={(
            <div className="botoes">
              <button type="button" className="btn secundario" onClick={() => setConfirmarRedefinir(null)} disabled={redefinindo}>
                Cancelar
              </button>
              <button type="button" className="btn perigo" onClick={redefinir} disabled={redefinindo}>
                {redefinindo ? 'Redefinindo…' : 'Redefinir senha'}
              </button>
            </div>
          )}
        >
          <p style={{ marginTop: 0 }}>
            Gerar uma nova senha temporária para <strong>{confirmarRedefinir.nome}</strong> ({confirmarRedefinir.login})?
          </p>
          <p className="suave">
            A senha atual deixa de valer, as sessões abertas do usuário são encerradas e ele terá de trocar a senha no próximo acesso.
          </p>
        </Modal>
      )}

      {senha && <SenhaTemporaria login={senha.login} valor={senha.valor} aoFechar={() => setSenha(null)} />}
    </>
  );
}
