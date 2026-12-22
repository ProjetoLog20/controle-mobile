import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Aviso } from '../componentes.jsx';

const MINIMO = 8;

// obrigatoria = primeiro acesso ou senha redefinida pelo administrador (tela cheia, sem menu).
export default function TrocarSenha({ obrigatoria = false, aoConcluir, aoSair }) {
  const navegar = useNavigate();
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState(null);
  const [sucesso, setSucesso] = useState(null);
  const [enviando, setEnviando] = useState(false);

  async function salvar(e) {
    e.preventDefault();
    setErro(null);
    setSucesso(null);
    if (nova.length < MINIMO) return setErro(`A nova senha deve ter pelo menos ${MINIMO} caracteres.`);
    if (nova !== confirmacao) return setErro('A confirmação não confere com a nova senha.');
    setEnviando(true);
    try {
      await api('/auth/trocar-senha', { metodo: 'POST', corpo: { senha_atual: atual, nova_senha: nova } });
      setAtual(''); setNova(''); setConfirmacao('');
      if (obrigatoria) {
        await aoConcluir();
      } else {
        setSucesso('Senha alterada.');
        await aoConcluir();
      }
    } catch (falha) {
      setErro(falha.message);
    } finally {
      setEnviando(false);
    }
  }

  const formulario = (
    <form className="cartao" onSubmit={salvar} style={obrigatoria ? undefined : { maxWidth: 420 }}>
      {obrigatoria && (
        <>
          <h1>Defina sua senha</h1>
          <div className="sub">Por segurança, troque a senha temporária antes de continuar.</div>
        </>
      )}
      <Aviso>{erro}</Aviso>
      <Aviso tipo="sucesso">{sucesso}</Aviso>
      <div className="campo">
        <label>
          <span className="rotulo">Senha atual</span>
          <input type="password" value={atual} onChange={(e) => setAtual(e.target.value)} autoComplete="current-password" required />
        </label>
      </div>
      <div className="campo">
        <label>
          <span className="rotulo">Nova senha</span>
          <input type="password" value={nova} onChange={(e) => setNova(e.target.value)} autoComplete="new-password" minLength={MINIMO} maxLength={72} required />
        </label>
        <span className="ajuda">Mínimo de {MINIMO} caracteres.</span>
      </div>
      <div className="campo">
        <label>
          <span className="rotulo">Confirme a nova senha</span>
          <input type="password" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} autoComplete="new-password" required />
        </label>
      </div>
      <div className="botoes" style={{ justifyContent: obrigatoria ? 'space-between' : 'flex-end' }}>
        {obrigatoria
          ? <button type="button" className="btn link" onClick={aoSair}>Sair</button>
          : <button type="button" className="btn secundario" onClick={() => navegar(-1)}>Voltar</button>}
        <button className="btn" type="submit" disabled={enviando}>{enviando ? 'Salvando…' : 'Salvar senha'}</button>
      </div>
    </form>
  );

  if (obrigatoria) return <div className="tela-login">{formulario}</div>;
  return (
    <>
      <div className="cabecalho"><h1>Trocar senha</h1></div>
      {formulario}
    </>
  );
}
