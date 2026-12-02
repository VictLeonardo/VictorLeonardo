import { h, fmt, chip, tag, modal, formulario, toast, vazio, whatsapp, baixar, STATUS, gradeTorres } from '../ui.js';
import { estado, get, post, patch, pode, simular } from '../api.js';
import { Predio, FonteProcedural, CORES_STATUS } from '../predio.js';
import { fichaMorador, painelCondominio } from './condominio.js';

const ETAPAS = [['novo', 'Novo contato'], ['visita', 'Visita agendada'], ['proposta', 'Proposta'], ['reserva', 'Reserva'], ['perdido', 'Perdido']];
const ROTULO_ETAPA = Object.fromEntries([...ETAPAS, ['comprador', 'Comprador']]);
const ORIGENS = ['Site', 'Instagram', 'Portal imobiliário', 'Indicação', 'Plantão de vendas', 'Facebook', 'WhatsApp'];
const STATUS_PROPOSTA = { aguardando_aprovacao: ['Aguarda aprovação', 'warn'], enviada: ['Enviada', 'info'], em_analise: ['Em análise', 'info'], aceita: ['Aceita', 'ok'], recusada: ['Recusada', 'bad'], expirada: ['Expirada', 'mute'] };

let corretoresCache = null;
const corretores = async () => (corretoresCache ||= await get('/api/corretores'));

// ===================================================================== Espelho 3D
export const espelhoCondominio = (el, args) => espelho(el, args, 'condominio');

export async function espelho(el, args, modoInicial) {
  const podeVendas = pode('vendas.ver'), podeCond = pode('condominio.ver');
  let modo = modoInicial || (podeVendas ? 'vendas' : 'condominio');
  let sub = null, filtroPlanta = '', dados, selecionada = null;
  const base = modoInicial ? 'condominio' : 'espelho';

  async function carregar() {
    if (podeVendas) dados = await get('/api/espelho');
    else { const c = await get('/api/condominio'); dados = { empreendimento: c.empreendimento, torres: c.torres, unidades: c.unidades, plantas: [] }; }
  }
  await carregar();
  const emp = dados.empreendimento;

  // Uma sequência de imagens por torre (renders reais: uma pasta por torre). O prédio mostra uma torre por vez.
  const fontes = new Map();
  const fonteDe = (t) => {
    const k = `${t.id}:${t.andares}x${t.unidades_por_andar}`;
    if (!fontes.has(k)) fontes.set(k, new FonteProcedural({ andares: t.andares, colunas: t.unidades_por_andar }));
    return fontes.get(k);
  };
  let torreAtual = dados.torres[0]?.id;
  const torre = () => dados.torres.find((t) => t.id === torreAtual) || dados.torres[0];
  const palco = h('div', { class: 'palco' });
  const predio = new Predio(palco, { fonte: fonteDe(torre()), aoSelecionar: (u) => { location.hash = `#/${base}/${u.numero}`; } });
  const botoesTorre = h('div', { class: 'segmentado', role: 'tablist', 'aria-label': 'Torre' });
  const painel = h('aside', { class: 'painel-lateral', 'aria-live': 'polite' });
  const legenda = h('div', { class: 'legenda' });

  const botoesModo = h('div', { class: 'segmentado', role: 'tablist' });
  const subfiltros = h('div', { class: 'segmentado pequeno' });
  function montarTorres() {
    botoesTorre.replaceChildren(...(dados.torres.length > 1 ? dados.torres.map((t) => h('button', { class: t.id === torreAtual ? 'on' : '', role: 'tab', 'aria-selected': t.id === torreAtual, title: t.nome,
      onclick: () => { if (selecionada && selecionada.torre_id !== t.id) location.hash = `#/${base}`; torreAtual = t.id; atualizar(); } }, t.nome)) : []));
  }
  function montarModo() {
    botoesModo.replaceChildren(...[
      podeVendas ? h('button', { class: modo === 'vendas' ? 'on' : '', role: 'tab', 'aria-selected': modo === 'vendas', onclick: () => { modo = 'vendas'; sub = null; atualizar(); } }, '💎 Vendas') : null,
      podeCond ? h('button', { class: modo === 'condominio' ? 'on' : '', role: 'tab', 'aria-selected': modo === 'condominio', onclick: () => { modo = 'condominio'; atualizar(); } }, '🏛️ Condomínio') : null].filter(Boolean));
    subfiltros.replaceChildren(...(modo === 'condominio' ? [['encomendas', '📦 Encomendas'], ['chamados', '🔧 Chamados'], ['financeiro', '💳 Financeiro']].map(([k, t]) =>
      h('button', { class: sub === k ? 'on' : '', onclick: () => { sub = sub === k ? null : k; atualizar(); } }, t)) : []));
  }
  const selPlanta = h('select', { 'aria-label': 'Filtrar por planta', onchange: (e) => { filtroPlanta = e.target.value; atualizar(); } },
    h('option', { value: '' }, 'Todas as plantas'), dados.plantas.map((p) => h('option', { value: p.codigo }, `Planta ${p.codigo} · ${p.nome} · ${p.area} m²`)));

  const btn = (ic, titulo, fn) => h('button', { class: 'icone', title: titulo, 'aria-label': titulo, onclick: fn }, ic);
  const zoomTxt = h('span', { class: 'zoom' }, '100%');
  const camera = h('div', { class: 'barra vertical esquerda' },
    btn('⟲', 'Frente', () => predio.irPara(0)), btn('◧', 'Lado direito', () => predio.irPara(90)), btn('⟳', 'Fundos', () => predio.irPara(180)), btn('◨', 'Lado esquerdo', () => predio.irPara(270)),
    btn('＋', 'Aproximar', () => { predio.setZoom(predio.zoom * 1.15); zoomTxt.textContent = Math.round(predio.zoom * 100) + '%'; }),
    btn('－', 'Afastar', () => { predio.setZoom(predio.zoom / 1.15); zoomTxt.textContent = Math.round(predio.zoom * 100) + '%'; }), zoomTxt);
  const ferramentas = h('div', { class: 'barra vertical direita' },
    btn('↻', 'Girar automaticamente', (e) => e.currentTarget.classList.toggle('on', predio.alternarGiro())),
    btn('🎨', 'Mostrar/ocultar cores', () => predio.alternarCores()),
    btn('🌓', 'Dia/noite', () => predio.alternarPeriodo()),
    btn('📷', 'Salvar imagem', () => predio.salvarImagem(`${emp.nome}${dados.torres.length > 1 ? ' - ' + torre().nome : ''}.png`)),
    btn('⌖', 'Centralizar', () => { predio.setZoom(1); predio.irPara(0); zoomTxt.textContent = '100%'; }),
    btn('⛶', 'Tela cheia', () => (document.fullscreenElement ? document.exitFullscreen() : visor.requestFullscreen())));

  const visor = h('div', { class: 'visor' },
    h('div', { class: 'visor-topo' }, botoesModo, subfiltros, botoesTorre, h('div', { class: 'espaco' }), selPlanta),
    palco, camera, ferramentas, legenda);
  el.replaceChildren(h('div', { class: 'espelho' }, visor, painel));

  function atualizar() {
    const numero = args[0];
    selecionada = numero ? dados.unidades.find((u) => u.numero === numero) : null;
    if (selecionada) torreAtual = selecionada.torre_id;
    if (!dados.torres.some((t) => t.id === torreAtual)) torreAtual = dados.torres[0]?.id;
    montarModo();
    montarTorres();
    selPlanta.hidden = !podeVendas || modo !== 'vendas';
    if (torre()) predio.setFonte(fonteDe(torre()));
    predio.setModo(modo, sub);
    predio.setFiltro((u) => !filtroPlanta || u.planta_codigo === filtroPlanta);
    const daTorre = dados.unidades.filter((u) => u.torre_id === torreAtual);
    predio.setUnidades(daTorre);
    const cont = (f) => daTorre.filter(f).length;
    legenda.replaceChildren(...(modo === 'vendas'
      ? Object.entries(STATUS).map(([k, s]) => h('span', {}, h('i', { style: { background: `rgb(${CORES_STATUS[k]})` } }), `${s.rotulo} ${cont((u) => u.status === k)}`))
      : [['Com morador', (u) => u.habitada, '#ffd680'], ['Encomendas', (u) => u.encomendas, '#60a5fa', (u) => u.encomendas], ['Chamados', (u) => u.chamados, '#f97316', (u) => u.chamados], ['Em atraso', (u) => u.atraso, '#ef4444']]
        .map(([t, f, c, soma]) => h('span', {}, h('i', { style: { background: c } }), `${t} ${soma ? daTorre.reduce((s, u) => s + (soma(u) || 0), 0) : cont(f)}`))));
    if (dados.torres.length > 1) legenda.prepend(h('strong', {}, torre().nome));
    predio.setSelecionada(selecionada?.id ?? null);
    if (selecionada) predio.mostrarUnidade(selecionada);
    renderPainel();
  }

  async function renderPainel() {
    if (!selecionada) {
      painel.replaceChildren(modo === 'vendas' ? painelEmpreendimento(dados, base) : await painelCondominio(base));
      return;
    }
    painel.replaceChildren(h('div', { class: 'carregando' }, 'Carregando…'));
    const f = await get(`/api/unidades/${selecionada.id}`);
    painel.replaceChildren(fichaUnidade(f, { base, recarregar }));
  }

  async function recarregar() { await carregar(); atualizar(); }
  atualizar();
  if (!args[0]) predio.irPara(0);

  return {
    destruir: () => predio.destruir(),
    aoMudar: async (m) => { if (['unidade', 'encomenda', 'chamado', 'conta'].includes(m.tipo)) await recarregar(); },
  };
}

