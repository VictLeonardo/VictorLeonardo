import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export function abrirBanco(arquivo) {
  if (arquivo !== ':memory:') mkdirSync(dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(readFileSync(join(here, 'schema.sql'), 'utf8'));
  return criarHelpers(db);
}

function criarHelpers(db) {
  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) { s = db.prepare(sql); cache.set(sql, s); }
    return s;
  };
  const norm = (r) => (r ? { ...r } : r);
  let profundidade = 0;
  return {
    raw: db,
    all: (sql, ...p) => stmt(sql).all(...p).map(norm),
    get: (sql, ...p) => norm(stmt(sql).get(...p)),
    run: (sql, ...p) => stmt(sql).run(...p),
    exec: (sql) => db.exec(sql),
    /** Transação (BEGIN IMMEDIATE): tudo ou nada. Aninha via SAVEPOINT. */
    tx(fn) {
      const nome = `sp${profundidade}`;
      db.exec(profundidade === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${nome}`);
      profundidade++;
      try {
        const r = fn();
        profundidade--;
        db.exec(profundidade === 0 ? 'COMMIT' : `RELEASE ${nome}`);
        return r;
      } catch (e) {
        profundidade--;
        db.exec(profundidade === 0 ? 'ROLLBACK' : `ROLLBACK TO ${nome}; RELEASE ${nome}`);
        throw e;
      }
    },
  };
}
