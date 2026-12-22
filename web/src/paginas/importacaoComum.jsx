// Peças comuns às telas de importação (colaboradores e aparelhos).
import { useState } from 'react';
import { formatarDataHora, qs } from '../api.js';
import { Aviso, Carregando, Modal, Paginacao, Selo, useCarregar } from '../componentes.jsx';

// Lista recolhível de uma categoria da prévia ou do resultado.
export function Secao({ titulo, itens, colunas, aberta = false, vazio }) {
  if (!itens?.length) return vazio ? <p className="suave">{vazio}</p> : null;
  return (
    <details className="secao-importacao" open={aberta}>
      <summary>{titulo} ({itens.length})</summary>
      <div className="tabela-wrap">
        <table>
          <thead><tr>{colunas.map((c) => <th key={c.rotulo}>{c.rotulo}</th>)}</tr></thead>
          <tbody>
            {itens.map((item, i) => (
              <tr key={`${item.matricula ?? ''}-${item.linha ?? ''}-${i}`}>
                {colunas.map((c) => <td key={c.rotulo}>{c.valor(item)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function Indicadores({ itens }) {
  return (
    <div className="indicadores">
      {itens.map(([rotulo, valor]) => (
        <div className="indicador" key={rotulo}>
          <div className="rotulo">{rotulo}</div>
          <div className="valor">{valor}</div>
        </div>
      ))}
    </div>
  );
}

export function SituacaoFilial({ f, filiais, escolha, aoEscolher, ehAdmin, ocupado }) {
  if (f.situacao === 'encontrada' || f.situacao === 'escolhida') {
    return <><Selo tipo="sucesso">{f.situacao === 'encontrada' ? 'Encontrada' : 'Escolhida'}</Selo> {f.filial_nome}</>;
  }
  if (f.situacao === 'nova') return <><Selo tipo="info">Será cadastrada</Selo> {f.texto}</>;
  // Só o administrador associa a filial da planilha a outra do cadastro (ou cadastra uma nova).
  return (
    <div>
      <Selo tipo="perigo">Pendente</Selo> {f.problema}
      {ehAdmin && (
        <div style={{ marginTop: 6 }}>
          <select value={escolha ?? ''} onChange={(e) => aoEscolher(f.chave, e.target.value)} disabled={ocupado}>
            <option value="">Escolha a filial…</option>
            {filiais.filter((x) => x.ativa).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
            {ehAdmin && !f.sem_nome && <option value="nova">Cadastrar a filial “{f.texto}”</option>}
          </select>
        </div>
      )}
    </div>
  );
}

// Filiais encontradas na planilha e como cada uma foi associada ao cadastro.
export function TabelaFiliais({ lista, filiais, escolhas, aoEscolher, ehAdmin, ocupado }) {
  return (
    <div className="tabela-wrap" style={{ marginBottom: 16 }}>
      <table>
        <thead><tr><th>Filial na planilha</th><th className="num">Linhas</th><th>No sistema</th></tr></thead>
        <tbody>
          {lista.map((f) => (
            <tr key={f.chave}>
              <td>{f.sem_nome ? <span className="suave">{f.texto}</span> : f.texto}</td>
              <td className="num">{f.linhas}</td>
              <td>
                <SituacaoFilial f={f} filiais={filiais} escolha={escolhas[f.chave]} aoEscolher={aoEscolher} ehAdmin={ehAdmin} ocupado={ocupado} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Importações anteriores de um tipo. colunas: números da tabela; detalhe(imp): conteúdo do modal.
export function HistoricoImportacoes({ tipo, versao, colunas, detalhe }) {
  const [pagina, setPagina] = useState(1);
  const [aberta, setAberta] = useState(null);
  const { dados, erro, carregando } = useCarregar(`/importacoes${qs({ tipo, pagina, por_pagina: 20 })}`, [versao]);
  const imp = useCarregar(aberta ? `/importacoes/${aberta}` : null, [aberta]);
  const itens = dados?.itens || [];
  return (
    <div className="cartao">
      <h2>Importações anteriores</h2>
      <Aviso>{erro}</Aviso>
      {carregando && !dados ? <Carregando /> : (
        <div className="tabela-wrap">
          {itens.length === 0 ? <div className="vazio">Nenhuma importação ainda.</div> : (
            <table>
              <thead>
                <tr>
                  <th>Data</th><th>Por</th><th>Arquivo</th><th>Filiais</th>
                  {colunas.map((c) => <th key={c.rotulo} className="num">{c.rotulo}</th>)}
                  <th />
                </tr>
              </thead>
              <tbody>
                {itens.map((i) => (
                  <tr key={i.id}>
                    <td>{formatarDataHora(i.criado_em)}</td>
                    <td>{i.usuario_nome || '—'}</td>
                    <td>{i.nome_arquivo}</td>
                    <td>{i.filiais || '—'}</td>
                    {colunas.map((c) => <td key={c.rotulo} className="num">{c.valor(i)}</td>)}
                    <td className="acoes"><button type="button" className="btn secundario pequeno" onClick={() => setAberta(i.id)}>Ver</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      <Paginacao total={dados?.total} pagina={pagina} porPagina={20} aoMudar={setPagina} />
      {aberta && (
        <Modal titulo="Importação" largo aoFechar={() => setAberta(null)}>
          <Aviso>{imp.erro}</Aviso>
          {!imp.dados ? <Carregando /> : (
            <>
              <p>
                {formatarDataHora(imp.dados.criado_em)} · {imp.dados.usuario_nome || '—'} · {imp.dados.nome_arquivo}
                {' '}· {imp.dados.linhas_total} linhas
              </p>
              {detalhe(imp.dados)}
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