function painelEmpreendimento(d, base) {
  const us = d.unidades, emp = d.empreendimento;
  if (!us.length) return h('div', {}, h('h2', {}, emp.nome), h('p', { class: 'sub' }, 'Este empreendimento ainda não tem unidades.'),
    pode('cadastros') ? h('div', { class: 'acoes' }, h('a', { class: 'botao primario', href: '#/cadastros/unidades' }, 'Cadastrar unidades'), h('a', { class: 'botao', href: '#/cadastros/importacao' }, 'Importar planilha')) : null);
  const cont = (s) => us.filter((u) => u.status === s).length;
  const vgv = us.reduce((s, u) => s + (u.preco || 0), 0);
  const vendido = us.filter((u) => u.status === 'vendido').reduce((s, u) => s + (u.preco || 0), 0);
  const habitadas = us.filter((u) => u.habitada).length;
  return h('div', {},
    h('h2', {}, emp.nome), h('p', { class: 'sub' }, [emp.bairro, emp.situacao, emp.entrega && 'entrega ' + fmt.mes(emp.entrega), d.torres.length > 1 && `${d.torres.length} torres`].filter(Boolean).join(' · ')),
    h('div', { class: 'cartoes dois' },
      cartao('Famílias morando', `${habitadas} de ${us.length}`),
      cartao('VGV', fmt.mi(vgv)),
      cartao('Vendido (tabela)', `${fmt.mi(vendido)} · ${fmt.pct(vgv ? vendido / vgv : 0)}`),
      cartao('Unidades', `${us.length} · ${cont('disponivel')} disponíveis`)),
    h('div', { class: 'barra-progresso', role: 'img', 'aria-label': 'Distribuição por status' },
      Object.keys(STATUS).map((k) => h('span', { class: `seg ${STATUS[k].cls}`, style: { width: `${(cont(k) / us.length) * 100}%` }, title: `${STATUS[k].rotulo}: ${cont(k)}` }))),
    h('h3', {}, 'Espelho de vendas'),
    gradeTorres(d.torres, us, (u, texto) => h('a', { href: `#/${base}/${u.numero}`, class: `celula ${STATUS[u.status].cls}`, title: `Apto ${u.numero} · ${STATUS[u.status].rotulo}` }, texto, h('small', {}, STATUS[u.status].simbolo))),
    h('div', { class: 'acoes' },
      h('a', { class: 'botao', href: '#/unidades' }, '☰ Tabela de unidades'),
      h('button', { onclick: () => exportarEspelho(d) }, '⬇ Exportar espelho')));
}

