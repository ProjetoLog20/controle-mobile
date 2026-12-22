// Pool do PostgreSQL do servidor (R5): conexão de conexao.js (DATABASE_URL ou DB_*), no máximo 8 conexões.
import pg from 'pg';
import { config } from './config.js';

// Colunas "date" voltam como texto AAAA-MM-DD, sem conversão de fuso.
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  ...config.banco,
  max: 8,
  idleTimeoutMillis: 30000,
});

pool.on('error', (e) => console.error(`Erro no pool do banco: ${e.message}`));

export const query = (texto, params) => pool.query(texto, params);

// Executa fn(client) numa transação; desfaz tudo se fn lançar erro.
export async function transacao(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const resultado = await fn(client);
    await client.query('COMMIT');
    return resultado;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Espera o banco ficar disponível no início (o banco pode subir depois do sistema).
export async function aguardarBanco(tentativas = 10) {
  for (let i = 1; ; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      if (i >= tentativas) throw e;
      console.log(`Banco indisponível, nova tentativa em 3 s (${i}/${tentativas})`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}
