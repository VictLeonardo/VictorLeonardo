// Peça 14 — planilha de importação. A mesma definição gera o modelo .xlsx e valida/grava a planilha preenchida.
// A importação roda inteira dentro de uma transação: a "validação" é a importação real desfeita no final,
// então o que o relatório de validação mostra é exatamente o que será gravado.
import { randomBytes } from 'node:crypto';
import { escreverXlsx, lerXlsx } from './xlsx.js';
import { hashSenha } from './auth.js';
import { precoUnidade, addHoras, ETAPAS } from './rules.js';
import { CODIGO_TORRE, criarTorre, atualizarRotulos, sincronizarResumo } from './torres.js';

const SIMNAO = ['Sim', 'Não'];
const STATUS = { disponivel: 'disponivel', reservado: 'reservado', vendido: 'vendido', bloqueado: 'bloqueado' };
const ETAPA = { 'novo contato': 'novo', 'visita agendada': 'visita', 'proposta': 'proposta', 'perdido': 'perdido' };
const TIPO_LOCAL = { armario: 'armario', sala: 'sala', geladeira: 'geladeira', porteiro: 'porteiro' };
const ORIGENS = ['Site', 'Instagram', 'Portal imobiliário', 'Indicação', 'Plantão de vendas', 'Facebook', 'WhatsApp'];
const SITUACOES = ['lançamento', 'em obras', 'pronto para morar'];
const LIMITE_LINHAS = 5000;

// [chave, título, tipo, obrigatório, lista, largura, ajuda]
export const ABAS = [
  { chave: 'empreendimento', nome: 'Empreendimento', unica: true, colunas: [
    ['nome', 'Nome do empreendimento', 'texto', true, null, 30, 'Nome comercial.'],
    ['bairro', 'Bairro', 'texto', false, null, 20],
    ['situacao', 'Situação', 'enum', false, SITUACOES, 20],
    ['entrega', 'Entrega (AAAA-MM)', 'mes', false, null, 18, 'Mês de entrega das chaves, ex.: 2028-06.'],
    ['andares', 'Andares', 'int', false, null, 10, 'Só para torre única, sem a aba Torres.'],
    ['unidades_por_andar', 'Unidades por andar', 'int', false, null, 18, 'Só para torre única, sem a aba Torres.'],
    ['sindico', 'Síndico(a)', 'texto', false, null, 24],
  ] },
  { chave: 'torres', nome: 'Torres', colunas: [
    ['codigo', 'Código', 'texto', true, null, 10, 'Curto (A, B, T2): entra na identificação do apto, ex.: A-101.'],
    ['nome', 'Nome', 'texto', true, null, 22, 'Ex.: Torre A, Bloco Jasmim.'],
    ['andares', 'Andares', 'int', true, null, 10],
    ['unidades_por_andar', 'Unidades por andar', 'int', true, null, 18],
    ['ordem', 'Ordem', 'int', false, null, 8, 'Ordem de exibição.'],
  ] },
  { chave: 'corretores', nome: 'Corretores', colunas: [
    ['nome', 'Nome', 'texto', true, null, 26],
    ['email', 'E-mail', 'email', true, null, 30, 'Login do corretor. Novos recebem senha provisória no relatório.'],
    ['cor', 'Cor (#RRGGBB)', 'texto', false, null, 14],
  ] },
  { chave: 'plantas', nome: 'Plantas', colunas: [
    ['codigo', 'Código', 'texto', true, null, 10, 'Ex.: A, B, Cobertura.'],
    ['nome', 'Descrição', 'texto', true, null, 26, 'Ex.: 3 quartos (1 suíte).'],
    ['quartos', 'Quartos', 'int', false, null, 10],
    ['suites', 'Suítes', 'int', false, null, 10],
    ['vagas', 'Vagas', 'int', false, null, 10],
    ['area', 'Área privativa (m²)', 'num', true, null, 18],
    ['taxa_condominio', 'Taxa de condomínio (R$)', 'num', false, null, 20],
    ['ambientes', 'Ambientes (nome m²; …)', 'texto', false, null, 50, 'Ex.: Estar 12,8; Cozinha 10,2; Suíte 11,9'],
  ] },
  { chave: 'precos', nome: 'Tabela de preços', colunas: [
    ['competencia', 'Competência (AAAA-MM)', 'mes', true, null, 22],
    ['base_m2', 'Base R$/m² (1º andar)', 'num', true, null, 20],
    ['incremento_andar', 'Incremento por andar (R$/m²)', 'num', true, null, 26],
    ['agio_vista', 'Ágio vista privilegiada (R$/m²)', 'num', true, null, 28],
  ] },
  { chave: 'unidades', nome: 'Unidades', colunas: [
    ['torre', 'Torre (código)', 'texto', false, null, 12, 'Obrigatório quando há mais de uma torre.'],
    ['numero', 'Apto', 'texto', true, null, 10, 'Número dentro da torre (101).'],
    ['andar', 'Andar', 'int', true, null, 8],
    ['coluna', 'Coluna', 'int', true, null, 8, 'Posição no andar: 1 = primeira.'],
    ['planta', 'Planta (código)', 'texto', true, null, 14],
    ['vista', 'Vista', 'texto', true, null, 16, 'Ex.: Frente mar, Vista cidade.'],
    ['frente_mar', 'Vista privilegiada?', 'simnao', false, SIMNAO, 18, 'Sim aplica o ágio da tabela.'],
    ['preco', 'Preço (R$)', 'num', false, null, 16, 'Vazio = calcula pela tabela de preços.'],
    ['status', 'Situação', 'enum', false, ['Disponível', 'Reservado', 'Vendido', 'Bloqueado'], 14],
    ['motivo_bloqueio', 'Motivo do bloqueio', 'texto', false, null, 26, 'Obrigatório se Bloqueado.'],
    ['vaga', 'Vaga (G1-01)', 'texto', false, null, 12],
    ['cliente', 'Cliente / comprador', 'texto', false, null, 26, 'Obrigatório se Reservado ou Vendido.'],
    ['telefone', 'Telefone do cliente', 'texto', false, null, 18],
    ['corretor_email', 'E-mail do corretor', 'email', false, null, 26],
    ['data_venda', 'Data da venda', 'data', false, null, 14],
    ['valor_venda', 'Valor da venda (R$)', 'num', false, null, 18, 'Vazio = preço de tabela.'],
  ] },
  { chave: 'clientes', nome: 'Clientes', colunas: [
    ['nome', 'Nome', 'texto', true, null, 26],
    ['telefone', 'Telefone', 'texto', false, null, 18, 'Usado para evitar duplicados.'],
    ['origem', 'Origem', 'enum', false, ORIGENS, 18],
    ['interesse', 'Interesse', 'texto', false, null, 16],
    ['etapa', 'Etapa', 'enum', false, ['Novo contato', 'Visita agendada', 'Proposta', 'Perdido'], 18, 'Reserva e venda entram pela aba Unidades.'],
    ['corretor_email', 'E-mail do corretor', 'email', false, null, 26],
    ['motivo_perda', 'Motivo da perda', 'texto', false, null, 26, 'Obrigatório se Perdido.'],
    ['anotacoes', 'Anotações', 'texto', false, null, 40],
  ] },
  { chave: 'areas', nome: 'Áreas comuns', colunas: [
    ['nome', 'Nome', 'texto', true, null, 24], ['icone', 'Ícone', 'texto', false, null, 8],
    ['capacidade', 'Capacidade (pessoas)', 'int', false, null, 20], ['taxa', 'Taxa de reserva (R$)', 'num', false, null, 20],
  ] },
  { chave: 'locais', nome: 'Armários e locais', colunas: [
    ['codigo', 'Código', 'texto', true, null, 12, 'Ex.: A-01, Sala, Geladeira, P1.'],
    ['tipo', 'Tipo', 'enum', true, ['Armário', 'Sala', 'Geladeira', 'Porteiro'], 14],
  ] },
].map((a) => ({ ...a, colunas: a.colunas.map(([chave, titulo, tipo, obrig, lista, largura, ajuda]) => ({ chave, titulo, tipo, obrig, lista, largura, ajuda })) }));

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const fmtNum = (v) => (v == null ? null : v);