function exportarEspelho(d) {
  const linhas = [['Apto', 'Torre', 'Andar', 'Planta', 'Área', 'Vista', 'Preço', 'R$/m²', 'Status', 'Cliente/Morador'].join(';'),
    ...d.unidades.map((u) => [u.numero, u.torre_nome, u.andar, u.planta_codigo, u.area, u.vista, u.preco, u.preco_m2, STATUS[u.status].rotulo, u.morador || u.reservado_para || ''].join(';'))];
  baixar(`espelho-${d.empreendimento.nome}-${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + linhas.join('\n'), 'text/csv');
}

const cartao = (rotulo, valor, extra) => h('div', { class: 'cartao' }, h('small', {}, rotulo), h('strong', {}, valor), extra ? h('span', { class: 'extra' }, extra) : null);

// ===================================================================== Ficha da unidade
export function fichaUnidade(f, { base, recarregar }) {
  const u = f.unidade, p = f.planta;
  const cab = h('div', { class: 'ficha-cab' },
    h('a', { href: `#/${base}`, class: 'voltar' }, '← Empreendimento'),
    h('h2', {}, `Apto ${u.numero} `, chip(u.status)),
    h('p', { class: 'sub' }, `${u.numero !== u.numero_torre ? u.torre_nome + ' · ' : ''}Planta ${p.codigo} · ${p.nome} · ${p.area} m² · ${u.andar}º andar · ${u.vista}`));

  if (u.status === 'vendido' && f.pessoas && pode('condominio.ver')) return h('div', {}, cab, fichaMorador(f, recarregar));

  const dadosUnidade = h('div', {},
    u.preco ? h('div', { class: 'preco' }, h('strong', {}, fmt.brl0(u.preco)), h('small', {}, ` · ${fmt.brl0(u.preco_m2)}/m²`)) : null,
    h('div', { class: 'cartoes quatro' }, cartao('Quartos', p.quartos), cartao('Suítes', p.suites), cartao('Vagas', p.vagas), cartao('Área', `${p.area} m²`)),
    plantaInterativa(p, u));

  const operar = pode('vendas.operar');
  const textoWpp = `Olá! Segue o Apto ${u.numero} (${p.nome}, ${p.area} m², ${u.andar}º andar, ${u.vista}). Valor de tabela: ${fmt.brl0(u.preco)}. Condições: entrada de 20%, 36 parcelas até as chaves e saldo financiado.`;
  const blocos = [cab];

  if (u.status === 'disponivel') {
    blocos.push(dadosUnidade, operar ? h('div', { class: 'acoes coluna' },
      h('button', { class: 'primario', onclick: () => modalProposta({ unidade: u, recarregar }) }, '📝 Gerar proposta'),
      h('button', { onclick: () => modalReservar(u, recarregar) }, '🔒 Reservar'),
      pode('vendas.gerir') ? h('button', { onclick: () => modalBloquear(u, recarregar) }, '⊘ Bloquear para venda') : null,
      h('a', { class: 'botao', href: whatsapp('', textoWpp), target: '_blank', rel: 'noopener' }, '💬 Enviar ao cliente')) : null);
  } else if (u.status === 'reservado' && f.reserva) {
    const r = f.reserva;
    blocos.push(h('div', { class: 'aviso warn' }, `⏳ Reservado para ${r.cliente} · Corretor(a) ${r.corretor || '—'} · criada ${fmt.rel(r.criado_em)} · vence ${fmt.rel(r.expira_em)}`, r.prorrogacoes ? ` · ${r.prorrogacoes} prorrogação(ões)` : ''),
      dadosUnidade, operar ? h('div', { class: 'acoes coluna' },
        h('button', { class: 'primario', onclick: () => confirmar(`Fechar a venda do Apto ${u.numero} para ${r.cliente}?`, async () => { await post(`/api/unidades/${u.id}/vender`); toast('Venda fechada! 🎉'); recarregar(); }) }, '✅ Fechar venda'),
        h('button', { onclick: async () => { await post(`/api/reservas/${r.id}/prorrogar`); toast('Reserva prorrogada em 48 h'); recarregar(); } }, '+48 h'),
        h('button', { onclick: () => confirmar('Cancelar a reserva? A unidade volta a ficar disponível.', async () => { await post(`/api/reservas/${r.id}/cancelar`, {}); toast('Reserva cancelada'); recarregar(); }) }, 'Cancelar reserva'),
        h('button', { onclick: () => modalProposta({ unidade: u, clienteId: r.cliente_id, recarregar }) }, '📝 Gerar proposta')) : null);
  } else if (u.status === 'bloqueado') {
    blocos.push(h('div', { class: 'aviso mute' }, `⊘ Bloqueada: ${u.bloqueio_motivo}`), dadosUnidade,
      pode('vendas.gerir') ? h('div', { class: 'acoes' }, h('button', { onclick: async () => { await post(`/api/unidades/${u.id}/liberar`); toast('Unidade liberada'); recarregar(); } }, 'Liberar para venda')) : null);
  } else {
    blocos.push(f.venda ? h('div', { class: 'aviso ok' }, `🔑 Vendida para ${f.venda.cliente} em ${fmt.data(f.venda.data)} por ${fmt.brl0(f.venda.valor)} · ${f.venda.corretor || ''}`) : null, dadosUnidade);
  }
  if (f.propostas?.length) blocos.push(h('h3', {}, 'Propostas desta unidade'), h('ul', { class: 'lista' }, f.propostas.map((x) => h('li', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); verProposta(x.id); } }, x.numero), ` · ${x.cliente} · ${fmt.brl0(x.valor_final)} `, statusProposta(x.status)))));
  return h('div', {}, ...blocos);
}

/** Planta interativa: ambientes proporcionais à área, clicáveis (prévia do "apartamento em 3D"). */
function plantaInterativa(p, u) {
  const amb = p.ambientes || [];
  const total = amb.reduce((s, a) => s + a.m2, 0);
  const info = h('div', { class: 'planta-info' }, `Área privativa ${p.area} m² (inclui circulação e paredes). Clique num ambiente.`);
  const cores = ['#0ea5e9', '#14b8a6', '#22c55e', '#84cc16', '#eab308', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#6366f1'];
  const caixa = h('div', { class: 'planta', role: 'list', 'aria-label': `Ambientes do Apto ${u.numero}` },
    amb.map((a, i) => h('button', { class: 'ambiente', role: 'listitem', style: { flexGrow: a.m2, flexBasis: `${(a.m2 / total) * 300}%`, background: cores[i % cores.length] },
      onclick: (e) => { caixa.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); e.currentTarget.classList.add('on'); info.textContent = `${a.nome}: ${a.m2.toLocaleString('pt-BR')} m²`; } },
      h('span', {}, a.nome), h('small', {}, `${a.m2.toLocaleString('pt-BR')} m²`))));
  return h('details', { class: 'bloco' }, h('summary', {}, '🧊 Planta e ambientes'), caixa, info);
}

