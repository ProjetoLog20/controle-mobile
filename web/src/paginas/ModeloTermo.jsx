import { useEffect, useRef, useState } from 'react';
import { abrirBlob, api, formatarDataHora } from '../api.js';
import { useSessao } from '../App.jsx';
import { Aviso, Campo, Carregando, useCarregar } from '../componentes.jsx';

const CAMPOS_FORMULARIO = [
  'empresa_nome', 'empresa_cnpj', 'empresa_endereco', 'cidade_assinatura',
  'titulo_entrega', 'texto_entrega', 'titulo_devolucao', 'texto_devolucao',
];

const ROTULO_TEXTO = { texto_entrega: 'texto de entrega', texto_devolucao: 'texto de devolução' };

function formularioDe(modelo) {
  const f = {};
  for (const c of CAMPOS_FORMULARIO) f[c] = modelo?.[c] ?? '';
  return f;
}

export default function ModeloTermo() {
  const { usuario } = useSessao();
  const { dados, erro, carregando } = useCarregar('/modelo-termo');
  const [formulario, setFormulario] = useState(null);
  const [original, setOriginal] = useState(null);
  const [atualizacao, setAtualizacao] = useState(null);
  const [erroAcao, setErroAcao] = useState(null);
  const [mensagem, setMensagem] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [gerandoPrevia, setGerandoPrevia] = useState(null);
  const [ultimoTexto, setUltimoTexto] = useState('texto_entrega');
  const refs = { texto_entrega: useRef(null), texto_devolucao: useRef(null) };

  // Preenche o formulário quando o modelo chega do servidor.
  useEffect(() => {
    if (dados?.modelo && formulario === null) {
      const f = formularioDe(dados.modelo);
      setFormulario(f);
      setOriginal(f);
      setAtualizacao({ em: dados.modelo.atualizado_em, por: dados.modelo.atualizado_por_nome });
    }
  }, [dados, formulario]);

  const alterado = formulario !== null && original !== null
    && CAMPOS_FORMULARIO.some((c) => formulario[c] !== original[c]);

  // Aviso do navegador ao fechar ou recarregar a aba com alterações não salvas.
  useEffect(() => {
    if (!alterado) return undefined;
    const aoSair = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', aoSair);
    return () => window.removeEventListener('beforeunload', aoSair);
  }, [alterado]);

  function mudar(campo, valor) {
    setFormulario((f) => ({ ...f, [campo]: valor }));
    setMensagem(null);
  }

  // Insere {{chave}} na posição do cursor do último texto focado.
  function inserirCampo(chave) {
    const alvo = ultimoTexto;
    const elemento = refs[alvo].current;
    const marcador = `{{${chave}}}`;
    const valor = formulario[alvo];
    const inicio = elemento ? elemento.selectionStart ?? valor.length : valor.length;
    const fim = elemento ? elemento.selectionEnd ?? inicio : inicio;
    mudar(alvo, valor.slice(0, inicio) + marcador + valor.slice(fim));
    requestAnimationFrame(() => {
      const el = refs[alvo].current;
      if (!el) return;
      el.focus();
      const pos = inicio + marcador.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function salvar(e) {
    e.preventDefault();
    setErroAcao(null);
    setMensagem(null);
    setSalvando(true);
    try {
      const salvo = await api('/modelo-termo', { metodo: 'PUT', corpo: formulario });
      const f = formularioDe(salvo);
      setFormulario(f);
      setOriginal(f);
      // A resposta do PUT não traz o nome; quem salvou foi o usuário da sessão.
      setAtualizacao({ em: salvo.atualizado_em, por: usuario.nome });
      setMensagem('Modelo salvo. Os próximos termos gerados usarão este texto.');
    } catch (falha) {
      setErroAcao(falha.message);
    } finally {
      setSalvando(false);
    }
  }

  async function previa(tipo) {
    setErroAcao(null);
    setGerandoPrevia(tipo);
    try {
      await abrirBlob(api('/modelo-termo/previa', { metodo: 'POST', corpo: { ...formulario, tipo }, blob: true }));
    } catch (falha) {
      setErroAcao(falha.message);
    } finally {
      setGerandoPrevia(null);
    }
  }

  if (carregando && !dados) return <Carregando />;
  if (erro && !dados) {
    return (
      <>
        <div className="cabecalho"><h1>Modelo do termo</h1></div>
        <Aviso>{erro}</Aviso>
      </>
    );
  }
  if (!formulario) return <Carregando />;

  const campos = dados?.campos ?? {};
  const ocupado = salvando || gerandoPrevia !== null;

  const areaTexto = (campo) => (
    <textarea
      ref={refs[campo]}
      value={formulario[campo]}
      onChange={(e) => mudar(campo, e.target.value)}
      onFocus={() => setUltimoTexto(campo)}
      rows={campo === 'texto_entrega' ? 18 : 12}
      maxLength={20000}
      required
      className="mono"
    />
  );

  return (
    <form onSubmit={salvar}>
      <div className="cabecalho">
        <div>
          <h1>Modelo do termo</h1>
          <div className="sub">
            {atualizacao?.em
              ? `Atualizado em ${formatarDataHora(atualizacao.em)}${atualizacao.por ? ` por ${atualizacao.por}` : ''}`
              : 'Ainda não alterado.'}
            {alterado && <strong> · Há alterações não salvas.</strong>}
          </div>
        </div>
        <div className="botoes">
          <button type="button" className="btn secundario" disabled={ocupado} onClick={() => previa('entrega')}>
            {gerandoPrevia === 'entrega' ? 'Gerando…' : 'Pré-visualizar entrega'}
          </button>
          <button type="button" className="btn secundario" disabled={ocupado} onClick={() => previa('devolucao')}>
            {gerandoPrevia === 'devolucao' ? 'Gerando…' : 'Pré-visualizar devolução'}
          </button>
          <button type="submit" className="btn" disabled={ocupado || !alterado}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </div>

      <Aviso tipo="info">
        Separe os parágrafos com uma linha em branco. As alterações valem para os termos gerados depois de salvar;
        termos já emitidos e ainda não assinados podem ser gerados de novo na tela do vínculo.
        A pré-visualização usa o texto da tela, mesmo antes de salvar, com dados fictícios.
      </Aviso>
      <Aviso tipo="sucesso">{mensagem}</Aviso>
      <Aviso>{erroAcao}</Aviso>

      <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1fr) 300px', alignItems: 'start' }}>
        <div>
          <div className="cartao">
            <h2>Dados da empresa</h2>
            <div className="linha">
              <Campo rotulo="Razão social">
                <input value={formulario.empresa_nome} onChange={(e) => mudar('empresa_nome', e.target.value)} maxLength={200} />
              </Campo>
              <Campo rotulo="CNPJ">
                <input value={formulario.empresa_cnpj} onChange={(e) => mudar('empresa_cnpj', e.target.value)} maxLength={30} />
              </Campo>
            </div>
            <div className="linha">
              <Campo rotulo="Endereço">
                <input value={formulario.empresa_endereco} onChange={(e) => mudar('empresa_endereco', e.target.value)} maxLength={300} />
              </Campo>
              <Campo rotulo="Cidade da assinatura">
                <input value={formulario.cidade_assinatura} onChange={(e) => mudar('cidade_assinatura', e.target.value)} maxLength={100} />
              </Campo>
            </div>
          </div>

          <div className="cartao">
            <h2>Termo de entrega (responsabilidade)</h2>
            <Campo rotulo="Título">
              <input value={formulario.titulo_entrega} onChange={(e) => mudar('titulo_entrega', e.target.value)} maxLength={200} required />
            </Campo>
            <Campo rotulo="Texto" ajuda="Use {{campo}} para inserir dados do colaborador, do aparelho e do vínculo.">
              {areaTexto('texto_entrega')}
            </Campo>
          </div>

          <div className="cartao">
            <h2>Termo de devolução</h2>
            <Campo rotulo="Título">
              <input value={formulario.titulo_devolucao} onChange={(e) => mudar('titulo_devolucao', e.target.value)} maxLength={200} required />
            </Campo>
            <Campo rotulo="Texto">
              {areaTexto('texto_devolucao')}
            </Campo>
          </div>
        </div>

        <aside className="cartao" style={{ position: 'sticky', top: 16, maxHeight: 'calc(100vh - 32px)', overflowY: 'auto' }}>
          <h2>Campos disponíveis</h2>
          <p className="suave pequeno" style={{ marginTop: 0 }}>
            Clique para inserir no cursor do {ROTULO_TEXTO[ultimoTexto]}.
          </p>
          <div className="lista-escolha" style={{ maxHeight: 'none' }}>
            {Object.entries(campos).map(([chave, descricao]) => (
              <button
                type="button"
                key={chave}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => inserirCampo(chave)}
                title={`Inserir {{${chave}}}`}
                style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
              >
                <span className="mono">{`{{${chave}}}`}</span>
                <span className="suave pequeno">{descricao}</span>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </form>
  );
}
