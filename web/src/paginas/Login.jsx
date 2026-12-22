import { useState } from 'react';
import { api } from '../api.js';
import { Aviso } from '../componentes.jsx';

// Login próprio do sistema (R2): além do login do portal, que já foi feito antes de chegar aqui.
export default function Login({ aviso, aoEntrar }) {
  const [login, setLogin] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);

  async function entrar(e) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      await api('/auth/login', { metodo: 'POST', corpo: { login, senha } });
      await aoEntrar();
    } catch (falha) {
      setErro(falha.message);
      setEnviando(false);
    }
  }

  return (
    <div className="tela-login">
      <form className="cartao" onSubmit={entrar}>
        <h1>Controle de Celulares</h1>
        <div className="sub">Entre com seu usuário do sistema.</div>
        <Aviso tipo="alerta">{!erro && aviso}</Aviso>
        <Aviso>{erro}</Aviso>
        <div className="campo">
          <label>
            <span className="rotulo">Login</span>
            <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoFocus required />
          </label>
        </div>
        <div className="campo">
          <label>
            <span className="rotulo">Senha</span>
            <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" required />
          </label>
        </div>
        <button className="btn" type="submit" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </div>
  );
}