export function confirmar(msg, acao) {
  modal('Confirmar', (fechar) => h('div', {}, h('p', {}, msg), h('div', { class: 'acoes' }, h('button', { onclick: fechar }, 'Voltar'),
    h('button', { class: 'primario', onclick: async (e) => { e.target.disabled = true; try { await acao(); fechar(); } catch (err) { toast(err.message, 'erro'); e.target.disabled = false; } } }, 'Confirmar'))));
}

function modalBloquear(u, recarregar) {
  modal(`Bloquear Apto ${u.numero}`, (fechar) => formulario([{ nome: 'motivo', rotulo: 'Motivo do bloqueio', obrig: true, placeholder: 'Ex.: permuta com o terreno, reservada à diretoria' }],
    { rotulo: 'Bloquear', fechar, enviar: async (v) => { await post(`/api/unidades/${u.id}/bloquear`, v); toast('Unidade bloqueada'); fechar(); recarregar(); } }));
}

async function opcoesClientes(incluirId) {
  const cs = await get('/api/clientes');
  return [['', '+ Novo cliente…'], ...cs.filter((c) => !['comprador', 'perdido'].includes(c.etapa) || c.id === incluirId).map((c) => [c.id, `${c.nome} · ${ROTULO_ETAPA[c.etapa]}`])];
}

async function camposCliente(clienteId) {
  const cor = await corretores();
  return [
    { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'select', opcoes: await opcoesClientes(clienteId), valor: clienteId || '' },
    { nome: 'novo_cliente_nome', rotulo: 'Nome do novo cliente', mostrarSe: (v) => !v.cliente_id },
    { nome: 'telefone', rotulo: 'Telefone', mostrarSe: (v) => !v.cliente_id },
    ...(estado.me.usuario.papel !== 'corretor' ? [{ nome: 'corretor_id', rotulo: 'Corretor(a)', tipo: 'select', opcoes: cor.map((c) => [c.id, c.nome]) }] : []),
  ];
}

export async function modalReservar(u, recarregar, clienteId) {
  const campos = [...await camposCliente(clienteId), { nome: 'horas', rotulo: 'Validade', tipo: 'select', opcoes: [['48', '48 horas'], ['72', '72 horas'], ['168', '7 dias']], valor: '72' }];
  modal(`Reservar Apto ${u.numero}`, (fechar) => formulario(campos, {
    rotulo: '🔒 Confirmar reserva', fechar,
    enviar: async (v) => { await post(`/api/unidades/${u.id}/reservar`, limpar(v)); toast(`Apto ${u.numero} reservado`); fechar(); recarregar?.(); },
  }));
}
const limpar = (v) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '' && x !== null));

export async function modalProposta({ unidade, clienteId, recarregar }) {
  const us = (await get('/api/unidades')).filter((x) => x.status === 'disponivel' || x.id === unidade?.id);
  const resumo = h('div', { class: 'resumo-simulacao' });
  const campos = [
    { nome: 'unidade_id', rotulo: 'Unidade', tipo: 'select', opcoes: us.map((x) => [x.id, `Apto ${x.numero} · ${x.planta_codigo} · ${fmt.brl0(x.preco)}`]), valor: unidade?.id },
    ...await camposCliente(clienteId),
    { nome: 'desconto_pct', rotulo: 'Desconto (%)', tipo: 'number', valor: 0, min: 0, max: 50, step: 0.5, ajuda: `Sua alçada: até ${estado.me.alcada_desconto}% sem aprovação.` },
    { nome: 'entrada_pct', rotulo: 'Entrada (%)', tipo: 'number', valor: 20, min: 0, max: 100, step: 1 },
    { nome: 'parcelas', rotulo: 'Parcelas mensais até as chaves', tipo: 'number', valor: 36, min: 1, max: 120, step: 1 },
    { nome: 'forma_saldo', rotulo: 'Saldo', tipo: 'select', opcoes: [['financiamento', 'Financiamento bancário'], ['direto', 'Direto com a construtora']] },
  ];
  modal('Gerar proposta', (fechar) => formulario(campos, {
    rotulo: 'Gerar proposta', fechar, extra: resumo,
    aoMudar: (v) => {
      const x = us.find((y) => String(y.id) === String(v.unidade_id));
      if (!x) return;
      const s = simular(x.preco, Number(v.desconto_pct || 0), Number(v.entrada_pct || 0), Math.max(1, Number(v.parcelas || 1)));
      const acima = Number(v.desconto_pct) > estado.me.alcada_desconto;
      resumo.replaceChildren(...[
        linhaResumo('Valor de tabela', fmt.brl(x.preco)), linhaResumo('Valor final', fmt.brl(s.valorFinal), true), linhaResumo('Entrada', fmt.brl(s.entrada)),
        linhaResumo(`${s.parcelas}× mensais (15% do saldo)`, fmt.brl(s.parcela)), linhaResumo(v.forma_saldo === 'direto' ? 'Saldo direto' : 'Financiamento', fmt.brl(s.saldo)),
        acima ? h('div', { class: 'aviso warn' }, 'Desconto acima da sua alçada: a proposta vai para aprovação do gestor.') : null].filter(Boolean));
    },
    enviar: async (v) => {
      const r = await post('/api/propostas', { ...limpar(v), desconto_pct: Number(v.desconto_pct), entrada_pct: Number(v.entrada_pct), parcelas: Number(v.parcelas) });
      toast(`Proposta ${r.numero} criada${r.status === 'aguardando_aprovacao' ? ' · aguardando aprovação' : ''}`);
      fechar(); recarregar?.(); verProposta(r.id);
    },
  }), { largura: 560 });
}
const linhaResumo = (k, v, forte) => h('div', { class: 'linha' }, h('span', {}, k), forte ? h('strong', {}, v) : h('span', {}, v));

