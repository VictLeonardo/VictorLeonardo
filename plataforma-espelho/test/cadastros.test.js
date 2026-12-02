import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { abrirBanco } from '../server/db.js';
import { seed } from '../server/seed.js';
import { criarApp } from '../server/app.js';
import { escreverXlsx, lerXlsx } from '../server/xlsx.js';
import { ABAS } from '../server/importacao.js';

const agora = () => '2026-11-26T15:00:00.000Z';
const db = abrirBanco(':memory:');
seed(db, agora());
let base, srv;
before(async () => { srv = createServer(criarApp({ db, agora }).handler); await new Promise((r) => srv.listen(0, r)); base = `http://127.0.0.1:${srv.address().port}`; });
after(() => srv.close());

async function login(email, senha = 'demo123') {
  const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, senha }) });
  if (r.status !== 200) return null;
  const token = (await r.json()).token;
  const api = async (metodo, caminho, corpo, emp = 1) => {
    const res = await fetch(base + caminho, { method: metodo, headers: { authorization: `Bearer ${token}`, 'x-empreendimento': String(emp), ...(corpo ? { 'content-type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
    const tipo = res.headers.get('content-type') || '';
    return { status: res.status, json: tipo.includes('json') ? await res.json() : null, buf: tipo.includes('json') ? null : Buffer.from(await res.arrayBuffer()) };
  };
  return api;
}

/** Monta uma planilha de importação a partir de { aba: [ {chave: valor} ] }. */
function planilha(dados) {
  return escreverXlsx(ABAS.map((a) => ({ nome: a.nome, colunas: a.colunas, linhas: (dados[a.chave] || []).map((o) => a.colunas.map((c) => o[c.chave] ?? null)) }))).toString('base64');
}

test('xlsx: escreve e lê de volta (texto, números, acentos, células vazias)', () => {
  const buf = escreverXlsx([{ nome: 'Aba Ç', colunas: [{ titulo: 'A' }, { titulo: 'B' }, { titulo: 'C' }], linhas: [['São & <x>', 12.5, null], [null, 0, 'fim']] }]);
  const l = lerXlsx(buf)['Aba Ç'];
  assert.deepEqual(l[0], ['A', 'B', 'C']);
  assert.deepEqual(l[1], ['São & <x>', 12.5]);
  assert.deepEqual(l[2], [null, 0, 'fim']);
});

test('permissões dos cadastros', async () => {
  const sind = await login('sindico@demo.local');
  assert.equal((await sind('POST', '/api/plantas', { codigo: 'X', nome: 'x', area: 50 })).status, 403);
  assert.equal((await sind('POST', '/api/areas', { nome: 'Brinquedoteca', capacidade: 10 })).status, 200);
  const gest = await login('gestor@demo.local');
  assert.equal((await gest('GET', '/api/usuarios')).status, 403);
  const corr = await login('corretor@demo.local');
  assert.equal((await corr('GET', '/api/importacao/modelo')).status, 403);
});

test('empreendimento novo: plantas, grade de unidades com preço e regras de exclusão', async () => {
  const g = await login('gestor@demo.local');
  const { json: e } = await g('POST', '/api/empreendimentos', { nome: 'Torre Teste', andares: 3, unidades_por_andar: 2 }, 0);
  assert.ok(e.id);
  const api = (m, c, b) => g(m, c, b, e.id);
  assert.equal((await api('POST', '/api/plantas', { codigo: 'A', nome: '2Q', area: 0 })).status, 400);
  const { json: p } = await api('POST', '/api/plantas', { codigo: 'A', nome: '2 quartos', area: 60, ambientes: [{ nome: 'Sala', m2: 20 }] });
  assert.equal((await api('POST', '/api/plantas', { codigo: 'A', nome: 'dup', area: 60 })).status, 409);
  await api('POST', '/api/precos', { competencia: '2026-11', base_m2: 10000, incremento_andar: 100, agio_vista: 0 });
  const { json: gr } = await api('POST', '/api/unidades/gerar', { colunas: [{ coluna: 1, planta_id: p.id, vista: 'Norte' }, { coluna: 2, planta_id: p.id, vista: 'Sul' }] });
  assert.equal(gr.criadas, 6);
  assert.equal((await api('POST', '/api/unidades/gerar', { colunas: [{ coluna: 1, planta_id: p.id }] })).json.criadas, 0);
  const us = (await api('GET', '/api/unidades')).json;
  assert.deepEqual(us.map((u) => u.numero).sort(), ['101', '102', '201', '202', '301', '302']);
  assert.equal(us.find((u) => u.numero === '301').preco, 612000); // 60 × (10000 + 2×100)
  // não pode reduzir os andares da torre abaixo das unidades existentes
  const [torre] = (await api('GET', '/api/cadastros')).json.torres;
  assert.equal(torre.nome, 'Torre única');
  assert.equal((await api('PATCH', `/api/torres/${torre.id}`, { andares: 2 })).status, 409);
  // posição duplicada e vaga fora do padrão
  assert.equal((await api('POST', '/api/unidades', { numero: '999', andar: 1, coluna: 1, planta_id: p.id, vista: 'x' })).status, 409);
  const u101 = us.find((u) => u.numero === '101');
  assert.equal((await api('PATCH', `/api/unidades/${u101.id}`, { vaga: '07-14' })).status, 400);
  // planta em uso não é excluída; unidade sem histórico é
  assert.equal((await api('DELETE', `/api/plantas/${p.id}`)).status, 409);
  assert.equal((await api('DELETE', `/api/unidades/${u101.id}`)).status, 200);
  // unidade com histórico (vendida na demonstração) não é excluída
  const vendida = db.get(`SELECT id FROM unidade WHERE empreendimento_id=1 AND numero='301'`);
  assert.equal((await g('DELETE', `/api/unidades/${vendida.id}`)).status, 409);
});

test('importação: valida sem gravar, aponta erros por linha e grava quando correta', async () => {
  const g = await login('gestor@demo.local');
  const com_erros = planilha({
    empreendimento: [{ nome: 'Importado', andares: 2, unidades_por_andar: 2, entrega: '2028-13' }],
    plantas: [{ codigo: 'A', nome: '3Q', area: 90, ambientes: 'Estar 20; Cozinha' }],
    unidades: [{ numero: '101', andar: 1, coluna: 1, planta: 'Z', vista: 'Mar' }, { numero: '301', andar: 3, coluna: 1, planta: 'A', vista: 'Mar' }],
  });
  const r1 = (await g('POST', '/api/importacao', { modo: 'novo', arquivo: com_erros, aplicar: true }, 1)).json;
  assert.equal(r1.aplicado, false);
  assert.ok(r1.erros.some((e) => e.aba === 'Empreendimento' && /mês inválido/.test(e.msg)));
  const nEmps = db.get(`SELECT COUNT(*) n FROM empreendimento`).n;

  const certa = planilha({
    empreendimento: [{ nome: 'Importado', andares: 2, unidades_por_andar: 2, entrega: '2028-06', situacao: 'em obras' }],
    corretores: [{ nome: 'Nova Corretora', email: 'nova@imob.com' }],
    plantas: [{ codigo: 'A', nome: '3 quartos', area: 90, ambientes: 'Estar 20; Cozinha 9,5' }],
    precos: [{ competencia: '2026-11', base_m2: 10000, incremento_andar: 200, agio_vista: 500 }],
    unidades: [
      { numero: '101', andar: 1, coluna: 1, planta: 'A', vista: 'Mar', frente_mar: 'Sim' },
      { numero: '102', andar: 1, coluna: 2, planta: 'A', vista: 'Cidade', status: 'Vendido', cliente: 'Comprador Um', telefone: '85 90000-0001', corretor_email: 'nova@imob.com', data_venda: '2026-05-10', vaga: 'G1-01' },
      { numero: '201', andar: 2, coluna: 1, planta: 'A', vista: 'Mar', status: 'Reservado', cliente: 'Reserva Dois' },
      { numero: '202', andar: 2, coluna: 2, planta: 'A', vista: 'Cidade', status: 'Bloqueado', motivo_bloqueio: 'Permuta' },
    ],
    clientes: [{ nome: 'Lead Um', telefone: '85 91111-1111', etapa: 'Perdido', motivo_perda: 'Preço' }],
    areas: [{ nome: 'Piscina', capacidade: 30 }],
    locais: [{ codigo: 'A-01', tipo: 'Armário' }],
  });
  const val = (await g('POST', '/api/importacao', { modo: 'novo', arquivo: certa, aplicar: false }, 1)).json;
  assert.deepEqual(val.erros, []);
  assert.equal(val.aplicado, false);
  assert.equal(val.senhas.length, 0, 'senhas só aparecem quando grava');
  assert.equal(db.get(`SELECT COUNT(*) n FROM empreendimento`).n, nEmps, 'validação não grava');
  assert.equal(db.get(`SELECT COUNT(*) n FROM usuario WHERE email='nova@imob.com'`).n, 0);

  const ok = (await g('POST', '/api/importacao', { modo: 'novo', arquivo: certa, aplicar: true }, 1)).json;
  assert.equal(ok.aplicado, true);
  const E = ok.empreendimento_id;
  const u = Object.fromEntries(db.all(`SELECT * FROM unidade WHERE empreendimento_id=?`, E).map((x) => [x.numero, x]));
  assert.equal(u['101'].preco, 945000); // 90 × (10000 + 500)
  assert.equal(u['102'].status, 'vendido');
  assert.ok(db.get(`SELECT 1 x FROM pessoa WHERE unidade_id=? AND papel='Titular'`, u['102'].id));
  assert.equal(db.get(`SELECT data FROM venda WHERE unidade_id=?`, u['102'].id).data.slice(0, 10), '2026-05-10');
  assert.equal(u['201'].status, 'reservado');
  assert.equal(db.get(`SELECT etapa FROM cliente WHERE unidade_id=? AND empreendimento_id=?`, u['201'].id, E).etapa, 'reserva');
  assert.equal(u['202'].bloqueio_motivo, 'Permuta');
  // corretor novo entra com a senha provisória do relatório
  assert.equal(ok.senhas[0].email, 'nova@imob.com');
  assert.ok(await login('nova@imob.com', ok.senhas[0].senha));

  // reimportar a mesma planilha em "atualizar" não duplica nada nem muda vendidos/reservados
  const de_novo = (await g('POST', '/api/importacao', { modo: 'atualizar', arquivo: certa, aplicar: true }, E)).json;
  assert.deepEqual(de_novo.erros, []);
  assert.equal(de_novo.resumo.Unidades.criados, 0);
  assert.equal(db.get(`SELECT COUNT(*) n FROM venda v JOIN unidade u ON u.id=v.unidade_id WHERE u.empreendimento_id=?`, E).n, 1);

  // modelo preenchido baixa como xlsx e reimporta sem erros
  const modelo = await g('GET', '/api/importacao/modelo?preenchido=1', undefined, E);
  assert.equal(modelo.status, 200);
  const r3 = (await g('POST', '/api/importacao', { modo: 'atualizar', arquivo: modelo.buf.toString('base64'), aplicar: false }, E)).json;
  assert.deepEqual(r3.erros, []);
});

test('importação recusa mudar a situação de unidade vendida e arquivo que não é xlsx', async () => {
  const g = await login('gestor@demo.local');
  const r = (await g('POST', '/api/importacao', { modo: 'atualizar', arquivo: planilha({ unidades: [{ numero: '301', andar: 3, coluna: 1, planta: 'A', vista: 'Frente mar', status: 'Disponível' }] }), aplicar: false })).json;
  assert.ok(r.erros.some((e) => /vendido no sistema/.test(e.msg)));
  const ruim = await g('POST', '/api/importacao', { modo: 'atualizar', arquivo: Buffer.from('x'.repeat(200)).toString('base64') });
  assert.equal(ruim.status, 400);
});

test('usuários: admin cria com senha provisória, reseta, desativa; troca da própria senha', async () => {
  const a = await login('admin@demo.local');
  const { json: n } = await a('POST', '/api/usuarios', { nome: 'Porteiro Noite', email: 'noite@demo.local', papel: 'porteiro' });
  assert.ok(n.senha_provisoria);
  const p = await login('noite@demo.local', n.senha_provisoria);
  assert.equal((await p('POST', '/api/me/senha', { atual: 'errada', nova: '12345678' })).status, 400);
  assert.equal((await p('POST', '/api/me/senha', { atual: n.senha_provisoria, nova: 'novaSenha123' })).status, 200);
  assert.ok(await login('noite@demo.local', 'novaSenha123'));
  const { json: rs } = await a('PATCH', `/api/usuarios/${n.id}`, { resetar_senha: true });
  assert.equal(await login('noite@demo.local', 'novaSenha123'), null);
  assert.ok(await login('noite@demo.local', rs.senha_provisoria));
  await a('PATCH', `/api/usuarios/${n.id}`, { ativo: false });
  assert.equal(await login('noite@demo.local', rs.senha_provisoria), null);
  const adminId = db.get(`SELECT id FROM usuario WHERE email='admin@demo.local'`).id;
  assert.equal((await a('PATCH', `/api/usuarios/${adminId}`, { ativo: false })).status, 409);
  // morador precisa de vínculo com uma pessoa
  assert.equal((await a('POST', '/api/usuarios', { nome: 'M', email: 'm@demo.local', papel: 'morador' })).status, 400);
});

test('torres: rótulos A-101/B-101, mesma numeração em torres diferentes, importação por torre', async () => {
  const g = await login('gestor@demo.local');
  const { json: e } = await g('POST', '/api/empreendimentos', { nome: 'Condomínio Duas Torres', andares: 2, unidades_por_andar: 2, torre_nome: 'Torre Norte', torre_codigo: 'n' }, 0);
  const api = (m, c, b) => g(m, c, b, e.id);
  const { json: p } = await api('POST', '/api/plantas', { codigo: 'A', nome: '2Q', area: 50 });
  let cad = (await api('GET', '/api/cadastros')).json;
  const norte = cad.torres[0];
  assert.equal(norte.codigo, 'N');
  await api('POST', '/api/unidades/gerar', { colunas: [{ coluna: 1, planta_id: p.id }, { coluna: 2, planta_id: p.id }] });
  let us = (await api('GET', '/api/unidades')).json;
  assert.deepEqual(us.map((u) => u.numero).sort(), ['101', '102', '201', '202'], 'com uma torre o rótulo é só o número');
  // segunda torre: rótulos passam a levar o código
  assert.equal((await api('POST', '/api/torres', { codigo: 'N', nome: 'dup', andares: 1, unidades_por_andar: 1 })).status, 409);
  assert.equal((await api('POST', '/api/torres', { codigo: 'S-1', nome: 'x', andares: 1, unidades_por_andar: 1 })).status, 400);
  const { json: sul } = await api('POST', '/api/torres', { codigo: 'S', nome: 'Torre Sul', andares: 3, unidades_por_andar: 1 });
  assert.equal((await api('POST', '/api/unidades/gerar', { colunas: [{ coluna: 1, planta_id: p.id }] })).status, 400, 'com várias torres precisa informar qual');
  assert.equal((await api('POST', '/api/unidades/gerar', { torre_id: sul.id, colunas: [{ coluna: 1, planta_id: p.id }] })).json.criadas, 3);
  us = (await api('GET', '/api/unidades')).json;
  assert.deepEqual(us.map((u) => u.numero).sort(), ['N-101', 'N-102', 'N-201', 'N-202', 'S-101', 'S-201', 'S-301']);
  assert.equal(us.find((u) => u.numero === 'S-101').numero_torre, '101');
  // limites são da torre
  assert.equal((await api('POST', '/api/unidades', { torre_id: sul.id, numero: '401', andar: 4, coluna: 1, planta_id: p.id, vista: 'x' })).status, 400);
  // renomear o código atualiza os rótulos; excluir torre com unidades é bloqueado
  await api('PATCH', `/api/torres/${sul.id}`, { codigo: 'SL' });
  assert.ok((await api('GET', '/api/unidades')).json.some((u) => u.numero === 'SL-301'));
  assert.equal((await api('DELETE', `/api/torres/${sul.id}`)).status, 409);
  // reserva usa o rótulo nas mensagens e o espelho devolve as torres
  const s101 = us.find((u) => u.numero === 'S-101');
  await api('POST', '/api/precos', { competencia: '2026-11', base_m2: 9000, incremento_andar: 0, agio_vista: 0 });
  assert.equal((await api('POST', `/api/unidades/${s101.id}/reservar`, { novo_cliente_nome: 'Cliente Sul', horas: 48 })).status, 200);
  const r2 = await api('POST', `/api/unidades/${s101.id}/reservar`, { novo_cliente_nome: 'Outro', horas: 48 });
  assert.match(r2.json.erro, /SL-101/);
  const esp = (await api('GET', '/api/espelho')).json;
  assert.equal(esp.torres.length, 2);
  // importação: aba Torres + coluna Torre; mesma numeração em torres diferentes
  const imp = planilha({
    torres: [{ codigo: 'N', nome: 'Torre Norte', andares: 2, unidades_por_andar: 2 }, { codigo: 'L', nome: 'Torre Leste', andares: 1, unidades_por_andar: 2 }],
    unidades: [{ torre: 'L', numero: '101', andar: 1, coluna: 1, planta: 'A', vista: 'Leste' }, { torre: 'L', numero: '102', andar: 1, coluna: 2, planta: 'A', vista: 'Leste' },
      { numero: '103', andar: 1, coluna: 1, planta: 'A', vista: 'sem torre' }, { torre: 'L', numero: '201', andar: 2, coluna: 1, planta: 'A', vista: 'fora' }],
  });
  const ri = (await api('POST', '/api/importacao', { modo: 'atualizar', arquivo: imp, aplicar: false })).json;
  assert.ok(ri.erros.some((x) => x.linha === 4 && /informe a torre/.test(x.msg)));
  assert.ok(ri.erros.some((x) => x.linha === 5 && /fora da torre L/.test(x.msg)));
  const ok = planilha({ torres: [{ codigo: 'L', nome: 'Torre Leste', andares: 1, unidades_por_andar: 2 }],
    unidades: [{ torre: 'L', numero: '101', andar: 1, coluna: 1, planta: 'A', vista: 'Leste' }, { torre: 'n', numero: '101', andar: 1, coluna: 1, planta: 'A', vista: 'Norte novo' }] });
  const ro = (await api('POST', '/api/importacao', { modo: 'atualizar', arquivo: ok, aplicar: true })).json;
  assert.deepEqual(ro.erros, []);
  assert.deepEqual(ro.resumo.Unidades, { criados: 1, atualizados: 1 });
  us = (await api('GET', '/api/unidades')).json;
  assert.equal(us.find((u) => u.numero === 'N-101').vista, 'Norte novo');
  assert.ok(us.some((u) => u.numero === 'L-101'));
  // modelo preenchido traz a aba Torres e reimporta sem erros
  const modelo = await api('GET', '/api/importacao/modelo?preenchido=1');
  const lido = lerXlsx(modelo.buf);
  assert.equal(lido.Torres.length, 4);
  assert.deepEqual((await api('POST', '/api/importacao', { modo: 'atualizar', arquivo: modelo.buf.toString('base64'), aplicar: false })).json.erros, []);
});

test('banco antigo (sem torres) é migrado para uma torre única', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  const arq = join(dir, 'antigo.db');
  const v = new DatabaseSync(arq);
  v.exec(`CREATE TABLE empresa (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, criado_em TEXT);
    CREATE TABLE empreendimento (id INTEGER PRIMARY KEY, empresa_id INTEGER NOT NULL, nome TEXT NOT NULL, bairro TEXT, situacao TEXT, entrega TEXT, andares INTEGER NOT NULL, unidades_por_andar INTEGER NOT NULL, sindico TEXT, criado_em TEXT);
    CREATE TABLE planta (id INTEGER PRIMARY KEY, empreendimento_id INTEGER NOT NULL, codigo TEXT NOT NULL, nome TEXT NOT NULL, quartos INTEGER, suites INTEGER, vagas INTEGER, area REAL NOT NULL, ambientes_json TEXT NOT NULL DEFAULT '[]', taxa_condominio REAL NOT NULL DEFAULT 0);
    CREATE TABLE unidade (id INTEGER PRIMARY KEY, empreendimento_id INTEGER NOT NULL REFERENCES empreendimento(id), numero TEXT NOT NULL, andar INTEGER NOT NULL, coluna INTEGER NOT NULL,
      planta_id INTEGER NOT NULL REFERENCES planta(id), vista TEXT NOT NULL, frente_mar INTEGER NOT NULL DEFAULT 0, preco REAL, status TEXT NOT NULL DEFAULT 'disponivel', bloqueio_motivo TEXT, bloqueio_por INTEGER, vaga TEXT,
      UNIQUE (empreendimento_id, numero), UNIQUE (empreendimento_id, andar, coluna));
    CREATE TABLE pessoa (id INTEGER PRIMARY KEY, unidade_id INTEGER NOT NULL REFERENCES unidade(id), nome TEXT NOT NULL, papel TEXT NOT NULL, vinculo TEXT NOT NULL DEFAULT 'proprietario', telefone TEXT, email TEXT, acesso_app INTEGER NOT NULL DEFAULT 1, pode_retirar INTEGER NOT NULL DEFAULT 1, desde TEXT);
    INSERT INTO empresa VALUES (1,'X',NULL); INSERT INTO empreendimento VALUES (1,1,'Velho',NULL,NULL,NULL,5,2,NULL,NULL);
    INSERT INTO planta (id,empreendimento_id,codigo,nome,area) VALUES (1,1,'A','a',50);
    INSERT INTO unidade (id,empreendimento_id,numero,andar,coluna,planta_id,vista,status) VALUES (7,1,'101',1,1,1,'x','vendido');
    INSERT INTO pessoa (unidade_id,nome,papel) VALUES (7,'Morador','Titular');`);
  v.close();
  const novo = abrirBanco(arq);
  const u = novo.get(`SELECT * FROM unidade WHERE id=7`);
  assert.equal(u.rotulo, '101');
  assert.equal(novo.get(`SELECT nome, andares FROM torre WHERE id=?`, u.torre_id).andares, 5);
  assert.equal(novo.get(`SELECT unidade_id FROM pessoa`).unidade_id, 7);
  assert.equal(novo.all(`PRAGMA foreign_key_check`).length, 0);
  novo.raw.close();
  rmSync(dir, { recursive: true, force: true });
});
