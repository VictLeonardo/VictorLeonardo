// RF-04 — cadastros (empreendimento, plantas, unidades, áreas, armários, usuários) e a importação por planilha.
import { randomBytes } from 'node:crypto';
import { exigir } from './http.js';
import { RegraErro, precoUnidade } from './rules.js';
import { hashSenha, conferirSenha } from './auth.js';
import { gerarModelo, importar } from './importacao.js';
import { CODIGO_TORRE, rotuloDe, atualizarRotulos, sincronizarResumo, criarTorre, torresDo } from './torres.js';

const PAPEIS = ['admin', 'gestor', 'corretor', 'sindico', 'porteiro', 'morador'];
const TIPOS_LOCAL = ['armario', 'sala', 'geladeira', 'porteiro'];
const inteiro = (v, nome, min = 0, max = 999) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new RegraErro(`${nome} deve ser um inteiro entre ${min} e ${max}.`, 400);
  return n;
};
const numero = (v, nome, { opcional = false, min = 0 } = {}) => {
  if (opcional && (v === null || v === undefined || v === '')) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min) throw new RegraErro(`${nome} inválido.`, 400);
  return n;
};
const texto = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
const senhaProvisoria = () => randomBytes(6).toString('base64url');

export function registrarCadastros(r, { db, agora, auditar, publicar, doEmp, naoEncontrado, listarUnidades }) {
  const CAD = { perm: 'cadastros' };
  const CAD_COND = { perm: ['cadastros', 'condominio.cadastros'] };

  r.get('/api/cadastros', CAD_COND, (c) => ({
    empreendimento: db.get(`SELECT * FROM empreendimento WHERE id=?`, c.emp),
    torres: torresDo(db, c.emp),
    plantas: db.all(`SELECT p.*, (SELECT COUNT(*) FROM unidade u WHERE u.planta_id=p.id) n_unidades FROM planta p WHERE empreendimento_id=? ORDER BY codigo`, c.emp)
      .map((p) => ({ ...p, ambientes: JSON.parse(p.ambientes_json) })),
    unidades: listarUnidades(c.emp),
    tabela: db.get(`SELECT * FROM tabela_preco WHERE empreendimento_id=? AND ativa=1`, c.emp),
    areas: db.all(`SELECT a.*, (SELECT COUNT(*) FROM reserva_area r WHERE r.area_id=a.id) n_reservas FROM area_comum a WHERE empreendimento_id=? ORDER BY id`, c.emp),
    locais: db.all(`SELECT l.*, (SELECT COUNT(*) FROM encomenda e WHERE e.local_id=l.id AND e.entregue_em IS NULL) ocupacao, (SELECT COUNT(*) FROM encomenda e WHERE e.local_id=l.id) usos
      FROM local_guarda l WHERE empreendimento_id=? ORDER BY l.tipo, l.codigo`, c.emp),
  }));

  // ---------------------------------------------------------------- empreendimento
  const validarEmp = (b) => {
    exigir(b, 'nome');
    if (b.entrega && !/^\d{4}-\d{2}$/.test(b.entrega)) throw new RegraErro('Entrega no formato AAAA-MM.', 400);
    return { nome: b.nome.trim(), bairro: texto(b.bairro), situacao: texto(b.situacao), entrega: texto(b.entrega), sindico: texto(b.sindico) };
  };
  /** Cria o empreendimento já com a primeira torre (andares e unidades por andar ficam na torre). */
  r.post('/api/empreendimentos', { ...CAD, semEmp: true }, (c) => db.tx(() => {
    const e = validarEmp(c.body);
    const t = validarTorre({ codigo: c.body.torre_codigo || 'A', nome: c.body.torre_nome || 'Torre única', andares: c.body.andares, unidades_por_andar: c.body.unidades_por_andar });
    const id = db.run(`INSERT INTO empreendimento (empresa_id,nome,bairro,situacao,entrega,andares,unidades_por_andar,sindico,criado_em) VALUES (?,?,?,?,?,?,?,?,?)`,
      c.user.empresa_id, e.nome, e.bairro, e.situacao, e.entrega, t.andares, t.unidades_por_andar, e.sindico, agora()).lastInsertRowid;
    c.emp = id;
    criarTorre(db, id, t);
    auditar(c, 'empreendimento', id, 'criar', null, { ...e, torre: t });
    return { id };
  }));
  r.patch('/api/empreendimentos/:id', CAD, (c) => {
    if (Number(c.params.id) !== c.emp) throw new RegraErro('Selecione o empreendimento no topo antes de editar.', 400);
    const antes = db.get(`SELECT * FROM empreendimento WHERE id=?`, c.emp);
    const e = validarEmp({ ...antes, ...c.body });
    db.run(`UPDATE empreendimento SET nome=?,bairro=?,situacao=?,entrega=?,sindico=? WHERE id=?`, e.nome, e.bairro, e.situacao, e.entrega, e.sindico, c.emp);
    auditar(c, 'empreendimento', c.emp, 'editar', antes, e);
    publicar(c.emp, 'unidade', {});
    return { ok: true };
  });

  // ---------------------------------------------------------------- torres / blocos
  function validarTorre(b) {
    exigir(b, 'codigo', 'nome', 'andares', 'unidades_por_andar');
    const codigo = String(b.codigo).trim().toUpperCase();
    if (!CODIGO_TORRE.test(codigo)) throw new RegraErro('Código da torre: 1 a 4 letras ou números (ex.: A, B, T2).', 400);
    return { codigo, nome: String(b.nome).trim(), andares: inteiro(b.andares, 'Andares', 1, 200), unidades_por_andar: inteiro(b.unidades_por_andar, 'Unidades por andar', 1, 40),
      ordem: b.ordem === undefined || b.ordem === null || b.ordem === '' ? undefined : inteiro(b.ordem, 'Ordem', 1, 999) };
  }
  r.post('/api/torres', CAD, (c) => db.tx(() => {
    const t = validarTorre(c.body);
    if (db.get(`SELECT 1 x FROM torre WHERE empreendimento_id=? AND codigo=?`, c.emp, t.codigo)) throw new RegraErro(`Já existe a torre ${t.codigo}.`, 409);
    const id = criarTorre(db, c.emp, t);
    auditar(c, 'torre', id, 'criar', null, t);
    publicar(c.emp, 'unidade', {});
    return { id };
  }));
  r.patch('/api/torres/:id', CAD, (c) => db.tx(() => {
    const antes = doEmp(c, 'torre', c.params.id);
    const t = validarTorre({ ...antes, ...c.body });
    if (t.codigo !== antes.codigo && db.get(`SELECT 1 x FROM torre WHERE empreendimento_id=? AND codigo=?`, c.emp, t.codigo)) throw new RegraErro(`Já existe a torre ${t.codigo}.`, 409);
    const max = db.get(`SELECT MAX(andar) a, MAX(coluna) c FROM unidade WHERE torre_id=?`, antes.id);
    if (max.a > t.andares || max.c > t.unidades_por_andar) throw new RegraErro(`A torre ${antes.codigo} já tem unidades até o ${max.a}º andar e a coluna ${max.c}. Exclua-as antes de reduzir.`, 409);
    db.run(`UPDATE torre SET codigo=?, nome=?, andares=?, unidades_por_andar=?, ordem=? WHERE id=?`, t.codigo, t.nome, t.andares, t.unidades_por_andar, t.ordem ?? antes.ordem, antes.id);
    atualizarRotulos(db, c.emp);
    sincronizarResumo(db, c.emp);
    auditar(c, 'torre', antes.id, 'editar', antes, t);
    publicar(c.emp, 'unidade', {});
    return { ok: true };
  }));
  r.delete('/api/torres/:id', CAD, (c) => db.tx(() => {
    const t = doEmp(c, 'torre', c.params.id);
    const n = db.get(`SELECT COUNT(*) n FROM unidade WHERE torre_id=?`, t.id).n;
    if (n) throw new RegraErro(`A torre ${t.codigo} tem ${n} unidade(s). Exclua as unidades antes.`, 409);
    if (db.get(`SELECT COUNT(*) n FROM torre WHERE empreendimento_id=?`, c.emp).n === 1) throw new RegraErro('O empreendimento precisa de pelo menos uma torre.', 409);
    db.run(`DELETE FROM torre WHERE id=?`, t.id);
    atualizarRotulos(db, c.emp);
    sincronizarResumo(db, c.emp);
    auditar(c, 'torre', t.id, 'excluir', { codigo: t.codigo, nome: t.nome }, null);
    publicar(c.emp, 'unidade', {});
    return { ok: true };
  }));

  // ---------------------------------------------------------------- plantas
  const validarPlanta = (b) => {
    exigir(b, 'codigo', 'nome', 'area');
    const ambientes = (Array.isArray(b.ambientes) ? b.ambientes : []).filter((a) => texto(a.nome)).map((a) => ({ nome: a.nome.trim(), m2: numero(a.m2, `Área de ${a.nome}`) }));
    return { codigo: b.codigo.trim(), nome: b.nome.trim(), quartos: inteiro(b.quartos ?? 0, 'Quartos', 0, 20), suites: inteiro(b.suites ?? 0, 'Suítes', 0, 20),
      vagas: inteiro(b.vagas ?? 0, 'Vagas', 0, 20), area: numero(b.area, 'Área', { min: 1 }), taxa_condominio: numero(b.taxa_condominio ?? 0, 'Taxa de condomínio'), ambientes_json: JSON.stringify(ambientes) };
  };
  r.post('/api/plantas', CAD, (c) => {
    const p = validarPlanta(c.body);
    if (db.get(`SELECT 1 x FROM planta WHERE empreendimento_id=? AND codigo=?`, c.emp, p.codigo)) throw new RegraErro(`Já existe a planta ${p.codigo}.`, 409);
    const id = db.run(`INSERT INTO planta (empreendimento_id,codigo,nome,quartos,suites,vagas,area,ambientes_json,taxa_condominio) VALUES (?,?,?,?,?,?,?,?,?)`,
      c.emp, p.codigo, p.nome, p.quartos, p.suites, p.vagas, p.area, p.ambientes_json, p.taxa_condominio).lastInsertRowid;
    auditar(c, 'planta', id, 'criar', null, p);
    return { id };
  });
  r.patch('/api/plantas/:id', CAD, (c) => {
    const antes = doEmp(c, 'planta', c.params.id);
    const p = validarPlanta({ ...antes, ambientes: JSON.parse(antes.ambientes_json), ...c.body });
    if (p.codigo !== antes.codigo && db.get(`SELECT 1 x FROM planta WHERE empreendimento_id=? AND codigo=?`, c.emp, p.codigo)) throw new RegraErro(`Já existe a planta ${p.codigo}.`, 409);
    db.run(`UPDATE planta SET codigo=?,nome=?,quartos=?,suites=?,vagas=?,area=?,ambientes_json=?,taxa_condominio=? WHERE id=?`, p.codigo, p.nome, p.quartos, p.suites, p.vagas, p.area, p.ambientes_json, p.taxa_condominio, antes.id);
    auditar(c, 'planta', antes.id, 'editar', antes, p);
    publicar(c.emp, 'unidade', {});
    return { ok: true, aviso: p.area !== antes.area ? 'A área mudou: reative a tabela de preços para recalcular o estoque.' : null };
  });
  r.delete('/api/plantas/:id', CAD, (c) => {
    const p = doEmp(c, 'planta', c.params.id);
    const n = db.get(`SELECT COUNT(*) n FROM unidade WHERE planta_id=?`, p.id).n;
    if (n) throw new RegraErro(`A planta ${p.codigo} é usada por ${n} unidade(s).`, 409);
    db.run(`DELETE FROM planta WHERE id=?`, p.id);
    auditar(c, 'planta', p.id, 'excluir', { codigo: p.codigo }, null);
    return { ok: true };
  });

  // ---------------------------------------------------------------- unidades
  /** Torre informada, ou a única torre do empreendimento. */
  function torreDe(c, torreId) {
    if (torreId) return doEmp(c, 'torre', torreId);
    const ts = db.all(`SELECT * FROM torre WHERE empreendimento_id=?`, c.emp);
    if (ts.length === 1) return ts[0];
    throw new RegraErro('Informe a torre.', 400);
  }
  const tabelaAtiva = (c) => db.get(`SELECT * FROM tabela_preco WHERE empreendimento_id=? AND ativa=1`, c.emp);
  function validarUnidade(c, b, atual) {
    exigir(b, 'numero', 'andar', 'coluna', 'planta_id', 'vista');
    const torre = torreDe(c, b.torre_id);
    const u = { torre_id: torre.id, numero: String(b.numero).trim(), andar: inteiro(b.andar, 'Andar', 1, torre.andares), coluna: inteiro(b.coluna, 'Coluna', 1, torre.unidades_por_andar),
      planta_id: Number(b.planta_id), vista: String(b.vista).trim(), frente_mar: b.frente_mar ? 1 : 0, vaga: texto(b.vaga), preco: numero(b.preco, 'Preço', { opcional: true }) };
    const planta = doEmp(c, 'planta', u.planta_id);
    if (u.vaga && !/^G\d-\d\d$/.test(u.vaga)) throw new RegraErro('Vaga no formato G1-01.', 400);
    if (!/^[A-Za-z0-9]{1,8}$/.test(u.numero)) throw new RegraErro('Número do apto: até 8 letras ou números.', 400);
    const dup = db.get(`SELECT numero, rotulo FROM unidade WHERE torre_id=? AND id<>? AND (numero=? OR (andar=? AND coluna=?))`, torre.id, atual?.id ?? 0, u.numero, u.andar, u.coluna);
    if (dup) throw new RegraErro(dup.numero === u.numero ? `Já existe o apto ${dup.rotulo}.` : `Andar ${u.andar} / coluna ${u.coluna} já é o apto ${dup.rotulo}.`, 409);
    if (u.preco === null) { const t = tabelaAtiva(c); if (t) u.preco = precoUnidade({ area: planta.area, andar: u.andar, frenteMar: u.frente_mar }, t); }
    return u;
  }
  r.post('/api/unidades', CAD, (c) => {
    const u = validarUnidade(c, c.body);
    const id = db.run(`INSERT INTO unidade (empreendimento_id,torre_id,numero,rotulo,andar,coluna,planta_id,vista,frente_mar,vaga,preco) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      c.emp, u.torre_id, u.numero, rotuloDe(db, u.torre_id, u.numero), u.andar, u.coluna, u.planta_id, u.vista, u.frente_mar, u.vaga, u.preco).lastInsertRowid;
    auditar(c, 'unidade', id, 'criar', null, u);
    publicar(c.emp, 'unidade', { unidade_id: id });
    return { id };
  });
  r.patch('/api/unidades/:id', CAD, (c) => {
    const antes = doEmp(c, 'unidade', c.params.id);
    const u = validarUnidade(c, { ...antes, ...c.body }, antes);
    const negociada = ['reservado', 'vendido'].includes(antes.status);
    if (negociada && u.preco !== antes.preco && 'preco' in c.body) throw new RegraErro('O preço de unidade reservada ou vendida não pode mudar.', 409);
    if (antes.status === 'vendido' && u.planta_id !== antes.planta_id) throw new RegraErro('Não é possível trocar a planta de uma unidade vendida.', 409);
    if (negociada && (u.torre_id !== antes.torre_id || u.numero !== antes.numero)) throw new RegraErro('Unidade reservada ou vendida não muda de torre nem de número.', 409);
    if (negociada) u.preco = antes.preco;
    db.run(`UPDATE unidade SET torre_id=?,numero=?,rotulo=?,andar=?,coluna=?,planta_id=?,vista=?,frente_mar=?,vaga=?,preco=? WHERE id=?`,
      u.torre_id, u.numero, rotuloDe(db, u.torre_id, u.numero), u.andar, u.coluna, u.planta_id, u.vista, u.frente_mar, u.vaga, u.preco, antes.id);
    auditar(c, 'unidade', antes.id, 'editar_cadastro', antes, u);
    publicar(c.emp, 'unidade', { unidade_id: antes.id });
    return { ok: true };
  });
  r.delete('/api/unidades/:id', CAD, (c) => {
    const u = doEmp(c, 'unidade', c.params.id);
    const historico = ['proposta', 'reserva_unidade', 'venda', 'pessoa', 'encomenda', 'conta', 'evento', 'chamado'].find((t) => db.get(`SELECT 1 x FROM ${t} WHERE unidade_id=? LIMIT 1`, u.id))
      || (db.get(`SELECT 1 x FROM cliente WHERE unidade_id=? LIMIT 1`, u.id) && 'cliente');
    if (historico) throw new RegraErro(`O apto ${u.rotulo} tem histórico (${historico.replace('_', ' ')}). Bloqueie-o em vez de excluir.`, 409);
    db.run(`DELETE FROM unidade WHERE id=?`, u.id);
    auditar(c, 'unidade', u.id, 'excluir', { numero: u.rotulo }, null);
    publicar(c.emp, 'unidade', {});
    return { ok: true };
  });
  /** Gera a grade andar × coluna de uma torre; posições já ocupadas são mantidas. Número = andar + coluna com 2 dígitos (101, 102…). */
  r.post('/api/unidades/gerar', CAD, (c) => db.tx(() => {
    const e = torreDe(c, c.body.torre_id);
    const cols = Array.isArray(c.body.colunas) ? c.body.colunas : [];
    if (!cols.length) throw new RegraErro('Configure ao menos uma coluna.', 400);
    const andarIni = inteiro(c.body.andar_inicial ?? 1, 'Andar inicial', 1, e.andares);
    const t = tabelaAtiva(c);
    let criadas = 0, mantidas = 0;
    for (const cfg of cols) {
      const col = inteiro(cfg.coluna, 'Coluna', 1, e.unidades_por_andar);
      const planta = doEmp(c, 'planta', cfg.planta_id);
      for (let andar = andarIni; andar <= e.andares; andar++) {
        const numero = `${andar}${String(col).padStart(2, '0')}`;
        if (db.get(`SELECT 1 x FROM unidade WHERE torre_id=? AND ((andar=? AND coluna=?) OR numero=?)`, e.id, andar, col, numero)) { mantidas++; continue; }
        const preco = t ? precoUnidade({ area: planta.area, andar, frenteMar: cfg.frente_mar }, t) : null;
        const id = db.run(`INSERT INTO unidade (empreendimento_id,torre_id,numero,rotulo,andar,coluna,planta_id,vista,frente_mar,preco) VALUES (?,?,?,?,?,?,?,?,?,?)`,
          c.emp, e.id, numero, rotuloDe(db, e.id, numero), andar, col, planta.id, texto(cfg.vista) || '—', cfg.frente_mar ? 1 : 0, preco).lastInsertRowid;
        auditar(c, 'unidade', id, 'gerar', null, { numero, planta: planta.codigo, preco });
        criadas++;
      }
    }
    publicar(c.emp, 'unidade', {});
    return { criadas, mantidas, sem_preco: !t };
  }));

  // ---------------------------------------------------------------- áreas comuns e armários
  const validarArea = (b) => { exigir(b, 'nome'); return { nome: b.nome.trim(), icone: texto(b.icone), capacidade: b.capacidade ? inteiro(b.capacidade, 'Capacidade', 1, 5000) : null, taxa: numero(b.taxa ?? 0, 'Taxa') }; };
  r.post('/api/areas', CAD_COND, (c) => {
    const a = validarArea(c.body);
    const id = db.run(`INSERT INTO area_comum (empreendimento_id,nome,icone,capacidade,taxa) VALUES (?,?,?,?,?)`, c.emp, a.nome, a.icone, a.capacidade, a.taxa).lastInsertRowid;
    auditar(c, 'area_comum', id, 'criar', null, a);
    return { id };
  });
  r.patch('/api/areas/:id', CAD_COND, (c) => {
    const antes = doEmp(c, 'area_comum', c.params.id);
    const a = validarArea({ ...antes, ...c.body });
    db.run(`UPDATE area_comum SET nome=?,icone=?,capacidade=?,taxa=? WHERE id=?`, a.nome, a.icone, a.capacidade, a.taxa, antes.id);
    auditar(c, 'area_comum', antes.id, 'editar', antes, a);
    return { ok: true };
  });
  r.delete('/api/areas/:id', CAD_COND, (c) => {
    const a = doEmp(c, 'area_comum', c.params.id);
    if (db.get(`SELECT 1 x FROM reserva_area WHERE area_id=? LIMIT 1`, a.id)) throw new RegraErro(`${a.nome} tem reservas registradas e não pode ser excluída.`, 409);
    db.run(`DELETE FROM area_comum WHERE id=?`, a.id);
    auditar(c, 'area_comum', a.id, 'excluir', { nome: a.nome }, null);
    return { ok: true };
  });

  /** Cria um local ou uma série de armários (prefixo + intervalo: A-01 a A-24). */
  r.post('/api/locais', CAD_COND, (c) => db.tx(() => {
    const b = c.body;
    const tipo = TIPOS_LOCAL.includes(b.tipo) ? b.tipo : 'armario';
    let codigos;
    if (b.prefixo !== undefined && b.de !== undefined) {
      const de = inteiro(b.de, 'Início', 1, 999), ate = inteiro(b.ate, 'Fim', de, de + 499);
      const dig = Math.max(2, String(ate).length);
      codigos = Array.from({ length: ate - de + 1 }, (_, i) => `${String(b.prefixo).trim()}${String(de + i).padStart(dig, '0')}`);
    } else { exigir(b, 'codigo'); codigos = [b.codigo.trim()]; }
    let criados = 0;
    for (const cod of codigos) {
      if (db.get(`SELECT 1 x FROM local_guarda WHERE empreendimento_id=? AND codigo=?`, c.emp, cod)) continue;
      db.run(`INSERT INTO local_guarda (empreendimento_id,codigo,tipo) VALUES (?,?,?)`, c.emp, cod, tipo);
      criados++;
    }
    auditar(c, 'local_guarda', null, 'criar', null, { codigos: codigos.length > 3 ? `${codigos[0]}…${codigos.at(-1)}` : codigos, tipo, criados });
    return { criados, existentes: codigos.length - criados };
  }));
  r.delete('/api/locais/:id', CAD_COND, (c) => {
    const l = doEmp(c, 'local_guarda', c.params.id);
    if (db.get(`SELECT 1 x FROM encomenda WHERE local_id=? LIMIT 1`, l.id)) throw new RegraErro(`${l.codigo} já guardou encomendas e não pode ser excluído (o histórico de retiradas aponta para ele).`, 409);
    db.run(`DELETE FROM local_guarda WHERE id=?`, l.id);
    auditar(c, 'local_guarda', l.id, 'excluir', { codigo: l.codigo }, null);
    return { ok: true };
  });

  // ---------------------------------------------------------------- usuários (somente admin)
  const ADM = { perm: 'usuarios' };
  r.get('/api/usuarios', ADM, (c) => ({
    usuarios: db.all(`SELECT u.id,u.nome,u.email,u.papel,u.cor,u.ativo,u.pessoa_id,u.criado_em, p.nome pessoa, un.numero unidade, e.nome empreendimento,
        (SELECT MAX(em) FROM auditoria a WHERE a.usuario_id=u.id AND a.acao='login') ultimo_login
      FROM usuario u LEFT JOIN pessoa p ON p.id=u.pessoa_id LEFT JOIN unidade un ON un.id=p.unidade_id LEFT JOIN empreendimento e ON e.id=un.empreendimento_id
      WHERE u.empresa_id=? ORDER BY u.ativo DESC, u.papel, u.nome`, c.user.empresa_id),
    pessoas_sem_acesso: db.all(`SELECT p.id, p.nome, p.papel, u.numero FROM pessoa p JOIN unidade u ON u.id=p.unidade_id
      WHERE u.empreendimento_id=? AND p.acesso_app=1 AND NOT EXISTS (SELECT 1 FROM usuario x WHERE x.pessoa_id=p.id) ORDER BY u.andar, u.coluna, p.id`, c.emp),
  }));
  const pessoaDaEmpresa = (c, id) => {
    const p = db.get(`SELECT p.id FROM pessoa p JOIN unidade u ON u.id=p.unidade_id JOIN empreendimento e ON e.id=u.empreendimento_id WHERE p.id=? AND e.empresa_id=?`, Number(id), c.user.empresa_id);
    if (!p) throw new RegraErro('Morador inválido.', 400);
    if (db.get(`SELECT 1 x FROM usuario WHERE pessoa_id=?`, p.id)) throw new RegraErro('Esse morador já tem acesso.', 409);
    return p.id;
  };
  r.post('/api/usuarios', ADM, (c) => {
    const b = c.body;
    exigir(b, 'nome', 'email', 'papel');
    const email = String(b.email).toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RegraErro('E-mail inválido.', 400);
    if (!PAPEIS.includes(b.papel)) throw new RegraErro('Perfil inválido.', 400);
    if (db.get(`SELECT 1 x FROM usuario WHERE email=?`, email)) throw new RegraErro('Já existe um usuário com esse e-mail.', 409);
    if (b.cor && !/^#[0-9a-f]{6}$/i.test(b.cor)) throw new RegraErro('Cor no formato #RRGGBB.', 400);
    const pessoa = b.papel === 'morador' ? pessoaDaEmpresa(c, b.pessoa_id) : null;
    const senha = texto(b.senha) || senhaProvisoria();
    if (senha.length < 8) throw new RegraErro('A senha precisa ter pelo menos 8 caracteres.', 400);
    const id = db.run(`INSERT INTO usuario (empresa_id,nome,email,senha_hash,papel,cor,pessoa_id,criado_em) VALUES (?,?,?,?,?,?,?,?)`,
      c.user.empresa_id, b.nome.trim(), email, hashSenha(senha), b.papel, texto(b.cor), pessoa, agora()).lastInsertRowid;
    auditar(c, 'usuario', id, 'criar', null, { email, papel: b.papel });
    return { id, senha_provisoria: texto(b.senha) ? null : senha };
  });
  r.patch('/api/usuarios/:id', ADM, (c) => {
    const u = naoEncontrado(db.get(`SELECT * FROM usuario WHERE id=? AND empresa_id=?`, Number(c.params.id), c.user.empresa_id), 'Usuário');
    const b = c.body;
    const novo = { nome: texto(b.nome) ?? u.nome, papel: b.papel ?? u.papel, cor: 'cor' in b ? texto(b.cor) : u.cor, ativo: 'ativo' in b ? (b.ativo ? 1 : 0) : u.ativo };
    if (!PAPEIS.includes(novo.papel)) throw new RegraErro('Perfil inválido.', 400);
    if (novo.cor && !/^#[0-9a-f]{6}$/i.test(novo.cor)) throw new RegraErro('Cor no formato #RRGGBB.', 400);
    if (u.id === c.user.id && (novo.ativo === 0 || novo.papel !== 'admin')) throw new RegraErro('Você não pode desativar nem rebaixar o próprio acesso.', 409);
    if (novo.papel === 'morador' && !u.pessoa_id) throw new RegraErro('Para dar perfil de morador, crie um novo acesso ligado ao morador.', 400);
    db.run(`UPDATE usuario SET nome=?, papel=?, cor=?, ativo=? WHERE id=?`, novo.nome, novo.papel, novo.cor, novo.ativo, u.id);
    let senha = null;
    if (b.resetar_senha) { senha = senhaProvisoria(); db.run(`UPDATE usuario SET senha_hash=? WHERE id=?`, hashSenha(senha), u.id); }
    if (!novo.ativo || senha || novo.papel !== u.papel) db.run(`DELETE FROM sessao WHERE usuario_id=?`, u.id);
    auditar(c, 'usuario', u.id, senha ? 'resetar_senha' : 'editar', { nome: u.nome, papel: u.papel, ativo: u.ativo }, novo);
    return { ok: true, senha_provisoria: senha };
  });

  /** Troca da própria senha (corretores importados recebem senha provisória). */
  r.post('/api/me/senha', { semEmp: true }, (c) => {
    exigir(c.body, 'atual', 'nova');
    const u = db.get(`SELECT senha_hash FROM usuario WHERE id=?`, c.user.id);
    if (!conferirSenha(String(c.body.atual), u.senha_hash)) throw new RegraErro('Senha atual incorreta.', 400);
    if (String(c.body.nova).length < 8) throw new RegraErro('A nova senha precisa ter pelo menos 8 caracteres.', 400);
    db.run(`UPDATE usuario SET senha_hash=? WHERE id=?`, hashSenha(String(c.body.nova)), c.user.id);
    db.run(`DELETE FROM sessao WHERE usuario_id=? AND token<>?`, c.user.id, c.user.token);
    auditar(c, 'usuario', c.user.id, 'trocar_senha', null, null);
    return { ok: true };
  });

  // ---------------------------------------------------------------- importação (Peça 14)
  r.get('/api/importacao/modelo', { ...CAD, bruto: true }, (c) => {
    const preenchido = c.query.preenchido === '1';
    const buf = gerarModelo(db, { emp: c.emp, preenchido });
    const nome = preenchido ? `dados-${db.get(`SELECT nome FROM empreendimento WHERE id=?`, c.emp).nome}` : 'modelo-importacao';
    return { status: 200, corpo: buf, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${encodeURIComponent(nome.replace(/\s+/g, '-').toLowerCase())}.xlsx"` } };
  });
  r.post('/api/importacao', { ...CAD, limite: 15_000_000 }, (c) => {
    const b = c.body;
    exigir(b, 'arquivo');
    if (!['novo', 'atualizar'].includes(b.modo)) throw new RegraErro('Modo inválido.', 400);
    const buf = Buffer.from(String(b.arquivo), 'base64');
    if (buf.length < 100) throw new RegraErro('Arquivo vazio.', 400);
    let rel;
    try { rel = importar(db, buf, { modo: b.modo, emp: c.emp, usuario: c.user, agora: agora(), aplicar: !!b.aplicar }); }
    catch (e) { if (/xlsx|planilha|zip/i.test(e.message)) throw new RegraErro(e.message, 400); throw e; }
    if (rel.aplicado) publicar(rel.empreendimento_id, 'unidade', {});
    return rel;
  });

}