export async function verProposta(id) {
  const d = await get(`/api/propostas/${id}`);
  const p = d.proposta, u = d.unidade, s = d.simulacao;
  const texto = `Proposta ${p.numero} · ${d.empreendimento.nome} · Apto ${u.numero}\nValor: ${fmt.brl(s.valorFinal)}\nEntrada: ${fmt.brl(s.entrada)}\n${s.parcelas}× de ${fmt.brl(s.parcela)}\nSaldo (${p.forma_saldo === 'direto' ? 'direto' : 'financiamento'}): ${fmt.brl(s.saldo)}\nVálida até ${fmt.data(p.validade)}.`;
  modal(`Proposta ${p.numero}`, (fechar) => h('div', {},
    h('div', { class: 'doc-proposta', id: 'imprimir' },
      h('div', { class: 'doc-cab' }, h('strong', {}, d.empresa.nome), h('span', {}, `Emissão ${fmt.data(p.criado_em)} · validade ${fmt.data(p.validade)}`)),
      h('h2', {}, `Proposta comercial ${p.numero}`),
      h('p', {}, h('b', {}, 'Cliente: '), p.cliente.nome, p.cliente.telefone ? ` · ${p.cliente.telefone}` : '', h('br'), h('b', {}, 'Corretor(a): '), p.corretor || '—'),
      h('p', {}, h('b', {}, 'Imóvel: '), `${d.empreendimento.nome} · Apto ${u.numero} · ${u.andar}º andar · ${u.vista} · Planta ${u.planta_codigo} (${u.planta_nome}) · ${u.area} m² · ${u.vagas} vaga(s)`),
      h('table', { class: 'tabela compacta' }, h('tbody', {},
        [['Valor de tabela', fmt.brl(p.valor_tabela)], ['Desconto', `${p.desconto_pct}%`], ['Valor proposto', fmt.brl(s.valorFinal)], [`Entrada (${p.entrada_pct}%)`, fmt.brl(s.entrada)],
          [`${s.parcelas} parcelas mensais`, fmt.brl(s.parcela)], [`Saldo · ${p.forma_saldo === 'direto' ? 'direto com a construtora' : 'financiamento bancário'}`, fmt.brl(s.saldo)]]
          .map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', { class: 'num' }, b))))),
      h('p', { class: 'nota' }, 'Valores sujeitos à análise de crédito e à disponibilidade da unidade.'),
      h('p', {}, 'Status: ', statusProposta(p.status))),
    h('div', { class: 'acoes' },
      h('button', { onclick: () => window.print() }, '🖨️ Imprimir / PDF'),
      h('a', { class: 'botao', href: whatsapp(p.cliente.telefone, texto), target: '_blank', rel: 'noopener' }, '💬 Enviar no WhatsApp'),
      h('button', { class: 'primario', onclick: fechar }, 'Fechar'))), { largura: 680 });
}
const statusProposta = (s) => tag(...(STATUS_PROPOSTA[s] || [s]));

// ===================================================================== Visão geral
export async function geral(el) {
  const d = await get('/api/dashboard');
  const emp = estado.me.empreendimentos.find((e) => e.id === estado.emp);
  const max = Math.max(1, ...d.vendas_por_mes.map((m) => m.unidades));
  const maxF = Math.max(1, ...Object.values(d.funil));
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Visão geral'), h('p', { class: 'sub' }, `${emp?.nome} · ${new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })} · ${d.unidades} unidades`)),
      h('button', { onclick: () => baixar(`relatorio-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(d, null, 2)) }, '⬇ Exportar relatório')),
    h('div', { class: 'cartoes kpis' },
      cartao('VGV lançado', fmt.mi(d.vgv_lancado)),
      cartao('VGV vendido', fmt.mi(d.vgv_vendido), fmt.pct(d.pct_vendido)),
      cartao('Disponíveis', d.disponiveis, `${fmt.mi(d.estoque)} em estoque`),
      cartao('Reservas ativas', d.reservas_ativas, `${d.reservas_vencem_24h} vencem em 24 h`),
      cartao('Conversão', fmt.pct(d.conversao), 'leads → vendas')),
    h('div', { class: 'grade-2' },
      h('section', { class: 'bloco' }, h('h3', {}, 'Vendas por mês (unidades)'),
        h('div', { class: 'grafico-barras', role: 'img', 'aria-label': 'Vendas por mês: ' + d.vendas_por_mes.map((m) => `${fmt.mesCurto(m.mes)} ${m.unidades}`).join(', ') },
          d.vendas_por_mes.map((m) => h('div', { class: 'barra-col' }, h('span', { class: 'valor' }, m.unidades), h('div', { class: 'barra', style: { height: `${(m.unidades / max) * 100}%` } }), h('small', {}, fmt.mesCurto(m.mes)))))),
      h('section', { class: 'bloco' }, h('h3', {}, `Funil de clientes · ${d.em_atendimento} em atendimento`),
        ETAPAS.map(([k, t]) => h('div', { class: 'funil-linha' }, h('span', {}, t), h('div', { class: 'funil-barra' }, h('div', { class: k === 'perdido' ? 'perdido' : '', style: { width: `${(d.funil[k] / maxF) * 100}%` } })), h('strong', {}, d.funil[k])))),
      h('section', { class: 'bloco' }, h('h3', {}, 'Ranking de corretores (vendas)'),
        d.ranking.length ? h('ol', { class: 'ranking' }, d.ranking.map((r) => h('li', {}, h('span', {}, r.nome), h('strong', {}, r.n)))) : vazio('Sem vendas ainda.')),
      h('section', { class: 'bloco' }, h('h3', {}, 'Empreendimentos'),
        d.empreendimentos.map((e) => h('div', { class: 'emp-card' }, h('div', { class: 'linha' }, h('strong', {}, e.nome), h('span', {}, `${e.vendido}/${e.total} vendidas`)),
          h('div', { class: 'barra-progresso' }, ['vendido', 'reservado', 'bloqueado', 'disponivel'].map((k) => h('span', { class: `seg ${STATUS[k].cls}`, style: { width: `${(e[k] / Math.max(1, e.total)) * 100}%` } }))),
          h('small', {}, `${e.disponivel} disponíveis · ${e.reservado} reservadas · ${e.bloqueado} bloqueadas`)))))));
}

// ===================================================================== Unidades
export async function unidades(el) {
  const us = await get('/api/unidades');
  let filtro = 'todas', planta = '', busca = '', torre = '';
  const corpo = h('tbody');
  const chips = h('div', { class: 'chips' });
  const plantas = [...new Set(us.map((u) => u.planta_codigo))];
  const torres = [...new Map(us.map((u) => [u.torre_id, u.torre_nome])).entries()];
  const varias = torres.length > 1;
  function render() {
    chips.replaceChildren(...[['todas', 'Todas', us.length], ...Object.entries(STATUS).map(([k, s]) => [k, s.rotulo, us.filter((u) => u.status === k).length])]
      .map(([k, t, n]) => h('button', { class: `chip-btn ${filtro === k ? 'on' : ''}`, onclick: () => { filtro = k; render(); } }, `${t} ${n}`)));
    const b = busca.toLowerCase();
    const lista = us.filter((u) => (filtro === 'todas' || u.status === filtro) && (!planta || u.planta_codigo === planta) && (!torre || String(u.torre_id) === torre) && (!b || u.numero.toLowerCase().includes(b) || u.numero.includes(b) || (u.morador || u.reservado_para || '').toLowerCase().includes(b)));
    corpo.replaceChildren(...(lista.length ? lista.map((u) => h('tr', {},
      h('td', {}, h('strong', {}, u.numero)), varias ? h('td', {}, u.torre_nome) : null, h('td', {}, `${u.andar}º`), h('td', {}, u.planta_codigo), h('td', { class: 'num' }, `${u.area} m²`), h('td', {}, u.vista),
      h('td', { class: 'num' }, fmt.brl0(u.preco)), h('td', { class: 'num' }, fmt.brl0(u.preco_m2)), h('td', {}, chip(u.status)),
      h('td', {}, u.morador || u.reservado_para || (u.bloqueio_motivo ? `(${u.bloqueio_motivo})` : '—')),
      h('td', {}, h('a', { href: `#/espelho/${u.numero}` }, 'Ver no 3D →')))) : [h('tr', {}, h('td', { colspan: 10 }, vazio('Nenhuma unidade.')))]));
  }
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('h1', {}, 'Unidades')),
    h('div', { class: 'filtros' }, chips,
      varias ? h('select', { 'aria-label': 'Torre', onchange: (e) => { torre = e.target.value; render(); } }, h('option', { value: '' }, 'Todas as torres'), torres.map(([id, nome]) => h('option', { value: id }, nome))) : null,
      h('select', { 'aria-label': 'Planta', onchange: (e) => { planta = e.target.value; render(); } }, h('option', { value: '' }, 'Todas as plantas'), plantas.map((p) => h('option', { value: p }, `Planta ${p}`))),
      h('input', { type: 'search', placeholder: 'Buscar apto, morador…', 'aria-label': 'Buscar', oninput: (e) => { busca = e.target.value; render(); } })),
    h('div', { class: 'rolagem' }, h('table', { class: 'tabela' },
      h('thead', {}, h('tr', {}, ['Apto', varias && 'Torre', 'Andar', 'Planta', 'Área', 'Vista', 'Preço', 'R$/m²', 'Status', 'Cliente/Morador', ''].filter(Boolean).map((t) => h('th', {}, t)))), corpo))));
  render();
  return { aoMudar: (m) => m.tipo === 'unidade' && unidades(el) };
}

// ===================================================================== Clientes (CRM)
export async function clientes(el) {
  const lista = await get('/api/clientes');
  const ativos = lista.filter((c) => c.etapa !== 'comprador');
  const compradores = lista.filter((c) => c.etapa === 'comprador');
  const emAtendimento = ativos.filter((c) => c.etapa !== 'perdido').length;
  const recarregar = () => clientes(el);
  const operar = pode('vendas.operar');

  const colunas = ETAPAS.map(([k, t]) => {
    const cards = ativos.filter((c) => c.etapa === k);
    const col = h('section', { class: `kanban-col ${k}`, 'aria-label': t },
      h('header', {}, h('strong', {}, t), h('span', { class: 'badge' }, cards.length)),
      cards.map((c) => h('article', { class: 'card-cliente', draggable: operar ? 'true' : null, tabIndex: 0, ondragstart: (e) => e.dataTransfer.setData('text/plain', c.id),
        onclick: () => modalCliente(c.id, recarregar), onkeydown: (e) => e.key === 'Enter' && modalCliente(c.id, recarregar) },
        h('strong', {}, c.nome), h('small', {}, `${c.interesse || '—'}`),
        c.unidade_numero ? tag(`Apto ${c.unidade_numero}`, 'warn') : null,
        h('div', { class: 'card-rodape' }, h('span', {}, c.origem || '—'), h('span', { style: { color: c.corretor_cor || 'inherit' } }, c.corretor?.split(' ')[0] || ''), h('span', {}, fmt.rel(c.movido_em))),
        c.motivo_perda ? h('small', { class: 'motivo' }, c.motivo_perda) : null)));
    if (operar) {
      col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('alvo'); });
      col.addEventListener('dragleave', () => col.classList.remove('alvo'));
      col.addEventListener('drop', async (e) => {
        e.preventDefault(); col.classList.remove('alvo');
        const c = ativos.find((x) => String(x.id) === e.dataTransfer.getData('text/plain'));
        if (!c || c.etapa === k) return;
        moverEtapa(c, k, recarregar);
      });
    }
    return col;
  });

  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Clientes'), h('p', { class: 'sub' }, `${emAtendimento} clientes em atendimento · arraste os cartões entre as etapas`)),
      operar ? h('button', { class: 'primario', onclick: () => modalNovoCliente(recarregar) }, '+ Novo cliente') : null),
    h('div', { class: 'kanban' }, colunas),
    h('h2', {}, 'Moradores · clientes que já compraram'),
    compradores.length ? h('div', { class: 'rolagem' }, h('table', { class: 'tabela' }, h('thead', {}, h('tr', {}, ['Nome', 'Apto', 'Desde', 'Comprou com'].map((t) => h('th', {}, t)))),
      h('tbody', {}, compradores.map((c) => h('tr', {}, h('td', {}, c.nome), h('td', {}, h('a', { href: `#/espelho/${c.unidade_numero}` }, c.unidade_numero)), h('td', {}, fmt.data(c.movido_em)), h('td', {}, c.corretor || '—')))))) : vazio('Nenhum comprador ainda.')));
  return { aoMudar: (m) => ['cliente', 'unidade', 'proposta'].includes(m.tipo) && recarregar() };
}

