// RF-04 — cadastros e Peça 14 (importação por planilha).
import { h, fmt, tag, chip, modal, formulario, toast, vazio } from '../ui.js';
import { estado, get, post, patch, del, pode } from '../api.js';

const PAPEIS = [['admin', 'Administrador'], ['gestor', 'Gestor comercial'], ['corretor', 'Corretor(a)'], ['sindico', 'Síndico(a)'], ['porteiro', 'Porteiro'], ['morador', 'Morador']];
const ROT_PAPEL = Object.fromEntries(PAPEIS);
const TIPOS_LOCAL = [['armario', '🗄️ Armário'], ['sala', '📦 Sala'], ['geladeira', '❄️ Geladeira'], ['porteiro', '🧍 Com o porteiro']];
const SITUACOES = ['lançamento', 'em obras', 'pronto para morar'];

const ABAS = [
  { id: 'empreendimento', rotulo: 'Empreendimento', perm: 'cadastros', tela: abaEmpreendimento },
  { id: 'torres', rotulo: 'Torres', perm: 'cadastros', tela: abaTorres },
  { id: 'plantas', rotulo: 'Plantas', perm: 'cadastros', tela: abaPlantas },
  { id: 'unidades', rotulo: 'Unidades', perm: 'cadastros', tela: abaUnidades },
  { id: 'areas', rotulo: 'Áreas comuns', perm: ['cadastros', 'condominio.cadastros'], tela: abaAreas },
  { id: 'locais', rotulo: 'Armários e locais', perm: ['cadastros', 'condominio.cadastros'], tela: abaLocais },
  { id: 'usuarios', rotulo: 'Usuários', perm: 'usuarios', tela: abaUsuarios },
  { id: 'importacao', rotulo: 'Importar planilha', perm: 'cadastros', tela: abaImportacao },
];
const permitido = (perm) => [].concat(perm).some(pode);
const ir = (aba) => { location.hash = `#/cadastros/${aba}`; };
/** Avisa o app que a lista de empreendimentos mudou (para atualizar o seletor do topo). */
const empreendimentosMudaram = (id) => window.dispatchEvent(new CustomEvent('empreendimentos', { detail: { id } }));

export async function cadastros(el, args) {
  const abas = ABAS.filter((a) => permitido(a.perm));
  const atual = abas.find((a) => a.id === args[0]) || abas[0];
  if (!atual) { el.replaceChildren(vazio('Sem permissão para cadastros.')); return; }
  const corpo = h('div', { class: 'aba-corpo' }, h('div', { class: 'carregando' }, 'Carregando…'));
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Cadastros'), h('p', { class: 'sub' }, estado.me.empreendimentos.find((e) => e.id === estado.emp)?.nome || ''))),
    h('nav', { class: 'abas', 'aria-label': 'Seções de cadastro' }, abas.map((a) => h('a', { href: `#/cadastros/${a.id}`, class: a === atual ? 'on' : '', 'aria-current': a === atual ? 'page' : null }, a.rotulo))),
    corpo));
  const recarregar = async () => {
    const dados = atual.id === 'usuarios' ? await get('/api/usuarios') : atual.id === 'importacao' ? null : await get('/api/cadastros');
    corpo.replaceChildren(await atual.tela(dados, recarregar));
  };
  await recarregar();
}

const cartao = (rotulo, valor) => h('div', { class: 'cartao' }, h('small', {}, rotulo), h('strong', {}, valor));
const botaoAcao = (rotulo, fn, cls = 'pequeno') => h('button', { class: cls, onclick: async (e) => { e.currentTarget.disabled = true; try { await fn(); } catch (err) { toast(err.message, 'erro'); } finally { e.currentTarget.disabled = false; } } }, rotulo);
const confirmarExcluir = (oque, fn) => { if (confirm(`Excluir ${oque}?`)) fn().catch((e) => toast(e.message, 'erro')); };
const tabela = (cab, linhas, vazioTxt) => linhas.length
  ? h('div', { class: 'rolagem' }, h('table', { class: 'tabela' }, h('thead', {}, h('tr', {}, cab.map((t) => h('th', {}, t)))), h('tbody', {}, linhas)))
  : vazio(vazioTxt);