// ------------------------------------------------------------------ modelo
export function gerarModelo(db, { emp = null, preenchido = false } = {}) {
  const linhas = Object.fromEntries(ABAS.map((a) => [a.chave, []]));
  if (preenchido && emp) {
    const e = db.get(`SELECT * FROM empreendimento WHERE id=?`, emp);
    linhas.empreendimento.push([e.nome, e.bairro, e.situacao, e.entrega, null, null, e.sindico]);
    for (const t of db.all(`SELECT * FROM torre WHERE empreendimento_id=? ORDER BY ordem, codigo`, emp)) linhas.torres.push([t.codigo, t.nome, t.andares, t.unidades_por_andar, t.ordem]);
    for (const c of db.all(`SELECT nome,email,cor FROM usuario WHERE empresa_id=? AND papel='corretor' AND ativo=1 ORDER BY nome`, e.empresa_id)) linhas.corretores.push([c.nome, c.email, c.cor]);
    for (const p of db.all(`SELECT * FROM planta WHERE empreendimento_id=? ORDER BY codigo`, emp))
      linhas.plantas.push([p.codigo, p.nome, p.quartos, p.suites, p.vagas, p.area, p.taxa_condominio, JSON.parse(p.ambientes_json).map((a) => `${a.nome} ${String(a.m2).replace('.', ',')}`).join('; ')]);
    for (const t of db.all(`SELECT * FROM tabela_preco WHERE empreendimento_id=? AND ativa=1`, emp)) linhas.precos.push([t.competencia, t.base_m2, t.incremento_andar, t.agio_vista]);
    for (const u of db.all(`SELECT u.*, t.codigo torre, p.codigo planta, v.data data_venda, v.valor valor_venda, cv.nome comprador, cv.telefone tel_comprador, uv.email corretor_venda,
        cr.nome reservado, cr.telefone tel_reserva, ur.email corretor_reserva
        FROM unidade u JOIN torre t ON t.id=u.torre_id JOIN planta p ON p.id=u.planta_id LEFT JOIN venda v ON v.unidade_id=u.id LEFT JOIN cliente cv ON cv.id=v.cliente_id LEFT JOIN usuario uv ON uv.id=v.corretor_id
        LEFT JOIN reserva_unidade r ON r.unidade_id=u.id AND r.status='ativa' LEFT JOIN cliente cr ON cr.id=r.cliente_id LEFT JOIN usuario ur ON ur.id=r.corretor_id
        WHERE u.empreendimento_id=? ORDER BY t.ordem, t.codigo, u.andar, u.coluna`, emp))
      linhas.unidades.push([u.torre, u.numero, u.andar, u.coluna, u.planta, u.vista, u.frente_mar ? 'Sim' : 'Não', fmtNum(u.preco), { disponivel: 'Disponível', reservado: 'Reservado', vendido: 'Vendido', bloqueado: 'Bloqueado' }[u.status],
        u.bloqueio_motivo, u.vaga, u.comprador || u.reservado, u.tel_comprador || u.tel_reserva, u.corretor_venda || u.corretor_reserva, u.data_venda?.slice(0, 10), fmtNum(u.valor_venda)]);
    const rot = Object.fromEntries(Object.entries(ETAPA).map(([k, v]) => [v, k[0].toUpperCase() + k.slice(1)]));
    for (const c of db.all(`SELECT c.*, u.email FROM cliente c LEFT JOIN usuario u ON u.id=c.corretor_id WHERE c.empreendimento_id=? AND c.etapa IN ('novo','visita','proposta','perdido') ORDER BY c.nome`, emp))
      linhas.clientes.push([c.nome, c.telefone, c.origem, c.interesse, rot[c.etapa], c.email, c.motivo_perda, c.anotacoes]);
    for (const a of db.all(`SELECT * FROM area_comum WHERE empreendimento_id=? ORDER BY id`, emp)) linhas.areas.push([a.nome, a.icone, a.capacidade, a.taxa]);
    const tl = { armario: 'Armário', sala: 'Sala', geladeira: 'Geladeira', porteiro: 'Porteiro' };
    for (const l of db.all(`SELECT * FROM local_guarda WHERE empreendimento_id=? ORDER BY id`, emp)) linhas.locais.push([l.codigo, tl[l.tipo]]);
  } else {
    // Exemplos que mostram o formato esperado (o cliente apaga e preenche).
    linhas.empreendimento.push(['Residencial Exemplo', 'Centro', 'lançamento', '2028-06', null, null, '']);
    linhas.torres.push(['A', 'Torre A', 10, 4, 1], ['B', 'Torre B', 6, 4, 2]);
    linhas.corretores.push(['Nome do Corretor', 'corretor@imobiliaria.com.br', '#7c5cff']);
    linhas.plantas.push(['A', '3 quartos (1 suíte)', 3, 1, 2, 98, 1400, 'Estar 12,8; Jantar 10,4; Cozinha 10,2; Suíte 11,9; Quarto 2 9; Quarto 3 8,1']);
    linhas.plantas.push(['B', '2 quartos (1 suíte)', 2, 1, 1, 74, 1100, 'Estar/Jantar 18,4; Cozinha 8,1; Suíte 11,2; Quarto 2 8,6']);
    linhas.precos.push([new Date().toISOString().slice(0, 7), 12000, 150, 200]);
    linhas.unidades.push(['A', '101', 1, 1, 'A', 'Frente mar', 'Sim', '', 'Disponível']);
    linhas.unidades.push(['A', '102', 1, 2, 'B', 'Vista cidade', 'Não', 980000, 'Vendido', '', 'G1-01', 'Nome do Comprador', '(85) 99999-0000', 'corretor@imobiliaria.com.br', '2026-05-10', 950000]);
    linhas.unidades.push(['B', '101', 1, 1, 'B', 'Vista cidade', 'Não', '', 'Bloqueado', 'Permuta com o terreno']);
    linhas.clientes.push(['Nome do Lead', '(85) 98888-0000', 'Instagram', 'Planta A', 'Novo contato', 'corretor@imobiliaria.com.br']);
    linhas.areas.push(['Salão de festas', '🎉', 60, 250]);
    linhas.locais.push(['A-01', 'Armário'], ['Sala', 'Sala']);
  }
  const instrucoes = [
    ['Planilha de importação · Plataforma Espelho'],
    [''],
    ['Como preencher'],
    ['1. Preencha uma aba por assunto. Não mude os nomes das abas nem os títulos da primeira linha.'],
    ['2. Abas vazias são ignoradas. Para atualizar um empreendimento, importe só o que mudou.'],
    ['3. Torres, plantas, áreas e locais são identificados pelo código; unidades pela torre + número. Se já existirem, são atualizados.'],
    ['   Com uma torre só, a coluna Torre das unidades pode ficar vazia. Com várias, o apto aparece como A-101, B-101…'],
    ['4. Clientes são identificados pelo telefone (ou pelo nome, se não houver telefone). Corretores, pelo e-mail.'],
    ['5. Datas no formato AAAA-MM-DD e meses no formato AAAA-MM. Números podem usar vírgula decimal.'],
    ['6. O sistema valida tudo antes de gravar e mostra os erros por aba e linha. Nada é gravado enquanto houver erro.'],
    ['7. No Google Sheets: Arquivo › Fazer download › Microsoft Excel (.xlsx).'],
    [''],
    ['Colunas', 'Aba', 'Obrigatória', 'Formato / valores aceitos'],
    ...ABAS.flatMap((a) => a.colunas.map((c) => [c.titulo, a.nome, c.obrig ? 'Sim' : '', [c.lista ? c.lista.join(', ') : { texto: 'Texto', int: 'Número inteiro', num: 'Número', mes: 'AAAA-MM', data: 'AAAA-MM-DD', email: 'E-mail', simnao: 'Sim ou Não' }[c.tipo], c.ajuda].filter(Boolean).join(' · ')])),
  ];
  return escreverXlsx([
    { nome: 'Instruções', texto: true, colunas: [{ largura: 34 }, { largura: 20 }, { largura: 12 }, { largura: 80 }], linhas: instrucoes },
    ...ABAS.map((a) => ({ nome: a.nome, colunas: a.colunas, linhas: linhas[a.chave] })),
  ]);
}

