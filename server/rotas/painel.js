import express from 'express';
import { query } from '../db.js';
import { filialDoEscopo } from '../auth.js';
import { criarFiltros } from '../util.js';

export const rotasPainel = express.Router();

// Totais por filial e por situação, vínculos ativos e termos aguardando a cópia assinada.
rotasPainel.get('/', async (req, res) => {
  const f = criarFiltros();
  const escopo = filialDoEscopo(req);
  if (escopo !== null) f.add('fi.id = ?', escopo);
  f.fixo('fi.ativa');

  const { rows: filiais } = await query(
    `SELECT fi.id, fi.codigo, fi.nome,
            count(a.id) FILTER (WHERE a.situacao = 'disponivel')::int AS disponivel,
            count(a.id) FILTER (WHERE a.situacao = 'em_uso')::int AS em_uso,
            count(a.id) FILTER (WHERE a.situacao = 'manutencao')::int AS manutencao,
            count(a.id) FILTER (WHERE a.situacao = 'baixado')::int AS baixado,
            (SELECT count(*)::int FROM colaboradores c WHERE c.filial_id = fi.id AND c.ativo) AS colaboradores,
            (SELECT count(*)::int FROM colaboradores c WHERE c.filial_id = fi.id AND c.ativo
                AND NOT EXISTS (SELECT 1 FROM vinculos v WHERE v.colaborador_id = c.id AND v.status = 'ativo')
            ) AS colaboradores_sem_aparelho,
            (SELECT count(*)::int FROM termos t JOIN vinculos v ON v.id = t.vinculo_id
              WHERE v.filial_id = fi.id AND t.arquivo_assinado IS NULL) AS termos_pendentes
       FROM filiais fi
       LEFT JOIN aparelhos a ON a.filial_id = fi.id
      ${f.where}
      GROUP BY fi.id
      ORDER BY fi.nome`,
    f.params,
  );

  const totais = filiais.reduce((t, l) => {
    for (const k of ['disponivel', 'em_uso', 'manutencao', 'baixado', 'colaboradores', 'colaboradores_sem_aparelho', 'termos_pendentes']) {
      t[k] = (t[k] || 0) + l[k];
    }
    return t;
  }, {});

  const fr = criarFiltros();
  if (escopo !== null) fr.add('v.filial_id = ?', escopo);
  const { rows: recentes } = await query(
    `SELECT v.id, v.status, v.data_entrega, v.data_devolucao, a.imei AS aparelho_imei,
            c.nome AS colaborador_nome, f.nome AS filial_nome
       FROM vinculos v
       JOIN aparelhos a ON a.id = v.aparelho_id
       JOIN colaboradores c ON c.id = v.colaborador_id
       JOIN filiais f ON f.id = v.filial_id
      ${fr.where}
      ORDER BY greatest(v.criado_em, coalesce(v.encerrado_em, v.criado_em)) DESC
      LIMIT 8`,
    fr.params,
  );

  res.json({ totais, filiais, recentes });
});