// ===================================================================== Empreendimento
function camposEmp(e = {}) {
  return [
    { nome: 'nome', rotulo: 'Nome', obrig: true, valor: e.nome },
    { nome: 'bairro', rotulo: 'Bairro', valor: e.bairro },
    { nome: 'situacao', rotulo: 'Situação', tipo: 'select', opcoes: [['', '—'], ...SITUACOES.map((s) => [s, s])], valor: e.situacao || '' },
    { nome: 'entrega', rotulo: 'Entrega das chaves', tipo: 'month', valor: e.entrega },
    { nome: 'sindico', rotulo: 'Síndico(a)', valor: e.sindico },
  ];
}
const camposTorre = (t = {}) => [
  { nome: 'codigo', rotulo: 'Código (1 a 4 letras ou números)', obrig: true, valor: t.codigo, placeholder: 'A, B, T2…', ajuda: 'Com mais de uma torre, os aptos aparecem como A-101, B-101…' },
  { nome: 'nome', rotulo: 'Nome', obrig: true, valor: t.nome, placeholder: 'Torre A, Bloco Jasmim…' },
  { nome: 'andares', rotulo: 'Andares com unidades', tipo: 'number', min: 1, max: 200, obrig: true, valor: t.andares },
  { nome: 'unidades_por_andar', rotulo: 'Unidades por andar (colunas)', tipo: 'number', min: 1, max: 40, obrig: true, valor: t.unidades_por_andar },
];
export function modalNovoEmpreendimento() {
  const primeira = camposTorre({ codigo: 'A', nome: 'Torre única' }).map((c) => ({ ...c, nome: c.nome === 'codigo' ? 'torre_codigo' : c.nome === 'nome' ? 'torre_nome' : c.nome,
    rotulo: c.nome === 'nome' ? 'Nome da primeira torre' : c.nome === 'codigo' ? 'Código da primeira torre' : c.rotulo }));
  modal('Novo empreendimento', (fechar) => formulario([...camposEmp(), ...primeira], {
    rotulo: 'Criar', fechar,
    enviar: async (v) => {
      const r = await post('/api/empreendimentos', v);
      toast('Empreendimento criado. Adicione outras torres, se houver, e cadastre as plantas.');
      fechar(); empreendimentosMudaram(r.id); location.hash = '#/cadastros/plantas';
    },
  }));
}
function abaEmpreendimento(d) {
  const e = d.empreendimento;
  const ocup = d.unidades.length, total = d.torres.reduce((s, t) => s + t.andares * t.unidades_por_andar, 0);
  return h('div', { class: 'grade-2' },
    h('section', { class: 'bloco' }, h('h3', {}, 'Dados do empreendimento'),
      formulario(camposEmp(e), { rotulo: 'Salvar', enviar: async (v) => { await patch(`/api/empreendimentos/${e.id}`, v); toast('Empreendimento salvo'); empreendimentosMudaram(e.id); } })),
    h('section', { class: 'bloco' }, h('h3', {}, 'Situação do cadastro'),
      h('div', { class: 'cartoes dois' }, cartao('Torres', d.torres.length), cartao('Plantas', d.plantas.length), cartao('Unidades', `${ocup} de ${total} posições`),
        cartao('Tabela de preços', d.tabela ? `ativa · ${d.tabela.competencia}` : 'nenhuma'), cartao('Áreas · locais', `${d.areas.length} · ${d.locais.length}`)),
      h('ol', { class: 'passos' },
        passo(true, `Torres: ${d.torres.map((t) => `${t.nome} (${t.andares} andares × ${t.unidades_por_andar})`).join(', ')}`, 'torres'),
        passo(d.plantas.length > 0, 'Cadastrar as plantas', 'plantas'),
        passo(!!d.tabela, 'Ativar a tabela de preços', null, '#/precos'),
        passo(ocup === total && total > 0, `Gerar as unidades (${ocup}/${total})`, 'unidades'),
        passo(d.areas.length > 0, 'Cadastrar as áreas comuns', 'areas'),
        passo(d.locais.length > 0, 'Cadastrar armários e locais da portaria', 'locais')),
      h('p', { class: 'sub' }, 'Tem os dados numa planilha? ', h('a', { href: '#/cadastros/importacao' }, 'Importe tudo de uma vez →')),
      h('div', { class: 'acoes' }, h('button', { onclick: modalNovoEmpreendimento }, '+ Novo empreendimento'))));
}
const passo = (feito, texto, aba, href) => h('li', { class: feito ? 'feito' : '' }, feito ? '✓ ' : '○ ', h('a', { href: href || `#/cadastros/${aba}` }, texto));

// ===================================================================== Torres
function modalTorre(t, recarregar) {
  modal(t ? t.nome : 'Nova torre', (fechar) => h('div', {},
    t?.n_unidades ? h('div', { class: 'aviso mute' }, `Esta torre tem ${t.n_unidades} unidade(s): andares e colunas não podem ficar abaixo das que já existem.`) : null,
    formulario([...camposTorre(t || {}), { nome: 'ordem', rotulo: 'Ordem de exibição', tipo: 'number', min: 1, valor: t?.ordem }], {
      rotulo: 'Salvar', fechar,
      enviar: async (v) => {
        const corpo = { ...v, ordem: v.ordem === '' ? undefined : Number(v.ordem) };
        t ? await patch(`/api/torres/${t.id}`, corpo) : await post('/api/torres', corpo);
        toast(t ? 'Torre salva' : 'Torre criada. Gere as unidades dela na aba Unidades.'); fechar(); recarregar();
      },
    })));
}
function abaTorres(d, recarregar) {
  const varias = d.torres.length > 1;
  return h('div', {},
    h('p', { class: 'sub' }, varias ? 'Os aptos são identificados pela torre: A-101, B-101…' : 'Com uma torre só, os aptos são identificados só pelo número (101). Ao criar a segunda torre, passam a levar o código (A-101).'),
    h('div', { class: 'acoes' }, h('button', { class: 'primario', onclick: () => modalTorre(null, recarregar) }, '+ Nova torre')),
    tabela(['Ordem', 'Código', 'Nome', 'Andares', 'Unidades por andar', 'Posições', 'Unidades', ''], d.torres.map((t) => h('tr', {},
      h('td', { class: 'num' }, t.ordem), h('td', {}, h('strong', {}, t.codigo)), h('td', {}, t.nome), h('td', { class: 'num' }, t.andares), h('td', { class: 'num' }, t.unidades_por_andar),
      h('td', { class: 'num' }, t.andares * t.unidades_por_andar), h('td', { class: 'num' }, t.n_unidades),
      h('td', { class: 'acoes-linha' }, h('button', { class: 'pequeno', onclick: () => modalTorre(t, recarregar) }, 'Editar'),
        h('a', { class: 'botao pequeno', href: '#/cadastros/unidades', onclick: () => salvarTorre(t.id) }, 'Unidades'),
        !t.n_unidades && varias ? h('button', { class: 'pequeno', onclick: () => confirmarExcluir(`a ${t.nome}`, () => del(`/api/torres/${t.id}`).then(recarregar)) }, 'Excluir') : null))),
    'Nenhuma torre.'));
}