// ------------------------------------------------------------------ leitura e conversão
function converter(c, bruto) {
  if (bruto === null || bruto === undefined || (typeof bruto === 'string' && !bruto.trim())) return { v: null };
  const s = typeof bruto === 'string' ? bruto.trim() : bruto;
  const num = () => {
    if (typeof s === 'number') return s;
    const t = String(s).replace(/R\$|\s/g, '');
    const n = Number(/,\d{1,2}$/.test(t) || (t.includes(',') && !t.includes('.')) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, ''));
    return Number.isFinite(n) ? n : NaN;
  };
  const serialParaIso = (n) => new Date(Date.UTC(1899, 11, 30) + Math.round(n * 86400000)).toISOString();
  switch (c.tipo) {
    case 'int': { const n = num(); return Number.isInteger(n) && n >= 0 ? { v: n } : { erro: 'deve ser um número inteiro' }; }
    case 'num': { const n = num(); return Number.isFinite(n) && n >= 0 ? { v: n } : { erro: 'deve ser um número' }; }
    case 'mes': {
      if (typeof s === 'number') return { v: serialParaIso(s).slice(0, 7) };
      const m = String(s).match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/) || String(s).match(/^(\d{1,2})\/(\d{4})$/);
      if (!m) return { erro: 'use o formato AAAA-MM' };
      const [a, mm] = m[1].length === 4 ? [m[1], m[2]] : [m[2], m[1]];
      return Number(mm) >= 1 && Number(mm) <= 12 ? { v: `${a}-${String(mm).padStart(2, '0')}` } : { erro: 'mês inválido' };
    }
    case 'data': {
      if (typeof s === 'number') return { v: serialParaIso(s).slice(0, 10) };
      let m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) { const b = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (b) m = [null, b[3], b[2].padStart(2, '0'), b[1].padStart(2, '0')]; }
      if (!m || Number.isNaN(Date.parse(`${m[1]}-${m[2]}-${m[3]}`))) return { erro: 'use o formato AAAA-MM-DD' };
      return { v: `${m[1]}-${m[2]}-${m[3]}` };
    }
    case 'email': return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s)) ? { v: String(s).toLowerCase() } : { erro: 'e-mail inválido' };
    case 'simnao': { const t = norm(s); return t === 'sim' || t === 's' || s === true ? { v: 1 } : t === 'nao' || t === 'n' || s === false ? { v: 0 } : { erro: 'use Sim ou Não' }; }
    case 'enum': { const op = c.lista.find((o) => norm(o) === norm(s)); return op ? { v: op } : { erro: `use um destes: ${c.lista.join(', ')}` }; }
    default: return { v: String(s) };
  }
}

