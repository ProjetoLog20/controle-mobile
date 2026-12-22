import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, formatarDataHora, qs } from '../api.js';
import { useSessao } from '../App.jsx';
import {
  Aviso, Campo, Carregando, Imei, Paginacao, Selo, SeletorFilial, useAtrasado, useCarregar,
} from '../componentes.jsx';

const POR_PAGINA = 50;
const TAMANHO_MAXIMO = 10 * 1024 * 1024; // mesmo limite do servidor
const TIPOS = { entrega: 'Entrega', devolucao: 'Devolução' };

export default function Termos() {
  const { usuario, podeEditar } = useSessao();
  const [params] = useSearchParams();
  const filialTravada = usuario.perfil !== 'admin' && usuario.filial_id ? String(usuario.filial_id) : null;

  const assinadoInicial = params.get('assinado');
  const [assinado, setAssinado] = useState(
    assinadoInicial === 'true' || assinadoInicial === 'false' || assinadoInicial === '' ? assinadoInicial : 'false',
  );
  const [tipo, setTipo] = useState(TIPOS[params.get('tipo')] ? params.get('tipo') : '');
  const [filial, setFilial] = useState(filialTravada ?? params.get('filial_id') ?? '');
  const [busca, setBusca] = useState(params.get('q') ?? '');
  const [pagina, setPagina] = useState(1);
  const buscaAtrasada = useAtrasado(busca.trim());

  const [mensagem, setMensagem] = useState(null);
  const [erroEnvio, setErroEnvio] = useState(null);
  const [enviandoId, setEnviandoId] = useState(null);
  const entradaArquivo = useRef(null);
  const termoAlvo = useRef(null);

  const caminho = `/termos${qs({
    assinado, tipo, filial_id: filial, q: buscaAtrasada, pagina, por_pagina: POR_PAGINA,
  })}`;
  const { dados, erro, carregando, recarregar } = useCarregar(caminho);

  // Qualquer mudança de filtro volta para a primeira página.
  function mudarFiltro(definir) {
    return (valor) => { definir(valor); setPagina(1); };
  }

  function escolherArquivo(termo) {
    setMensagem(null);
    setErroEnvio(null);
    termoAlvo.current = termo;
    if (entradaArquivo.current) {
      entradaArquivo.current.value = '';
      entradaArquivo.current.click();
    }
  }

  async function enviarArquivo(e) {
    const arquivo = e.target.files?.[0];
    const termo = termoAlvo.current;
    if (!arquivo || !termo) return;
    if (arquivo.size > TAMANHO_MAXIMO) {
      setErroEnvio(`O arquivo tem ${(arquivo.size / 1024 / 1024).toFixed(1)} MB. O limite é 10 MB.`);
      return;
    }
    const formulario = new FormData();
    formulario.append('arquivo', arquivo);
    setEnviandoId(termo.id);
    try {
      await api(`/termos/${termo.id}/assinado`, { metodo: 'POST', formulario });
      setMensagem(`Cópia assinada do termo ${termo.numero} enviada.`);
      await recarregar();
    } catch (falha) {
      setErroEnvio(falha.message);
    } finally {
      setEnviandoId(null);
      termoAlvo.current = null;
    }
  }

  const itens = dados?.itens ?? [];

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Termos</h1>
          <div className="sub">Termos de responsabilidade (entrega) e de devolução gerados nos vínculos.</div>
        </div>
      </div>

      <div className="filtros">
        <Campo rotulo="Situação">
          <select value={assinado} onChange={(e) => mudarFiltro(setAssinado)(e.target.value)}>
            <option value="false">Pendentes de assinatura</option>
            <option value="true">Assinados</option>
            <option value="">Todos</option>
          </select>
        </Campo>
        <Campo rotulo="Tipo">
          <select value={tipo} onChange={(e) => mudarFiltro(setTipo)(e.target.value)}>
            <option value="">Todos</option>
            <option value="entrega">Entrega</option>
            <option value="devolucao">Devolução</option>
          </select>
        </Campo>
        <Campo rotulo="Filial">
          <SeletorFilial valor={filial} aoMudar={mudarFiltro(setFilial)} desabilitado={Boolean(filialTravada)} />
        </Campo>
        <Campo rotulo="Buscar">
          <input
            type="search"
            value={busca}
            onChange={(e) => mudarFiltro(setBusca)(e.target.value)}
            placeholder="Número, IMEI, nome ou matrícula"
          />
        </Campo>
      </div>

      <Aviso tipo="sucesso">{mensagem}</Aviso>
      <Aviso>{erroEnvio}</Aviso>
      <Aviso>{erro}</Aviso>

      <input
        ref={entradaArquivo}
        type="file"
        accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
        style={{ display: 'none' }}
        onChange={enviarArquivo}
      />

      <div className="tabela-wrap">
        {carregando && !dados ? (
          <Carregando />
        ) : !itens.length ? (
          <div className="vazio">
            {erro ? 'Não foi possível carregar os termos.' : 'Nenhum termo encontrado com estes filtros.'}
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Nº</th>
                <th>Tipo</th>
                <th>Colaborador</th>
                <th>IMEI</th>
                <th>Filial</th>
                <th>Gerado em</th>
                <th>Situação</th>
                <th className="acoes">Ações</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((t) => (
                <tr key={t.id}>
                  <td className="mono">{t.numero}</td>
                  <td>{TIPOS[t.tipo] || t.tipo}</td>
                  <td>
                    {t.colaborador_nome}
                    <div className="suave pequeno">Matrícula {t.colaborador_matricula}</div>
                  </td>
                  <td><Imei valor={t.aparelho_imei} /></td>
                  <td>{t.filial_nome}</td>
                  <td>
                    {formatarDataHora(t.gerado_em)}
                    {t.gerado_por_nome && <div className="suave pequeno">por {t.gerado_por_nome}</div>}
                  </td>
                  <td>
                    {t.assinado ? (
                      <>
                        <Selo tipo="sucesso">Assinado</Selo>
                        {t.assinado_enviado_em && (
                          <div className="suave pequeno">enviado em {formatarDataHora(t.assinado_enviado_em)}</div>
                        )}
                      </>
                    ) : (
                      <Selo tipo="alerta">Pendente</Selo>
                    )}
                  </td>
                  <td className="acoes">
                    <a className="btn secundario pequeno" href={`/api/termos/${t.id}/pdf`} target="_blank" rel="noopener noreferrer">
                      PDF
                    </a>
                    {t.assinado && (
                      <a className="btn secundario pequeno" href={`/api/termos/${t.id}/assinado`} target="_blank" rel="noopener noreferrer">
                        Cópia assinada
                      </a>
                    )}
                    {podeEditar && (
                      <button
                        type="button"
                        className="btn pequeno"
                        disabled={enviandoId !== null}
                        onClick={() => escolherArquivo(t)}
                        title="PDF, JPG ou PNG de até 10 MB"
                      >
                        {enviandoId === t.id ? 'Enviando…' : t.assinado ? 'Substituir assinada' : 'Enviar assinada'}
                      </button>
                    )}
                    <Link className="btn link" to={`/vinculos/${t.vinculo_id}`}>Vínculo</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Paginacao total={dados?.total ?? 0} pagina={pagina} porPagina={POR_PAGINA} aoMudar={setPagina} />
      </div>
    </>
  );
}