// ===================================================================== Plantas
const ambientesParaTexto = (amb) => (amb || []).map((a) => `${a.nome} ${String(a.m2).replace('.', ',')}`).join('\n');
function textoParaAmbientes(txt) {
  return String(txt || '').split(/\n|;/).map((s) => s.trim()).filter(Boolean).map((linha) => {
    const m = linha.match(/^(.*?)[\s:=-]+(\d+(?:[.,]\d+)?)\s*(?:m²|m2)?$/i);
    if (!m) throw new Error(`Ambiente "${linha}" sem área. Use "Nome 12,5" (um por linha).`);
    return { nome: m[1].trim(), m2: Number(m[2].replace(',', '.')) };
  });
}
function modalPlanta(p, recarregar) {
  const soma = h('small', {});
  modal(p ? `Planta ${p.codigo}` : 'Nova planta', (fechar) => formulario([
    { nome: 'codigo', rotulo: 'Código', obrig: true, valor: p?.codigo, placeholder: 'A, B, Cobertura…' },
    { nome: 'nome', rotulo: 'Descrição', obrig: true, valor: p?.nome, placeholder: '3 quartos (1 suíte)' },
    { nome: 'area', rotulo: 'Área privativa (m²)', tipo: 'number', step: 0.01, min: 1, obrig: true, valor: p?.area },
    { nome: 'quartos', rotulo: 'Quartos', tipo: 'number', min: 0, valor: p?.quartos ?? 0 },
    { nome: 'suites', rotulo: 'Suítes', tipo: 'number', min: 0, valor: p?.suites ?? 0 },
    { nome: 'vagas', rotulo: 'Vagas', tipo: 'number', min: 0, valor: p?.vagas ?? 0 },
    { nome: 'taxa_condominio', rotulo: 'Taxa de condomínio (R$)', tipo: 'number', step: 0.01, min: 0, valor: p?.taxa_condominio ?? 0 },
    { nome: 'ambientes', rotulo: 'Ambientes (um por linha: nome e m²)', tipo: 'textarea', linhas: 7, valor: ambientesParaTexto(p?.ambientes), placeholder: 'Estar 12,8\nCozinha 10,2\nSuíte 11,9' },
  ], {
    rotulo: 'Salvar', fechar, extra: soma,
    aoMudar: (v) => { try { const t = textoParaAmbientes(v.ambientes).reduce((s, a) => s + a.m2, 0); soma.textContent = t ? `Soma dos ambientes: ${t.toLocaleString('pt-BR')} m²${v.area && t > v.area ? ' (maior que a área privativa!)' : ''}` : ''; } catch (e) { soma.textContent = e.message; } },
    enviar: async (v) => {
      const corpo = { ...v, ambientes: textoParaAmbientes(v.ambientes) };
      const r = p ? await patch(`/api/plantas/${p.id}`, corpo) : await post('/api/plantas', corpo);
      toast(r.aviso || 'Planta salva'); fechar(); recarregar();
    },
  }), { largura: 560 });
}
function abaPlantas(d, recarregar) {
  return h('div', {},
    h('div', { class: 'acoes' }, h('button', { class: 'primario', onclick: () => modalPlanta(null, recarregar) }, '+ Nova planta')),
    tabela(['Código', 'Descrição', 'Área', 'Quartos', 'Suítes', 'Vagas', 'Condomínio', 'Ambientes', 'Unidades', ''],
      d.plantas.map((p) => h('tr', {}, h('td', {}, h('strong', {}, p.codigo)), h('td', {}, p.nome), h('td', { class: 'num' }, `${p.area} m²`), h('td', { class: 'num' }, p.quartos), h('td', { class: 'num' }, p.suites),
        h('td', { class: 'num' }, p.vagas), h('td', { class: 'num' }, fmt.brl(p.taxa_condominio)), h('td', {}, p.ambientes.length ? `${p.ambientes.length} ambientes` : '—'), h('td', { class: 'num' }, p.n_unidades),
        h('td', { class: 'acoes-linha' }, h('button', { class: 'pequeno', onclick: () => modalPlanta(p, recarregar) }, 'Editar'),
          p.n_unidades ? null : h('button', { class: 'pequeno', onclick: () => confirmarExcluir(`a planta ${p.codigo}`, () => del(`/api/plantas/${p.id}`).then(recarregar)) }, 'Excluir')))),
      'Nenhuma planta. Cadastre as tipologias antes das unidades.'));
}

