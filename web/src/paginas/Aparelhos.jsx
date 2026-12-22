import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs, SITUACOES } from '../api.js';
import {
  Aviso, Campo, Carregando, Imei, Modal, Paginacao, SeletorFilial, SeloSituacao, useAtrasado, useCarregar,
} from '../componentes.jsx';
import { useSessao } from '../App.jsx';

const POR_PAGINA = 50;
// "em_uso" só muda pelo vínculo (entrega e devolução).
const SITUACOES_MANUAIS = ['disponivel', 'manutencao', 'baixado'];

// Mesma regra do servidor: 15 dígitos e dígito verificador pelo algoritmo de Luhn.
export function validarImei(texto) {
  const imei = String(texto || '').replace(/\D/g, '');
  if (!imei) return { erro: 'Informe o IMEI.' };
  if (imei.length !== 15) return { erro: `O IMEI deve ter 15 dígitos (foram digitados ${imei.length}).` };
  let soma = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(imei[i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    soma += d;
  }
  if (soma % 10 !== 0) return { erro: 'IMEI inválido: o dígito verificador (último dígito) não confere. Confira a digitação.' };
  return { imei };
}

// Formulário de cadastro e edição de aparelho. aparelho = null para um novo.
export function ModalAparelho({ aparelho, aoFechar, aoSalvar }) {
  const { usuario } = useSessao();
  const novo = !aparelho;
  const restrito = Boolean(usuario.filial_id) && usuario.perfil !== 'admin';
  const emUso = aparelho?.situacao === 'em_uso';
  const [imei, setImei] = useState(aparelho?.imei || '');
  const [serial, setSerial] = useState(aparelho?.serial || '');
  const [modelo, setModelo] = useState(aparelho?.modelo || '');
  const [filial, setFilial] = useState(
    aparelho ? String(aparelho.filial_id) : (restrito ? String(usuario.filial_id) : ''),
  );
  const [situacao, setSituacao] = useState(aparelho?.situacao || 'disponivel');
  const [observacao, setObservacao] = useState(aparelho?.observacao || '');
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);

  async function salvar(e) {
    e.preventDefault();
    setErro(null);
    const v = validarImei(imei);
    if (v.erro) return setErro(v.erro);
    if (!filial) return setErro('Selecione a filial.');
    const corpo = {
      imei: v.imei, serial: serial.trim(), modelo: modelo.trim(), filial_id: Number(filial), situacao, observacao: observacao.trim(),
    };
    setEnviando(true);
    try {
      const salvo = novo
        ? await api('/aparelhos', { metodo: 'POST', corpo })
        : await api(`/aparelhos/${aparelho.id}`, { metodo: 'PUT', corpo });
      await aoSalvar(salvo);
    } catch (falha) {
      setErro(falha.message);
      setEnviando(false);
    }
  }

  return (
    <Modal
      titulo={novo ? 'Novo aparelho' : 'Editar aparelho'}
      aoFechar={aoFechar}
      rodape={(
        <div className="botoes">
          <button type="button" className="btn secundario" onClick={aoFechar} disabled={enviando}>Cancelar</button>
          <button type="submit" form="form-aparelho" className="btn" disabled={enviando}>
            {enviando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      )}
    >
      <form id="form-aparelho" onSubmit={salvar}>
        <Aviso>{erro}</Aviso>
        {emUso && (
          <Aviso tipo="info">
            Aparelho em uso: a filial e a situação só mudam pela devolução do vínculo ativo.
          </Aviso>
        )}
        <Campo rotulo="IMEI" ajuda="15 dígitos. Pode digitar com ou sem traços.">
          <input
            className="mono"
            value={imei}
            onChange={(e) => setImei(e.target.value.replace(/[^\d\s-]/g, ''))}
            inputMode="numeric"
            maxLength={20}
            autoFocus
            required
          />
        </Campo>
        <Campo rotulo="Número de série (opcional)" ajuda="Serial do fabricante, como aparece na caixa ou em Configurações › Sobre o telefone.">
          <input
            className="mono"
            value={serial}
            onChange={(e) => setSerial(e.target.value.toUpperCase())}
            maxLength={40}
          />
        </Campo>
        <Campo rotulo="Modelo (opcional)">
          <input value={modelo} onChange={(e) => setModelo(e.target.value)} maxLength={80} placeholder="Ex.: GALAXY A17 - 128GB" />
        </Campo>
        <div className="linha">
          <Campo rotulo="Filial">
            <SeletorFilial
              valor={filial}
              aoMudar={setFilial}
              todas={false}
              somenteAtivas={novo}
              desabilitado={restrito || emUso || !novo}
              obrigatorio
            />
          </Campo>
          <Campo rotulo={novo ? 'Situação inicial' : 'Situação'}>
            {emUso ? (
              <select value="em_uso" disabled>
                <option value="em_uso">{SITUACOES.em_uso}</option>
              </select>
            ) : (
              <select value={situacao} onChange={(e) => setSituacao(e.target.value)}>
                {SITUACOES_MANUAIS.map((s) => <option key={s} value={s}>{SITUACOES[s]}</option>)}
              </select>
            )}
          </Campo>
        </div>
        {!emUso && !novo && (
          <p className="suave pequeno" style={{ marginTop: 0 }}>
            Para colocar o aparelho em uso, faça a entrega a um colaborador. Para mudar de filial, use Transferir aparelhos
            (administrador).
          </p>
        )}
        <Campo rotulo="Observação">
          <textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={500} />
        </Campo>
      </form>
    </Modal>
  );
}

export default function Aparelhos() {
  const { usuario, ehAdmin, podeEditar } = useSessao();
  const restrito = Boolean(usuario.filial_id) && usuario.perfil !== 'admin';
  const [params, setParams] = useSearchParams();
  const filial = restrito ? String(usuario.filial_id) : (params.get('filial_id') || '');
  const situacao = params.get('situacao') || '';
  const qUrl = params.get('q') || '';
  const pagina = Math.max(Number(params.get('pagina')) || 1, 1);

  const [busca, setBusca] = useState(qUrl);
  const buscaAtrasada = useAtrasado(busca);
  const [editando, setEditando] = useState(undefined); // undefined = fechado; null = novo
  const [aviso, setAviso] = useState(null);
  const [erroAcao, setErroAcao] = useState(null);
  const [excluindo, setExcluindo] = useState(null);

  // Atualiza a URL; mudar um filtro volta para a página 1.
  function mudar(novos, manterPagina = false) {
    setParams((atual) => {
      const p = new URLSearchParams(atual);
      for (const [k, v] of Object.entries(novos)) {
        if (v === '' || v === null || v === undefined) p.delete(k);
        else p.set(k, String(v));
      }
      if (!manterPagina) p.delete('pagina');
      if (p.get('pagina') === '1') p.delete('pagina');
      return p;
    }, { replace: true });
  }

  useEffect(() => {
    const termo = buscaAtrasada.trim();
    if (termo !== qUrl) mudar({ q: termo });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buscaAtrasada]);

  // Se a URL mudar por fora (link do Painel), acompanha o campo de busca.
  useEffect(() => {
    setBusca((b) => (b.trim() === qUrl ? b : qUrl));
  }, [qUrl]);

  const caminho = `/aparelhos${qs({
    filial_id: filial, situacao, q: qUrl, pagina, por_pagina: POR_PAGINA,
  })}`;
  const { dados, erro, carregando, recarregar } = useCarregar(caminho);

  async function excluir(a) {
    if (!window.confirm(`Excluir o aparelho de IMEI ${a.imei}? Use só para corrigir um cadastro errado.`)) return;
    setErroAcao(null);
    setAviso(null);
    setExcluindo(a.id);
    try {
      await api(`/aparelhos/${a.id}`, { metodo: 'DELETE' });
      setAviso('Aparelho excluído.');
      await recarregar();
    } catch (falha) {
      setErroAcao(falha.message);
    } finally {
      setExcluindo(null);
    }
  }

  async function aoSalvar() {
    const novo = editando === null;
    setEditando(undefined);
    setErroAcao(null);
    setAviso(novo ? 'Aparelho cadastrado.' : 'Aparelho atualizado.');
    await recarregar();
  }

  const itens = dados?.itens || [];

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Aparelhos</h1>
          <div className="sub">Celulares por filial, identificados pelo IMEI.</div>
        </div>
        {podeEditar && (
          <div className="botoes">
            {ehAdmin && <Link to="/transferencias" className="btn secundario">Transferir</Link>}
            {ehAdmin && <Link to="/importacoes/aparelhos" className="btn secundario">Importar planilha</Link>}
            <button type="button" className="btn" onClick={() => { setAviso(null); setEditando(null); }}>
              Novo aparelho
            </button>
          </div>
        )}
      </div>

      <div className="filtros">
        <Campo rotulo="Filial">
          <SeletorFilial valor={filial} aoMudar={(v) => mudar({ filial_id: v })} desabilitado={restrito} />
        </Campo>
        <Campo rotulo="Situação">
          <select value={situacao} onChange={(e) => mudar({ situacao: e.target.value })}>
            <option value="">Todas</option>
            {Object.entries(SITUACOES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Campo>
        <Campo rotulo="Buscar">
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="IMEI, série, modelo, nome ou matrícula"
          />
        </Campo>
      </div>

      <Aviso tipo="sucesso">{aviso}</Aviso>
      <Aviso>{erroAcao}</Aviso>
      <Aviso>{erro}</Aviso>

      {carregando && !dados ? (
        <Carregando />
      ) : dados && (
        <div className="tabela-wrap">
          {itens.length === 0 ? (
            <div className="vazio">
              {filial || situacao || qUrl ? 'Nenhum aparelho encontrado com estes filtros.' : 'Nenhum aparelho cadastrado.'}
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>IMEI</th>
                  <th>Número de série</th>
                  <th>Modelo</th>
                  <th>Filial</th>
                  <th>Situação</th>
                  <th>Colaborador atual</th>
                  <th>Observação</th>
                  <th className="acoes" aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {itens.map((a) => (
                  <tr key={a.id}>
                    <td><Link to={`/aparelhos/${a.id}`}><Imei valor={a.imei} /></Link></td>
                    <td className="mono">{a.serial || <span className="suave">—</span>}</td>
                    <td>{a.modelo || <span className="suave">—</span>}</td>
                    <td>{a.filial_codigo} – {a.filial_nome}</td>
                    <td><SeloSituacao situacao={a.situacao} /></td>
                    <td>
                      {a.colaborador_id ? (
                        <>
                          <Link to={`/colaboradores/${a.colaborador_id}`}>{a.colaborador_nome}</Link>
                          {a.colaborador_matricula && <div className="suave pequeno">Matrícula {a.colaborador_matricula}</div>}
                        </>
                      ) : <span className="suave">—</span>}
                    </td>
                    <td className="suave">{a.observacao || '—'}</td>
                    <td className="acoes">
                      {podeEditar && (
                        <button type="button" className="btn secundario pequeno" onClick={() => { setAviso(null); setEditando(a); }}>
                          Editar
                        </button>
                      )}
                      {ehAdmin && (
                        <button
                          type="button"
                          className="btn perigo pequeno"
                          onClick={() => excluir(a)}
                          disabled={excluindo === a.id}
                        >
                          {excluindo === a.id ? 'Excluindo…' : 'Excluir'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Paginacao total={dados.total} pagina={pagina} porPagina={POR_PAGINA} aoMudar={(p) => mudar({ pagina: p }, true)} />
        </div>
      )}

      {editando !== undefined && (
        <ModalAparelho aparelho={editando} aoFechar={() => setEditando(undefined)} aoSalvar={aoSalvar} />
      )}
    </>
  );
}
