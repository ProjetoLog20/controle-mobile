import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  api, formatarData, formatarDataHora, formatarReais, hojeIso, MOTIVOS_DESCONTO, SITUACOES,
} from '../api.js';
import {
  useCarregar, Aviso, Carregando, Modal, Campo, Selo, SeloSituacao, Imei,
} from '../componentes.jsx';
import { useSessao } from '../App.jsx';

const TAMANHO_MAXIMO = 10 * 1024 * 1024;
const TIPOS_ACEITOS = '.pdf,.jpg,.jpeg,.png';
const NOMES_TIPO = { entrega: 'Termo de responsabilidade (entrega)', devolucao: 'Termo de devolução' };

function Texto({ valor, vazio = '—' }) {
  if (!valor) return <span className="suave">{vazio}</span>;
  return <span style={{ whiteSpace: 'pre-wrap' }}>{valor}</span>;
}

// Uma linha do cartão "Termos": abrir PDF, cópia assinada, envio e nova geração.
function LinhaTermo({ termo, podeEditar, aoAlterar }) {
  const entrada = useRef(null);
  const [enviando, setEnviando] = useState(false);
  const [regerando, setRegerando] = useState(false);
  const [erro, setErro] = useState(null);
  const [sucesso, setSucesso] = useState(null);
  const [confirmandoRegerar, setConfirmandoRegerar] = useState(false);

  async function enviarAssinado(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;
    setErro(null);
    setSucesso(null);
    if (arquivo.size > TAMANHO_MAXIMO) {
      setErro('O arquivo tem mais de 10 MB. Digitalize com resolução menor ou envie em PDF.');
      return;
    }
    if (!/\.(pdf|jpe?g|png)$/i.test(arquivo.name)) {
      setErro('Envie um arquivo PDF, JPG ou PNG.');
      return;
    }
    const formulario = new FormData();
    formulario.append('arquivo', arquivo);
    setEnviando(true);
    try {
      await api(`/termos/${termo.id}/assinado`, { metodo: 'POST', formulario });
      setSucesso(termo.assinado ? 'Cópia assinada substituída.' : 'Cópia assinada enviada.');
      await aoAlterar();
    } catch (falha) {
      setErro(falha.message);
    } finally {
      setEnviando(false);
    }
  }

  async function regerar() {
    setErro(null);
    setSucesso(null);
    setRegerando(true);
    try {
      await api(`/termos/${termo.id}/regerar`, { metodo: 'POST' });
      setConfirmandoRegerar(false);
      setSucesso(`Termo ${termo.numero} gerado novamente com o modelo atual.`);
      await aoAlterar();
    } catch (falha) {
      setErro(falha.message);
      setConfirmandoRegerar(false);
    } finally {
      setRegerando(false);
    }
  }

  const ocupado = enviando || regerando;

  return (
    <div style={{ padding: '12px 0', borderTop: '1px solid var(--borda)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <strong className="mono">{termo.numero}</strong>{' '}
          {termo.assinado ? <Selo tipo="sucesso">Assinado</Selo> : <Selo tipo="alerta">Pendente</Selo>}
          <div className="suave pequeno">
            {NOMES_TIPO[termo.tipo] || termo.tipo} · gerado em {formatarDataHora(termo.gerado_em)}
            {termo.assinado && termo.assinado_enviado_em && ` · cópia assinada enviada em ${formatarDataHora(termo.assinado_enviado_em)}`}
          </div>
        </div>
        <div className="botoes">
          <a className="btn secundario pequeno" href={`/api/termos/${termo.id}/pdf`} target="_blank" rel="noopener noreferrer">
            Abrir PDF
          </a>
          {termo.assinado && (
            <a className="btn secundario pequeno" href={`/api/termos/${termo.id}/assinado`} target="_blank" rel="noopener noreferrer">
              Ver cópia assinada
            </a>
          )}
          {podeEditar && (
            <>
              <input
                ref={entrada}
                type="file"
                accept={TIPOS_ACEITOS}
                onChange={enviarAssinado}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                className="btn pequeno"
                disabled={ocupado}
                onClick={() => entrada.current?.click()}
              >
                {enviando ? 'Enviando…' : termo.assinado ? 'Substituir cópia assinada' : 'Enviar cópia assinada'}
              </button>
              {!termo.assinado && (
                <button
                  type="button"
                  className="btn secundario pequeno"
                  disabled={ocupado}
                  onClick={() => { setErro(null); setSucesso(null); setConfirmandoRegerar(true); }}
                >
                  Gerar novamente
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {podeEditar && !termo.assinado && (
        <div className="suave pequeno" style={{ marginTop: 4 }}>
          Cópia assinada: PDF, JPG ou PNG de até 10 MB.
        </div>
      )}
      <div style={{ marginTop: erro || sucesso ? 8 : 0 }}>
        <Aviso>{erro}</Aviso>
        <Aviso tipo="sucesso">{sucesso}</Aviso>
      </div>

      {confirmandoRegerar && (
        <Modal
          titulo={`Gerar novamente o termo ${termo.numero}`}
          aoFechar={() => { if (!regerando) setConfirmandoRegerar(false); }}
          rodape={(
            <div className="botoes">
              <button type="button" className="btn secundario" disabled={regerando} onClick={() => setConfirmandoRegerar(false)}>
                Cancelar
              </button>
              <button type="button" className="btn" disabled={regerando} onClick={regerar}>
                {regerando ? 'Gerando…' : 'Gerar novamente'}
              </button>
            </div>
          )}
        >
          <p style={{ marginTop: 0 }}>
            O PDF será gerado de novo com o <strong>modelo do termo atual</strong> e os dados atuais do cadastro,
            mantendo o mesmo número ({termo.numero}).
          </p>
          <p>
            O PDF anterior será substituído. Use esta opção, por exemplo, depois de corrigir o modelo ou um cadastro,
            e antes de colher a assinatura.
          </p>
        </Modal>
      )}
    </div>
  );
}

// Valor, motivo e descrição do desconto (na devolução e na correção pelo administrador).
function CamposDesconto({ form, setForm }) {
  const campo = (nome) => ({ value: form[nome], onChange: (e) => setForm((f) => ({ ...f, [nome]: e.target.value })) });
  return (
    <div className="caixa-desconto">
      <div className="linha">
        <Campo rotulo="Valor do desconto (R$)">
          <input
            inputMode="decimal"
            placeholder="Ex.: 350,00"
            maxLength={15}
            value={form.desconto_valor}
            onChange={(e) => setForm((f) => ({ ...f, desconto_valor: e.target.value.replace(/[^\d.,]/g, '') }))}
          />
        </Campo>
        <Campo rotulo="Motivo do desconto">
          <select {...campo('desconto_motivo')}>
            <option value="">Selecione…</option>
            {Object.entries(MOTIVOS_DESCONTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Campo>
      </div>
      <Campo rotulo={form.desconto_motivo === 'outro' ? 'Descrição do motivo' : 'Descrição do motivo (opcional)'}>
        <textarea maxLength={500} rows={2} {...campo('desconto_descricao')} placeholder="Ex.: tela trincada no canto superior" />
      </Campo>
      <p className="suave pequeno" style={{ margin: 0 }}>
        O desconto sai no termo de devolução, para o colaborador assinar ciente, e no relatório de descontos do RH.
      </p>
    </div>
  );
}

function validarDesconto(form) {
  if (!form.gerar_desconto) return null;
  if (!String(form.desconto_valor).trim()) return 'Informe o valor do desconto.';
  if (!form.desconto_motivo) return 'Escolha o motivo do desconto.';
  if (form.desconto_motivo === 'outro' && !form.desconto_descricao.trim()) return 'Descreva o motivo do desconto.';
  return null;
}

// Correção do desconto depois da devolução (só administrador): inclui, altera ou retira, com justificativa.
function ModalCorrigirDesconto({ vinculo, aoFechar, aoConcluir }) {
  const [form, setForm] = useState({
    gerar_desconto: Boolean(vinculo.desconto_valor),
    desconto_valor: vinculo.desconto_valor ? String(vinculo.desconto_valor).replace('.', ',') : '',
    desconto_motivo: vinculo.desconto_motivo || '',
    desconto_descricao: vinculo.desconto_descricao || '',
    justificativa: '',
  });
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const termoDev = (vinculo.termos || []).find((t) => t.tipo === 'devolucao');

  async function salvar(e) {
    e.preventDefault();
    setErro(null);
    const problema = validarDesconto(form);
    if (problema) return setErro(problema);
    if (form.justificativa.trim().length < 5) return setErro('Informe a justificativa da correção.');
    setEnviando(true);
    try {
      const r = await api(`/vinculos/${vinculo.id}/desconto`, { metodo: 'POST', corpo: form });
      await aoConcluir(r);
    } catch (falha) {
      setErro(falha.message);
      setEnviando(false);
    }
  }
  const fechar = () => { if (!enviando) aoFechar(); };

  return (
    <Modal
      titulo="Corrigir desconto"
      aoFechar={fechar}
      rodape={(
        <div className="botoes">
          <button type="button" className="btn secundario" onClick={fechar} disabled={enviando}>Cancelar</button>
          <button type="submit" form="form-corrigir-desconto" className="btn" disabled={enviando}>
            {enviando ? 'Salvando…' : 'Salvar correção'}
          </button>
        </div>
      )}
    >
      <form id="form-corrigir-desconto" onSubmit={salvar}>
        <Aviso>{erro}</Aviso>
        <label className="check">
          <input
            type="checkbox"
            checked={form.gerar_desconto}
            onChange={(e) => setForm((f) => ({ ...f, gerar_desconto: e.target.checked }))}
          />
          Gerar desconto para o colaborador
        </label>
        {form.gerar_desconto && <CamposDesconto form={form} setForm={setForm} />}
        <Campo rotulo="Justificativa da correção">
          <textarea
            maxLength={500}
            rows={2}
            value={form.justificativa}
            onChange={(e) => setForm((f) => ({ ...f, justificativa: e.target.value }))}
            placeholder="Ex.: valor do conserto confirmado pela assistência"
          />
        </Campo>
        {termoDev && (
          <p className="suave pequeno" style={{ margin: 0 }}>
            {termoDev.assinado
              ? `O termo de devolução ${termoDev.numero} já tem cópia assinada e não muda: ele continua mostrando o desconto anterior.`
              : `O termo de devolução ${termoDev.numero} ainda não foi assinado e será gerado de novo com o desconto corrigido.`}
          </p>
        )}
      </form>
    </Modal>
  );
}

// Modal de devolução: encerra o vínculo e gera o termo de devolução.
function ModalDevolucao({ vinculo, aoFechar, aoConcluir }) {
  const hoje = hojeIso();
  const [form, setForm] = useState({
    data_devolucao: hoje < vinculo.data_entrega ? vinculo.data_entrega : hoje,
    situacao_apos_devolucao: 'disponivel',
    estado_devolucao: '',
    observacao_devolucao: '',
    gerar_desconto: false,
    desconto_valor: '',
    desconto_motivo: '',
    desconto_descricao: '',
  });
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);

  function campo(nome) {
    return {
      value: form[nome],
      onChange: (e) => setForm((f) => ({ ...f, [nome]: e.target.value })),
    };
  }

  async function salvar(e) {
    e.preventDefault();
    setErro(null);
    if (!form.data_devolucao) return setErro('Informe a data de devolução.');
    if (form.data_devolucao < vinculo.data_entrega) {
      return setErro(`A devolução não pode ser anterior à entrega (${formatarData(vinculo.data_entrega)}).`);
    }
    const problemaDesconto = validarDesconto(form);
    if (problemaDesconto) return setErro(problemaDesconto);
    const corpo = form.gerar_desconto
      ? form
      : { ...form, desconto_valor: undefined, desconto_motivo: undefined, desconto_descricao: undefined };
    setEnviando(true);
    try {
      const r = await api(`/vinculos/${vinculo.id}/devolucao`, { metodo: 'POST', corpo });
      await aoConcluir(r.termo);
    } catch (falha) {
      setErro(falha.message);
      setEnviando(false);
    }
  }

  const fechar = () => { if (!enviando) aoFechar(); };

  return (
    <Modal
      titulo="Registrar devolução"
      aoFechar={fechar}
      rodape={(
        <div className="botoes">
          <button type="button" className="btn secundario" onClick={fechar} disabled={enviando}>Cancelar</button>
          <button type="submit" form="form-devolucao" className="btn" disabled={enviando}>
            {enviando ? 'Registrando…' : 'Registrar devolução e gerar termo'}
          </button>
        </div>
      )}
    >
      <form id="form-devolucao" onSubmit={salvar}>
        <p style={{ marginTop: 0 }}>
          Aparelho <Imei valor={vinculo.aparelho_imei} /> com {vinculo.colaborador_nome}, entregue em {formatarData(vinculo.data_entrega)}.
        </p>
        <Aviso>{erro}</Aviso>
        <div className="linha">
          <Campo rotulo="Data de devolução">
            <input type="date" required min={vinculo.data_entrega} max={hojeIso()} {...campo('data_devolucao')} />
          </Campo>
          <Campo rotulo="Situação do aparelho após a devolução">
            <select {...campo('situacao_apos_devolucao')}>
              {['disponivel', 'manutencao', 'baixado'].map((s) => (
                <option key={s} value={s}>{SITUACOES[s]}</option>
              ))}
            </select>
          </Campo>
        </div>
        <Campo rotulo="Estado do aparelho na devolução">
          <textarea maxLength={500} rows={2} {...campo('estado_devolucao')} placeholder="Ex.: tela trincada, sem carregador" />
        </Campo>
        <Campo rotulo="Observação">
          <textarea maxLength={1000} rows={2} {...campo('observacao_devolucao')} />
        </Campo>
        <label className="check">
          <input
            type="checkbox"
            checked={form.gerar_desconto}
            onChange={(e) => setForm((f) => ({ ...f, gerar_desconto: e.target.checked }))}
          />
          Gerar desconto para o colaborador
        </label>
        {form.gerar_desconto && <CamposDesconto form={form} setForm={setForm} />}
      </form>
    </Modal>
  );
}

export default function VinculoDetalhe() {
  const { id } = useParams();
  const { podeEditar, ehAdmin } = useSessao();
  const { dados: v, erro, carregando, recarregar } = useCarregar(`/vinculos/${encodeURIComponent(id)}`);
  const [devolvendo, setDevolvendo] = useState(false);
  const [corrigindo, setCorrigindo] = useState(false);
  const [avisoDesconto, setAvisoDesconto] = useState(null);
  const [termoDevolucao, setTermoDevolucao] = useState(null);

  if (carregando && !v) return <Carregando />;
  if (!v) {
    return (
      <>
        <div className="cabecalho">
          <h1>Vínculo</h1>
          <Link className="btn secundario" to="/vinculos">Voltar para vínculos</Link>
        </div>
        <Aviso>{erro || 'Vínculo não encontrado.'}</Aviso>
      </>
    );
  }

  const ativo = v.status === 'ativo';
  const termos = v.termos || [];

  async function concluirCorrecao(r) {
    setCorrigindo(false);
    // O aviso aparece só depois de recarregar, junto com os valores corrigidos.
    await recarregar();
    setAvisoDesconto(r.termo_regerado
      ? 'Desconto corrigido. O termo de devolução foi gerado de novo com o valor corrigido: imprima e colha a assinatura.'
      : r.termo_assinado_desatualizado
        ? 'Desconto corrigido. Atenção: a cópia assinada do termo de devolução mostra o desconto anterior.'
        : 'Desconto corrigido.');
  }

  async function concluirDevolucao(termo) {
    setDevolvendo(false);
    setTermoDevolucao(termo);
    await recarregar();
  }

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>
            Vínculo nº {v.id}{' '}
            {ativo ? <Selo tipo="info">Ativo</Selo> : <Selo tipo="neutro">Encerrado</Selo>}
          </h1>
          <div className="sub">
            <Imei valor={v.aparelho_imei} /> · {v.colaborador_nome} · {v.filial_nome}
          </div>
        </div>
        <div className="botoes">
          <Link className="btn secundario" to="/vinculos">Voltar para vínculos</Link>
          {ativo && podeEditar && (
            <button type="button" className="btn" onClick={() => { setTermoDevolucao(null); setDevolvendo(true); }}>
              Registrar devolução
            </button>
          )}
        </div>
      </div>

      <Aviso>{erro}</Aviso>

      {termoDevolucao && (
        <Aviso tipo="sucesso">
          Devolução registrada. Termo de devolução nº <strong>{termoDevolucao.numero}</strong> gerado.{' '}
          <a href={`/api/termos/${termoDevolucao.id}/pdf`} target="_blank" rel="noopener noreferrer">
            Abrir termo de devolução para imprimir
          </a>
        </Aviso>
      )}

      <div className="grade grade-2">
        <div className="cartao">
          <h2>Aparelho e colaborador</h2>
          <dl className="detalhes">
            <dt>Filial</dt>
            <dd>{v.filial_codigo} – {v.filial_nome}</dd>
            <dt>Aparelho (IMEI)</dt>
            <dd><Link to={`/aparelhos/${v.aparelho_id}`}><Imei valor={v.aparelho_imei} /></Link></dd>
            <dt>Colaborador</dt>
            <dd><Link to={`/colaboradores/${v.colaborador_id}`}>{v.colaborador_nome}</Link></dd>
            <dt>Matrícula</dt>
            <dd>{v.colaborador_matricula}</dd>
            <dt>CPF</dt>
            <dd><Texto valor={v.colaborador_cpf_mascarado} vazio="não informado" /></dd>
            <dt>Função</dt>
            <dd><Texto valor={v.colaborador_funcao} /></dd>
          </dl>
        </div>

        <div className="cartao" style={{ marginTop: 0 }}>
          <h2>Entrega</h2>
          <dl className="detalhes">
            <dt>Data de entrega</dt>
            <dd>{formatarData(v.data_entrega)}</dd>
            <dt>Estado na entrega</dt>
            <dd><Texto valor={v.estado_entrega} vazio="sem ressalvas" /></dd>
            <dt>Acessórios</dt>
            <dd><Texto valor={v.acessorios} /></dd>
            <dt>Observação</dt>
            <dd><Texto valor={v.observacao_entrega} /></dd>
            {v.justificativa_excecao && (
              <>
                <dt>Justificativa (2º aparelho)</dt>
                <dd><Texto valor={v.justificativa_excecao} /></dd>
              </>
            )}
            <dt>Registrado por</dt>
            <dd>
              {v.criado_por_nome || <span className="suave">—</span>}
              <span className="suave pequeno"> em {formatarDataHora(v.criado_em)}</span>
            </dd>
          </dl>

          {!ativo && (
            <>
              <h2 style={{ marginTop: 18 }}>Devolução</h2>
              <dl className="detalhes">
                <dt>Data de devolução</dt>
                <dd>{formatarData(v.data_devolucao)}</dd>
                <dt>Situação após devolução</dt>
                <dd>{v.situacao_apos_devolucao ? <SeloSituacao situacao={v.situacao_apos_devolucao} /> : '—'}</dd>
                <dt>Estado na devolução</dt>
                <dd><Texto valor={v.estado_devolucao} vazio="sem ressalvas" /></dd>
                <dt>Observação</dt>
                <dd><Texto valor={v.observacao_devolucao} /></dd>
                <dt>Desconto</dt>
                <dd>
                  {v.desconto_valor ? (
                    <>
                      <strong>{formatarReais(v.desconto_valor)}</strong> · {MOTIVOS_DESCONTO[v.desconto_motivo] || v.desconto_motivo}
                      {v.desconto_descricao && <div className="suave">{v.desconto_descricao}</div>}
                    </>
                  ) : <span className="suave">sem desconto</span>}
                  {v.desconto_corrigido_em && (
                    <div className="suave pequeno">
                      Corrigido por {v.desconto_corrigido_por_nome || '—'} em {formatarDataHora(v.desconto_corrigido_em)}: {v.desconto_correcao}
                    </div>
                  )}
                  {ehAdmin && (
                    <div style={{ marginTop: 6 }}>
                      <button type="button" className="btn secundario pequeno" onClick={() => { setAvisoDesconto(null); setCorrigindo(true); }}>
                        {v.desconto_valor ? 'Corrigir desconto' : 'Incluir desconto'}
                      </button>
                    </div>
                  )}
                  {avisoDesconto && <div style={{ marginTop: 8 }}><Aviso tipo="sucesso">{avisoDesconto}</Aviso></div>}
                </dd>
                <dt>Encerrado por</dt>
                <dd>
                  {v.encerrado_por_nome || <span className="suave">—</span>}
                  {v.encerrado_em && <span className="suave pequeno"> em {formatarDataHora(v.encerrado_em)}</span>}
                </dd>
              </dl>
            </>
          )}
        </div>
      </div>

      <div className="cartao" style={{ marginTop: 16 }}>
        <h2>Termos</h2>
        {termos.length === 0 ? (
          <div className="vazio">Nenhum termo gerado para este vínculo.</div>
        ) : (
          termos.map((t) => (
            <LinhaTermo key={t.id} termo={t} podeEditar={podeEditar} aoAlterar={recarregar} />
          ))
        )}
      </div>

      {corrigindo && (
        <ModalCorrigirDesconto vinculo={v} aoFechar={() => setCorrigindo(false)} aoConcluir={concluirCorrecao} />
      )}
      {devolvendo && (
        <ModalDevolucao vinculo={v} aoFechar={() => setDevolvendo(false)} aoConcluir={concluirDevolucao} />
      )}
    </>
  );
}