// ===================================================================== Unidades
const lerTorreSalva = () => { try { return Number(sessionStorage.getItem('torre-cadastro')); } catch { return 0; } };
const salvarTorre = (id) => { try { sessionStorage.setItem('torre-cadastro', id); } catch { /* sem armazenamento */ } };

function camposUnidade(d, u, torreId) {
  const varias = d.torres.length > 1;
  return [
    ...(varias ? [{ nome: 'torre_id', rotulo: 'Torre', tipo: 'select', obrig: true, opcoes: d.torres.map((t) => [t.id, `${t.nome} (${t.andares} andares × ${t.unidades_por_andar})`]), valor: u?.torre_id ?? torreId }] : []),
    { nome: 'numero', rotulo: varias ? 'Número do apto na torre' : 'Número do apto', obrig: true, valor: u?.numero_torre, placeholder: '101' },
    { nome: 'andar', rotulo: 'Andar', tipo: 'number', min: 1, obrig: true, valor: u?.andar },
    { nome: 'coluna', rotulo: 'Coluna (posição no andar)', tipo: 'number', min: 1, obrig: true, valor: u?.coluna },
    { nome: 'planta_id', rotulo: 'Planta', tipo: 'select', obrig: true, opcoes: d.plantas.map((p) => [p.id, `${p.codigo} · ${p.nome} · ${p.area} m²`]), valor: u?.planta_id },
    { nome: 'vista', rotulo: 'Vista', obrig: true, valor: u?.vista, placeholder: 'Frente mar, Vista cidade…' },
    { nome: 'frente_mar', rotulo: 'Vista privilegiada (aplica o ágio da tabela)', tipo: 'checkbox', valor: !!u?.frente_mar },
    { nome: 'vaga', rotulo: 'Vaga de garagem', valor: u?.vaga, placeholder: 'G1-01' },
    { nome: 'preco', rotulo: 'Preço (R$)', tipo: 'number', step: 1, min: 0, valor: u?.preco, ajuda: d.tabela ? 'Vazio = calcula pela tabela de preços ativa.' : 'Sem tabela de preços ativa: informe o preço ou ative uma tabela.' },
  ];
}
function modalUnidade(d, u, recarregar, torreId) {
  const negociada = u && ['reservado', 'vendido'].includes(u.status);
  modal(u ? `Apto ${u.numero}` : 'Nova unidade', (fechar) => h('div', {},
    negociada ? h('div', { class: 'aviso warn' }, `Unidade ${u.status}: o preço, a torre e o número não mudam${u.status === 'vendido' ? ', e a planta não pode ser trocada' : ''}.`) : null,
    formulario(camposUnidade(d, u, torreId), {
      rotulo: 'Salvar', fechar,
      enviar: async (v) => {
        const corpo = { ...v, preco: v.preco === '' ? null : Number(v.preco) };
        if (negociada) delete corpo.preco;
        u ? await patch(`/api/unidades/${u.id}`, corpo) : await post('/api/unidades', corpo);
        toast('Unidade salva'); fechar(); recarregar();
      },
    })), { largura: 520 });
}
function modalGerar(d, t, recarregar) {
  if (!d.plantas.length) { toast('Cadastre ao menos uma planta antes.', 'erro'); ir('plantas'); return; }
  const daTorre = d.unidades.filter((u) => u.torre_id === t.id);
  const linhas = Array.from({ length: t.unidades_por_andar }, (_, i) => {
    const col = i + 1;
    const plantaSel = h('select', { 'aria-label': `Planta da coluna ${col}` }, h('option', { value: '' }, '— não gerar —'), d.plantas.map((p) => h('option', { value: p.id }, `${p.codigo} · ${p.area} m²`)));
    const vista = h('input', { placeholder: 'Vista', 'aria-label': `Vista da coluna ${col}` });
    const priv = h('input', { type: 'checkbox', 'aria-label': `Coluna ${col} com vista privilegiada` });
    const existentes = daTorre.filter((u) => u.coluna === col);
    if (existentes[0]) { plantaSel.value = existentes[0].planta_id; vista.value = existentes[0].vista; priv.checked = !!existentes[0].frente_mar; }
    else plantaSel.value = d.plantas[0].id; // posição vazia: sugere a primeira planta (pode escolher "não gerar")
    return { col, plantaSel, vista, priv, tr: h('tr', {}, h('td', {}, h('strong', {}, `Coluna ${col}`), h('small', { class: 'sub' }, ` · ${existentes.length}/${t.andares} existentes`)), h('td', {}, plantaSel), h('td', {}, vista), h('td', {}, h('label', { class: 'check' }, priv, ' privilegiada'))) };
  });
  const erro = h('div', { class: 'erro', role: 'alert' });
  const prefixo = d.torres.length > 1 ? `${t.codigo}-` : '';
  modal(d.torres.length > 1 ? `Gerar unidades · ${t.nome}` : 'Gerar grade de unidades', (fechar) => h('div', {},
    h('p', { class: 'sub' }, `Cria as unidades que faltam do 1º ao ${t.andares}º andar, numeradas andar + coluna (${prefixo}101, ${prefixo}102… ${prefixo}${t.andares}${String(t.unidades_por_andar).padStart(2, '0')}). Posições já cadastradas são mantidas.`),
    h('table', { class: 'tabela compacta' }, h('thead', {}, h('tr', {}, ['Coluna', 'Planta', 'Vista', ''].map((x) => h('th', {}, x)))), h('tbody', {}, linhas.map((l) => l.tr))),
    d.tabela ? h('small', { class: 'sub' }, `Preços pela tabela ${d.tabela.competencia}.`) : h('div', { class: 'aviso warn' }, 'Sem tabela de preços ativa: as unidades ficam sem preço até você ativar uma.'),
    erro,
    h('div', { class: 'acoes' }, h('button', { onclick: fechar }, 'Cancelar'), h('button', { class: 'primario', onclick: async () => {
      erro.textContent = '';
      const colunas = linhas.filter((l) => l.plantaSel.value).map((l) => ({ coluna: l.col, planta_id: Number(l.plantaSel.value), vista: l.vista.value, frente_mar: l.priv.checked }));
      try { const r = await post('/api/unidades/gerar', { torre_id: t.id, colunas }); toast(`${r.criadas} unidade(s) criada(s) · ${r.mantidas} já existiam`); fechar(); recarregar(); } catch (err) { erro.textContent = err.message; }
    } }, 'Gerar unidades'))), { largura: 680 });
}
function abaUnidades(d, recarregar) {
  const varias = d.torres.length > 1;
  let torreId = d.torres.some((t) => t.id === lerTorreSalva()) ? lerTorreSalva() : d.torres[0]?.id;
  let busca = '';
  const corpo = h('div');
  const resumo = h('span', { class: 'sub' });
  const torre = () => d.torres.find((t) => t.id === torreId);
  const render = () => {
    const t = torre();
    const daTorre = d.unidades.filter((u) => u.torre_id === torreId);
    resumo.textContent = `${daTorre.length} de ${t.andares * t.unidades_por_andar} posições (${t.andares} andares × ${t.unidades_por_andar} por andar)`;
    const b = busca.toLowerCase();
    const l = daTorre.filter((u) => !b || u.numero.toLowerCase().includes(b) || u.planta_codigo.toLowerCase() === b || (u.vista || '').toLowerCase().includes(b));
    corpo.replaceChildren(tabela(['Apto', 'Andar', 'Coluna', 'Planta', 'Vista', 'Privilegiada', 'Vaga', 'Preço', 'Status', ''],
      l.map((u) => h('tr', {}, h('td', {}, h('strong', {}, u.numero)), h('td', { class: 'num' }, u.andar), h('td', { class: 'num' }, u.coluna), h('td', {}, u.planta_codigo), h('td', {}, u.vista),
        h('td', {}, u.frente_mar ? 'Sim' : '—'), h('td', {}, u.vaga || '—'), h('td', { class: 'num' }, u.preco ? fmt.brl0(u.preco) : tag('sem preço', 'warn')), h('td', {}, chip(u.status)),
        h('td', { class: 'acoes-linha' }, h('button', { class: 'pequeno', onclick: () => modalUnidade(d, u, recarregar) }, 'Editar'),
          ['disponivel', 'bloqueado'].includes(u.status) ? h('button', { class: 'pequeno', onclick: () => confirmarExcluir(`o apto ${u.numero}`, () => del(`/api/unidades/${u.id}`).then(recarregar)) }, 'Excluir') : null))),
      `Nenhuma unidade${varias ? ' nesta torre' : ''}. Use "Gerar grade" para criar todas de uma vez.`));
  };
  if (!torre()) return vazio('Cadastre uma torre antes.');
  render();
  return h('div', {},
    varias ? h('div', { class: 'chips seletor-torre', role: 'tablist', 'aria-label': 'Torre' }, d.torres.map((t) => {
      const b = h('button', { class: `chip-btn ${t.id === torreId ? 'on' : ''}`, role: 'tab', 'aria-selected': t.id === torreId, onclick: () => {
        torreId = t.id; salvarTorre(t.id);
        b.parentElement.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
        render();
      } }, `${t.nome} · ${t.n_unidades}`);
      return b;
    })) : null,
    h('div', { class: 'filtros' },
      h('button', { class: 'primario', onclick: () => modalGerar(d, torre(), recarregar) }, '▦ Gerar grade'),
      h('button', { onclick: () => d.plantas.length ? modalUnidade(d, null, recarregar, torreId) : toast('Cadastre uma planta antes.', 'erro') }, '+ Unidade'),
      resumo,
      h('div', { class: 'espaco' }),
      h('input', { type: 'search', placeholder: 'Buscar apto, planta, vista…', 'aria-label': 'Buscar unidade', oninput: (ev) => { busca = ev.target.value; render(); } })),
    corpo);
}

