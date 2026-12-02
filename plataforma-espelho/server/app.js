import { readFile } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router, lerJson, enviar, exigir } from './http.js';
import { registrarCadastros } from './cadastros.js';
import { torresDo } from './torres.js';
import { conferirSenha, novoToken, SESSAO_HORAS, pode, PERMISSOES } from './auth.js';
import {
  RegraErro, simularProposta, precisaAprovacao, ALCADA_DESCONTO, valorAtualizado, diasEntre, conversao, inadimplencia,
  VALIDADES_RESERVA_H, PRORROGACAO_H, VALIDADE_PROPOSTA_DIAS, ENCOMENDA_PARADA_DIAS, addHoras, codigoRetirada,
  protocoloChamado, precoUnidade, round2, ETAPAS,
} from './rules.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };

export function criarApp({ db, agora = () => new Date().toISOString(), log = () => {} }) {
  const r = new Router();
  const assinantes = new Map(); // empreendimento_id -> Set(res)

  // ---------- utilidades ----------
  const publicar = (emp, tipo, dados = {}) => {
    const msg = `event: mudanca\ndata: ${JSON.stringify({ tipo, ...dados })}\n\n`;
    for (const res of assinantes.get(Number(emp)) || []) res.write(msg);
  };
  const auditar = (c, entidade, id, acao, antes, depois) =>
    db.run(`INSERT INTO auditoria (usuario_id,empreendimento_id,entidade,entidade_id,acao,antes_json,depois_json,em) VALUES (?,?,?,?,?,?,?,?)`,
      c.user?.id ?? null, c.emp ?? null, entidade, id ?? null, acao, antes ? JSON.stringify(antes) : null, depois ? JSON.stringify(depois) : null, agora());
  const naoEncontrado = (o, oque = 'Registro') => { if (!o) throw new RegraErro(`${oque} não encontrado.`, 404); return o; };
  const doEmp = (c, tabela, id) => naoEncontrado(db.get(`SELECT * FROM ${tabela} WHERE id=? AND empreendimento_id=?`, Number(id), c.emp), tabela);
  const unidadeDoEmp = (c, id) => doEmp(c, 'unidade', id);
  const hoje = () => agora().slice(0, 10);
  const evento = (unidadeId, tipo, descricao) => db.run(`INSERT INTO evento (unidade_id,tipo,descricao,data) VALUES (?,?,?,?)`, unidadeId, tipo, descricao, agora());
  const interacao = (c, clienteId, tipo, texto) => db.run(`INSERT INTO interacao (cliente_id,usuario_id,tipo,texto,em) VALUES (?,?,?,?,?)`, clienteId, c.user?.id ?? null, tipo, texto, agora());
  const nomeUsuario = (id) => db.get(`SELECT nome FROM usuario WHERE id=?`, id)?.nome;

  /** Cliente novo ou existente, conforme o corpo. */
  function resolverCliente(c, b, interesse) {
    if (b.cliente_id) return doEmp(c, 'cliente', b.cliente_id);
    exigir(b, 'novo_cliente_nome');
    const id = db.run(`INSERT INTO cliente (empreendimento_id,nome,telefone,origem,interesse,corretor_id,movido_em,criado_em) VALUES (?,?,?,?,?,?,?,?)`,
      c.emp, b.novo_cliente_nome.trim(), b.telefone || null, b.origem || 'Plantão de vendas', interesse, corretorDe(c, b), agora(), agora()).lastInsertRowid;
    auditar(c, 'cliente', id, 'criar', null, { nome: b.novo_cliente_nome });
    return db.get(`SELECT * FROM cliente WHERE id=?`, id);
  }
  const corretorDe = (c, b) => (c.user.papel === 'corretor' ? c.user.id : Number(b.corretor_id) || c.user.id);

  // ---------- varredura: expiração automática (RF-15) ----------
  function varrer() {
    const t = agora();
    const vencidas = db.all(`SELECT r.*, u.empreendimento_id emp FROM reserva_unidade r JOIN unidade u ON u.id=r.unidade_id WHERE r.status='ativa' AND r.expira_em <= ?`, t);
    for (const rv of vencidas) {
      db.tx(() => {
        db.run(`UPDATE reserva_unidade SET status='expirada' WHERE id=?`, rv.id);
        db.run(`UPDATE unidade SET status='disponivel' WHERE id=? AND status='reservado'`, rv.unidade_id);
        db.run(`UPDATE cliente SET etapa='proposta', unidade_id=NULL, movido_em=? WHERE id=? AND etapa='reserva'`, t, rv.cliente_id);
        db.run(`INSERT INTO auditoria (empreendimento_id,entidade,entidade_id,acao,em) VALUES (?,?,?,?,?)`, rv.emp, 'reserva_unidade', rv.id, 'expirar', t);
      });
      publicar(rv.emp, 'unidade', { unidade_id: rv.unidade_id });
    }
    db.run(`UPDATE proposta SET status='expirada' WHERE status IN ('enviada','em_analise','aguardando_aprovacao') AND validade <= ?`, t);
    return vencidas.length;
  }

  // ---------- autenticação ----------
  function usuarioDaSessao(req) {
    const cookie = Object.fromEntries((req.headers.cookie || '').split(';').map((s) => s.trim().split('=')).filter((p) => p.length === 2));
    const token = cookie.sid || (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!token) return null;
    const s = db.get(`SELECT * FROM sessao WHERE token=? AND expira_em > ?`, token, agora());
    if (!s) return null;
    const u = db.get(`SELECT id,empresa_id,nome,email,papel,cor,pessoa_id FROM usuario WHERE id=? AND ativo=1`, s.usuario_id);
    return u ? { ...u, token } : null;
  }

  r.post('/api/login', { publica: true }, (c) => {
    exigir(c.body, 'email', 'senha');
    const u = db.get(`SELECT * FROM usuario WHERE email=? AND ativo=1`, String(c.body.email).toLowerCase().trim());
    if (!u || !conferirSenha(String(c.body.senha), u.senha_hash)) throw new RegraErro('E-mail ou senha inválidos.', 401);
    const token = novoToken();
    db.run(`INSERT INTO sessao (token,usuario_id,expira_em) VALUES (?,?,?)`, token, u.id, addHoras(agora(), SESSAO_HORAS));
    db.run(`INSERT INTO auditoria (usuario_id,entidade,entidade_id,acao,em) VALUES (?,?,?,?,?)`, u.id, 'sessao', u.id, 'login', agora());
    return { status: 200, corpo: { ok: true, token }, headers: { 'set-cookie': `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSAO_HORAS * 3600}` } };
  });

  r.post('/api/logout', { semEmp: true }, (c) => {
    db.run(`DELETE FROM sessao WHERE token=?`, c.user.token);
    return { status: 200, corpo: { ok: true }, headers: { 'set-cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' } };
  });

  r.get('/api/me', { semEmp: true }, (c) => {
    const emps = db.all(`SELECT id,nome,bairro,situacao FROM empreendimento WHERE empresa_id=? ORDER BY id`, c.user.empresa_id);
    let unidade = null;
    if (c.user.papel === 'morador') unidade = db.get(`SELECT u.id,u.rotulo numero,u.empreendimento_id FROM pessoa p JOIN unidade u ON u.id=p.unidade_id WHERE p.id=?`, c.user.pessoa_id);
    const { token, ...u } = c.user;
    return { usuario: u, permissoes: PERMISSOES[u.papel], empreendimentos: unidade ? emps.filter((e) => e.id === unidade.empreendimento_id) : emps, unidade, alcada_desconto: ALCADA_DESCONTO[u.papel] ?? 0 };
  });

  r.get('/api/corretores', { perm: 'vendas.ver' }, (c) => db.all(`SELECT id,nome,cor FROM usuario WHERE empresa_id=? AND papel='corretor' AND ativo=1 ORDER BY nome`, c.user.empresa_id));

  // ---------- espelho / unidades ----------
  function selosCondominio(emp) {
    const enc = Object.fromEntries(db.all(`SELECT unidade_id k, COUNT(*) n FROM encomenda WHERE empreendimento_id=? AND entregue_em IS NULL GROUP BY unidade_id`, emp).map((x) => [x.k, x.n]));
    const ch = Object.fromEntries(db.all(`SELECT unidade_id k, COUNT(*) n FROM chamado WHERE empreendimento_id=? AND status<>'concluido' AND unidade_id IS NOT NULL GROUP BY unidade_id`, emp).map((x) => [x.k, x.n]));
    const atr = {};
    for (const x of db.all(`SELECT c.* FROM conta c JOIN unidade u ON u.id=c.unidade_id WHERE u.empreendimento_id=? AND c.pago_em IS NULL AND c.vencimento < ?`, emp, hoje())) {
      atr[x.unidade_id] = round2((atr[x.unidade_id] || 0) + valorAtualizado(x.valor, diasEntre(x.vencimento, agora())));
    }
    return { enc, ch, atr };
  }

  function listarUnidades(emp) {
    const s = selosCondominio(emp);
    return db.all(`
      SELECT u.*, t.codigo torre_codigo, t.nome torre_nome, t.ordem torre_ordem, p.codigo planta_codigo, p.nome planta_nome, p.area, p.quartos, p.suites, p.vagas,
        (SELECT c.nome FROM reserva_unidade r JOIN cliente c ON c.id=r.cliente_id WHERE r.unidade_id=u.id AND r.status='ativa') reservado_para,
        (SELECT r.expira_em FROM reserva_unidade r WHERE r.unidade_id=u.id AND r.status='ativa') reserva_expira,
        (SELECT nome FROM pessoa WHERE unidade_id=u.id AND papel='Titular' LIMIT 1) morador,
        (SELECT vinculo FROM pessoa WHERE unidade_id=u.id AND papel='Titular' LIMIT 1) vinculo,
        (SELECT COUNT(*) FROM pessoa WHERE unidade_id=u.id) n_pessoas
      FROM unidade u JOIN planta p ON p.id=u.planta_id JOIN torre t ON t.id=u.torre_id WHERE u.empreendimento_id=? ORDER BY t.ordem, t.codigo, u.andar DESC, u.coluna`, emp)
      // "numero" é o rótulo (único no empreendimento, ex.: A-101); o número dentro da torre vai em "numero_torre".
      .map((u) => ({ ...u, numero_torre: u.numero, numero: u.rotulo, habitada: u.status === 'vendido' && u.n_pessoas > 0, preco_m2: u.preco ? Math.round(u.preco / u.area) : null,
        encomendas: s.enc[u.id] || 0, chamados: s.ch[u.id] || 0, atraso: s.atr[u.id] || 0 }));
  }

  r.get('/api/espelho', { perm: 'vendas.ver' }, (c) => {
    const emp = db.get(`SELECT * FROM empreendimento WHERE id=?`, c.emp);
    const unidades = listarUnidades(c.emp);
    const plantas = db.all(`SELECT * FROM planta WHERE empreendimento_id=?`, c.emp).map((p) => ({ ...p, ambientes: JSON.parse(p.ambientes_json) }));
    const tabela = db.get(`SELECT * FROM tabela_preco WHERE empreendimento_id=? AND ativa=1`, c.emp);
    return { empreendimento: emp, torres: torresDo(db, c.emp), plantas, unidades, tabela };
  });

  r.get('/api/unidades', { perm: 'vendas.ver' }, (c) => listarUnidades(c.emp));

  r.get('/api/unidades/:id', { perm: ['vendas.ver', 'condominio.ver'] }, (c) => {
    const u = listarUnidades(c.emp).find((x) => x.id === Number(c.params.id));
    naoEncontrado(u, 'Unidade');
    const planta = db.get(`SELECT * FROM planta WHERE id=?`, u.planta_id);
    planta.ambientes = JSON.parse(planta.ambientes_json);
    const reserva = db.get(`SELECT r.*, c.nome cliente, us.nome corretor FROM reserva_unidade r JOIN cliente c ON c.id=r.cliente_id LEFT JOIN usuario us ON us.id=r.corretor_id WHERE r.unidade_id=? AND r.status='ativa'`, u.id);
    const condominio = pode(c.user.papel, 'condominio.ver');
    const vendas = pode(c.user.papel, 'vendas.ver');
    const out = { unidade: u, planta, reserva };
    if (vendas) {
      out.propostas = db.all(`SELECT p.id,p.numero,p.status,p.valor_final,c.nome cliente FROM proposta p JOIN cliente c ON c.id=p.cliente_id WHERE p.unidade_id=? ORDER BY p.id DESC`, u.id);
      out.venda = db.get(`SELECT v.*, c.nome cliente, us.nome corretor FROM venda v JOIN cliente c ON c.id=v.cliente_id LEFT JOIN usuario us ON us.id=v.corretor_id WHERE v.unidade_id=?`, u.id);
    }
    if (u.status === 'vendido') {
      out.pessoas = db.all(`SELECT * FROM pessoa WHERE unidade_id=? ORDER BY id`, u.id);
      out.pets = db.all(`SELECT * FROM pet WHERE unidade_id=?`, u.id);
      out.eventos = db.all(`SELECT * FROM evento WHERE unidade_id=? ORDER BY data`, u.id);
      if (condominio) {
        out.encomendas = db.all(`SELECT e.*, l.codigo local, p.nome destinatario FROM encomenda e JOIN local_guarda l ON l.id=e.local_id LEFT JOIN pessoa p ON p.id=e.pessoa_id WHERE e.unidade_id=? AND e.entregue_em IS NULL ORDER BY e.chegada DESC`, u.id);
        out.chamados = db.all(`SELECT * FROM chamado WHERE unidade_id=? ORDER BY aberto_em DESC`, u.id).map(comSla);
        out.contas = contasDaUnidade(u.id);
      }
    }
    return out;
  });

  r.post('/api/unidades/:id/reservar', { perm: 'vendas.operar' }, (c) => {
    const b = c.body;
    const horas = Number(b.horas || 72);
    if (!VALIDADES_RESERVA_H.includes(horas)) throw new RegraErro('Validade deve ser 48 h, 72 h ou 7 dias.');
    const res = db.tx(() => reservar(c, Number(c.params.id), b, horas, null));
    return res;
  });

  /** RF-15/16: reserva transacional. A unidade precisa estar disponível; o índice único impede duas reservas ativas. */
  function reservar(c, unidadeId, b, horas, propostaId) {
    const u = unidadeDoEmp(c, unidadeId);
    if (u.status !== 'disponivel') throw new RegraErro(`Apto ${u.rotulo} não está disponível (status: ${u.status}).`, 409);
    const planta = db.get(`SELECT codigo FROM planta WHERE id=?`, u.planta_id);
    const cli = resolverCliente(c, b, `Planta ${planta.codigo}`);
    if (cli.etapa === 'reserva' && cli.unidade_id && cli.unidade_id !== u.id) throw new RegraErro(`${cli.nome} já tem reserva em outra unidade.`, 409);
    if (cli.etapa === 'comprador') throw new RegraErro(`${cli.nome} já é comprador.`, 409);
    const corretor = b.corretor_id ? corretorDe(c, b) : (cli.corretor_id || corretorDe(c, b));
    let id;
    try {
      id = db.run(`INSERT INTO reserva_unidade (unidade_id,cliente_id,corretor_id,proposta_id,criado_em,expira_em) VALUES (?,?,?,?,?,?)`,
        u.id, cli.id, corretor, propostaId, agora(), addHoras(agora(), horas)).lastInsertRowid;
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new RegraErro(`Apto ${u.rotulo} acabou de ser reservado por outra pessoa.`, 409);
      throw e;
    }
    const upd = db.run(`UPDATE unidade SET status='reservado' WHERE id=? AND status='disponivel'`, u.id);
    if (upd.changes !== 1) throw new RegraErro(`Apto ${u.rotulo} mudou de status. Tente de novo.`, 409);
    db.run(`UPDATE cliente SET etapa='reserva', unidade_id=?, corretor_id=COALESCE(corretor_id,?), movido_em=? WHERE id=?`, u.id, corretor, agora(), cli.id);
    interacao(c, cli.id, 'etapa', `Reserva do Apto ${u.rotulo} por ${horas} h`);
    auditar(c, 'unidade', u.id, 'reservar', { status: u.status }, { status: 'reservado', cliente_id: cli.id, reserva_id: id, horas });
    publicar(c.emp, 'unidade', { unidade_id: u.id });
    return { reserva_id: id, cliente_id: cli.id };
  }

  r.post('/api/reservas/:id/prorrogar', { perm: 'vendas.operar' }, (c) => db.tx(() => {
    const rv = reservaAtiva(c, c.params.id);
    const nova = addHoras(rv.expira_em, PRORROGACAO_H);
    db.run(`UPDATE reserva_unidade SET expira_em=?, prorrogacoes=prorrogacoes+1 WHERE id=?`, nova, rv.id);
    auditar(c, 'reserva_unidade', rv.id, 'prorrogar', { expira_em: rv.expira_em }, { expira_em: nova });
    publicar(c.emp, 'unidade', { unidade_id: rv.unidade_id });
    return { expira_em: nova };
  }));

  r.post('/api/reservas/:id/cancelar', { perm: 'vendas.operar' }, (c) => db.tx(() => {
    const rv = reservaAtiva(c, c.params.id);
    db.run(`UPDATE reserva_unidade SET status='cancelada' WHERE id=?`, rv.id);
    db.run(`UPDATE unidade SET status='disponivel' WHERE id=?`, rv.unidade_id);
    db.run(`UPDATE cliente SET etapa='proposta', unidade_id=NULL, movido_em=? WHERE id=? AND etapa='reserva'`, agora(), rv.cliente_id);
    interacao(c, rv.cliente_id, 'etapa', `Reserva cancelada${c.body.motivo ? ': ' + c.body.motivo : ''}`);
    auditar(c, 'reserva_unidade', rv.id, 'cancelar', { status: 'ativa' }, { status: 'cancelada', motivo: c.body.motivo || null });
    publicar(c.emp, 'unidade', { unidade_id: rv.unidade_id });
    return { ok: true };
  }));

  function reservaAtiva(c, id) {
    const rv = db.get(`SELECT r.* FROM reserva_unidade r JOIN unidade u ON u.id=r.unidade_id WHERE r.id=? AND u.empreendimento_id=?`, Number(id), c.emp);
    naoEncontrado(rv, 'Reserva');
    if (rv.status !== 'ativa') throw new RegraErro('Reserva não está ativa.', 409);
    return rv;
  }

  /** Fechar venda: unidade → vendida, cliente → comprador, titular criado, eventos na linha do tempo. */
  r.post('/api/unidades/:id/vender', { perm: 'vendas.operar' }, (c) => db.tx(() => {
    const u = unidadeDoEmp(c, c.params.id);
    if (u.status !== 'reservado') throw new RegraErro('Só é possível fechar a venda de uma unidade reservada.', 409);
    const rv = db.get(`SELECT * FROM reserva_unidade WHERE unidade_id=? AND status='ativa'`, u.id);
    const cli = db.get(`SELECT * FROM cliente WHERE id=?`, rv.cliente_id);
    const prop = db.get(`SELECT * FROM proposta WHERE unidade_id=? AND cliente_id=? AND status='aceita' ORDER BY id DESC`, u.id, cli.id);
    const valor = prop ? prop.valor_final : u.preco;
    db.run(`INSERT INTO venda (unidade_id,cliente_id,corretor_id,proposta_id,valor,data) VALUES (?,?,?,?,?,?)`, u.id, cli.id, rv.corretor_id, prop?.id ?? null, valor, agora());
    db.run(`UPDATE reserva_unidade SET status='convertida' WHERE id=?`, rv.id);
    db.run(`UPDATE unidade SET status='vendido' WHERE id=?`, u.id);
    db.run(`UPDATE cliente SET etapa='comprador', movido_em=? WHERE id=?`, agora(), cli.id);
    db.run(`INSERT INTO pessoa (unidade_id,nome,papel,vinculo,telefone,desde) VALUES (?,?,?,?,?,?)`, u.id, cli.nome, 'Titular', 'proprietario', cli.telefone, agora().slice(0, 7));
    evento(u.id, 'compra', `Comprou com ${nomeUsuario(rv.corretor_id) || 'a incorporadora'}`);
    interacao(c, cli.id, 'etapa', `Venda fechada do Apto ${u.rotulo}`);
    auditar(c, 'unidade', u.id, 'vender', { status: 'reservado' }, { status: 'vendido', cliente_id: cli.id, valor });
    publicar(c.emp, 'unidade', { unidade_id: u.id });
    return { ok: true, valor };
  }));

  r.post('/api/unidades/:id/bloquear', { perm: 'vendas.gerir' }, (c) => db.tx(() => {
    exigir(c.body, 'motivo');
    const u = unidadeDoEmp(c, c.params.id);
    if (u.status !== 'disponivel') throw new RegraErro('Só unidades disponíveis podem ser bloqueadas.', 409);
    db.run(`UPDATE unidade SET status='bloqueado', bloqueio_motivo=?, bloqueio_por=? WHERE id=?`, c.body.motivo.trim(), c.user.id, u.id);
    auditar(c, 'unidade', u.id, 'bloquear', { status: u.status }, { status: 'bloqueado', motivo: c.body.motivo });
    publicar(c.emp, 'unidade', { unidade_id: u.id });
    return { ok: true };
  }));

  r.post('/api/unidades/:id/liberar', { perm: 'vendas.gerir' }, (c) => db.tx(() => {
    const u = unidadeDoEmp(c, c.params.id);
    if (u.status !== 'bloqueado') throw new RegraErro('Unidade não está bloqueada.', 409);
    db.run(`UPDATE unidade SET status='disponivel', bloqueio_motivo=NULL, bloqueio_por=NULL WHERE id=?`, u.id);
    auditar(c, 'unidade', u.id, 'liberar', { status: 'bloqueado', motivo: u.bloqueio_motivo }, { status: 'disponivel' });
    publicar(c.emp, 'unidade', { unidade_id: u.id });
    return { ok: true };
  }));

  // ---------- tabela de preços (RF-05) ----------
  r.get('/api/precos', { perm: 'vendas.ver' }, (c) => db.all(`SELECT * FROM tabela_preco WHERE empreendimento_id=? ORDER BY competencia DESC`, c.emp));
  r.post('/api/precos', { perm: 'vendas.gerir' }, (c) => db.tx(() => {
    const b = c.body;
    exigir(b, 'competencia', 'base_m2', 'incremento_andar', 'agio_vista');
    if (!/^\d{4}-\d{2}$/.test(b.competencia)) throw new RegraErro('Competência no formato AAAA-MM.');
    const tab = { base_m2: Number(b.base_m2), incremento_andar: Number(b.incremento_andar), agio_vista: Number(b.agio_vista) };
    if (!(tab.base_m2 > 0)) throw new RegraErro('Preço base por m² inválido.');
    db.run(`UPDATE tabela_preco SET ativa=0 WHERE empreendimento_id=?`, c.emp);
    db.run(`INSERT INTO tabela_preco (empreendimento_id,competencia,base_m2,incremento_andar,agio_vista,ativa) VALUES (?,?,?,?,?,1)
            ON CONFLICT(empreendimento_id,competencia) DO UPDATE SET base_m2=excluded.base_m2, incremento_andar=excluded.incremento_andar, agio_vista=excluded.agio_vista, ativa=1`,
      c.emp, b.competencia, tab.base_m2, tab.incremento_andar, tab.agio_vista);
    // Reprecifica só o estoque (disponíveis e bloqueadas); reservadas e vendidas mantêm o preço negociado.
    let n = 0;
    for (const u of db.all(`SELECT u.*, p.area FROM unidade u JOIN planta p ON p.id=u.planta_id WHERE u.empreendimento_id=? AND u.status IN ('disponivel','bloqueado')`, c.emp)) {
      const novo = precoUnidade({ area: u.area, andar: u.andar, frenteMar: u.frente_mar }, tab);
      if (novo !== u.preco) { db.run(`UPDATE unidade SET preco=? WHERE id=?`, novo, u.id); auditar(c, 'unidade', u.id, 'preco', { preco: u.preco }, { preco: novo }); n++; }
    }
    auditar(c, 'tabela_preco', null, 'ativar', null, { ...tab, competencia: b.competencia });
    publicar(c.emp, 'unidade', {});
    return { reprecificadas: n };
  }));

  // ---------- CRM ----------
  r.get('/api/clientes', { perm: 'vendas.ver' }, (c) => {
    const filtroCorretor = c.user.papel === 'corretor' ? ` AND c.corretor_id=${c.user.id}` : '';
    return db.all(`SELECT c.*, u.rotulo unidade_numero, us.nome corretor, us.cor corretor_cor FROM cliente c LEFT JOIN unidade u ON u.id=c.unidade_id LEFT JOIN usuario us ON us.id=c.corretor_id
      WHERE c.empreendimento_id=?${filtroCorretor} ORDER BY c.movido_em DESC`, c.emp);
  });

  r.get('/api/clientes/:id', { perm: 'vendas.ver' }, (c) => {
    const cli = doEmp(c, 'cliente', c.params.id);
    return {
      cliente: { ...cli, corretor: nomeUsuario(cli.corretor_id), unidade_numero: cli.unidade_id ? db.get(`SELECT rotulo numero FROM unidade WHERE id=?`, cli.unidade_id).numero : null },
      interacoes: db.all(`SELECT i.*, u.nome usuario FROM interacao i LEFT JOIN usuario u ON u.id=i.usuario_id WHERE cliente_id=? ORDER BY em DESC`, cli.id),
      propostas: db.all(`SELECT p.*, u.rotulo unidade_numero FROM proposta p JOIN unidade u ON u.id=p.unidade_id WHERE cliente_id=? ORDER BY p.id DESC`, cli.id),
    };
  });

  r.post('/api/clientes', { perm: 'vendas.operar' }, (c) => {
    exigir(c.body, 'nome');
    const b = c.body;
    const tel = (b.telefone || '').replace(/\D/g, '');
    if (tel) { // RF-24: deduplicação por telefone
      const dup = db.all(`SELECT id,nome,telefone FROM cliente WHERE empreendimento_id=?`, c.emp).find((x) => (x.telefone || '').replace(/\D/g, '') === tel);
      if (dup) throw new RegraErro(`Já existe um cliente com este telefone: ${dup.nome}.`, 409);
    }
    const id = db.run(`INSERT INTO cliente (empreendimento_id,nome,telefone,origem,interesse,corretor_id,movido_em,criado_em) VALUES (?,?,?,?,?,?,?,?)`,
      c.emp, b.nome.trim(), b.telefone || null, b.origem || null, b.interesse || null, corretorDe(c, b), agora(), agora()).lastInsertRowid;
    interacao(c, id, 'etapa', `Lead criado (${b.origem || 'sem origem'})`);
    auditar(c, 'cliente', id, 'criar', null, b);
    publicar(c.emp, 'cliente', { id });
    return { id };
  });

  r.patch('/api/clientes/:id', { perm: 'vendas.operar' }, (c) => db.tx(() => {
    const cli = doEmp(c, 'cliente', c.params.id);
    const b = c.body;
    if (c.user.papel === 'corretor' && cli.corretor_id !== c.user.id) throw new RegraErro('Este cliente é de outro corretor.', 403);
    const novo = { ...cli };
    for (const k of ['nome', 'telefone', 'origem', 'interesse', 'anotacoes']) if (k in b) novo[k] = b[k];
    if ('corretor_id' in b && pode(c.user.papel, 'vendas.gerir')) novo.corretor_id = Number(b.corretor_id);
    if (b.etapa && b.etapa !== cli.etapa) {
      if (!ETAPAS.includes(b.etapa)) throw new RegraErro('Etapa inválida.');
      // Inconsistência #2: a etapa Reserva só entra junto com a reserva da unidade.
      if (b.etapa === 'reserva') throw new RegraErro('Para mover para Reserva, reserve uma unidade para o cliente.', 409);
      if (cli.etapa === 'reserva') throw new RegraErro('Cancele a reserva da unidade antes de mudar a etapa.', 409);
      if (cli.etapa === 'comprador') throw new RegraErro('Cliente já comprou; a etapa não pode mudar.', 409);
      if (b.etapa === 'perdido' && !String(b.motivo_perda || '').trim()) throw new RegraErro('Informe o motivo da perda.', 400);
      novo.etapa = b.etapa;
      novo.motivo_perda = b.etapa === 'perdido' ? b.motivo_perda.trim() : null;
      novo.movido_em = agora();
      interacao(c, cli.id, 'etapa', `Etapa: ${cli.etapa} → ${b.etapa}${b.etapa === 'perdido' ? ` (${b.motivo_perda})` : ''}`);
    }
    db.run(`UPDATE cliente SET nome=?,telefone=?,origem=?,interesse=?,anotacoes=?,corretor_id=?,etapa=?,motivo_perda=?,movido_em=? WHERE id=?`,
      novo.nome, novo.telefone, novo.origem, novo.interesse, novo.anotacoes, novo.corretor_id, novo.etapa, novo.motivo_perda, novo.movido_em, cli.id);
    auditar(c, 'cliente', cli.id, 'editar', pick(cli, b), pick(novo, b));
    publicar(c.emp, 'cliente', { id: cli.id });
    return { ok: true };
  }));
  const pick = (o, chaves) => Object.fromEntries(Object.keys(chaves).filter((k) => k in o).map((k) => [k, o[k]]));

  r.post('/api/clientes/:id/interacoes', { perm: 'vendas.operar' }, (c) => {
    exigir(c.body, 'texto');
    const cli = doEmp(c, 'cliente', c.params.id);
    interacao(c, cli.id, c.body.tipo || 'nota', c.body.texto.trim());
    return { ok: true };
  });

  // ---------- propostas ----------
  r.post('/api/propostas/simular', { perm: 'vendas.ver' }, (c) => {
    const u = unidadeDoEmp(c, c.body.unidade_id);
    const sim = simularProposta({ valorTabela: u.preco, descontoPct: Number(c.body.desconto_pct || 0), entradaPct: Number(c.body.entrada_pct ?? 20), parcelas: Number(c.body.parcelas || 36) });
    return { ...sim, precisa_aprovacao: precisaAprovacao(c.user.papel, sim.descontoPct) };
  });

  r.post('/api/propostas', { perm: 'vendas.operar' }, (c) => db.tx(() => {
    const b = c.body;
    exigir(b, 'unidade_id');
    const u = unidadeDoEmp(c, b.unidade_id);
    if (u.status !== 'disponivel' && u.status !== 'reservado') throw new RegraErro(`Apto ${u.rotulo} não está à venda.`, 409);
    const forma = b.forma_saldo === 'direto' ? 'direto' : 'financiamento';
    const sim = simularProposta({ valorTabela: u.preco, descontoPct: Number(b.desconto_pct || 0), entradaPct: Number(b.entrada_pct ?? 20), parcelas: Number(b.parcelas || 36) });
    const planta = db.get(`SELECT codigo FROM planta WHERE id=?`, u.planta_id);
    const cli = resolverCliente(c, b, `Planta ${planta.codigo}`);
    if (u.status === 'reservado') {
      const rv = db.get(`SELECT cliente_id FROM reserva_unidade WHERE unidade_id=? AND status='ativa'`, u.id);
      if (rv.cliente_id !== cli.id) throw new RegraErro(`Apto ${u.rotulo} está reservado para outro cliente.`, 409);
    }
    const aprov = precisaAprovacao(c.user.papel, sim.descontoPct);
    const ultimo = db.get(`SELECT MAX(CAST(SUBSTR(numero,4) AS INTEGER)) n FROM proposta`).n || 26100;
    const numero = `PR-${ultimo + 1}`;
    const id = db.run(`INSERT INTO proposta (empreendimento_id,numero,cliente_id,unidade_id,corretor_id,valor_tabela,desconto_pct,valor_final,entrada_pct,parcelas,forma_saldo,status,validade,criado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      c.emp, numero, cli.id, u.id, b.corretor_id ? corretorDe(c, b) : (cli.corretor_id || corretorDe(c, b)), u.preco, sim.descontoPct, sim.valorFinal, sim.entradaPct, sim.parcelas, forma,
      aprov ? 'aguardando_aprovacao' : 'enviada', addHoras(agora(), 24 * VALIDADE_PROPOSTA_DIAS), agora()).lastInsertRowid;
    if (['novo', 'visita'].includes(cli.etapa)) db.run(`UPDATE cliente SET etapa='proposta', movido_em=? WHERE id=?`, agora(), cli.id);
    interacao(c, cli.id, 'proposta', `Proposta ${numero} · Apto ${u.rotulo} · ${sim.descontoPct}% de desconto${aprov ? ' (aguarda aprovação)' : ''}`);
    auditar(c, 'proposta', id, 'criar', null, { numero, ...sim });
    publicar(c.emp, 'proposta', { id });
    return { id, numero, status: aprov ? 'aguardando_aprovacao' : 'enviada' };
  }));

  r.get('/api/propostas', { perm: 'vendas.ver' }, (c) => {
    const f = c.user.papel === 'corretor' ? ` AND p.corretor_id=${c.user.id}` : '';
    return db.all(`SELECT p.*, c.nome cliente, u.rotulo unidade_numero, us.nome corretor FROM proposta p JOIN cliente c ON c.id=p.cliente_id JOIN unidade u ON u.id=p.unidade_id LEFT JOIN usuario us ON us.id=p.corretor_id
      WHERE p.empreendimento_id=?${f} ORDER BY p.id DESC`, c.emp);
  });

  r.get('/api/propostas/:id', { perm: 'vendas.ver' }, (c) => {
    const p = doEmp(c, 'proposta', c.params.id);
    const u = db.get(`SELECT u.*, pl.nome planta_nome, pl.codigo planta_codigo, pl.area, pl.vagas FROM unidade u JOIN planta pl ON pl.id=u.planta_id WHERE u.id=?`, p.unidade_id);
    const sim = simularProposta({ valorTabela: p.valor_tabela, descontoPct: p.desconto_pct, entradaPct: p.entrada_pct, parcelas: p.parcelas });
    return { proposta: { ...p, cliente: db.get(`SELECT nome,telefone FROM cliente WHERE id=?`, p.cliente_id), corretor: nomeUsuario(p.corretor_id) }, unidade: u, simulacao: sim,
      empreendimento: db.get(`SELECT nome FROM empreendimento WHERE id=?`, c.emp), empresa: db.get(`SELECT nome FROM empresa WHERE id=?`, c.user.empresa_id) };
  });

  r.post('/api/propostas/:id/aprovar', { perm: 'vendas.gerir' }, (c) => db.tx(() => {
    const p = doEmp(c, 'proposta', c.params.id);
    if (p.status !== 'aguardando_aprovacao') throw new RegraErro('Proposta não aguarda aprovação.', 409);
    if (precisaAprovacao(c.user.papel, p.desconto_pct)) throw new RegraErro(`Desconto acima da sua alçada (${ALCADA_DESCONTO[c.user.papel]}%).`, 403);
    db.run(`UPDATE proposta SET status='enviada', aprovado_por=? WHERE id=?`, c.user.id, p.id);
    auditar(c, 'proposta', p.id, 'aprovar_desconto', { status: p.status }, { status: 'enviada', desconto_pct: p.desconto_pct });
    publicar(c.emp, 'proposta', { id: p.id });
    return { ok: true };
  }));

  /** Inconsistência #3: aceitar a proposta reserva a unidade automaticamente (ou confirma a reserva existente do mesmo cliente). */
  r.post('/api/propostas/:id/aceitar', { perm: 'vendas.operar' }, (c) => db.tx(() => {
    const p = doEmp(c, 'proposta', c.params.id);
    if (!['enviada', 'em_analise'].includes(p.status)) throw new RegraErro(`Proposta ${p.numero} não pode ser aceita (status: ${p.status}).`, 409);
    const u = db.get(`SELECT * FROM unidade WHERE id=?`, p.unidade_id);
    if (u.status === 'reservado') {
      const rv = db.get(`SELECT * FROM reserva_unidade WHERE unidade_id=? AND status='ativa'`, u.id);
      if (rv.cliente_id !== p.cliente_id) throw new RegraErro(`Apto ${u.rotulo} está reservado para outro cliente.`, 409);
      db.run(`UPDATE reserva_unidade SET proposta_id=? WHERE id=?`, p.id, rv.id);
    } else {
      reservar(c, u.id, { cliente_id: p.cliente_id, corretor_id: p.corretor_id }, 72, p.id);
    }
    db.run(`UPDATE proposta SET status='aceita' WHERE id=?`, p.id);
    // Demais propostas abertas para a mesma unidade ficam recusadas.
    db.run(`UPDATE proposta SET status='recusada' WHERE unidade_id=? AND id<>? AND status IN ('enviada','em_analise','aguardando_aprovacao')`, u.id, p.id);
    auditar(c, 'proposta', p.id, 'aceitar', { status: p.status }, { status: 'aceita' });
    publicar(c.emp, 'proposta', { id: p.id });
    return { ok: true };
  }));

  r.post('/api/propostas/:id/recusar', { perm: 'vendas.operar' }, (c) => {
    const p = doEmp(c, 'proposta', c.params.id);
    if (['aceita', 'recusada'].includes(p.status)) throw new RegraErro('Proposta já finalizada.', 409);
    db.run(`UPDATE proposta SET status='recusada' WHERE id=?`, p.id);
    auditar(c, 'proposta', p.id, 'recusar', { status: p.status }, { status: 'recusada' });
    publicar(c.emp, 'proposta', { id: p.id });
    return { ok: true };
  });

  // ---------- dashboard ----------
  r.get('/api/dashboard', { perm: 'dashboard' }, (c) => {
    const empresa = c.user.empresa_id;
    const ue = db.all(`SELECT u.status, u.preco, u.empreendimento_id FROM unidade u JOIN empreendimento e ON e.id=u.empreendimento_id WHERE e.empresa_id=?`, empresa);
    const daqui = ue.filter((u) => u.empreendimento_id === c.emp);
    const soma = (a) => a.reduce((s, u) => s + (u.preco || 0), 0);
    const vendasEmp = db.all(`SELECT v.*, us.nome corretor FROM venda v JOIN unidade u ON u.id=v.unidade_id LEFT JOIN usuario us ON us.id=v.corretor_id WHERE u.empreendimento_id=?`, c.emp);
    const vgvLancado = soma(daqui);
    const vgvVendido = vendasEmp.reduce((s, v) => s + v.valor, 0);
    const disp = daqui.filter((u) => u.status === 'disponivel');
    const funil = Object.fromEntries(ETAPAS.map((e) => [e, 0]));
    for (const x of db.all(`SELECT etapa, COUNT(*) n FROM cliente WHERE empreendimento_id=? AND etapa<>'comprador' GROUP BY etapa`, c.emp)) funil[x.etapa] = x.n;
    const noFunil = Object.values(funil).reduce((a, b) => a + b, 0);
    // Inconsistência #1: regra única — "em atendimento" = funil sem os perdidos (mesma regra no kanban).
    const emAtendimento = noFunil - funil.perdido;
    const meses = [];
    const d = new Date(agora());
    for (let i = 8; i >= 0; i--) {
      const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
      meses.push({ mes: m, unidades: vendasEmp.filter((v) => v.data.slice(0, 7) === m).length });
    }
    const ranking = {};
    for (const v of vendasEmp) ranking[v.corretor || '—'] = (ranking[v.corretor || '—'] || 0) + 1;
    const reservas = db.all(`SELECT r.expira_em FROM reserva_unidade r JOIN unidade u ON u.id=r.unidade_id WHERE u.empreendimento_id=? AND r.status='ativa'`, c.emp);
    const emps = db.all(`SELECT id,nome FROM empreendimento WHERE empresa_id=?`, empresa).map((e) => {
      const us = ue.filter((u) => u.empreendimento_id === e.id);
      const cont = (s) => us.filter((u) => u.status === s).length;
      return { ...e, total: us.length, disponivel: cont('disponivel'), reservado: cont('reservado'), vendido: cont('vendido'), bloqueado: cont('bloqueado') };
    });
    const vendidos = daqui.filter((u) => u.status === 'vendido').length;
    return {
      vgv_lancado: vgvLancado, vgv_vendido: vgvVendido, pct_vendido: vgvLancado ? vgvVendido / vgvLancado : 0,
      disponiveis: disp.length, estoque: soma(disp), unidades: daqui.length,
      reservas_ativas: reservas.length, reservas_vencem_24h: reservas.filter((r) => new Date(r.expira_em) - new Date(agora()) < 24 * 3600000).length,
      conversao: conversao(vendidos, noFunil), vendidos,
      vendas_por_mes: meses, funil, em_atendimento: emAtendimento,
      ranking: Object.entries(ranking).map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n),
      empreendimentos: emps,
    };
  });

  // ---------- condomínio ----------
  const comSla = (ch) => {
    const limite = addHoras(ch.aberto_em, ch.prazo_horas);
    const fim = ch.concluido_em || agora();
    const fora = new Date(fim) > new Date(limite);
    return { ...ch, prazo_limite: limite, fora_prazo: fora, horas_atraso: fora ? Math.floor((new Date(fim) - new Date(limite)) / 3600000) : 0 };
  };

  function contasDaUnidade(unidadeId) {
    return db.all(`SELECT * FROM conta WHERE unidade_id=? ORDER BY competencia DESC, tipo`, unidadeId).map(comAtualizacao);
  }
  const comAtualizacao = (ct) => {
    const vencida = !ct.pago_em && ct.vencimento < hoje();
    const dias = vencida ? diasEntre(ct.vencimento, agora()) : 0;
    return { ...ct, vencida, dias_atraso: dias, valor_atualizado: vencida ? valorAtualizado(ct.valor, dias) : ct.valor };
  };

  r.get('/api/condominio', { perm: 'condominio.ver' }, (c) => {
    const unidades = listarUnidades(c.emp);
    const habitadas = unidades.filter((u) => u.habitada);
    const chamados = db.all(`SELECT ch.*, u.rotulo numero FROM chamado ch LEFT JOIN unidade u ON u.id=ch.unidade_id WHERE ch.empreendimento_id=? AND ch.status<>'concluido' ORDER BY aberto_em`, c.emp).map(comSla);
    const emAtraso = habitadas.filter((u) => u.atraso > 0);
    return {
      empreendimento: db.get(`SELECT * FROM empreendimento WHERE id=?`, c.emp),
      torres: torresDo(db, c.emp),
      habitadas: habitadas.length, pessoas: habitadas.reduce((s, u) => s + u.n_pessoas, 0),
      volumes: unidades.reduce((s, u) => s + u.encomendas, 0),
      chamados_ativos: chamados.length, chamados_fora_prazo: chamados.filter((x) => x.fora_prazo).length,
      atraso_total: round2(emAtraso.reduce((s, u) => s + u.atraso, 0)), unidades_atraso: emAtraso.length,
      encomendas_por_apto: habitadas.filter((u) => u.encomendas).map((u) => ({ id: u.id, numero: u.numero, morador: u.morador, n: u.encomendas })),
      chamados, atrasos: emAtraso.map((u) => ({ id: u.id, numero: u.numero, morador: u.morador, valor: u.atraso })),
      unidades,
    };
  });

  // Portaria
  r.get('/api/encomendas', { perm: 'portaria' }, (c) => {
    const lista = db.all(`SELECT e.*, l.codigo local, l.tipo local_tipo, u.rotulo numero, p.nome destinatario, pe.nome retirado_por FROM encomenda e
      JOIN local_guarda l ON l.id=e.local_id JOIN unidade u ON u.id=e.unidade_id LEFT JOIN pessoa p ON p.id=e.pessoa_id LEFT JOIN pessoa pe ON pe.id=e.entregue_a
      WHERE e.empreendimento_id=? AND (e.entregue_em IS NULL OR e.entregue_em > ?) ORDER BY e.chegada DESC`, c.emp, addHoras(agora(), -24 * 7));
    const aguardando = lista.filter((e) => !e.entregue_em).map((e) => ({ ...e, parada: (new Date(agora()) - new Date(e.chegada)) > ENCOMENDA_PARADA_DIAS * 86400000 }));
    const armarios = db.get(`SELECT COUNT(*) n FROM local_guarda WHERE empreendimento_id=? AND tipo='armario'`, c.emp).n;
    const ocupados = new Set(aguardando.filter((e) => e.local_tipo === 'armario').map((e) => e.local_id)).size;
    const h = hoje();
    return {
      aguardando, retiradas: lista.filter((e) => e.entregue_em).sort((a, b) => b.entregue_em.localeCompare(a.entregue_em)).slice(0, 10),
      indicadores: { volumes: aguardando.length, apartamentos: new Set(aguardando.map((e) => e.unidade_id)).size, nao_vistos: aguardando.filter((e) => e.aviso !== 'visto').length,
        armarios, armarios_ocupados: ocupados, chegaram_hoje: aguardando.filter((e) => e.chegada.slice(0, 10) === h).length,
        retiradas_hoje: lista.filter((e) => e.entregue_em?.slice(0, 10) === h).length, paradas: aguardando.filter((e) => e.parada).length },
    };
  });

  r.get('/api/locais', { perm: 'portaria' }, (c) => db.all(`SELECT l.*, (SELECT COUNT(*) FROM encomenda e WHERE e.local_id=l.id AND e.entregue_em IS NULL) ocupacao FROM local_guarda l WHERE empreendimento_id=? ORDER BY l.id`, c.emp)
    .map((l) => ({ ...l, livre: l.tipo !== 'armario' || l.ocupacao === 0 })));

  r.post('/api/encomendas', { perm: 'portaria' }, (c) => db.tx(() => {
    const b = c.body;
    exigir(b, 'unidade_id', 'local_id');
    const u = unidadeDoEmp(c, b.unidade_id);
    if (u.status !== 'vendido') throw new RegraErro('Encomendas só para apartamentos habitados.', 409);
    const local = doEmp(c, 'local_guarda', b.local_id);
    if (local.tipo === 'armario' && db.get(`SELECT 1 x FROM encomenda WHERE local_id=? AND entregue_em IS NULL`, local.id)) throw new RegraErro(`Armário ${local.codigo} está ocupado.`, 409);
    if (b.pessoa_id && !db.get(`SELECT 1 x FROM pessoa WHERE id=? AND unidade_id=?`, Number(b.pessoa_id), u.id)) throw new RegraErro('Destinatário não mora nesta unidade.');
    const seq = (db.get(`SELECT MAX(CAST(SUBSTR(codigo,5) AS INTEGER)) n FROM encomenda`).n || 1000) + 1;
    const codigo = `ENC-${seq}`;
    const id = db.run(`INSERT INTO encomenda (empreendimento_id,codigo,unidade_id,pessoa_id,loja,tipo,rastreio,local_id,chegada,recebido_por,codigo_retirada,aviso) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      c.emp, codigo, u.id, b.pessoa_id || null, b.loja || null, b.tipo || null, b.rastreio || null, local.id, agora(), c.user.id, codigoRetirada(), b.avisar ? 'nao_visto' : 'nao_avisado').lastInsertRowid;
    auditar(c, 'encomenda', id, 'registrar', null, { codigo, unidade: u.rotulo, local: local.codigo });
    publicar(c.emp, 'encomenda', { unidade_id: u.id });
    return { id, codigo };
  }));

  r.post('/api/encomendas/:id/avisar', { perm: 'portaria' }, (c) => {
    const e = doEmp(c, 'encomenda', c.params.id);
    if (e.aviso === 'nao_avisado') db.run(`UPDATE encomenda SET aviso='nao_visto' WHERE id=?`, e.id);
    return { ok: true, mensagem: mensagemEncomenda(e) };
  });
  r.post('/api/encomendas/avisar-lote', { perm: 'portaria' }, (c) => {
    const n = db.run(`UPDATE encomenda SET aviso='nao_visto' WHERE empreendimento_id=? AND entregue_em IS NULL AND aviso='nao_avisado'`, c.emp).changes;
    const pend = db.all(`SELECT e.*, u.rotulo numero FROM encomenda e JOIN unidade u ON u.id=e.unidade_id WHERE e.empreendimento_id=? AND e.entregue_em IS NULL AND e.aviso<>'visto'`, c.emp);
    publicar(c.emp, 'encomenda', {});
    return { avisados: n, pendentes: pend.length };
  });
  const mensagemEncomenda = (e) => {
    const u = db.get(`SELECT rotulo numero FROM unidade WHERE id=?`, e.unidade_id);
    const l = db.get(`SELECT codigo FROM local_guarda WHERE id=?`, e.local_id);
    return `Olá! Chegou uma encomenda ${e.loja ? 'da ' + e.loja + ' ' : ''}para o Apto ${u.rotulo} (${e.codigo}). Local: ${l.codigo}. Código de retirada: ${e.codigo_retirada}.`;
  };

  /** RF-29: entrega com código; sem código só com justificativa registrada. Só pessoas autorizadas retiram. */
  r.post('/api/encomendas/:id/entregar', { perm: 'portaria' }, (c) => db.tx(() => {
    const e = doEmp(c, 'encomenda', c.params.id);
    if (e.entregue_em) throw new RegraErro('Encomenda já entregue.', 409);
    exigir(c.body, 'pessoa_id');
    const p = db.get(`SELECT * FROM pessoa WHERE id=? AND unidade_id=?`, Number(c.body.pessoa_id), e.unidade_id);
    if (!p) throw new RegraErro('Pessoa não pertence à unidade.', 400);
    if (!p.pode_retirar) throw new RegraErro(`${p.nome} não está autorizado(a) a retirar encomendas.`, 403);
    const codigo = String(c.body.codigo || '').trim();
    const just = String(c.body.justificativa || '').trim();
    if (codigo) { if (codigo !== e.codigo_retirada) throw new RegraErro('Código de retirada incorreto.', 400); }
    else if (!just) throw new RegraErro('Sem código, informe a justificativa.', 400);
    db.run(`UPDATE encomenda SET entregue_em=?, entregue_a=?, entregue_por=?, justificativa_sem_codigo=? WHERE id=?`, agora(), p.id, c.user.id, codigo ? null : just, e.id);
    auditar(c, 'encomenda', e.id, codigo ? 'entregar' : 'entregar_sem_codigo', null, { pessoa: p.nome, justificativa: just || null });
    publicar(c.emp, 'encomenda', { unidade_id: e.unidade_id });
    return { ok: true };
  }));

  // Chamados
  r.get('/api/chamados', { perm: 'chamados' }, (c) => db.all(`SELECT ch.*, u.rotulo numero, (SELECT nome FROM pessoa WHERE unidade_id=ch.unidade_id AND papel='Titular' LIMIT 1) morador
      FROM chamado ch LEFT JOIN unidade u ON u.id=ch.unidade_id WHERE ch.empreendimento_id=? ORDER BY ch.aberto_em DESC`, c.emp).map(comSla));

  r.post('/api/chamados', { perm: ['chamados', 'app'] }, (c) => db.tx(() => {
    const b = c.body;
    exigir(b, 'titulo');
    let unidadeId = b.unidade_id ? Number(b.unidade_id) : null;
    if (c.user.papel === 'morador') unidadeId = unidadeDoMorador(c).id;
    if (unidadeId) unidadeDoEmp(c, unidadeId);
    const tipo = b.tipo === 'reclamacao' ? 'reclamacao' : 'chamado';
    const prefixo = protocoloChamado(tipo, agora(), 0).slice(0, 8);
    const seq = (db.get(`SELECT MAX(CAST(SUBSTR(protocolo,9) AS INTEGER)) n FROM chamado WHERE protocolo LIKE ?`, prefixo + '%').n || 0) + 1;
    const protocolo = protocoloChamado(tipo, agora(), seq);
    const garantia = c.user.papel === 'morador' ? 0 : (b.garantia ? 1 : 0);
    const resp = garantia ? 'Assistência técnica da construtora' : (b.responsavel || (tipo === 'reclamacao' ? 'Síndica' : 'Zeladoria'));
    const id = db.run(`INSERT INTO chamado (empreendimento_id,protocolo,unidade_id,tipo,titulo,categoria,local,descricao,prazo_horas,garantia,responsavel,aberto_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      c.emp, protocolo, unidadeId, tipo, b.titulo.trim(), b.categoria || null, b.local || null, b.descricao || null, Number(b.prazo_horas) || 72, garantia, resp, agora()).lastInsertRowid;
    auditar(c, 'chamado', id, 'abrir', null, { protocolo });
    publicar(c.emp, 'chamado', { unidade_id: unidadeId });
    return { id, protocolo };
  }));

  const mudarChamado = (acao, de, para, campo) => (c) => {
    const ch = doEmp(c, 'chamado', c.params.id);
    if (!de.includes(ch.status)) throw new RegraErro(`Chamado ${ch.protocolo} está ${ch.status}.`, 409);
    db.run(`UPDATE chamado SET status=?, ${campo}=? WHERE id=?`, para, agora(), ch.id);
    auditar(c, 'chamado', ch.id, acao, { status: ch.status }, { status: para });
    publicar(c.emp, 'chamado', { unidade_id: ch.unidade_id });
    return { ok: true };
  };
  r.post('/api/chamados/:id/iniciar', { perm: 'chamados' }, mudarChamado('iniciar', ['aberto'], 'andamento', 'iniciado_em'));
  r.post('/api/chamados/:id/concluir', { perm: 'chamados' }, mudarChamado('concluir', ['aberto', 'andamento'], 'concluido', 'concluido_em'));
  r.post('/api/chamados/:id/agendar', { perm: 'chamados' }, (c) => {
    exigir(c.body, 'visita_em');
    const ch = doEmp(c, 'chamado', c.params.id);
    db.run(`UPDATE chamado SET visita_em=? WHERE id=?`, new Date(c.body.visita_em).toISOString(), ch.id);
    auditar(c, 'chamado', ch.id, 'agendar', { visita_em: ch.visita_em }, { visita_em: c.body.visita_em });
    return { ok: true };
  });

  // Financeiro
  r.get('/api/financeiro', { perm: 'financeiro' }, (c) => financeiro(c));
  function financeiro(c) {
    const comps = db.all(`SELECT DISTINCT c.competencia FROM conta c JOIN unidade u ON u.id=c.unidade_id WHERE u.empreendimento_id=? ORDER BY 1 DESC`, c.emp).map((x) => x.competencia);
    const comp = c.query.competencia || comps[0];
    const contas = db.all(`SELECT c.*, u.rotulo numero, (SELECT nome FROM pessoa WHERE unidade_id=u.id AND papel='Titular' LIMIT 1) morador FROM conta c JOIN unidade u ON u.id=c.unidade_id WHERE u.empreendimento_id=? AND c.competencia=? ORDER BY u.andar, u.coluna`, c.emp, comp).map(comAtualizacao);
    const linhas = {};
    for (const ct of contas) {
      const l = (linhas[ct.unidade_id] ||= { unidade_id: ct.unidade_id, numero: ct.numero, morador: ct.morador, contas: {}, dias_atraso: 0 });
      l.contas[ct.tipo] = ct;
      l.dias_atraso = Math.max(l.dias_atraso, ct.dias_atraso);
    }
    // Atraso considera todas as competências (não só a exibida).
    const todas = db.all(`SELECT c.* FROM conta c JOIN unidade u ON u.id=c.unidade_id WHERE u.empreendimento_id=? AND c.pago_em IS NULL AND c.vencimento < ?`, c.emp, hoje()).map(comAtualizacao);
    const habitadas = listarUnidades(c.emp).filter((u) => u.habitada).length;
    const unidAtraso = new Set(todas.map((x) => x.unidade_id));
    return {
      competencias: comps, competencia: comp, linhas: Object.values(linhas),
      emitido: round2(contas.reduce((s, x) => s + x.valor, 0)), recebido: round2(contas.filter((x) => x.pago_em).reduce((s, x) => s + x.valor, 0)),
      em_atraso: round2(todas.reduce((s, x) => s + x.valor_atualizado, 0)), inadimplencia: inadimplencia(unidAtraso.size, habitadas),
      contas_atrasadas: todas.map((x) => ({ ...x, numero: db.get(`SELECT rotulo numero FROM unidade WHERE id=?`, x.unidade_id).numero })),
    };
  }

  r.get('/api/financeiro.csv', { perm: 'financeiro', bruto: true }, (c) => {
    const f = financeiro(c);
    const tipos = ['condominio', 'luz', 'agua', 'gas'];
    const linhas = [['apto', 'morador', 'competencia', ...tipos.flatMap((t) => [t, `${t}_vencimento`, `${t}_situacao`]), 'dias_atraso'].join(';')];
    for (const l of f.linhas) linhas.push([l.numero, l.morador, f.competencia, ...tipos.flatMap((t) => { const x = l.contas[t]; return x ? [String(x.valor_atualizado).replace('.', ','), x.vencimento, x.pago_em ? 'pago' : (x.vencida ? 'atraso' : 'aberto')] : ['', '', '']; }), l.dias_atraso].join(';'));
    return { status: 200, corpo: '﻿' + linhas.join('\n'), headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="financeiro-${f.competencia}.csv"` } };
  });

  r.post('/api/contas/:id/pagar', { perm: 'financeiro' }, (c) => {
    const ct = db.get(`SELECT c.* FROM conta c JOIN unidade u ON u.id=c.unidade_id WHERE c.id=? AND u.empreendimento_id=?`, Number(c.params.id), c.emp);
    naoEncontrado(ct, 'Conta');
    if (ct.pago_em) throw new RegraErro('Conta já paga.', 409);
    const at = comAtualizacao(ct);
    db.run(`UPDATE conta SET pago_em=? WHERE id=?`, agora(), ct.id);
    auditar(c, 'conta', ct.id, 'marcar_pago', { pago_em: null }, { pago_em: agora(), valor_recebido: at.valor_atualizado });
    publicar(c.emp, 'conta', { unidade_id: ct.unidade_id });
    return { ok: true, valor_recebido: at.valor_atualizado };
  });

  /** RF-36: declaração de quitação só sem débitos vencidos. */
  r.get('/api/unidades/:id/quitacao', { perm: 'financeiro' }, (c) => {
    const u = unidadeDoEmp(c, c.params.id);
    const debitos = contasDaUnidade(u.id).filter((x) => x.vencida);
    const titular = db.get(`SELECT nome FROM pessoa WHERE unidade_id=? AND papel='Titular'`, u.id);
    const comp = db.get(`SELECT MAX(competencia) m FROM conta WHERE unidade_id=?`, u.id).m;
    const emp = db.get(`SELECT nome, sindico FROM empreendimento WHERE id=?`, c.emp);
    return { emitivel: debitos.length === 0, debitos, unidade: u.rotulo, titular: titular?.nome, competencia: comp, empreendimento: emp.nome, sindico: emp.sindico, emitida_em: agora(),
      validacao: debitos.length ? null : Buffer.from(`${c.emp}:${u.id}:${comp}:${hoje()}`).toString('base64url') };
  });

  // Reservas de áreas comuns
  r.get('/api/areas', { perm: ['reservas', 'app'] }, (c) => {
    const areas = db.all(`SELECT * FROM area_comum WHERE empreendimento_id=? ORDER BY id`, c.emp);
    const reservas = db.all(`SELECT r.*, u.rotulo numero, a.nome area FROM reserva_area r JOIN area_comum a ON a.id=r.area_id LEFT JOIN unidade u ON u.id=r.unidade_id
      WHERE a.empreendimento_id=? AND r.status<>'cancelada' AND r.data >= ? ORDER BY r.data, r.inicio`, c.emp, hoje());
    return { areas, reservas, dias: Array.from({ length: 14 }, (_, i) => addHoras(agora(), 24 * i).slice(0, 10)) };
  });

  r.post('/api/reservas-area', { perm: ['reservas', 'app'] }, (c) => db.tx(() => {
    const b = c.body;
    exigir(b, 'area_id', 'data', 'inicio', 'fim');
    const area = doEmp(c, 'area_comum', b.area_id);
    let unidadeId = b.unidade_id ? Number(b.unidade_id) : null;
    if (c.user.papel === 'morador') unidadeId = unidadeDoMorador(c).id;
    if (!unidadeId && !b.titulo) throw new RegraErro('Informe o apartamento ou o título do evento.', 400);
    if (unidadeId) unidadeDoEmp(c, unidadeId);
    const ini = Number(b.inicio), fim = Number(b.fim);
    if (!(fim > ini) || ini < 0 || fim > 24) throw new RegraErro('Horário inválido.');
    if (b.data < hoje()) throw new RegraErro('Data no passado.');
    const conflito = db.get(`SELECT r.*, u.rotulo numero FROM reserva_area r LEFT JOIN unidade u ON u.id=r.unidade_id WHERE r.area_id=? AND r.data=? AND r.status<>'cancelada' AND r.inicio < ? AND r.fim > ?`, area.id, b.data, fim, ini);
    if (conflito) throw new RegraErro(`${area.nome} já está ocupado nesse horário (${conflito.titulo || 'Apto ' + conflito.numero}).`, 409);
    const id = db.run(`INSERT INTO reserva_area (area_id,unidade_id,titulo,data,inicio,fim,status) VALUES (?,?,?,?,?,?,?)`, area.id, unidadeId, b.titulo || null, b.data, ini, fim, unidadeId ? 'pendente' : 'confirmada').lastInsertRowid;
    auditar(c, 'reserva_area', id, 'criar', null, { area: area.nome, data: b.data, inicio: ini, fim });
    publicar(c.emp, 'reserva_area', {});
    return { id };
  }));
  for (const [acao, st] of [['confirmar', 'confirmada'], ['cancelar', 'cancelada']]) {
    r.post(`/api/reservas-area/:id/${acao}`, { perm: 'reservas' }, (c) => {
      const rv = db.get(`SELECT r.* FROM reserva_area r JOIN area_comum a ON a.id=r.area_id WHERE r.id=? AND a.empreendimento_id=?`, Number(c.params.id), c.emp);
      naoEncontrado(rv, 'Reserva');
      db.run(`UPDATE reserva_area SET status=? WHERE id=?`, st, rv.id);
      auditar(c, 'reserva_area', rv.id, acao, { status: rv.status }, { status: st });
      publicar(c.emp, 'reserva_area', {});
      return { ok: true };
    });
  }

  // Comunicados
  r.get('/api/comunicados', { perm: 'comunicados' }, (c) => {
    const unidades = listarUnidades(c.emp).filter((u) => u.habitada);
    return db.all(`SELECT co.*, us.nome autor, (SELECT COUNT(*) FROM comunicado_leitura l WHERE l.comunicado_id=co.id) lidos FROM comunicado co LEFT JOIN usuario us ON us.id=co.autor_id WHERE co.empreendimento_id=? ORDER BY co.fixado DESC, co.criado_em DESC`, c.emp)
      .map((co) => ({ ...co, destinatarios: unidades.filter((u) => co.publico === 'todos' || (co.publico === 'proprietarios' ? u.vinculo !== 'inquilino' : u.vinculo === 'inquilino')).length }));
  });
  r.post('/api/comunicados', { perm: 'comunicados' }, (c) => {
    exigir(c.body, 'titulo', 'texto');
    const publico = ['todos', 'proprietarios', 'inquilinos'].includes(c.body.publico) ? c.body.publico : 'todos';
    const id = db.run(`INSERT INTO comunicado (empreendimento_id,titulo,texto,publico,autor_id,fixado,criado_em) VALUES (?,?,?,?,?,?,?)`, c.emp, c.body.titulo.trim(), c.body.texto.trim(), publico, c.user.id, c.body.fixado ? 1 : 0, agora()).lastInsertRowid;
    auditar(c, 'comunicado', id, 'criar', null, { titulo: c.body.titulo, publico });
    publicar(c.emp, 'comunicado', {});
    return { id };
  });
  r.post('/api/comunicados/:id/fixar', { perm: 'comunicados' }, (c) => {
    const co = doEmp(c, 'comunicado', c.params.id);
    db.run(`UPDATE comunicado SET fixado=? WHERE id=?`, co.fixado ? 0 : 1, co.id);
    return { ok: true };
  });
  r.delete('/api/comunicados/:id', { perm: 'comunicados' }, (c) => {
    const co = doEmp(c, 'comunicado', c.params.id);
    db.run(`DELETE FROM comunicado WHERE id=?`, co.id);
    auditar(c, 'comunicado', co.id, 'excluir', { titulo: co.titulo }, null);
    return { ok: true };
  });

  // Moradores
  r.get('/api/moradores', { perm: 'moradores.ver' }, (c) => {
    const us = listarUnidades(c.emp).filter((u) => u.habitada);
    return us.map((u) => ({ ...u, pets: db.get(`SELECT COUNT(*) n FROM pet WHERE unidade_id=?`, u.id).n, desde: db.get(`SELECT desde FROM pessoa WHERE unidade_id=? AND papel='Titular'`, u.id)?.desde,
      telefone: db.get(`SELECT telefone FROM pessoa WHERE unidade_id=? AND papel='Titular'`, u.id)?.telefone }));
  });
  r.get('/api/unidades/:id/pessoas', { perm: ['moradores.ver', 'portaria'] }, (c) => {
    const u = unidadeDoEmp(c, c.params.id);
    return db.all(`SELECT * FROM pessoa WHERE unidade_id=? ORDER BY id`, u.id);
  });
  r.post('/api/unidades/:id/pessoas', { perm: 'moradores' }, (c) => {
    exigir(c.body, 'nome', 'papel');
    const u = unidadeDoEmp(c, c.params.id);
    if (u.status !== 'vendido') throw new RegraErro('Só é possível adicionar pessoas em unidades vendidas.', 409);
    const tit = db.get(`SELECT vinculo FROM pessoa WHERE unidade_id=? AND papel='Titular'`, u.id);
    const id = db.run(`INSERT INTO pessoa (unidade_id,nome,papel,vinculo,telefone,acesso_app,pode_retirar,desde) VALUES (?,?,?,?,?,?,?,?)`,
      u.id, c.body.nome.trim(), c.body.papel, tit?.vinculo || 'proprietario', c.body.telefone || null, c.body.acesso_app ? 1 : 0, c.body.pode_retirar ? 1 : 0, agora().slice(0, 7)).lastInsertRowid;
    if (!tit) evento(u.id, 'mudanca', 'Mudança registrada na portaria');
    auditar(c, 'pessoa', id, 'criar', null, c.body);
    publicar(c.emp, 'unidade', { unidade_id: u.id });
    return { id };
  });
  r.patch('/api/pessoas/:id', { perm: 'moradores' }, (c) => {
    const p = db.get(`SELECT p.* FROM pessoa p JOIN unidade u ON u.id=p.unidade_id WHERE p.id=? AND u.empreendimento_id=?`, Number(c.params.id), c.emp);
    naoEncontrado(p, 'Pessoa');
    const novo = { acesso_app: 'acesso_app' in c.body ? (c.body.acesso_app ? 1 : 0) : p.acesso_app, pode_retirar: 'pode_retirar' in c.body ? (c.body.pode_retirar ? 1 : 0) : p.pode_retirar };
    db.run(`UPDATE pessoa SET acesso_app=?, pode_retirar=? WHERE id=?`, novo.acesso_app, novo.pode_retirar, p.id);
    auditar(c, 'pessoa', p.id, 'autorizacoes', { acesso_app: p.acesso_app, pode_retirar: p.pode_retirar }, novo);
    return { ok: true };
  });

  // ---------- App do morador (RF-43, prévia funcional) ----------
  function unidadeDoMorador(c) {
    const u = db.get(`SELECT u.* FROM pessoa p JOIN unidade u ON u.id=p.unidade_id WHERE p.id=?`, c.user.pessoa_id);
    if (!u || u.empreendimento_id !== c.emp) throw new RegraErro('Morador sem unidade neste empreendimento.', 403);
    return u;
  }
  r.get('/api/app', { perm: 'app' }, (c) => {
    const u = unidadeDoMorador(c);
    const vinculo = db.get(`SELECT vinculo FROM pessoa WHERE id=?`, c.user.pessoa_id).vinculo;
    const comunicados = db.all(`SELECT * FROM comunicado WHERE empreendimento_id=? AND (publico='todos' OR publico=?) ORDER BY fixado DESC, criado_em DESC`, c.emp, vinculo === 'inquilino' ? 'inquilinos' : 'proprietarios');
    for (const co of comunicados) db.run(`INSERT OR IGNORE INTO comunicado_leitura (comunicado_id,unidade_id,em) VALUES (?,?,?)`, co.id, u.id, agora());
    db.run(`UPDATE encomenda SET aviso='visto' WHERE unidade_id=? AND entregue_em IS NULL AND aviso='nao_visto'`, u.id);
    return {
      unidade: u, nome: c.user.nome,
      encomendas: db.all(`SELECT e.codigo,e.loja,e.tipo,e.chegada,e.codigo_retirada,l.codigo local FROM encomenda e JOIN local_guarda l ON l.id=e.local_id WHERE e.unidade_id=? AND e.entregue_em IS NULL ORDER BY chegada DESC`, u.id),
      contas: contasDaUnidade(u.id).slice(0, 8), comunicados,
      chamados: db.all(`SELECT * FROM chamado WHERE unidade_id=? ORDER BY aberto_em DESC`, u.id).map(comSla),
    };
  });

  // ---------- notificações (RF-44) ----------
  r.get('/api/notificacoes', { semEmp: false }, (c) => {
    const n = [];
    const t = agora();
    const P = (perm) => pode(c.user.papel, perm);
    if (P('vendas.ver')) {
      for (const x of db.all(`SELECT id,nome,origem,criado_em FROM cliente WHERE empreendimento_id=? AND etapa='novo' AND criado_em > ?`, c.emp, addHoras(t, -72)))
        n.push({ chave: `lead:${x.id}`, tipo: 'lead', icone: '✨', texto: `Novo lead: ${x.nome} (${x.origem || '—'})`, em: x.criado_em, link: '#/clientes' });
      for (const x of db.all(`SELECT r.*, u.rotulo numero, c.nome FROM reserva_unidade r JOIN unidade u ON u.id=r.unidade_id JOIN cliente c ON c.id=r.cliente_id WHERE u.empreendimento_id=? AND r.status='ativa' AND r.expira_em < ?`, c.emp, addHoras(t, 72)))
        n.push({ chave: `reserva:${x.id}:${x.expira_em}`, tipo: 'reserva', icone: '⏳', texto: `Reserva do Apto ${x.numero} (${x.nome}) vence em ${Math.max(0, Math.round((new Date(x.expira_em) - new Date(t)) / 3600000))} h`, em: x.criado_em, link: `#/espelho/${x.unidade_id}` });
      for (const x of db.all(`SELECT p.*, c.nome FROM proposta p JOIN cliente c ON c.id=p.cliente_id WHERE p.empreendimento_id=? AND p.status='aguardando_aprovacao'`, c.emp))
        if (P('vendas.gerir')) n.push({ chave: `aprov:${x.id}`, tipo: 'aprovacao', icone: '✅', texto: `Proposta ${x.numero} (${x.nome}) aguarda aprovação de ${x.desconto_pct}% de desconto`, em: x.criado_em, link: '#/propostas' });
    }
    if (P('chamados')) for (const x of db.all(`SELECT ch.*, u.rotulo numero FROM chamado ch LEFT JOIN unidade u ON u.id=ch.unidade_id WHERE ch.empreendimento_id=? AND ch.status<>'concluido'`, c.emp).map(comSla).filter((x) => x.fora_prazo))
      n.push({ chave: `sla:${x.id}`, tipo: 'sla', icone: '🔧', texto: `${x.titulo} · ${x.numero ? 'Apto ' + x.numero : 'Área comum'} fora do prazo há ${x.horas_atraso} h`, em: x.prazo_limite, link: '#/chamados' });
    if (P('portaria')) for (const x of db.all(`SELECT e.*, u.rotulo numero FROM encomenda e JOIN unidade u ON u.id=e.unidade_id WHERE e.empreendimento_id=? AND e.entregue_em IS NULL AND e.chegada < ?`, c.emp, addHoras(t, -24 * ENCOMENDA_PARADA_DIAS)))
      n.push({ chave: `enc:${x.id}`, tipo: 'encomenda', icone: '📦', texto: `Encomenda ${x.loja || ''} parada há ${diasEntre(x.chegada, t)} dias · Apto ${x.numero}`, em: x.chegada, link: '#/portaria' });
    if (P('financeiro')) {
      const atr = {};
      for (const x of db.all(`SELECT c.*, u.rotulo numero FROM conta c JOIN unidade u ON u.id=c.unidade_id WHERE u.empreendimento_id=? AND c.pago_em IS NULL AND c.vencimento < ?`, c.emp, hoje()).map(comAtualizacao)) {
        const a = (atr[x.numero] ||= { n: 0, v: 0, id: x.unidade_id, venc: x.vencimento }); a.n++; a.v += x.valor_atualizado;
      }
      for (const [num, a] of Object.entries(atr)) n.push({ chave: `atraso:${num}:${a.n}`, tipo: 'atraso', icone: '💸', texto: `Apto ${num} com ${a.n} conta(s) em atraso · ${round2(a.v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`, em: a.venc, link: '#/financeiro' });
    }
    const lidas = new Set(db.all(`SELECT chave FROM notificacao_lida WHERE usuario_id=?`, c.user.id).map((x) => x.chave));
    return n.map((x) => ({ ...x, lida: lidas.has(x.chave) })).sort((a, b) => b.em.localeCompare(a.em));
  });
  r.post('/api/notificacoes/lidas', {}, (c) => {
    for (const k of c.body.chaves || []) db.run(`INSERT OR IGNORE INTO notificacao_lida (usuario_id,chave) VALUES (?,?)`, c.user.id, String(k));
    return { ok: true };
  });

  // ---------- auditoria e exportação ----------
  r.get('/api/auditoria', { perm: 'auditoria' }, (c) => db.all(`SELECT a.*, u.nome usuario FROM auditoria a LEFT JOIN usuario u ON u.id=a.usuario_id WHERE a.empreendimento_id=? OR (a.empreendimento_id IS NULL AND u.empresa_id=?) ORDER BY a.id DESC LIMIT 300`, c.emp, c.user.empresa_id));

  r.get('/api/exportar', { perm: 'admin' }, (c) => {
    const t = {};
    for (const tb of ['unidade', 'cliente', 'proposta', 'encomenda', 'chamado', 'area_comum', 'comunicado', 'planta', 'tabela_preco', 'local_guarda'])
      t[tb] = db.all(`SELECT * FROM ${tb} WHERE empreendimento_id=?`, c.emp);
    return { exportado_em: agora(), empreendimento: db.get(`SELECT * FROM empreendimento WHERE id=?`, c.emp), ...t };
  });

  // ---------- tempo real (RNF-08) via Server-Sent Events ----------
  r.get('/api/eventos', { sse: true }, (c) => {
    const { res } = c;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    res.write(`event: ola\ndata: {}\n\n`);
    const set = assinantes.get(c.emp) || new Set();
    assinantes.set(c.emp, set);
    set.add(res);
    const pulso = setInterval(() => res.write(': pulso\n\n'), 25000);
    c.req.on('close', () => { clearInterval(pulso); set.delete(res); });
  });

  registrarCadastros(r, { db, agora, auditar, publicar, doEmp, naoEncontrado, listarUnidades });

  // ---------- handler principal ----------
  async function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    try {
      if (!url.pathname.startsWith('/api/')) return await estatico(url.pathname, res);
      const rota = r.match(req.method, url.pathname);
      if (!rota) return enviar(res, 404, { erro: 'Rota não encontrada.' });
      const c = { req, res, params: rota.params, query: Object.fromEntries(url.searchParams), body: {} };
      if (!rota.opcoes.sse) varrer();
      if (!rota.opcoes.publica) {
        c.user = usuarioDaSessao(req);
        if (!c.user) return enviar(res, 401, { erro: 'Faça login.' });
        const perms = [].concat(rota.opcoes.perm || []);
        if (perms.length && !perms.some((p) => (p === 'admin' ? c.user.papel === 'admin' : pode(c.user.papel, p)))) return enviar(res, 403, { erro: 'Sem permissão para esta ação.' });
        if (!rota.opcoes.semEmp) {
          // RF-03 / RNF-03: isolamento por empresa e empreendimento.
          const emp = Number(req.headers['x-empreendimento'] || url.searchParams.get('emp'));
          const ok = emp && db.get(`SELECT id FROM empreendimento WHERE id=? AND empresa_id=?`, emp, c.user.empresa_id);
          if (!ok) return enviar(res, 400, { erro: 'Empreendimento inválido.' });
          c.emp = emp;
        }
      }
      if (['POST', 'PATCH', 'DELETE'].includes(req.method)) {
        // CSRF: exige JSON (formulários de outros sites não conseguem mandar este content-type sem CORS).
        if (req.headers['content-length'] !== '0' && req.headers['content-type'] && !req.headers['content-type'].startsWith('application/json')) return enviar(res, 415, { erro: 'Use application/json.' });
        c.body = await lerJson(req, rota.opcoes.limite);
      }
      if (rota.opcoes.sse) return rota.handler(c);
      const out = await rota.handler(c);
      if (out && out.status && out.corpo !== undefined && (out.headers || rota.opcoes.bruto)) return enviar(res, out.status, out.corpo, out.headers);
      return enviar(res, 200, out ?? { ok: true });
    } catch (e) {
      if (e instanceof RegraErro) return enviar(res, e.status, { erro: e.message });
      if (/CHECK constraint|UNIQUE constraint|FOREIGN KEY/.test(e.message)) return enviar(res, 409, { erro: 'Operação viola uma regra de integridade dos dados.', detalhe: e.message });
      log('erro', e);
      return enviar(res, 500, { erro: 'Erro interno.' });
    }
  }

  async function estatico(caminho, res) {
    if (caminho === '/') caminho = '/index.html';
    const arq = normalize(join(PUBLIC, caminho));
    if (!arq.startsWith(PUBLIC)) return enviar(res, 403, 'Proibido');
    try {
      const conteudo = await readFile(arq);
      res.writeHead(200, { 'content-type': MIME[extname(arq)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(conteudo);
    } catch {
      enviar(res, 404, 'Não encontrado');
    }
  }

  return { handler, varrer, router: r };
}