async function moverEtapa(c, etapa, recarregar) {
  // Integridade: Reserva só com unidade reservada na mesma operação; Perdido exige motivo.
  if (etapa === 'reserva') {
    const us = (await get('/api/unidades')).filter((u) => u.status === 'disponivel');
    modal(`Reservar unidade para ${c.nome}`, (fechar) => formulario([
      { nome: 'unidade', rotulo: 'Unidade', tipo: 'select', opcoes: us.map((u) => [u.id, `Apto ${u.numero} · ${u.planta_codigo} · ${fmt.brl0(u.preco)}`]), obrig: true },
      { nome: 'horas', rotulo: 'Validade', tipo: 'select', opcoes: [['48', '48 horas'], ['72', '72 horas'], ['168', '7 dias']], valor: '72' }],
    { rotulo: '🔒 Reservar', fechar, enviar: async (v) => { await post(`/api/unidades/${v.unidade}/reservar`, { cliente_id: c.id, horas: Number(v.horas) }); toast('Unidade reservada e cliente movido para Reserva'); fechar(); recarregar(); } }));
    return;
  }
  if (c.etapa === 'reserva') { toast('Cancele a reserva da unidade (na ficha da unidade) antes de mudar a etapa.', 'erro'); return; }
  if (etapa === 'perdido') {
    modal(`Marcar ${c.nome} como perdido`, (fechar) => formulario([{ nome: 'motivo_perda', rotulo: 'Motivo da perda', tipo: 'select', obrig: true, opcoes: ['', 'Comprou em outro empreendimento', 'Sem crédito aprovado', 'Preço acima do orçamento', 'Desistiu da mudança', 'Sem retorno', 'Outro'] }],
      { rotulo: 'Confirmar', fechar, enviar: async (v) => { await patch(`/api/clientes/${c.id}`, { etapa, motivo_perda: v.motivo_perda }); fechar(); recarregar(); } }));
    return;
  }
  try { await patch(`/api/clientes/${c.id}`, { etapa }); recarregar(); } catch (e) { toast(e.message, 'erro'); }
}