// ===================================================================== Áreas comuns
function modalArea(a, recarregar) {
  modal(a ? a.nome : 'Nova área comum', (fechar) => formulario([
    { nome: 'nome', rotulo: 'Nome', obrig: true, valor: a?.nome }, { nome: 'icone', rotulo: 'Ícone (emoji)', valor: a?.icone, placeholder: '🎉' },
    { nome: 'capacidade', rotulo: 'Capacidade (pessoas)', tipo: 'number', min: 1, valor: a?.capacidade }, { nome: 'taxa', rotulo: 'Taxa de reserva (R$)', tipo: 'number', step: 0.01, min: 0, valor: a?.taxa ?? 0 },
  ], { rotulo: 'Salvar', fechar, enviar: async (v) => { a ? await patch(`/api/areas/${a.id}`, v) : await post('/api/areas', v); toast('Área salva'); fechar(); recarregar(); } }));
}
function abaAreas(d, recarregar) {
  return h('div', {},
    h('div', { class: 'acoes' }, h('button', { class: 'primario', onclick: () => modalArea(null, recarregar) }, '+ Nova área')),
    tabela(['Área', 'Capacidade', 'Taxa', 'Reservas', ''], d.areas.map((a) => h('tr', {}, h('td', {}, `${a.icone || ''} ${a.nome}`), h('td', { class: 'num' }, a.capacidade ?? '—'),
      h('td', { class: 'num' }, a.taxa ? fmt.brl(a.taxa) : 'sem taxa'), h('td', { class: 'num' }, a.n_reservas),
      h('td', { class: 'acoes-linha' }, h('button', { class: 'pequeno', onclick: () => modalArea(a, recarregar) }, 'Editar'),
        a.n_reservas ? null : h('button', { class: 'pequeno', onclick: () => confirmarExcluir(a.nome, () => del(`/api/areas/${a.id}`).then(recarregar)) }, 'Excluir')))),
    'Nenhuma área comum cadastrada.'));
}

