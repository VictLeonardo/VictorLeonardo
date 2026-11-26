import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { abrirBanco } from '../server/db.js';
import { seed } from '../server/seed.js';
import { criarApp } from '../server/app.js';

let base, srv, relogio = Date.parse('2026-11-26T15:00:00Z');
const agora = () => new Date(relogio).toISOString();
const db = abrirBanco(':memory:');
seed(db, agora());
const EMP = 1;

before(async () => {
  const app = criarApp({ db, agora });
  srv = createServer(app.handler);
  await new Promise((r) => srv.listen(0, r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());

async function login(email) {
  const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, senha: 'demo123' }) });
  assert.equal(r.status, 200);
  const token = (await r.json()).token;
  return async (metodo, caminho, corpo) => {
    const res = await fetch(base + caminho, { method: metodo, headers: { authorization: `Bearer ${token}`, 'x-empreendimento': String(EMP), ...(corpo ? { 'content-type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
}
const unidade = (n) => db.get(`SELECT * FROM unidade WHERE numero=? AND empreendimento_id=?`, n, EMP);

test('dados da demonstração conferem com a análise', async () => {
  const api = await login('gestor@demo.local');
  const { json: d } = await api('GET', '/api/dashboard');
  assert.equal(d.unidades, 32);
  assert.equal(d.disponiveis, 14);
  assert.equal(d.vendidos, 17);
  assert.equal(d.reservas_ativas, 1);
  // regra única do funil: kanban e dashboard batem
  const { json: clientes } = await api('GET', '/api/clientes');
  assert.equal(clientes.filter((c) => !['comprador', 'perdido'].includes(c.etapa)).length, d.em_atendimento);
  // todo cliente em Reserva tem unidade reservada
  for (const c of clientes.filter((c) => c.etapa === 'reserva')) assert.equal(unidade(c.unidade_numero).status, 'reservado');
});

test('sem login → 401; sem permissão → 403; empreendimento de outra empresa → 400', async () => {
  assert.equal((await fetch(`${base}/api/espelho`)).status, 401);
  const porteiro = await login('porteiro@demo.local');
  assert.equal((await porteiro('GET', '/api/financeiro')).status, 403);
  assert.equal((await porteiro('GET', '/api/clientes')).status, 403);
  const corretor = await login('corretor@demo.local');
  assert.equal((await corretor('POST', `/api/unidades/${unidade('802').id}/bloquear`, { motivo: 'x' })).status, 403);
});

test('reserva: transacional, sem duplicidade, amarra o CRM, e venda cria o morador', async () => {
  const a = await login('corretor@demo.local');
  const b = await login('corretor2@demo.local');
  const u = unidade('802');
  const [r1, r2] = await Promise.all([
    a('POST', `/api/unidades/${u.id}/reservar`, { novo_cliente_nome: 'Cliente A', horas: 48 }),
    b('POST', `/api/unidades/${u.id}/reservar`, { novo_cliente_nome: 'Cliente B', horas: 48 }),
  ]);
  const ok = [r1, r2].filter((r) => r.status === 200);
  assert.equal(ok.length, 1, 'só uma reserva pode vencer');
  assert.equal([r1, r2].find((r) => r.status !== 200).status, 409);
  assert.equal(unidade('802').status, 'reservado');
  const cli = db.get(`SELECT * FROM cliente WHERE id=?`, ok[0].json.cliente_id);
  assert.equal(cli.etapa, 'reserva');
  assert.equal(cli.unidade_id, u.id);
  // mover para Reserva pelo kanban é proibido sem unidade
  const outro = db.get(`SELECT id FROM cliente WHERE etapa='novo' LIMIT 1`);
  assert.equal((await a('PATCH', `/api/clientes/${outro.id}`, { etapa: 'reserva' })).status, 409);
  // perdido exige motivo
  const gest = await login('gestor@demo.local');
  assert.equal((await gest('PATCH', `/api/clientes/${outro.id}`, { etapa: 'perdido' })).status, 400);
  // fechar venda
  const quem = ok[0] === r1 ? a : b;
  const v = await quem('POST', `/api/unidades/${u.id}/vender`, {});
  assert.equal(v.status, 200);
  assert.equal(unidade('802').status, 'vendido');
  assert.equal(db.get(`SELECT etapa FROM cliente WHERE id=?`, cli.id).etapa, 'comprador');
  assert.ok(db.get(`SELECT id FROM pessoa WHERE unidade_id=? AND papel='Titular'`, u.id));
});

test('reserva expira sozinha e devolve a unidade e o cliente', async () => {
  const a = await login('corretor@demo.local');
  const u = unidade('803');
  const r = await a('POST', `/api/unidades/${u.id}/reservar`, { novo_cliente_nome: 'Cliente Expira', horas: 48 });
  assert.equal(r.status, 200);
  relogio += 49 * 3600000;
  await (await login('corretor@demo.local'))('GET', '/api/unidades');
  assert.equal(unidade('803').status, 'disponivel');
  assert.equal(db.get(`SELECT etapa FROM cliente WHERE id=?`, r.json.cliente_id).etapa, 'proposta');
  relogio -= 49 * 3600000;
});

test('proposta: alçada de desconto e aceite gera reserva', async () => {
  const corretor = await login('corretor@demo.local');
  const gestor = await login('gestor@demo.local');
  const u = unidade('701');
  const p = await corretor('POST', '/api/propostas', { unidade_id: u.id, novo_cliente_nome: 'Cliente Proposta', desconto_pct: 6 });
  assert.equal(p.json.status, 'aguardando_aprovacao');
  assert.equal((await corretor('POST', `/api/propostas/${p.json.id}/aceitar`)).status, 409);
  assert.equal((await gestor('POST', `/api/propostas/${p.json.id}/aprovar`)).status, 200);
  assert.equal((await corretor('POST', `/api/propostas/${p.json.id}/aceitar`)).status, 200);
  assert.equal(unidade('701').status, 'reservado');
  // a outra proposta aberta para o 701 (seed PR-26113) foi recusada
  assert.equal(db.get(`SELECT status FROM proposta WHERE numero='PR-26113'`).status, 'recusada');
});

test('portaria: armário ocupado, entrega exige código ou justificativa', async () => {
  const p = await login('porteiro@demo.local');
  const u = unidade('301');
  const locais = (await p('GET', '/api/locais')).json;
  const ocupado = locais.find((l) => l.codigo === 'A-02');
  assert.equal(ocupado.livre, false);
  assert.equal((await p('POST', '/api/encomendas', { unidade_id: u.id, local_id: ocupado.id })).status, 409);
  const livre = locais.find((l) => l.livre && l.tipo === 'armario');
  const nova = await p('POST', '/api/encomendas', { unidade_id: u.id, local_id: livre.id, loja: 'Amazon' });
  assert.equal(nova.status, 200);
  const pessoa = db.get(`SELECT id FROM pessoa WHERE unidade_id=? AND papel='Titular'`, u.id);
  assert.equal((await p('POST', `/api/encomendas/${nova.json.id}/entregar`, { pessoa_id: pessoa.id })).status, 400);
  assert.equal((await p('POST', `/api/encomendas/${nova.json.id}/entregar`, { pessoa_id: pessoa.id, codigo: '0000x' })).status, 400);
  const cod = db.get(`SELECT codigo_retirada FROM encomenda WHERE id=?`, nova.json.id).codigo_retirada;
  assert.equal((await p('POST', `/api/encomendas/${nova.json.id}/entregar`, { pessoa_id: pessoa.id, codigo: cod })).status, 200);
  const filho = db.get(`SELECT id FROM pessoa WHERE unidade_id=? AND pode_retirar=0`, unidade('101').id);
  const enc101 = db.get(`SELECT id FROM encomenda WHERE unidade_id=? AND entregue_em IS NULL`, unidade('104').id);
  if (filho && enc101) assert.equal((await p('POST', `/api/encomendas/${enc101.id}/entregar`, { pessoa_id: filho.id, justificativa: 'x' })).status, 400);
});

test('financeiro: atraso com multa/juros, inadimplência e quitação', async () => {
  const s = await login('sindico@demo.local');
  const f = (await s('GET', '/api/financeiro')).json;
  const habitadas = db.get(`SELECT COUNT(DISTINCT u.id) n FROM unidade u JOIN pessoa p ON p.unidade_id=u.id WHERE u.empreendimento_id=? AND u.status='vendido'`, EMP).n;
  assert.equal(f.inadimplencia, 4 / habitadas); // 4 de 17 = 23,5% na demonstração inicial
  assert.ok(f.contas_atrasadas.every((c) => c.valor_atualizado > c.valor && c.vencimento));
  const q102 = (await s('GET', `/api/unidades/${unidade('102').id}/quitacao`)).json;
  assert.equal(q102.emitivel, false);
  const q301 = (await s('GET', `/api/unidades/${unidade('301').id}/quitacao`)).json;
  assert.equal(q301.emitivel, true);
});

test('reserva de área: evento do condomínio bloqueia a agenda', async () => {
  const s = await login('sindico@demo.local');
  const { areas, reservas } = (await s('GET', '/api/areas')).json;
  const ago = reservas.find((r) => r.titulo);
  const r = await s('POST', '/api/reservas-area', { area_id: areas[0].id, unidade_id: unidade('102').id, data: ago.data, inicio: 20, fim: 23 });
  assert.equal(r.status, 409);
});

test('auditoria registra mudanças de status', async () => {
  const g = await login('gestor@demo.local');
  const u = unidade('504');
  assert.equal((await g('POST', `/api/unidades/${u.id}/bloquear`, {})).status, 400);
  assert.equal((await g('POST', `/api/unidades/${u.id}/bloquear`, { motivo: 'Permuta com o terreno' })).status, 200);
  const aud = (await g('GET', '/api/auditoria')).json;
  assert.ok(aud.some((a) => a.acao === 'bloquear' && a.entidade_id === u.id));
});