async function modalNovoCliente(recarregar) {
  const cor = await corretores();
  modal('Novo cliente', (fechar) => formulario([
    { nome: 'nome', rotulo: 'Nome', obrig: true }, { nome: 'telefone', rotulo: 'Telefone', tipo: 'tel' },
    { nome: 'origem', rotulo: 'Origem', tipo: 'select', opcoes: ORIGENS }, { nome: 'interesse', rotulo: 'Interesse', tipo: 'select', opcoes: ['Planta A', 'Planta B', 'Indefinido'] },
    ...(estado.me.usuario.papel !== 'corretor' ? [{ nome: 'corretor_id', rotulo: 'Corretor(a)', tipo: 'select', opcoes: cor.map((c) => [c.id, c.nome]) }] : []),
  ], { rotulo: 'Salvar', fechar, enviar: async (v) => { await post('/api/clientes', limpar(v)); toast('Cliente criado'); fechar(); recarregar(); } }));
}

async function modalCliente(id, recarregar) {
  const { cliente: c, interacoes, propostas: ps } = await get(`/api/clientes/${id}`);
  const operar = pode('vendas.operar');
  modal(c.nome, (fechar) => {
    const anot = h('textarea', { rows: 3, placeholder: 'Preferências, objeções, próximos passos', disabled: !operar }, c.anotacoes || '');
    const nota = h('input', { placeholder: 'Registrar contato, visita, tarefa…', disabled: !operar });
    return h('div', {},
      h('p', { class: 'sub' }, `${c.origem || '—'} · ${ROTULO_ETAPA[c.etapa]} · ${fmt.rel(c.movido_em)}`),
      h('div', { class: 'cartoes dois' }, cartao('Telefone', c.telefone || '—'), cartao('Corretor(a)', c.corretor || '—'), cartao('Interesse', c.interesse || '—'), cartao('Unidade', c.unidade_numero ? `Apto ${c.unidade_numero}` : '—')),
      c.motivo_perda ? h('div', { class: 'aviso mute' }, `Motivo da perda: ${c.motivo_perda}`) : null,
      h('label', {}, h('span', {}, 'Anotações'), anot),
      h('h3', {}, 'Linha do tempo'),
      operar ? h('form', { class: 'linha-form', onsubmit: async (e) => { e.preventDefault(); if (!nota.value.trim()) return; await post(`/api/clientes/${c.id}/interacoes`, { texto: nota.value }); fechar(); modalCliente(id, recarregar); } }, nota, h('button', {}, 'Adicionar')) : null,
      h('ul', { class: 'timeline' }, interacoes.map((i) => h('li', {}, h('small', {}, `${fmt.dataHora(i.em)} · ${i.usuario || 'sistema'}`), h('span', {}, i.texto)))),
      ps.length ? h('div', {}, h('h3', {}, 'Propostas'), h('ul', { class: 'lista' }, ps.map((p) => h('li', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); verProposta(p.id); } }, p.numero), ` · Apto ${p.unidade_numero} · ${fmt.brl0(p.valor_final)} `, statusProposta(p.status))))) : null,
      h('div', { class: 'acoes' },
        h('a', { class: 'botao', href: whatsapp(c.telefone, `Olá, ${c.nome.split(' ')[0]}! Tudo bem?`), target: '_blank', rel: 'noopener', onclick: () => operar && post(`/api/clientes/${c.id}/interacoes`, { tipo: 'whatsapp', texto: 'Mensagem enviada pelo WhatsApp' }) }, '💬 WhatsApp'),
        operar && !['comprador', 'perdido'].includes(c.etapa) ? h('button', { onclick: () => { fechar(); modalProposta({ clienteId: c.id, recarregar }); } }, '📝 Proposta') : null,
        operar ? h('button', { class: 'primario', onclick: async () => { await patch(`/api/clientes/${c.id}`, { anotacoes: anot.value }); toast('Salvo'); fechar(); recarregar(); } }, 'Salvar') : null));
  }, { largura: 620 });
}