/** Lê o arquivo e devolve { chaveAba: [{ linha, dados }] } + erros de estrutura/formato. */
export function lerPlanilha(buf) {
  const brutas = lerXlsx(buf);
  const porNome = Object.fromEntries(Object.entries(brutas).map(([k, v]) => [norm(k), v]));
  const erros = [], dados = {};
  for (const aba of ABAS) {
    const linhas = porNome[norm(aba.nome)];
    dados[aba.chave] = [];
    if (!linhas || linhas.length < 2) continue;
    const cab = (linhas[0] || []).map(norm);
    const idx = {};
    for (const c of aba.colunas) {
      const i = cab.findIndex((h) => h === norm(c.titulo) || h === norm(c.chave));
      if (i >= 0) idx[c.chave] = i;
      else if (c.obrig) erros.push({ aba: aba.nome, linha: 1, msg: `coluna obrigatória ausente: "${c.titulo}"` });
    }
    if (linhas.length - 1 > LIMITE_LINHAS) { erros.push({ aba: aba.nome, linha: 1, msg: `mais de ${LIMITE_LINHAS} linhas` }); continue; }
    for (let r = 1; r < linhas.length; r++) {
      const l = linhas[r] || [];
      if (l.every((x) => x === null || x === '' || x === undefined)) continue;
      const d = {};
      for (const c of aba.colunas) {
        const { v, erro } = converter(c, idx[c.chave] !== undefined ? l[idx[c.chave]] : null);
        if (erro) erros.push({ aba: aba.nome, linha: r + 1, msg: `${c.titulo}: ${erro}` });
        else if (v === null && c.obrig) erros.push({ aba: aba.nome, linha: r + 1, msg: `${c.titulo} é obrigatório` });
        d[c.chave] = v;
      }
      dados[aba.chave].push({ linha: r + 1, d });
    }
    if (aba.unica && dados[aba.chave].length > 1) erros.push({ aba: aba.nome, linha: 3, msg: 'preencha só uma linha' });
  }
  return { dados, erros, abasEncontradas: Object.keys(brutas) };
}

// ------------------------------------------------------------------ gravação (com validação)
class Desfazer extends Error {}

/**
 * Importa a planilha. modo: 'novo' cria um empreendimento; 'atualizar' usa `emp`.
 * aplicar=false valida e desfaz tudo; aplicar=true grava se não houver erro.
 */
