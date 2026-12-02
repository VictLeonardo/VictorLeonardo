// Torres / blocos. O rótulo da unidade é o que as pessoas leem e o que identifica a unidade no empreendimento:
// com uma torre só, é o número ("101"); com várias, leva o código da torre ("A-101", "B-101").

export const CODIGO_TORRE = /^[A-Za-z0-9]{1,4}$/;

export function rotuloDe(db, torreId, numero) {
  const t = db.get(`SELECT codigo, empreendimento_id FROM torre WHERE id=?`, torreId);
  const n = db.get(`SELECT COUNT(*) n FROM torre WHERE empreendimento_id=?`, t.empreendimento_id).n;
  return n > 1 ? `${t.codigo}-${numero}` : String(numero);
}

/** Recalcula os rótulos do empreendimento (depois de criar, renomear ou excluir torres). */
export function atualizarRotulos(db, emp) {
  const n = db.get(`SELECT COUNT(*) n FROM torre WHERE empreendimento_id=?`, emp).n;
  db.run(`UPDATE unidade SET rotulo = CASE WHEN ? > 1 THEN (SELECT codigo FROM torre t WHERE t.id = unidade.torre_id) || '-' || numero ELSE numero END
          WHERE empreendimento_id=?`, n, emp);
}

/** Mantém em empreendimento.andares / unidades_por_andar o maior valor entre as torres (resumo). */
export function sincronizarResumo(db, emp) {
  const m = db.get(`SELECT MAX(andares) a, MAX(unidades_por_andar) u FROM torre WHERE empreendimento_id=?`, emp);
  if (m.a) db.run(`UPDATE empreendimento SET andares=?, unidades_por_andar=? WHERE id=?`, m.a, m.u, emp);
}

export function criarTorre(db, emp, { codigo, nome, andares, unidades_por_andar, ordem }) {
  const o = ordem ?? (db.get(`SELECT MAX(ordem) m FROM torre WHERE empreendimento_id=?`, emp).m || 0) + 1;
  const id = db.run(`INSERT INTO torre (empreendimento_id,codigo,nome,andares,unidades_por_andar,ordem) VALUES (?,?,?,?,?,?)`, emp, codigo, nome, andares, unidades_por_andar, o).lastInsertRowid;
  atualizarRotulos(db, emp);
  sincronizarResumo(db, emp);
  return id;
}

export const torresDo = (db, emp) => db.all(`SELECT t.*, (SELECT COUNT(*) FROM unidade u WHERE u.torre_id=t.id) n_unidades FROM torre t WHERE empreendimento_id=? ORDER BY ordem, codigo`, emp);