// ===================================================================== Propostas
export async function propostas(el) {
  const ps = await get('/api/propostas');
  const recarregar = () => propostas(el);
  const operar = pode('vendas.operar'), gerir = pode('vendas.gerir');
  const acao = (rotulo, fn) => h('button', { class: 'pequeno', onclick: async () => { try { await fn(); recarregar(); } catch (e) { toast(e.message, 'erro'); } } }, rotulo);
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Propostas'), h('p', { class: 'sub' }, `${ps.length} propostas · ${ps.filter((p) => p.status === 'aceita').length} aceita(s) · ${ps.filter((p) => p.status === 'aguardando_aprovacao').length} aguardando aprovação`)),
      operar ? h('button', { class: 'primario', onclick: () => modalProposta({ recarregar }) }, '+ Nova proposta') : null),
    ps.length ? h('div', { class: 'rolagem' }, h('table', { class: 'tabela' },
      h('thead', {}, h('tr', {}, ['Nº', 'Cliente', 'Apto', 'Valor', 'Desc.', 'Entrada', 'Corretor', 'Criada', 'Validade', 'Status', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, ps.map((p) => h('tr', {},
        h('td', {}, h('strong', {}, p.numero)), h('td', {}, p.cliente), h('td', {}, h('a', { href: `#/espelho/${p.unidade_numero}` }, p.unidade_numero)),
        h('td', { class: 'num' }, fmt.brl0(p.valor_final)), h('td', { class: 'num' }, `${p.desconto_pct}%`), h('td', { class: 'num' }, `${p.entrada_pct}%`),
        h('td', {}, p.corretor || '—'), h('td', {}, fmt.rel(p.criado_em)), h('td', {}, fmt.data(p.validade)), h('td', {}, statusProposta(p.status)),
        h('td', { class: 'acoes-linha' }, acao('Ver', () => verProposta(p.id)),
          gerir && p.status === 'aguardando_aprovacao' ? acao('Aprovar', () => post(`/api/propostas/${p.id}/aprovar`)) : null,
          operar && ['enviada', 'em_analise'].includes(p.status) ? acao('Aceitar', () => post(`/api/propostas/${p.id}/aceitar`).then(() => toast('Proposta aceita e unidade reservada'))) : null,
          operar && !['aceita', 'recusada', 'expirada'].includes(p.status) ? acao('Recusar', () => post(`/api/propostas/${p.id}/recusar`)) : null)))))) : vazio('Nenhuma proposta.')));
  return { aoMudar: (m) => ['proposta', 'unidade'].includes(m.tipo) && recarregar() };
}

// ===================================================================== Tabela de preços
export async function precos(el) {
  const [tabs, us] = await Promise.all([get('/api/precos'), get('/api/unidades')]);
  const ativa = tabs.find((t) => t.ativa) || tabs[0];
  const previa = h('div', { class: 'resumo-simulacao' });
  const proximo = new Date(); proximo.setMonth(proximo.getMonth() + 1);
  const form = formulario([
    { nome: 'competencia', rotulo: 'Competência (AAAA-MM)', valor: proximo.toISOString().slice(0, 7), obrig: true },
    { nome: 'base_m2', rotulo: 'Base por m² (1º andar, sem vista)', tipo: 'number', valor: ativa?.base_m2, step: 1, obrig: true },
    { nome: 'incremento_andar', rotulo: 'Incremento por andar (R$/m²)', tipo: 'number', valor: ativa?.incremento_andar, step: 1, obrig: true },
    { nome: 'agio_vista', rotulo: 'Ágio frente mar (R$/m²)', tipo: 'number', valor: ativa?.agio_vista, step: 1, obrig: true },
  ], {
    rotulo: 'Ativar nova tabela', extra: previa,
    aoMudar: (v) => {
      const estoque = us.filter((u) => ['disponivel', 'bloqueado'].includes(u.status));
      const novo = (u) => Math.round((u.area * (Number(v.base_m2) + Number(v.incremento_andar) * (u.andar - 1) + Number(v.agio_vista) * u.frente_mar)) / 1000) * 1000;
      const atual = estoque.reduce((s, u) => s + u.preco, 0), depois = estoque.reduce((s, u) => s + novo(u), 0);
      previa.replaceChildren(linhaResumo(`Estoque (${estoque.length} unidades) hoje`, fmt.brl0(atual)), linhaResumo('Estoque com a nova tabela', fmt.brl0(depois), true),
        linhaResumo('Variação', atual ? fmt.pct(depois / atual - 1, 1) : '—'), h('small', {}, 'Reservadas e vendidas mantêm o preço negociado.'));
    },
    enviar: async (v) => { const r = await post('/api/precos', v); toast(`Tabela ativada · ${r.reprecificadas} unidade(s) reprecificada(s)`); precos(el); },
  });
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Tabela de preços'), h('p', { class: 'sub' }, 'Preço = arredondado ao milhar de área × (base + incremento × (andar − 1) + ágio × frente mar)'))),
    h('div', { class: 'grade-2' },
      h('section', { class: 'bloco' }, h('h3', {}, 'Nova versão'), form),
      h('section', { class: 'bloco' }, h('h3', {}, 'Histórico de versões'),
        h('table', { class: 'tabela compacta' }, h('thead', {}, h('tr', {}, ['Competência', 'Base', '+/andar', 'Ágio', ''].map((t) => h('th', {}, t)))),
          h('tbody', {}, tabs.map((t) => h('tr', {}, h('td', {}, t.competencia), h('td', { class: 'num' }, fmt.brl0(t.base_m2)), h('td', { class: 'num' }, fmt.brl0(t.incremento_andar)), h('td', { class: 'num' }, fmt.brl0(t.agio_vista)), h('td', {}, t.ativa ? tag('Ativa', 'ok') : '')))))))));
}
