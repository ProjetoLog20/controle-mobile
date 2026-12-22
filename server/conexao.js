// Conexão com o PostgreSQL (R5), lida só de variáveis de ambiente (R8). Vale a primeira forma preenchida:
// 1) DATABASE_URL completa; SSL só com sslmode=require.
// 2) DB_HOST, DB_PORT, DB_NAME, DB_USER e DB_PASSWORD. É a forma que o assistente "Nova solução" do portal
//    reconhece num repositório com Dockerfile e preenche com o banco do servidor (rede interna, sem SSL).
// Usado pelo servidor e pelas migrações; não importa config.js para as migrações rodarem sem SESSION_SECRET.

const texto = (valor) => String(valor ?? '').trim();

export function opcoesBanco() {
  const databaseUrl = texto(process.env.DATABASE_URL);
  if (databaseUrl) {
    let url;
    try {
      url = new URL(databaseUrl);
    } catch {
      // Sem repetir o valor: ele contém a senha (R12).
      throw new Error('DATABASE_URL inválida. Formato: postgresql://USUARIO:SENHA@HOST:5432/BANCO?sslmode=disable');
    }
    // O sslmode sai da URL e vira a opção ssl explícita: se ficasse na URL, o driver o trataria como
    // verify-full e ignoraria o rejectUnauthorized (falha com certificado autoassinado).
    const exigeSsl = url.searchParams.get('sslmode') === 'require';
    url.searchParams.delete('sslmode');
    return { connectionString: url.toString(), ssl: exigeSsl ? { rejectUnauthorized: false } : false };
  }

  const partes = {
    DB_HOST: texto(process.env.DB_HOST),
    DB_NAME: texto(process.env.DB_NAME),
    DB_USER: texto(process.env.DB_USER),
  };
  const faltando = Object.keys(partes).filter((nome) => !partes[nome]);
  if (faltando.length) {
    throw new Error(
      `Banco não configurado: preencha DATABASE_URL ou DB_HOST, DB_NAME, DB_USER e DB_PASSWORD (faltando: ${faltando.join(', ')}).`,
    );
  }
  const portaTexto = texto(process.env.DB_PORT) || '5432';
  const porta = Number(portaTexto);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
    throw new Error(`DB_PORT inválida ("${portaTexto}"): informe um número de 1 a 65535.`);
  }
  return {
    host: partes.DB_HOST,
    port: porta,
    database: partes.DB_NAME,
    user: partes.DB_USER,
    // A senha não passa por trim: espaços podem fazer parte dela.
    password: process.env.DB_PASSWORD || undefined,
    ssl: false,
  };
}
