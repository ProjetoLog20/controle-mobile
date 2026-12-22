// Componentes e ganchos compartilhados pelas telas.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, SITUACOES } from './api.js';

// Carrega dados da API e recarrega quando as dependências mudam.
// Devolve { dados, erro, carregando, recarregar }.
export function useCarregar(caminho, deps = []) {
  const [estado, setEstado] = useState({ dados: null, erro: null, carregando: true });
  const versao = useRef(0);
  const recarregar = useCallback(async () => {
    if (!caminho) return;
    const minha = ++versao.current;
    setEstado((e) => ({ ...e, carregando: true, erro: null }));
    try {
      const dados = await api(caminho);
      if (minha === versao.current) setEstado({ dados, erro: null, carregando: false });
    } catch (e) {
      if (minha === versao.current) setEstado((s) => ({ ...s, erro: e.message, carregando: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caminho, ...deps]);
  useEffect(() => { recarregar(); }, [recarregar]);
  return { ...estado, recarregar };
}

// Valor que só atualiza depois de "ms" sem mudanças (busca enquanto digita).
export function useAtrasado(valor, ms = 350) {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setAtrasado(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return atrasado;
}

export function Aviso({ tipo = 'erro', children }) {
  if (!children) return null;
  return <div className={`aviso ${tipo}`} role={tipo === 'erro' ? 'alert' : 'status'}>{children}</div>;
}

export function Carregando() {
  return <div className="carregando">Carregando…</div>;
}

export function Modal({ titulo, aoFechar, children, rodape, largo = false }) {
  // Ref para o ouvinte da tecla Esc ser registrado uma vez, mesmo com aoFechar novo a cada render.
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') fechar.current(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);
  return (
    <div className="modal-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className={`modal${largo ? ' largo' : ''}`} role="dialog" aria-modal="true" aria-label={titulo}>
        <header>
          <h2>{titulo}</h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar">×</button>
        </header>
        <div className="corpo">{children}</div>
        {rodape && <footer>{rodape}</footer>}
      </div>
    </div>
  );
}

export function Campo({ rotulo, ajuda, children }) {
  return (
    <div className="campo">
      <label>
        <span className="rotulo">{rotulo}</span>
        {children}
      </label>
      {ajuda && <span className="ajuda">{ajuda}</span>}
    </div>
  );
}

export function SeloSituacao({ situacao }) {
  return <span className={`selo ${situacao}`}>{SITUACOES[situacao] || situacao}</span>;
}

export function Selo({ tipo = 'neutro', children }) {
  return <span className={`selo ${tipo}`}>{children}</span>;
}

export function Paginacao({ total, pagina, porPagina = 50, aoMudar }) {
  const paginas = Math.max(1, Math.ceil((total || 0) / porPagina));
  // Se a página atual deixou de existir (ex.: excluiu o último item dela), volta para a última que existe.
  const mudar = useRef(aoMudar);
  mudar.current = aoMudar;
  useEffect(() => {
    if (total > 0 && pagina > paginas) mudar.current(paginas);
  }, [total, pagina, paginas]);
  if (!total) return null;
  const inicio = (pagina - 1) * porPagina + 1;
  const fim = Math.min(total, pagina * porPagina);
  return (
    <div className="paginacao">
      <span>{inicio}–{fim} de {total}</span>
      <div className="botoes">
        <button type="button" className="btn secundario pequeno" disabled={pagina <= 1} onClick={() => aoMudar(pagina - 1)}>Anterior</button>
        <span style={{ alignSelf: 'center' }}>Página {pagina} de {paginas}</span>
        <button type="button" className="btn secundario pequeno" disabled={pagina >= paginas} onClick={() => aoMudar(pagina + 1)}>Próxima</button>
      </div>
    </div>
  );
}

// Seletor de filial carregado da API (já respeita a filial do usuário).
export function SeletorFilial({ valor, aoMudar, todas = true, somenteAtivas = false, desabilitado = false, obrigatorio = false }) {
  const { dados } = useCarregar(`/filiais${somenteAtivas ? '?ativas=true' : ''}`);
  const filiais = dados || [];
  return (
    <select value={valor ?? ''} onChange={(e) => aoMudar(e.target.value)} disabled={desabilitado} required={obrigatorio}>
      {todas ? <option value="">Todas as filiais</option> : <option value="">Selecione…</option>}
      {filiais.map((f) => (
        <option key={f.id} value={f.id}>{f.codigo} – {f.nome}{f.ativa ? '' : ' (inativa)'}</option>
      ))}
    </select>
  );
}

// Formata IMEI para leitura: 35-123456-789012-4
export function Imei({ valor }) {
  if (!valor) return null;
  const v = String(valor);
  return <span className="mono">{`${v.slice(0, 2)}-${v.slice(2, 8)}-${v.slice(8, 14)}-${v.slice(14)}`}</span>;
}
