// Aplica as migrações de migrations/*.sql em ordem (R6).
// Idempotente: cada arquivo roda uma única vez, registrado em schema_migrations.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { opcoesBanco } from '../server/conexao.js';

// DATABASE_URL ou DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD; SSL só com sslmode=require (R5).
let opcoes;
try {
  opcoes = opcoesBanco();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const client = new pg.Client(opcoes);

for (let i = 1; ; i++) {
  try {
    await client.connect();
    break;
  } catch (e) {
    if (i >= 10) {
      console.error(`Não foi possível conectar ao banco: ${e.message}`);
      process.exit(1);
    }
    console.log(`Banco indisponível, nova tentativa em 3 s (${i}/10)`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

await client.query(
  'CREATE TABLE IF NOT EXISTS schema_migrations (nome text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now())',
);

const pasta = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
for (const nome of fs.readdirSync(pasta).filter((f) => f.endsWith('.sql')).sort()) {
  const { rowCount } = await client.query('SELECT 1 FROM schema_migrations WHERE nome = $1', [nome]);
  if (rowCount) continue;
  await client.query('BEGIN');
  try {
    await client.query(fs.readFileSync(path.join(pasta, nome), 'utf8'));
    await client.query('INSERT INTO schema_migrations (nome) VALUES ($1)', [nome]);
    await client.query('COMMIT');
    console.log(`Migração aplicada: ${nome}`);
  } catch (e) {
    await client.query('ROLLBACK');
    console.error(`Falha na migração ${nome}: ${e.message}`);
    await client.end();
    process.exit(1);
  }
}
await client.end();
console.log('Migrações em dia.');