export function importar(db, buf, { modo, emp, usuario, agora, aplicar }) {
  const { dados, erros: errosLeitura, abasEncontradas } = lerPlanilha(buf);
  const rel = { aplicado: false, empreendimento_id: null, resumo: {}, erros: [...errosLeitura], avisos: [], senhas: [] };
  const conta = (aba, tipo) => { (rel.resumo[aba] ||= { criados: 0, atualizados: 0 })[tipo]++; };
  const erro = (aba, linha, msg) => rel.erros.push({ aba, linha, msg });
  const aviso = (aba, linha, msg) => rel.avisos.push({ aba, linha, msg });
  if (!ABAS.some((a) => dados[a.chave].length)) erro('—', 0, `Nenhuma aba reconhecida com dados. Abas encontradas: ${abasEncontradas.join(', ') || 'nenhuma'}.`);
  const linhaComErro = new Set(rel.erros.map((e) => `${e.aba}:${e.linha}`));
  const ok = (aba, linha) => !linhaComErro.has(`${aba}:${linha}`);
  const auditar = (entidade, id, acao, depois) => db.run(`INSERT INTO auditoria (usuario_id,empreendimento_id,entidade,entidade_id,acao,depois_json,em) VALUES (?,?,?,?,?,?,?)`,
    usuario.id, rel.empreendimento_id, entidade, id, acao, depois ? JSON.stringify(depois) : null, agora);

  try {
    db.tx(() => {
      // --- Empreendimento
      const e = dados.empreendimento[0];
      let empreendimento;
      if (modo === 'novo') {
        if (!e) erro('Empreendimento', 2, 'para criar um empreendimento, preencha a aba Empreendimento');
        else if (ok('Empreendimento', e.linha)) {
          const id = db.run(`INSERT INTO empreendimento (empresa_id,nome,bairro,situacao,entrega,andares,unidades_por_andar,sindico,criado_em) VALUES (?,?,?,?,?,?,?,?,?)`,
            usuario.empresa_id, e.d.nome, e.d.bairro, e.d.situacao, e.d.entrega, e.d.andares || 1, e.d.unidades_por_andar || 1, e.d.sindico, agora).lastInsertRowid;
          rel.empreendimento_id = id; conta('Empreendimento', 'criados');
          auditar('empreendimento', id, 'importar_criar', e.d);
        }
      } else {
        rel.empreendimento_id = emp;
        if (e && ok('Empreendimento', e.linha)) {
          db.run(`UPDATE empreendimento SET nome=?,bairro=?,situacao=?,entrega=?,sindico=? WHERE id=?`, e.d.nome, e.d.bairro, e.d.situacao, e.d.entrega, e.d.sindico, emp);
          conta('Empreendimento', 'atualizados');
        }
      }
      empreendimento = rel.empreendimento_id ? db.get(`SELECT * FROM empreendimento WHERE id=?`, rel.empreendimento_id) : null;
      if (!empreendimento) throw new Desfazer();
      const E = empreendimento.id;

      // --- Torres (aba Torres; sem ela, Andares/Unidades por andar da aba Empreendimento valem para a torre única)
      const ajustarTorre = (t, d, aba, linha) => {
        const max = db.get(`SELECT MAX(andar) a, MAX(coluna) c FROM unidade WHERE torre_id=?`, t.id);
        if (max.a > d.andares || max.c > d.unidades_por_andar) { erro(aba, linha, `a torre ${t.codigo} já tem unidades até o ${max.a}º andar / coluna ${max.c}`); return false; }
        return true;
      };
      for (const { linha, d } of dados.torres) {
        if (!ok('Torres', linha)) continue;
        const codigo = String(d.codigo).trim().toUpperCase();
        if (!CODIGO_TORRE.test(codigo)) { erro('Torres', linha, 'código: 1 a 4 letras ou números'); continue; }
        if (d.andares < 1 || d.unidades_por_andar < 1) { erro('Torres', linha, 'andares e unidades por andar devem ser maiores que zero'); continue; }
        const t = db.get(`SELECT * FROM torre WHERE empreendimento_id=? AND codigo=?`, E, codigo);
        if (t) {
          if (!ajustarTorre(t, d, 'Torres', linha)) continue;
          db.run(`UPDATE torre SET nome=?, andares=?, unidades_por_andar=?, ordem=COALESCE(?,ordem) WHERE id=?`, d.nome, d.andares, d.unidades_por_andar, d.ordem, t.id);
          conta('Torres', 'atualizados');
        } else { criarTorre(db, E, { codigo, nome: d.nome, andares: d.andares, unidades_por_andar: d.unidades_por_andar, ordem: d.ordem ?? undefined }); conta('Torres', 'criados'); }
      }
      if (!dados.torres.length && e) {
        const existentes = db.all(`SELECT * FROM torre WHERE empreendimento_id=?`, E);
        const temDims = e.d.andares && e.d.unidades_por_andar;
        if (!existentes.length) {
          if (temDims) { criarTorre(db, E, { codigo: 'A', nome: 'Torre única', andares: e.d.andares, unidades_por_andar: e.d.unidades_por_andar }); conta('Torres', 'criados'); }
          else erro('Empreendimento', e.linha, 'preencha a aba Torres (ou Andares e Unidades por andar, para torre única)');
        } else if (temDims && existentes.length === 1) {
          if (ajustarTorre(existentes[0], e.d, 'Empreendimento', e.linha)) {
            db.run(`UPDATE torre SET andares=?, unidades_por_andar=? WHERE id=?`, e.d.andares, e.d.unidades_por_andar, existentes[0].id);
            conta('Torres', 'atualizados');
          }
        } else if (temDims) aviso('Empreendimento', e.linha, 'andares e unidades por andar ignorados: o empreendimento tem várias torres (use a aba Torres)');
      }
      atualizarRotulos(db, E);
      sincronizarResumo(db, E);
      const torres = db.all(`SELECT * FROM torre WHERE empreendimento_id=?`, E);
      if (!torres.length && dados.unidades.length) erro('Unidades', 1, 'o empreendimento não tem torres');

      // --- Corretores
      const corretorPorEmail = (email, aba, linha) => {
        if (!email) return null;
        const u = db.get(`SELECT id,papel,empresa_id FROM usuario WHERE email=?`, email);
        if (!u || u.empresa_id !== usuario.empresa_id) { erro(aba, linha, `corretor ${email} não encontrado (cadastre na aba Corretores)`); return null; }
        return u.id;
      };
      for (const { linha, d } of dados.corretores) {
        if (!ok('Corretores', linha)) continue;
        const u = db.get(`SELECT * FROM usuario WHERE email=?`, d.email);
        if (u && u.empresa_id !== usuario.empresa_id) { erro('Corretores', linha, 'e-mail já usado por outra empresa'); continue; }
        if (u && u.papel !== 'corretor') { erro('Corretores', linha, `e-mail já pertence a um usuário com perfil ${u.papel}`); continue; }
        if (d.cor && !/^#[0-9a-f]{6}$/i.test(d.cor)) { erro('Corretores', linha, 'cor no formato #RRGGBB'); continue; }
        if (u) { db.run(`UPDATE usuario SET nome=?, cor=COALESCE(?,cor), ativo=1 WHERE id=?`, d.nome, d.cor, u.id); conta('Corretores', 'atualizados'); }
        else {
          const senha = randomBytes(6).toString('base64url');
          const id = db.run(`INSERT INTO usuario (empresa_id,nome,email,senha_hash,papel,cor,criado_em) VALUES (?,?,?,?,?,?,?)`, usuario.empresa_id, d.nome, d.email, hashSenha(senha), 'corretor', d.cor, agora).lastInsertRowid;
          rel.senhas.push({ email: d.email, senha });
          auditar('usuario', id, 'importar_criar', { email: d.email, papel: 'corretor' });
          conta('Corretores', 'criados');
        }
      }

      // --- Plantas
      for (const { linha, d } of dados.plantas) {
        if (!ok('Plantas', linha)) continue;
        const amb = [];
        for (const parte of String(d.ambientes || '').split(';').map((s) => s.trim()).filter(Boolean)) {
          const m = parte.match(/^(.*?)[\s:=-]+(\d+(?:[.,]\d+)?)\s*(?:m²|m2)?$/i);
          if (!m) { erro('Plantas', linha, `ambiente "${parte}" sem área (use "Nome 12,5")`); continue; }
          amb.push({ nome: m[1].trim(), m2: Number(m[2].replace(',', '.')) });
        }
        if (!(d.area > 0)) { erro('Plantas', linha, 'área deve ser maior que zero'); continue; }
        const soma = amb.reduce((s, a) => s + a.m2, 0);
        if (soma > d.area * 1.05) aviso('Plantas', linha, `soma dos ambientes (${soma.toFixed(1)} m²) maior que a área privativa`);
        const p = db.get(`SELECT id FROM planta WHERE empreendimento_id=? AND codigo=?`, E, d.codigo);
        const vals = [d.nome, d.quartos ?? 0, d.suites ?? 0, d.vagas ?? 0, d.area, JSON.stringify(amb), d.taxa_condominio ?? 0];
        if (p) { db.run(`UPDATE planta SET nome=?,quartos=?,suites=?,vagas=?,area=?,ambientes_json=?,taxa_condominio=? WHERE id=?`, ...vals, p.id); conta('Plantas', 'atualizados'); }
        else { db.run(`INSERT INTO planta (nome,quartos,suites,vagas,area,ambientes_json,taxa_condominio,empreendimento_id,codigo) VALUES (?,?,?,?,?,?,?,?,?)`, ...vals, E, d.codigo); conta('Plantas', 'criados'); }
      }

      // --- Tabela de preços (a de maior competência fica ativa)
      const tabs = dados.precos.filter((x) => ok('Tabela de preços', x.linha)).sort((a, b) => a.d.competencia.localeCompare(b.d.competencia));
      for (const { d } of tabs) {
        const existe = db.get(`SELECT id FROM tabela_preco WHERE empreendimento_id=? AND competencia=?`, E, d.competencia);
        db.run(`INSERT INTO tabela_preco (empreendimento_id,competencia,base_m2,incremento_andar,agio_vista,ativa) VALUES (?,?,?,?,?,0)
          ON CONFLICT(empreendimento_id,competencia) DO UPDATE SET base_m2=excluded.base_m2, incremento_andar=excluded.incremento_andar, agio_vista=excluded.agio_vista`,
          E, d.competencia, d.base_m2, d.incremento_andar, d.agio_vista);
        conta('Tabela de preços', existe ? 'atualizados' : 'criados');
      }
      if (tabs.length) {
        db.run(`UPDATE tabela_preco SET ativa=0 WHERE empreendimento_id=?`, E);
        db.run(`UPDATE tabela_preco SET ativa=1 WHERE empreendimento_id=? AND competencia=(SELECT MAX(competencia) FROM tabela_preco WHERE empreendimento_id=?)`, E, E);
      }
      const tabela = db.get(`SELECT * FROM tabela_preco WHERE empreendimento_id=? AND ativa=1`, E);

      // --- Unidades
      const vistos = new Set(), posicoes = new Set();
      const clientePara = (nome, telefone, corretorId, etapa, unidadeId, linha) => {
        const tel = (telefone || '').replace(/\D/g, '');
        const existente = db.all(`SELECT * FROM cliente WHERE empreendimento_id=?`, E).find((c) => (tel ? (c.telefone || '').replace(/\D/g, '') === tel : norm(c.nome) === norm(nome)));
        if (existente && ['reserva', 'comprador'].includes(existente.etapa) && existente.unidade_id !== unidadeId) {
          if (etapa === 'reserva' || existente.etapa === 'reserva') { erro('Unidades', linha, `${existente.nome} já tem reserva/compra em outra unidade`); return null; }
          // comprador de mais de uma unidade: registra um novo cliente para esta compra
          return db.run(`INSERT INTO cliente (empreendimento_id,nome,telefone,origem,etapa,corretor_id,unidade_id,movido_em,criado_em) VALUES (?,?,?,?,?,?,?,?,?)`,
            E, nome, telefone, 'Importação', etapa, corretorId, unidadeId, agora, agora).lastInsertRowid;
        }
        if (existente) {
          db.run(`UPDATE cliente SET etapa=?, unidade_id=?, corretor_id=COALESCE(?,corretor_id), motivo_perda=NULL, movido_em=? WHERE id=?`, etapa, unidadeId, corretorId, agora, existente.id);
          return existente.id;
        }
        return db.run(`INSERT INTO cliente (empreendimento_id,nome,telefone,origem,etapa,corretor_id,unidade_id,movido_em,criado_em) VALUES (?,?,?,?,?,?,?,?,?)`,
          E, nome, telefone, 'Importação', etapa, corretorId, unidadeId, agora, agora).lastInsertRowid;
      };
      for (const { linha, d } of dados.unidades) {
        if (!ok('Unidades', linha)) continue;
        const A = 'Unidades';
        const torre = d.torre ? torres.find((t) => t.codigo === String(d.torre).trim().toUpperCase()) : torres.length === 1 ? torres[0] : null;
        if (!torre) { erro(A, linha, d.torre ? `torre "${d.torre}" não existe (cadastre na aba Torres)` : 'informe a torre (o empreendimento tem mais de uma)'); continue; }
        if (!/^[A-Za-z0-9]{1,8}$/.test(d.numero)) { erro(A, linha, 'número do apto: até 8 letras ou números'); continue; }
        const nome = torres.length > 1 ? `${torre.codigo}-${d.numero}` : d.numero;
        if (vistos.has(nome)) { erro(A, linha, `apto ${nome} repetido na planilha`); continue; }
        vistos.add(nome);
        if (d.andar < 1 || d.andar > torre.andares) { erro(A, linha, `andar fora da torre ${torre.codigo} (1 a ${torre.andares})`); continue; }
        if (d.coluna < 1 || d.coluna > torre.unidades_por_andar) { erro(A, linha, `coluna fora da torre ${torre.codigo} (1 a ${torre.unidades_por_andar})`); continue; }
        if (posicoes.has(`${torre.id}:${d.andar}:${d.coluna}`)) { erro(A, linha, `torre ${torre.codigo}, andar ${d.andar} / coluna ${d.coluna} usado por outra linha`); continue; }
        posicoes.add(`${torre.id}:${d.andar}:${d.coluna}`);
        const planta = db.get(`SELECT * FROM planta WHERE empreendimento_id=? AND codigo=?`, E, d.planta);
        if (!planta) { erro(A, linha, `planta "${d.planta}" não existe (cadastre na aba Plantas)`); continue; }
        if (d.vaga && !/^G\d-\d\d$/.test(d.vaga)) { erro(A, linha, 'vaga no formato G1-01'); continue; }
        const status = STATUS[norm(d.status || 'Disponível')] || 'disponivel';
        if (status === 'bloqueado' && !d.motivo_bloqueio) { erro(A, linha, 'informe o motivo do bloqueio'); continue; }
        if ((status === 'reservado' || status === 'vendido') && !d.cliente) { erro(A, linha, 'informe o cliente da reserva/venda'); continue; }
        const corretorId = corretorPorEmail(d.corretor_email, A, linha);
        if (d.corretor_email && !corretorId) continue;
        let preco = d.preco;
        if (preco == null && tabela) preco = precoUnidade({ area: planta.area, andar: d.andar, frenteMar: d.frente_mar }, tabela);
        if (preco == null) aviso(A, linha, 'sem preço (sem tabela de preços ativa e sem preço informado): não poderá receber proposta');
        const u = db.get(`SELECT * FROM unidade WHERE torre_id=? AND numero=?`, torre.id, d.numero);
        let id;
        if (u) {
          if (u.status !== status && ['reservado', 'vendido'].includes(u.status)) { erro(A, linha, `apto ${nome} está ${u.status} no sistema; essa mudança deve ser feita pela ficha da unidade`); continue; }
          if (u.planta_id !== planta.id && u.status === 'vendido') { erro(A, linha, 'não é possível trocar a planta de uma unidade vendida'); continue; }
          const manterPreco = ['reservado', 'vendido'].includes(u.status);
          if (manterPreco && d.preco != null && d.preco !== u.preco) aviso(A, linha, 'preço de unidade reservada/vendida não é alterado pela importação');
          try {
            db.run(`UPDATE unidade SET andar=?, coluna=?, planta_id=?, vista=?, frente_mar=?, vaga=?, preco=? WHERE id=?`,
              d.andar, d.coluna, planta.id, d.vista, d.frente_mar ?? 0, d.vaga, manterPreco ? u.preco : preco, u.id);
          } catch (ex) { erro(A, linha, /UNIQUE/.test(ex.message) ? `andar ${d.andar} / coluna ${d.coluna} ocupado por outra unidade` : ex.message); continue; }
          id = u.id; conta(A, 'atualizados');
          if (u.status === status) continue;
        } else {
          try {
            id = db.run(`INSERT INTO unidade (empreendimento_id,torre_id,numero,rotulo,andar,coluna,planta_id,vista,frente_mar,preco,vaga) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
              E, torre.id, d.numero, nome, d.andar, d.coluna, planta.id, d.vista, d.frente_mar ?? 0, preco, d.vaga).lastInsertRowid;
          } catch (ex) { erro(A, linha, /UNIQUE/.test(ex.message) ? `andar ${d.andar} / coluna ${d.coluna} ocupado por outra unidade` : ex.message); continue; }
          conta(A, 'criados');
        }
        // Situação comercial (só a partir de disponível/bloqueado)
        if (status === 'bloqueado') db.run(`UPDATE unidade SET status='bloqueado', bloqueio_motivo=?, bloqueio_por=? WHERE id=?`, d.motivo_bloqueio, usuario.id, id);
        else if (status === 'disponivel') db.run(`UPDATE unidade SET status='disponivel', bloqueio_motivo=NULL, bloqueio_por=NULL WHERE id=?`, id);
        else if (status === 'reservado') {
          const cli = clientePara(d.cliente, d.telefone, corretorId, 'reserva', id, linha);
          if (!cli) continue;
          db.run(`INSERT INTO reserva_unidade (unidade_id,cliente_id,corretor_id,criado_em,expira_em) VALUES (?,?,?,?,?)`, id, cli, corretorId, agora, addHoras(agora, 168));
          db.run(`UPDATE unidade SET status='reservado', bloqueio_motivo=NULL WHERE id=?`, id);
          aviso(A, linha, `reserva do apto ${nome} criada com validade de 7 dias`);
        } else if (status === 'vendido') {
          const cli = clientePara(d.cliente, d.telefone, corretorId, 'comprador', id, linha);
          if (!cli) continue;
          const data = d.data_venda ? `${d.data_venda}T12:00:00.000Z` : agora;
          const valor = d.valor_venda ?? preco ?? 0;
          db.run(`INSERT INTO venda (unidade_id,cliente_id,corretor_id,valor,data) VALUES (?,?,?,?,?)`, id, cli, corretorId, valor, data);
          db.run(`UPDATE unidade SET status='vendido', bloqueio_motivo=NULL WHERE id=?`, id);
          db.run(`INSERT INTO pessoa (unidade_id,nome,papel,vinculo,telefone,desde) VALUES (?,?,?,?,?,?)`, id, d.cliente, 'Titular', 'proprietario', d.telefone, data.slice(0, 7));
          db.run(`INSERT INTO evento (unidade_id,tipo,descricao,data) VALUES (?,?,?,?)`, id, 'compra', 'Compra registrada na importação', data);
        }
        auditar('unidade', id, 'importar', { numero: nome, status, preco });
      }

      // --- Clientes (leads)
      for (const { linha, d } of dados.clientes) {
        if (!ok('Clientes', linha)) continue;
        const etapa = ETAPA[norm(d.etapa || 'Novo contato')] || 'novo';
        if (!ETAPAS.includes(etapa)) { erro('Clientes', linha, 'etapa inválida'); continue; }
        if (etapa === 'perdido' && !d.motivo_perda) { erro('Clientes', linha, 'informe o motivo da perda'); continue; }
        const corretorId = corretorPorEmail(d.corretor_email, 'Clientes', linha);
        if (d.corretor_email && !corretorId) continue;
        const tel = (d.telefone || '').replace(/\D/g, '');
        const ex = db.all(`SELECT * FROM cliente WHERE empreendimento_id=?`, E).find((c) => (tel ? (c.telefone || '').replace(/\D/g, '') === tel : norm(c.nome) === norm(d.nome)));
        if (ex && ['reserva', 'comprador'].includes(ex.etapa)) { aviso('Clientes', linha, `${ex.nome} já está em ${ex.etapa}; mantido`); continue; }
        if (ex) {
          db.run(`UPDATE cliente SET nome=?, telefone=COALESCE(?,telefone), origem=COALESCE(?,origem), interesse=COALESCE(?,interesse), etapa=?, corretor_id=COALESCE(?,corretor_id), motivo_perda=?, anotacoes=COALESCE(?,anotacoes) WHERE id=?`,
            d.nome, d.telefone, d.origem, d.interesse, etapa, corretorId, etapa === 'perdido' ? d.motivo_perda : null, d.anotacoes, ex.id);
          conta('Clientes', 'atualizados');
        } else {
          db.run(`INSERT INTO cliente (empreendimento_id,nome,telefone,origem,interesse,etapa,corretor_id,motivo_perda,anotacoes,movido_em,criado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
            E, d.nome, d.telefone, d.origem, d.interesse, etapa, corretorId, etapa === 'perdido' ? d.motivo_perda : null, d.anotacoes, agora, agora);
          conta('Clientes', 'criados');
        }
      }

      // --- Áreas comuns
      for (const { linha, d } of dados.areas) {
        if (!ok('Áreas comuns', linha)) continue;
        const a = db.get(`SELECT id FROM area_comum WHERE empreendimento_id=? AND nome=?`, E, d.nome);
        if (a) { db.run(`UPDATE area_comum SET icone=?, capacidade=?, taxa=? WHERE id=?`, d.icone, d.capacidade, d.taxa ?? 0, a.id); conta('Áreas comuns', 'atualizados'); }
        else { db.run(`INSERT INTO area_comum (empreendimento_id,nome,icone,capacidade,taxa) VALUES (?,?,?,?,?)`, E, d.nome, d.icone, d.capacidade, d.taxa ?? 0); conta('Áreas comuns', 'criados'); }
      }

      // --- Armários e locais
      for (const { linha, d } of dados.locais) {
        if (!ok('Armários e locais', linha)) continue;
        const tipo = TIPO_LOCAL[norm(d.tipo)];
        const l = db.get(`SELECT * FROM local_guarda WHERE empreendimento_id=? AND codigo=?`, E, d.codigo);
        if (l) {
          if (l.tipo !== tipo && db.get(`SELECT 1 x FROM encomenda WHERE local_id=? AND entregue_em IS NULL`, l.id)) { erro('Armários e locais', linha, `${d.codigo} tem encomenda guardada; não dá para mudar o tipo agora`); continue; }
          db.run(`UPDATE local_guarda SET tipo=? WHERE id=?`, tipo, l.id); conta('Armários e locais', 'atualizados');
        } else { db.run(`INSERT INTO local_guarda (empreendimento_id,codigo,tipo) VALUES (?,?,?)`, E, d.codigo, tipo); conta('Armários e locais', 'criados'); }
      }

      if (rel.erros.length || !aplicar) throw new Desfazer();
      auditar('importacao', null, 'aplicar', rel.resumo);
      rel.aplicado = true;
    });
  } catch (ex) {
    if (!(ex instanceof Desfazer)) throw ex;
  }
  if (!rel.aplicado) {
    if (modo === 'novo') rel.empreendimento_id = null;
    rel.senhas = [];
  }
  rel.erros.sort((a, b) => a.aba.localeCompare(b.aba) || a.linha - b.linha);
  return rel;
}
