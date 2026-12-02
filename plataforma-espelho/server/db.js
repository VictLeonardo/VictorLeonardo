import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export function abrirBanco(arquivo) {
  if (arquivo !== ':memory:') mkdirSync(dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  const schema = readFileSync(join(here, 'schema.sql'), 'utf8');
  db.exec(schema);
  migrar(db, schema);
  return criarHelpers(db);
}

/**
 * Migrações de bancos criados por versões anteriores.
 * v2 (torres): cria uma "Torre única" por empreendimento e reconstrói a tabela de unidades
 * (as restrições de unicidade passam a ser por torre), preservando ids e todas as referências.
 */
function migrar(db, schema) {
  const colunas = db.prepare(`PRAGMA table_info(unidade)`).all().map((c) => c.name);
  if (colunas.includes('torre_id')) return;
  const ddl = schema.match(/CREATE TABLE IF NOT EXISTS unidade \([\s\S]*?\n\);/)[0].replace('IF NOT EXISTS unidade', 'unidade_nova');
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`INSERT INTO torre (empreendimento_id, codigo, nome, andares, unidades_por_andar, ordem)
             SELECT id, 'A', 'Torre única', andares, unidades_por_andar, 1 FROM empreendimento`);
    db.exec(ddl);
    db.exec(`INSERT INTO unidade_nova (id, empreendimento_id, torre_id, numero, rotulo, andar, coluna, planta_id, vista, frente_mar, preco, status, bloqueio_motivo, bloqueio_por, vaga)
             SELECT u.id, u.empreendimento_id, t.id, u.numero, u.numero, u.andar, u.coluna, u.planta_id, u.vista, u.frente_mar, u.preco, u.status, u.bloqueio_motivo, u.bloqueio_por, u.vaga
             FROM unidade u JOIN torre t ON t.empreendimento_id = u.empreendimento_id`);
    db.exec(`DROP TABLE unidade`);
    db.exec(`ALTER TABLE unidade_nova RENAME TO unidade`);
    const problemas = db.prepare(`PRAGMA foreign_key_check`).all();
    if (problemas.length) throw new Error(`Migração de torres: ${problemas.length} referência(s) inválida(s).`);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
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