// ===================================================================== Armários e locais
function abaLocais(d, recarregar) {
  const grupos = TIPOS_LOCAL.map(([t, rot]) => [rot, d.locais.filter((l) => l.tipo === t)]).filter(([, l]) => l.length);
  return h('div', { class: 'grade-2' },
    h('section', { class: 'bloco' }, h('h3', {}, 'Série de armários'),
      formulario([
        { nome: 'prefixo', rotulo: 'Prefixo', valor: 'A-', obrig: true }, { nome: 'de', rotulo: 'De', tipo: 'number', min: 1, valor: 1, obrig: true },
        { nome: 'ate', rotulo: 'Até', tipo: 'number', min: 1, valor: 24, obrig: true },
      ], { rotulo: 'Criar série', enviar: async (v) => { const r = await post('/api/locais', { ...v, tipo: 'armario' }); toast(`${r.criados} criado(s)${r.existentes ? ` · ${r.existentes} já existiam` : ''}`); recarregar(); } }),
      h('h3', {}, 'Outro local'),
      formulario([{ nome: 'codigo', rotulo: 'Código', obrig: true, placeholder: 'Sala, Geladeira, P1…' }, { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', opcoes: TIPOS_LOCAL }],
        { rotulo: 'Adicionar', enviar: async (v) => { const r = await post('/api/locais', v); toast(r.criados ? 'Local adicionado' : 'Esse código já existe'); recarregar(); } })),
    h('section', { class: 'bloco' }, h('h3', {}, `Locais cadastrados (${d.locais.length})`),
      grupos.length ? grupos.map(([rot, l]) => h('div', {}, h('h4', {}, `${rot} · ${l.length}`), h('div', { class: 'chips' }, l.map((x) =>
        h('span', { class: `chip ${x.ocupacao ? 'warn' : 'mute'}`, title: x.ocupacao ? `${x.ocupacao} encomenda(s) guardada(s)` : x.usos ? 'Já usado (não pode ser excluído)' : 'Livre' },
          x.codigo, x.usos ? null : h('button', { class: 'link', 'aria-label': `Excluir ${x.codigo}`, onclick: () => confirmarExcluir(x.codigo, () => del(`/api/locais/${x.id}`).then(recarregar)) }, '✕')))))) : vazio('Nenhum local cadastrado.')));
}

// ===================================================================== Usuários
function mostrarSenha(email, senha) {
  modal('Senha provisória', (fechar) => h('div', {},
    h('p', {}, `Entregue a senha abaixo para ${email}. Ela aparece só agora; a pessoa pode trocá-la em Ajustes.`),
    h('div', { class: 'senha-provisoria' }, senha),
    h('div', { class: 'acoes' }, h('button', { onclick: () => { navigator.clipboard?.writeText(senha); toast('Copiada'); } }, 'Copiar'), h('button', { class: 'primario', onclick: fechar }, 'Fechar'))));
}
function modalUsuario(u, d, recarregar) {
  const campos = u ? [
    { nome: 'nome', rotulo: 'Nome', obrig: true, valor: u.nome },
    { nome: 'papel', rotulo: 'Perfil', tipo: 'select', opcoes: u.papel === 'morador' ? PAPEIS : PAPEIS.filter(([p]) => p !== 'morador'), valor: u.papel },
    { nome: 'cor', rotulo: 'Cor (corretores)', tipo: 'color', valor: u.cor || '#0f9f8f' },
  ] : [
    { nome: 'nome', rotulo: 'Nome', obrig: true }, { nome: 'email', rotulo: 'E-mail (login)', tipo: 'email', obrig: true },
    { nome: 'papel', rotulo: 'Perfil', tipo: 'select', opcoes: PAPEIS, valor: 'corretor' },
    { nome: 'pessoa_id', rotulo: 'Morador', tipo: 'select', opcoes: d.pessoas_sem_acesso.map((p) => [p.id, `Apto ${p.numero} · ${p.nome} (${p.papel})`]), mostrarSe: (v) => v.papel === 'morador', ajuda: 'Só aparecem moradores com acesso ao app liberado e sem login.' },
    { nome: 'cor', rotulo: 'Cor (corretores)', tipo: 'color', valor: '#0f9f8f', mostrarSe: (v) => v.papel === 'corretor' },
    { nome: 'senha', rotulo: 'Senha inicial (opcional)', tipo: 'password', ajuda: 'Vazio = o sistema gera uma senha provisória.' },
  ];
  modal(u ? u.email : 'Novo usuário', (fechar) => formulario(campos, {
    rotulo: 'Salvar', fechar,
    enviar: async (v) => {
      if (u) { await patch(`/api/usuarios/${u.id}`, v); toast('Usuário salvo'); fechar(); recarregar(); return; }
      const corpo = { ...v };
      if (corpo.papel !== 'morador') delete corpo.pessoa_id;
      if (corpo.papel !== 'corretor') delete corpo.cor;
      const r = await post('/api/usuarios', corpo);
      fechar(); recarregar();
      if (r.senha_provisoria) mostrarSenha(v.email, r.senha_provisoria); else toast('Usuário criado');
    },
  }));
}
function abaUsuarios(d, recarregar) {
  const eu = estado.me.usuario.id;
  return h('div', {},
    h('div', { class: 'acoes' }, h('button', { class: 'primario', onclick: () => modalUsuario(null, d, recarregar) }, '+ Novo usuário')),
    tabela(['Nome', 'E-mail', 'Perfil', 'Vínculo', 'Último acesso', 'Situação', ''], d.usuarios.map((u) => h('tr', { class: u.ativo ? '' : 'inativo' },
      h('td', {}, u.cor ? h('span', { class: 'bolinha', style: { background: u.cor } }) : null, u.nome), h('td', {}, u.email), h('td', {}, tag(ROT_PAPEL[u.papel] || u.papel, 'info')),
      h('td', {}, u.unidade ? `Apto ${u.unidade} · ${u.empreendimento}` : '—'), h('td', {}, u.ultimo_login ? fmt.rel(u.ultimo_login) : 'nunca'),
      h('td', {}, u.ativo ? tag('Ativo', 'ok') : tag('Inativo', 'mute')),
      h('td', { class: 'acoes-linha' }, h('button', { class: 'pequeno', onclick: () => modalUsuario(u, d, recarregar) }, 'Editar'),
        botaoAcao('Nova senha', async () => { if (!confirm(`Gerar nova senha para ${u.email}? A atual deixa de funcionar.`)) return; const r = await patch(`/api/usuarios/${u.id}`, { resetar_senha: true }); mostrarSenha(u.email, r.senha_provisoria); }),
        u.id === eu ? null : botaoAcao(u.ativo ? 'Desativar' : 'Reativar', async () => { await patch(`/api/usuarios/${u.id}`, { ativo: !u.ativo }); recarregar(); })))),
    'Nenhum usuário.'));
}

// ===================================================================== Importação (Peça 14)
const paraBase64 = (arquivo) => new Promise((ok, erro) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1]);
  r.onerror = () => erro(new Error('Não foi possível ler o arquivo.'));
  r.readAsDataURL(arquivo);
});
async function abaImportacao() {
  let arquivo = null, base64 = null, validado = null;
  const relatorio = h('div', { 'aria-live': 'polite' });
  const modo = h('select', { 'aria-label': 'Destino da importação' },
    h('option', { value: 'atualizar' }, `Atualizar "${estado.me.empreendimentos.find((e) => e.id === estado.emp)?.nome}"`),
    h('option', { value: 'novo' }, 'Criar um novo empreendimento (usa a aba Empreendimento)'));
  const nomeArq = h('span', { class: 'sub' }, 'Nenhum arquivo escolhido');
  const entrada = h('input', { type: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', hidden: true, onchange: (e) => escolher(e.target.files[0]) });
  const zona = h('div', { class: 'zona-arquivo', tabIndex: 0, role: 'button', 'aria-label': 'Escolher planilha',
    onclick: () => entrada.click(), onkeydown: (e) => (e.key === 'Enter' || e.key === ' ') && entrada.click(),
    ondragover: (e) => { e.preventDefault(); zona.classList.add('alvo'); }, ondragleave: () => zona.classList.remove('alvo'),
    ondrop: (e) => { e.preventDefault(); zona.classList.remove('alvo'); escolher(e.dataTransfer.files[0]); } },
  h('strong', {}, '⬆ Arraste a planilha .xlsx aqui'), h('span', {}, 'ou clique para escolher'), nomeArq, entrada);
  const btValidar = h('button', { class: 'primario', disabled: true, onclick: () => enviar(false) }, '1. Validar');
  const btImportar = h('button', { class: 'primario', disabled: true, onclick: () => enviar(true) }, '2. Importar');
  modo.addEventListener('change', () => { validado = null; btImportar.disabled = true; relatorio.replaceChildren(); });

  async function escolher(f) {
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) { toast('Envie um arquivo .xlsx (no Google Sheets: Arquivo › Fazer download › .xlsx).', 'erro'); return; }
    if (f.size > 10_000_000) { toast('Arquivo maior que 10 MB.', 'erro'); return; }
    arquivo = f; base64 = await paraBase64(f); validado = null;
    nomeArq.textContent = `${f.name} · ${(f.size / 1024).toFixed(0)} KB`;
    btValidar.disabled = false; btImportar.disabled = true; relatorio.replaceChildren();
  }
  async function enviar(aplicar) {
    const bt = aplicar ? btImportar : btValidar;
    bt.disabled = true; relatorio.replaceChildren(h('div', { class: 'carregando' }, aplicar ? 'Importando…' : 'Validando…'));
    try {
      const r = await post('/api/importacao', { modo: modo.value, arquivo: base64, aplicar });
      relatorio.replaceChildren(mostrarRelatorio(r, aplicar));
      validado = !aplicar && !r.erros.length ? arquivo : null;
      btImportar.disabled = !validado;
      if (r.aplicado) {
        toast('Importação concluída');
        empreendimentosMudaram(r.empreendimento_id);
        arquivo = base64 = null; nomeArq.textContent = 'Nenhum arquivo escolhido'; btValidar.disabled = true;
      }
    } catch (e) { relatorio.replaceChildren(h('div', { class: 'aviso bad' }, e.message)); }
    finally { btValidar.disabled = !arquivo; }
  }

  return h('div', { class: 'grade-2' },
    h('section', { class: 'bloco' }, h('h3', {}, 'Baixar a planilha'),
      h('p', { class: 'sub' }, 'Uma aba por assunto: empreendimento, corretores, plantas, tabela de preços, unidades (com a situação comercial), clientes, áreas comuns e armários. A aba Instruções explica cada coluna.'),
      h('div', { class: 'acoes' },
        h('a', { class: 'botao', href: `/api/importacao/modelo?emp=${estado.emp}` }, '⬇ Modelo em branco (com exemplos)'),
        h('a', { class: 'botao', href: `/api/importacao/modelo?emp=${estado.emp}&preenchido=1` }, '⬇ Dados atuais deste empreendimento')),
      h('p', { class: 'sub' }, 'Para corrigir em massa: baixe os dados atuais, edite e importe de volta. Linhas que não mudaram não alteram nada.'),
      h('h3', {}, 'Regras'),
      h('ul', { class: 'regras' },
        h('li', {}, 'Nada é gravado enquanto houver erro: primeiro valide, depois importe.'),
        h('li', {}, 'Unidades, plantas, áreas e locais são atualizados pelo código; clientes pelo telefone; corretores pelo e-mail.'),
        h('li', {}, 'Reservada ou Vendida cria a reserva (7 dias) ou a venda com o comprador como morador titular.'),
        h('li', {}, 'Unidades já reservadas ou vendidas no sistema não mudam de situação pela planilha.'),
        h('li', {}, 'Corretores novos recebem senha provisória, mostrada uma única vez no relatório.'))),
    h('section', { class: 'bloco' }, h('h3', {}, 'Enviar a planilha preenchida'),
      h('label', {}, h('span', { class: 'sub' }, 'Destino'), modo),
      zona,
      h('div', { class: 'acoes' }, btValidar, btImportar),
      relatorio));
}

function mostrarRelatorio(r, aplicar) {
  const linhasResumo = Object.entries(r.resumo);
  const titulo = r.aplicado ? h('div', { class: 'aviso ok' }, '✓ Importação gravada.')
    : r.erros.length ? h('div', { class: 'aviso bad' }, `${r.erros.length} erro(s): corrija a planilha e valide de novo. Nada foi gravado.`)
      : h('div', { class: 'aviso ok' }, '✓ Planilha válida. Confira o resumo e clique em Importar.');
  return h('div', { class: 'relatorio' }, titulo,
    linhasResumo.length ? h('table', { class: 'tabela compacta' }, h('thead', {}, h('tr', {}, ['Aba', aplicar ? 'Criados' : 'A criar', aplicar ? 'Atualizados' : 'A atualizar'].map((t) => h('th', {}, t)))),
      h('tbody', {}, linhasResumo.map(([aba, x]) => h('tr', {}, h('td', {}, aba), h('td', { class: 'num' }, x.criados), h('td', { class: 'num' }, x.atualizados))))) : null,
    r.erros.length ? h('div', {}, h('h4', {}, 'Erros'), h('table', { class: 'tabela compacta' }, h('thead', {}, h('tr', {}, ['Aba', 'Linha', 'Problema'].map((t) => h('th', {}, t)))),
      h('tbody', {}, r.erros.slice(0, 300).map((e) => h('tr', {}, h('td', {}, e.aba), h('td', { class: 'num' }, e.linha || '—'), h('td', {}, e.msg)))))) : null,
    r.avisos.length ? h('details', { open: r.avisos.length < 6 }, h('summary', {}, `${r.avisos.length} aviso(s)`), h('ul', {}, r.avisos.map((a) => h('li', {}, `${a.aba}, linha ${a.linha}: ${a.msg}`)))) : null,
    r.senhas.length ? h('div', { class: 'aviso warn' }, h('strong', {}, 'Senhas provisórias dos corretores novos (anote agora, não aparecem de novo):'),
      h('ul', {}, r.senhas.map((s) => h('li', {}, `${s.email}: `, h('code', { class: 'senha-provisoria' }, s.senha))))) : null);
}
