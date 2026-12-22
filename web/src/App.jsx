import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { api, aoPerderSessao, PERFIS } from './api.js';
import { Carregando } from './componentes.jsx';
import Login from './paginas/Login.jsx';
import TrocarSenha from './paginas/TrocarSenha.jsx';
import Painel from './paginas/Painel.jsx';
import Filiais from './paginas/Filiais.jsx';
import Aparelhos from './paginas/Aparelhos.jsx';
import AparelhoDetalhe from './paginas/AparelhoDetalhe.jsx';
import Colaboradores from './paginas/Colaboradores.jsx';
import ColaboradorDetalhe from './paginas/ColaboradorDetalhe.jsx';
import Vinculos from './paginas/Vinculos.jsx';
import NovoVinculo from './paginas/NovoVinculo.jsx';
import VinculoDetalhe from './paginas/VinculoDetalhe.jsx';
import Termos from './paginas/Termos.jsx';
import ModeloTermo from './paginas/ModeloTermo.jsx';
import Usuarios from './paginas/Usuarios.jsx';
import Auditoria from './paginas/Auditoria.jsx';
import ImportarColaboradores from './paginas/ImportarColaboradores.jsx';
import ImportarAparelhos from './paginas/ImportarAparelhos.jsx';
import Transferencias from './paginas/Transferencias.jsx';
import Descontos from './paginas/Descontos.jsx';

const ContextoSessao = createContext(null);

// usuario: { id, login, nome, perfil, filial_id, filial_nome, deve_trocar_senha }
// podeEditar: admin ou gestor; ehAdmin: só admin.
export function useSessao() {
  return useContext(ContextoSessao);
}

function Menu() {
  const { usuario, ehAdmin, podeEditar, sair } = useSessao();
  const navegar = useNavigate();
  return (
    <aside className="lateral">
      <div className="marca">
        Controle de Celulares
        <small>{usuario.filial_nome ? `Filial ${usuario.filial_nome}` : 'Todas as filiais'}</small>
      </div>
      <nav>
        <div className="grupo">Operação</div>
        <NavLink to="/" end>Painel</NavLink>
        <NavLink to="/vinculos">Vínculos</NavLink>
        <NavLink to="/termos">Termos</NavLink>
        <NavLink to="/descontos">Descontos</NavLink>
        <div className="grupo">Cadastros</div>
        <NavLink to="/aparelhos">Aparelhos</NavLink>
        {ehAdmin && <NavLink to="/importacoes/aparelhos">Importar aparelhos</NavLink>}
        {ehAdmin && <NavLink to="/transferencias">Transferir aparelhos</NavLink>}
        <NavLink to="/colaboradores" end>Colaboradores</NavLink>
        {podeEditar && <NavLink to="/importacoes/colaboradores">Importar colaboradores</NavLink>}
        <NavLink to="/filiais">Filiais</NavLink>
        {ehAdmin && (
          <>
            <div className="grupo">Administração</div>
            <NavLink to="/usuarios">Usuários</NavLink>
            <NavLink to="/modelo-termo">Modelo do termo</NavLink>
            <NavLink to="/auditoria">Auditoria</NavLink>
          </>
        )}
      </nav>
      <div className="usuario">
        <strong>{usuario.nome}</strong>
        {PERFIS[usuario.perfil]}
        <div className="acoes">
          <button type="button" onClick={() => navegar('/trocar-senha')}>Trocar senha</button>
          <button type="button" onClick={sair}>Sair</button>
        </div>
      </div>
    </aside>
  );
}

function SoAdmin({ children }) {
  const { ehAdmin } = useSessao();
  return ehAdmin ? children : <Navigate to="/" replace />;
}

function SoEditor({ children }) {
  const { podeEditar } = useSessao();
  return podeEditar ? children : <Navigate to="/" replace />;
}

export default function App() {
  const [usuario, setUsuario] = useState(undefined); // undefined = verificando; null = sem login
  const [aviso, setAviso] = useState(null);

  const carregarUsuario = useCallback(async () => {
    try {
      setUsuario(await api('/auth/me'));
    } catch {
      setUsuario(null);
    }
  }, []);

  useEffect(() => { carregarUsuario(); }, [carregarUsuario]);

  useEffect(() => aoPerderSessao((motivo) => {
    if (motivo === 'sessao') {
      setAviso('Sua sessão expirou. Entre novamente.');
      setUsuario(null);
    } else if (motivo === 'trocar-senha') {
      setUsuario((u) => (u ? { ...u, deve_trocar_senha: true } : u));
    }
  }), []);

  const sair = useCallback(async () => {
    try { await api('/auth/logout', { metodo: 'POST' }); } catch { /* sessão já encerrada */ }
    setAviso(null);
    setUsuario(null);
  }, []);

  if (usuario === undefined) return <Carregando />;
  if (!usuario) {
    return <Login aviso={aviso} aoEntrar={async () => { setAviso(null); await carregarUsuario(); }} />;
  }
  if (usuario.deve_trocar_senha) {
    return <TrocarSenha obrigatoria aoConcluir={carregarUsuario} aoSair={sair} />;
  }

  const valor = {
    usuario,
    ehAdmin: usuario.perfil === 'admin',
    podeEditar: usuario.perfil === 'admin' || usuario.perfil === 'gestor',
    sair,
    recarregarUsuario: carregarUsuario,
  };

  return (
    <ContextoSessao.Provider value={valor}>
      <div className="app">
        <Menu />
        <main className="conteudo">
          <Routes>
            <Route path="/" element={<Painel />} />
            <Route path="/filiais" element={<Filiais />} />
            <Route path="/aparelhos" element={<Aparelhos />} />
            <Route path="/aparelhos/:id" element={<AparelhoDetalhe />} />
            <Route path="/colaboradores" element={<Colaboradores />} />
            <Route path="/colaboradores/:id" element={<ColaboradorDetalhe />} />
            <Route path="/vinculos" element={<Vinculos />} />
            <Route path="/vinculos/novo" element={<SoEditor><NovoVinculo /></SoEditor>} />
            <Route path="/vinculos/:id" element={<VinculoDetalhe />} />
            <Route path="/termos" element={<Termos />} />
            <Route path="/descontos" element={<Descontos />} />
            <Route path="/importacoes/colaboradores" element={<SoEditor><ImportarColaboradores /></SoEditor>} />
            <Route path="/importacoes/aparelhos" element={<SoAdmin><ImportarAparelhos /></SoAdmin>} />
            <Route path="/transferencias" element={<SoAdmin><Transferencias /></SoAdmin>} />
            <Route path="/trocar-senha" element={<TrocarSenha aoConcluir={carregarUsuario} />} />
            <Route path="/usuarios" element={<SoAdmin><Usuarios /></SoAdmin>} />
            <Route path="/modelo-termo" element={<SoAdmin><ModeloTermo /></SoAdmin>} />
            <Route path="/auditoria" element={<SoAdmin><Auditoria /></SoAdmin>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </ContextoSessao.Provider>
  );
}
