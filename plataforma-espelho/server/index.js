import { createServer } from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirBanco } from './db.js';
import { seed } from './seed.js';
import { criarApp } from './app.js';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const arquivo = process.env.DB_FILE || join(raiz, 'data', 'app.db');
const db = abrirBanco(arquivo);

if (process.argv.includes('--reset')) {
  db.raw.close();
  const { rmSync } = await import('node:fs');
  for (const s of ['', '-wal', '-shm']) rmSync(arquivo + s, { force: true });
  console.log('Banco apagado. Rode de novo sem --reset para recriar a demonstração.');
  process.exit(0);
}

if (!db.get(`SELECT id FROM empresa LIMIT 1`)) {
  seed(db);
  console.log('Banco criado com dados de demonstração.');
}

const app = criarApp({ db, log: (...a) => console.error(...a) });
setInterval(() => { try { app.varrer(); } catch (e) { console.error(e); } }, 30000).unref();

const porta = Number(process.env.PORT || 3000);
createServer(app.handler).listen(porta, () => {
  console.log(`Plataforma Espelho rodando em http://localhost:${porta}`);
  console.log('Logins de demonstração (senha demo123): admin@ · gestor@ · corretor@ · sindico@ · porteiro@ · morador@demo.local');
});
