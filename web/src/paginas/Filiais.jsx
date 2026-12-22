import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api.js';
import { Aviso, Campo, Carregando, Modal, Selo, useCarregar } from '../componentes.jsx';
import { useSessao } from '../App.jsx';

const VAZIA = { codigo: '', nome: '', cidade: '', uf: '', ativa: true };

function FormFilial({ filial, aoFechar, aoSalvar }) {
  const editando = Boolean(filial?.id);
  const [form, setForm] = useState(() => (editando
    ? { codigo: filial.codigo || '', nome: filial.nome || '', cidade: filial.cidade || '', uf: filial.uf || '', ativa: Boolean(filial.ativa) }
    : VAZIA));
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const mudar = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  async function salvar(e) {
    e.preventDefault();
    setErro(null);
    const uf = form.uf.trim();
    if (uf && !/^[A-Za-z]{2}$/.test(uf)) return setErro('UF deve ter 2 letras.');
    setEnviando(true);
    try {
      const corpo = { ...form, codigo: form.codigo.trim(), nome: form.nome.trim(), cidade: form.cidade.trim(), uf: uf.toUpperCase() };
      await api(editando ? `/filiais/${filial.id}` : '/filiais', { metodo: editando ? 'PUT' : 'POST', corpo });
      await aoSalvar();
    } catch (falha) {
      setErro(falha.message);
      setEnviando(false);
    }
  }

  return (
    <Modal
      titulo={editando ? `Editar filial ${filial.codigo}` : 'Nova filial'}
      aoFechar={aoFechar}
      rodape={(
        <div className="botoes">
          <button type="button" className="btn secundario" onClick={aoFechar} disabled={enviando}>Cancelar</button>
          <button type="submit" form="form-filial" className="btn" disabled={enviando}>{enviando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      )}
    >
      <form id="form-filial" onSubmit={salvar}>
        <Aviso>{erro}</Aviso>
        <div className="linha">
          <Campo rotulo="Código" ajuda="Identificador curto, único. Ex.: SPO01.">
            <input value={form.codigo} onChange={mudar('codigo')} maxLength={20} required autoFocus />
          </Campo>
          <Campo rotulo="Nome">
            <input value={form.nome} onChange={mudar('nome')} maxLength={120} required />
          </Campo>
        </div>
        <div className="linha">
          <Campo rotulo="Cidade">
            <input value={form.cidade} onChange={mudar('cidade')} maxLength={120} />
          </Campo>
          <Campo rotulo="UF">
            <input value={form.uf} onChange={mudar('uf')} maxLength={2} pattern="[A-Za-z]{2}" title="2 letras" style={{ textTransform: 'uppercase' }} />
          </Campo>
        </div>
        <label className="check">
          <input type="checkbox" checked={form.ativa} onChange={mudar('ativa')} />
          Filial ativa
        </label>
        {editando && !form.ativa && filial.ativa && (
          <Aviso tipo="alerta">
            Filial inativa some do painel e dos seletores de novos cadastros. Só é possível desativar se não houver vínculos ativos.
          </Aviso>
        )}
      </form>
    </Modal>
  );
}

export default function Filiais() {
  const { ehAdmin } = useSessao();
  const { dados, erro, carregando, recarregar } = useCarregar('/filiais');
  const [editando, setEditando] = useState(null); // null = fechado; {} = nova; filial = edição
  const [sucesso, setSucesso] = useState(null);
  const filiais = dados || [];

  async function aoSalvar() {
    const nova = !editando?.id;
    setEditando(null);
    setSucesso(nova ? 'Filial cadastrada.' : 'Filial atualizada.');
    await recarregar();
  }

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Filiais</h1>
          <div className="sub">Aparelhos, colaboradores e vínculos são sempre de uma filial.</div>
        </div>
        {ehAdmin && (
          <button type="button" className="btn" onClick={() => { setSucesso(null); setEditando({}); }}>Nova filial</button>
        )}
      </div>

      <Aviso>{erro}</Aviso>
      <Aviso tipo="sucesso">{sucesso}</Aviso>

      {carregando && !dados ? <Carregando /> : (
        <div className="tabela-wrap">
          {filiais.length === 0 ? (
            <div className="vazio">
              Nenhuma filial cadastrada.{ehAdmin && ' Use "Nova filial" para começar.'}
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Nome</th>
                  <th>Cidade/UF</th>
                  <th className="num">Aparelhos</th>
                  <th className="num">Colaboradores</th>
                  <th className="num">Vínculos ativos</th>
                  <th>Situação</th>
                  {ehAdmin && <th />}
                </tr>
              </thead>
              <tbody>
                {filiais.map((f) => (
                  <tr key={f.id}>
                    <td className="mono">{f.codigo}</td>
                    <td>{f.nome}</td>
                    <td>{[f.cidade, f.uf].filter(Boolean).join('/') || <span className="suave">—</span>}</td>
                    <td className="num"><Link to={`/aparelhos${qs({ filial_id: f.id })}`}>{f.aparelhos}</Link></td>
                    <td className="num"><Link to={`/colaboradores${qs({ filial_id: f.id, ativo: 'true' })}`}>{f.colaboradores}</Link></td>
                    <td className="num"><Link to={`/vinculos${qs({ filial_id: f.id, status: 'ativo' })}`}>{f.vinculos_ativos}</Link></td>
                    <td>{f.ativa ? <Selo tipo="sucesso">Ativa</Selo> : <Selo tipo="neutro">Inativa</Selo>}</td>
                    {ehAdmin && (
                      <td className="acoes">
                        <button type="button" className="btn secundario pequeno" onClick={() => { setSucesso(null); setEditando(f); }}>Editar</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {ehAdmin && editando && (
        <FormFilial filial={editando} aoFechar={() => setEditando(null)} aoSalvar={aoSalvar} />
      )}
    </>
  );
}
