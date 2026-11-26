import { h, fmt, tag, modal, formulario, toast, vazio, whatsapp, baixar, iniciais } from '../ui.js';
import { estado, get, post, patch, del, pode } from '../api.js';

const TIPO_CONTA = { condominio: 'Condomínio', luz: 'Luz', agua: 'Água', gas: 'Gás' };
const AVISO = { nao_avisado: ['Não avisado', 'mute'], nao_visto: ['Aviso não visto', 'warn'], visto: ['Visto no app', 'ok'] };
const ICONE_LOCAL = { armario: '🗄️', sala: '📦', geladeira: '❄️', porteiro: '🧍' };
const LOJAS = ['Mercado Livre', 'Amazon', 'Shopee', 'Correios', 'Magalu', 'Loggi', 'Farmácia', 'Natura', 'Outra'];
const cartao = (rotulo, valor, extra) => h('div', { class: 'cartao' }, h('small', {}, rotulo), h('strong', {}, valor), extra ? h('span', { class: 'extra' }, extra) : null);
const statusChamado = (c) => c.status === 'concluido' ? tag('Concluído', 'ok') : c.fora_prazo ? tag(`Fora do prazo há ${c.horas_atraso} h`, 'bad') : tag(`Prazo ${fmt.rel(c.prazo_limite)}`, 'info');

// ===================================================================== Painel do condomínio (lateral do prédio)
export async function painelCondominio(base) {
  const c = await get('/api/condominio');
  const e = c.empreendimento;
  const andares = [...new Set(c.unidades.map((u) => u.andar))].sort((a, b) => b - a);
  const colunas = [...new Set(c.unidades.map((u) => u.coluna))].sort();
  return h('div', {},
    h('h2', {}, `Condomínio ${e.nome}`),
    h('p', { class: 'sub' }, `${e.entrega ? 'entregue em ' + fmt.mes(e.entrega) + ' · ' : ''}${e.sindico || 'sem síndico'} · ${c.habitadas} apartamentos com morador`),
    h('div', { class: 'cartoes tres' }, cartao('Portaria', `${c.volumes} volumes`), cartao('Chamados', c.chamados_ativos, `${c.chamados_fora_prazo} fora do prazo`), cartao('Atraso', fmt.brl(c.atraso_total), `${c.unidades_atraso} aptos`)),
    h('h3', {}, 'Mapa do condomínio'),
    h('div', { class: 'grade-espelho', style: { gridTemplateColumns: `auto repeat(${colunas.length}, 1fr)` } },
      andares.flatMap((a) => [h('span', { class: 'andar' }, `${a}º`), ...colunas.map((col) => {
        const u = c.unidades.find((x) => x.andar === a && x.coluna === col);
        return u ? h('a', { href: `#/${base}/${u.numero}`, class: `celula ${u.habitada ? 'morador' : 'vazia'}`, title: u.habitada ? `Apto ${u.numero} · ${u.morador}` : `Apto ${u.numero} · sem morador` },
          u.numero, h('small', {}, [u.encomendas && '📦', u.chamados && '🔧', u.atraso && '💸'].filter(Boolean).join(''))) : h('span');
      })])),
    lista('Encomendas por apartamento', '#/portaria', 'Portaria →', c.encomendas_por_apto.map((x) => [`Apto ${x.numero}`, x.morador, `${x.n} vol.`, `#/${base}/${x.numero}`])),
    lista('Chamados abertos', '#/chamados', 'Ver todos →', c.chamados.map((x) => [x.numero ? `Apto ${x.numero}` : 'Área comum', x.titulo, x.fora_prazo ? '⚠ fora do prazo' : x.status === 'andamento' ? 'em andamento' : 'aberto', x.numero ? `#/${base}/${x.numero}` : '#/chamados'])),
    lista('Contas em atraso', '#/financeiro', 'Financeiro →', c.atrasos.map((x) => [`Apto ${x.numero}`, x.morador, fmt.brl(x.valor), `#/${base}/${x.numero}`])));
}
function lista(titulo, link, rotulo, itens) {
  return h('section', { class: 'mini-lista' }, h('div', { class: 'linha' }, h('h3', {}, titulo), pode(link.slice(2)) || pode(link.slice(2) + '.ver') ? h('a', { href: link }, rotulo) : null),
    itens.length ? itens.map(([a, b, c, href]) => h('a', { href, class: 'item' }, h('strong', {}, a), h('span', {}, b), h('small', {}, c))) : vazio('Nada pendente.'));
}

// ===================================================================== Ficha da unidade habitada ("CRM do morador")
export function fichaMorador(f, recarregar) {
  const u = f.unidade;
  const tit = f.pessoas.find((p) => p.papel === 'Titular') || f.pessoas[0];
  const atrasadas = (f.contas || []).filter((c) => c.vencida);
  const compAtual = f.contas?.[0]?.competencia;
  const contasMes = (f.contas || []).filter((c) => c.competencia === compAtual);
  const anteriores = (f.contas || []).filter((c) => c.competencia !== compAtual);
  const txtMsg = h('textarea', { rows: 3 }, f.encomendas?.length
    ? `Olá, ${tit.nome.split(' ')[0]}! Há ${f.encomendas.length} encomenda(s) na portaria para o Apto ${u.numero}. Código de retirada: ${f.encomendas.map((e) => e.codigo_retirada).join(', ')}.`
    : `Olá, ${tit.nome.split(' ')[0]}! Aqui é a administração do condomínio.`);

  return h('div', { class: 'ficha-morador' },
    h('p', { class: 'sub' }, `🏠 ${u.andar}º andar · ${u.vista} · desde ${tit.desde ? fmt.mes(tit.desde) : '—'} `, tag(tit.vinculo === 'inquilino' ? 'Inquilino' : '🔑 Proprietário', 'info'), ' ',
      atrasadas.length ? tag(`${atrasadas.length} conta(s) em atraso`, 'bad') : tag('contas em dia', 'ok')),
    h('div', { class: 'titular' }, h('span', { class: 'avatar' }, iniciais(tit.nome)),
      h('div', {}, h('strong', {}, tit.nome), h('small', {}, `${tit.papel} · ${f.pessoas.length} morador(es) · ${f.pets.length} pet(s) · vaga ${u.vaga || '—'}`), h('small', {}, [tit.telefone, tit.email].filter(Boolean).join(' · '))),
      h('a', { class: 'botao', href: whatsapp(tit.telefone, `Olá, ${tit.nome.split(' ')[0]}!`), target: '_blank', rel: 'noopener' }, '💬')),
    h('div', { class: 'cartoes tres' },
      cartao('📦 Portaria', f.encomendas?.length ?? 0, f.encomendas?.[0]?.local || ''),
      cartao('🔧 Chamados', (f.chamados || []).filter((c) => c.status !== 'concluido').length, (f.chamados || []).some((c) => c.fora_prazo && c.status !== 'concluido') ? 'fora do prazo' : 'no prazo'),
      cartao('💸 Em atraso', fmt.brl(u.atraso))),

    secao('Encomendas na portaria', f.encomendas?.length ? f.encomendas.map((e) => h('div', { class: 'item-enc' },
      h('div', {}, h('strong', {}, `${e.loja || 'Encomenda'} · ${e.tipo || ''}`), h('small', {}, `${e.codigo} · ${ICONE_LOCAL[e.local] || ''} ${e.local} · chegou ${fmt.rel(e.chegada)} · para ${e.destinatario || '—'}`),
        h('small', {}, 'Código de retirada: ', h('b', {}, e.codigo_retirada), ' · ', tag(...AVISO[e.aviso]))),
      pode('portaria') ? h('div', { class: 'acoes-linha' }, h('button', { class: 'pequeno', onclick: () => avisar(e, tit) }, 'Avisar'), h('button', { class: 'pequeno', onclick: () => modalEntregar(e, recarregar) }, 'Entregar')) : null))
      : [vazio('Nenhuma encomenda aguardando.')]),

    secao('Chamados da unidade', [...(f.chamados || []).slice(0, 4).map((c) => h('div', { class: 'item-enc' }, h('div', {}, h('strong', {}, `${c.protocolo} · ${c.titulo}`), h('small', {}, `${c.categoria || ''} · ${c.responsavel || ''}`)), statusChamado(c))),
      pode('chamados') ? h('button', { class: 'pequeno', onclick: () => modalChamado(recarregar, u.id) }, '+ Abrir chamado') : null]),

    f.contas ? secao(`Contas do mês · ${compAtual ? fmt.mes(compAtual) : ''}`, [
      h('table', { class: 'tabela compacta' }, h('tbody', {}, contasMes.map((c) => h('tr', {}, h('td', {}, TIPO_CONTA[c.tipo], c.consumo ? h('small', {}, ` · ${c.consumo}`) : ''),
        h('td', { class: 'num' }, fmt.brl(c.valor_atualizado)), h('td', {}, c.pago_em ? tag(`pago ${fmt.data(c.pago_em)}`, 'ok') : c.vencida ? tag(`${c.dias_atraso} dias · venc. ${fmt.data(c.vencimento)}`, 'bad') : tag(`vence ${fmt.data(c.vencimento)}`, 'info')))))),
      anteriores.length ? h('details', {}, h('summary', {}, 'Meses anteriores'), h('table', { class: 'tabela compacta' }, h('tbody', {}, anteriores.map((c) => h('tr', {}, h('td', {}, `${fmt.mes(c.competencia)} · ${TIPO_CONTA[c.tipo]}`), h('td', { class: 'num' }, fmt.brl(c.valor_atualizado)), h('td', {}, c.pago_em ? tag('pago', 'ok') : tag(`${c.dias_atraso} dias`, 'bad'))))))) : null,
      pode('financeiro') ? h('button', { class: 'pequeno', onclick: () => quitacao(u.id) }, '📄 Declaração de quitação') : null]) : null,

    secao('Histórico da unidade', [h('ul', { class: 'timeline' }, (f.eventos || []).map((e) => h('li', {}, h('small', {}, fmt.data(e.data)), h('span', {}, e.descricao))))]),

    secao('Pessoas da unidade', [...f.pessoas.map((p) => h('div', { class: 'pessoa' }, h('span', { class: 'avatar pequeno' }, iniciais(p.nome)), h('div', {}, h('strong', {}, p.nome), h('small', {}, p.papel)),
      toggle('App', p.acesso_app, p.id, 'acesso_app'), toggle('Retira', p.pode_retirar, p.id, 'pode_retirar'))),
    ...f.pets.map((p) => h('div', { class: 'pessoa' }, h('span', { class: 'avatar pequeno' }, '🐾'), h('div', {}, h('strong', {}, p.nome), h('small', {}, p.especie)))),
    pode('moradores') ? h('button', { class: 'pequeno', onclick: () => modalPessoa(u.id, recarregar) }, '+ Adicionar pessoa') : null]),

    secao('Mensagem pronta para o WhatsApp', [txtMsg, h('div', { class: 'acoes' },
      h('button', { onclick: () => { navigator.clipboard?.writeText(txtMsg.value); toast('Copiado'); } }, 'Copiar'),
      h('button', { class: 'primario', onclick: () => window.open(whatsapp(tit.telefone, txtMsg.value), '_blank', 'noopener') }, '💬 Enviar no WhatsApp'))]));
}
const secao = (titulo, filhos) => h('section', { class: 'secao' }, h('h3', {}, titulo), filhos);
function toggle(rotulo, valor, pessoaId, campo) {
  const el = h('input', { type: 'checkbox', checked: !!valor, disabled: !pode('moradores'), onchange: async (e) => { try { await patch(`/api/pessoas/${pessoaId}`, { [campo]: e.target.checked }); toast('Autorização atualizada'); } catch (err) { e.target.checked = !e.target.checked; toast(err.message, 'erro'); } } });
  return h('label', { class: 'toggle' }, el, ` ${rotulo}`);
}

async function avisar(e, tit) {
  const r = await post(`/api/encomendas/${e.id}/avisar`);
  window.open(whatsapp(tit?.telefone, r.mensagem), '_blank', 'noopener');
  toast('Aviso registrado');
}

async function modalEntregar(e, recarregar) {
  const pessoas = (await get(`/api/unidades/${e.unidade_id}/pessoas`)).filter((p) => p.pode_retirar);
  modal(`Entregar ${e.codigo}`, (fechar) => formulario([
    { nome: 'pessoa_id', rotulo: 'Quem está retirando', tipo: 'select', obrig: true, opcoes: pessoas.map((p) => [p.id, `${p.nome} · ${p.papel}`]), ajuda: 'Só aparecem pessoas autorizadas a retirar.' },
    { nome: 'codigo', rotulo: 'Código de retirada (4 dígitos)', placeholder: '0000', ajuda: 'O morador vê o código e o QR no app.' },
    { nome: 'justificativa', rotulo: 'Sem código? Justificativa (obrigatória)', mostrarSe: (v) => !v.codigo },
  ], { rotulo: 'Confirmar entrega', fechar, enviar: async (v) => { await post(`/api/encomendas/${e.id}/entregar`, v); toast('Encomenda entregue'); fechar(); recarregar(); } }));
}

async function modalPessoa(unidadeId, recarregar) {
  modal('Adicionar pessoa', (fechar) => formulario([
    { nome: 'nome', rotulo: 'Nome', obrig: true }, { nome: 'papel', rotulo: 'Parentesco', tipo: 'select', opcoes: ['Familiar', 'Cônjuge', 'Filho(a)', 'Funcionária(o)', 'Inquilino(a)'] },
    { nome: 'telefone', rotulo: 'Telefone' }, { nome: 'acesso_app', rotulo: 'Acesso ao app', tipo: 'checkbox', valor: true }, { nome: 'pode_retirar', rotulo: 'Pode retirar encomendas', tipo: 'checkbox', valor: true },
  ], { rotulo: 'Adicionar', fechar, enviar: async (v) => { await post(`/api/unidades/${unidadeId}/pessoas`, v); toast('Pessoa adicionada'); fechar(); recarregar(); } }));
}

async function quitacao(unidadeId) {
  const q = await get(`/api/unidades/${unidadeId}/quitacao`);
  modal('Declaração de quitação', (fechar) => h('div', {},
    q.emitivel ? h('div', { class: 'doc-proposta', id: 'imprimir' },
      h('h2', {}, 'Declaração de quitação'),
      h('p', {}, `Declaramos, para os devidos fins, que a unidade ${q.unidade} do ${q.empreendimento}, de titularidade de ${q.titular}, não possui débitos condominiais vencidos até ${fmt.mes(q.competencia)}.`),
      h('p', {}, `Emitida em ${fmt.data(q.emitida_em)}.`), h('p', {}, `${q.sindico || 'Síndico(a)'} · Síndico(a)`),
      h('small', {}, `Código de validação: ${q.validacao}`))
      : h('div', { class: 'aviso bad' }, `Não é possível emitir: ${q.debitos.length} conta(s) vencida(s), total ${fmt.brl(q.debitos.reduce((s, d) => s + d.valor_atualizado, 0))}.`),
    h('div', { class: 'acoes' }, q.emitivel ? h('button', { onclick: () => window.print() }, '🖨️ Imprimir') : null, h('button', { class: 'primario', onclick: fechar }, 'Fechar'))), { largura: 620 });
}

// ===================================================================== Portaria
export async function portaria(el) {
  const d = await get('/api/encomendas');
  const i = d.indicadores;
  let aba = 'aguardando', busca = '';
  const recarregar = () => portaria(el);
  const galeria = h('div', { class: 'galeria' });
  const abas = h('div', { class: 'chips' });
  const filtros = { aguardando: () => true, paradas: (e) => e.parada, hoje: (e) => e.chegada.slice(0, 10) === new Date().toISOString().slice(0, 10), nao_vistos: (e) => e.aviso !== 'visto' };
  function render() {
    abas.replaceChildren(...[['aguardando', 'Aguardando'], ['paradas', `Paradas há +3 dias`], ['hoje', 'Chegaram hoje'], ['nao_vistos', 'Aviso não visto']].map(([k, t]) =>
      h('button', { class: `chip-btn ${aba === k ? 'on' : ''}`, onclick: () => { aba = k; render(); } }, `${t} ${d.aguardando.filter(filtros[k]).length}`)));
    const b = busca.toLowerCase();
    const l = d.aguardando.filter(filtros[aba]).filter((e) => !b || [e.numero, e.loja, e.destinatario, e.codigo].some((x) => String(x || '').toLowerCase().includes(b)));
    galeria.replaceChildren(...(l.length ? l.map((e) => h('article', { class: `card-enc ${e.parada ? 'parada' : ''}` },
      h('div', { class: 'foto', 'aria-hidden': 'true' }, { Caixa: '📦', 'Pacote plástico': '🛍️', Envelope: '✉️', Sacola: '👜' }[e.tipo] || '📦'),
      h('div', { class: 'linha' }, h('strong', {}, `Apto ${e.numero}`), h('span', {}, `${ICONE_LOCAL[e.local_tipo]} ${e.local}`)),
      tag(...AVISO[e.aviso]),
      h('small', {}, `${e.loja || '—'} · ${fmt.rel(e.chegada)}`), h('small', {}, `Para: ${e.destinatario || '—'}`), h('small', {}, `${e.codigo} · código ${e.codigo_retirada}`),
      h('div', { class: 'acoes-linha' }, h('button', { class: 'pequeno', onclick: async () => { const r = await post(`/api/encomendas/${e.id}/avisar`); window.open(whatsapp('', r.mensagem), '_blank', 'noopener'); recarregar(); } }, 'Avisar'),
        h('button', { class: 'pequeno primario', onclick: () => modalEntregar(e, recarregar) }, 'Entregar')))) : [vazio('Nenhuma encomenda nesta aba.')]));
  }
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Portaria'), h('p', { class: 'sub' }, `Encomendas · ${i.volumes} volumes para ${i.apartamentos} apartamentos · ${i.nao_vistos} avisos não vistos`)),
      h('div', { class: 'acoes' }, h('button', { onclick: async () => { const r = await post('/api/encomendas/avisar-lote'); toast(`${r.avisados} aviso(s) enviados ao app · ${r.pendentes} ainda não vistos`); recarregar(); } }, '💬 Avisar não vistos'),
        h('button', { class: 'primario', onclick: () => modalRegistrar(recarregar) }, '+ Registrar encomenda'))),
    h('div', { class: 'cartoes kpis' }, cartao('Armários ocupados', `${i.armarios_ocupados} de ${i.armarios}`), cartao('Chegaram hoje', i.chegaram_hoje), cartao('Retiradas hoje', i.retiradas_hoje), cartao('Paradas há +3 dias', i.paradas)),
    h('div', { class: 'filtros' }, abas, h('input', { type: 'search', placeholder: 'Buscar apto, loja, nome, código…', 'aria-label': 'Buscar encomenda', oninput: (e) => { busca = e.target.value; render(); } })),
    galeria,
    h('h2', {}, 'Retiradas recentes'),
    d.retiradas.length ? h('div', { class: 'rolagem' }, h('table', { class: 'tabela' }, h('thead', {}, h('tr', {}, ['Código', 'Apto', 'Loja', 'Quem retirou', 'Quando', 'Obs.'].map((t) => h('th', {}, t)))),
      h('tbody', {}, d.retiradas.map((e) => h('tr', {}, h('td', {}, e.codigo), h('td', {}, e.numero), h('td', {}, e.loja || '—'), h('td', {}, e.retirado_por || '—'), h('td', {}, fmt.dataHora(e.entregue_em)), h('td', {}, e.justificativa_sem_codigo ? `sem código: ${e.justificativa_sem_codigo}` : '')))))) : vazio('Nenhuma retirada recente.')));
  render();
  return { aoMudar: (m) => m.tipo === 'encomenda' && recarregar() };
}

async function modalRegistrar(recarregar) {
  const [cond, locais] = await Promise.all([get('/api/condominio'), get('/api/locais')]);
  const habitadas = cond.unidades.filter((u) => u.habitada);
  let pessoas = [];
  const carregarPessoas = async (uid, form) => {
    pessoas = await get(`/api/unidades/${uid}/pessoas`);
    const sel = form.querySelector('[name=pessoa_id]');
    sel.replaceChildren(...pessoas.map((p) => h('option', { value: p.id }, `${p.nome} · ${p.papel}`)));
  };
  let ultimaUnidade = null;
  modal('Registrar encomenda', (fechar) => formulario([
    { nome: 'unidade_id', rotulo: 'Apartamento', tipo: 'select', obrig: true, opcoes: habitadas.map((u) => [u.id, `Apto ${u.numero} · ${u.morador}`]) },
    { nome: 'pessoa_id', rotulo: 'Para', tipo: 'select', opcoes: [] },
    { nome: 'loja', rotulo: 'Loja', tipo: 'select', opcoes: LOJAS }, { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', opcoes: ['Caixa', 'Pacote plástico', 'Envelope', 'Sacola'] },
    { nome: 'rastreio', rotulo: 'Código de rastreio' },
    { nome: 'local_id', rotulo: 'Local', tipo: 'select', obrig: true, opcoes: locais.filter((l) => l.livre).map((l) => [l.id, `${ICONE_LOCAL[l.tipo]} ${l.codigo}`]), ajuda: 'Só armários livres aparecem.' },
    { nome: 'avisar', rotulo: 'Avisar no app agora', tipo: 'checkbox', valor: true },
  ], { rotulo: 'Registrar', fechar,
    aoMudar: (v, form) => { if (v.unidade_id && v.unidade_id !== ultimaUnidade) { ultimaUnidade = v.unidade_id; carregarPessoas(v.unidade_id, form); } },
    enviar: async (v) => { const r = await post('/api/encomendas', v); toast(`${r.codigo} registrada`); fechar(); recarregar(); } }));
}

// ===================================================================== Chamados
export async function chamados(el) {
  const lista = await get('/api/chamados');
  let aba = 'ativos';
  const recarregar = () => chamados(el);
  const ativos = lista.filter((c) => c.status !== 'concluido');
  const filtros = { ativos: (c) => c.status !== 'concluido', fora: (c) => c.status !== 'concluido' && c.fora_prazo, concluidos: (c) => c.status === 'concluido', todos: () => true };
  const corpo = h('div', { class: 'lista-chamados' });
  const abas = h('div', { class: 'chips' });
  const etapa = (rotulo, data, feito) => h('li', { class: feito ? 'feito' : '' }, h('strong', {}, rotulo), h('small', {}, data ? fmt.dataHora(data) : '—'));
  function render() {
    abas.replaceChildren(...[['ativos', 'Ativos'], ['fora', 'Fora do prazo'], ['concluidos', 'Concluídos'], ['todos', 'Todos']].map(([k, t]) =>
      h('button', { class: `chip-btn ${aba === k ? 'on' : ''}`, onclick: () => { aba = k; render(); } }, `${t} ${lista.filter(filtros[k]).length}`)));
    const l = lista.filter(filtros[aba]);
    corpo.replaceChildren(...(l.length ? l.map((c) => h('article', { class: 'card-chamado' },
      h('div', { class: 'linha' }, h('strong', {}, c.numero ? `Apto ${c.numero} · ${c.morador || ''}` : 'Área comum'), c.numero ? h('a', { href: `#/condominio/${c.numero}` }, 'Ver no prédio') : null),
      h('h3', {}, c.titulo), h('small', {}, `${c.protocolo} · ${c.tipo === 'reclamacao' ? 'Reclamação' : 'Chamado'} · ${c.categoria || ''} · ${c.local || ''}`),
      statusChamado(c), c.descricao ? h('p', {}, c.descricao) : null,
      h('ol', { class: 'etapas' }, etapa('Aberto', c.aberto_em, true), etapa('Em andamento', c.iniciado_em, !!c.iniciado_em), etapa('Concluído', c.concluido_em, !!c.concluido_em)),
      c.garantia ? h('div', { class: 'aviso ok' }, '🛡️ Na garantia da construtora · sem custo para o morador') : null,
      h('small', {}, `Responsável: ${c.responsavel || '—'} · Visita: ${c.visita_em ? fmt.dataHora(c.visita_em) : 'a agendar'}`),
      c.status !== 'concluido' ? h('div', { class: 'acoes-linha' },
        c.status === 'aberto' ? h('button', { class: 'pequeno', onclick: () => post(`/api/chamados/${c.id}/iniciar`).then(recarregar) }, '▶ Iniciar') : null,
        h('button', { class: 'pequeno', onclick: () => post(`/api/chamados/${c.id}/concluir`).then(recarregar) }, '✓ Concluir'),
        h('button', { class: 'pequeno', onclick: () => modal('Agendar visita', (fechar) => formulario([{ nome: 'visita_em', rotulo: 'Data e hora', tipo: 'datetime-local', obrig: true }],
          { rotulo: 'Agendar', fechar, enviar: async (v) => { await post(`/api/chamados/${c.id}/agendar`, v); fechar(); recarregar(); } })) }, '📅 Agendar visita')) : null)) : [vazio('Nenhum chamado nesta aba.')]));
  }
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Chamados e reclamações'), h('p', { class: 'sub' }, `${ativos.length} ativos · ${ativos.filter((c) => c.fora_prazo).length} fora do prazo`)),
      h('button', { class: 'primario', onclick: () => modalChamado(recarregar) }, '+ Abrir chamado')),
    abas, corpo));
  render();
  return { aoMudar: (m) => m.tipo === 'chamado' && recarregar() };
}

export async function modalChamado(recarregar, unidadeId) {
  const morador = estado.me.usuario.papel === 'morador';
  const us = morador ? [] : (await get('/api/condominio')).unidades.filter((u) => u.habitada);
  modal('Abrir chamado', (fechar) => formulario([
    ...(morador ? [] : [{ nome: 'unidade_id', rotulo: 'Apartamento', tipo: 'select', opcoes: [['', 'Área comum'], ...us.map((u) => [u.id, `Apto ${u.numero}`])], valor: unidadeId }]),
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', opcoes: [['chamado', 'Chamado'], ['reclamacao', 'Reclamação']] },
    { nome: 'titulo', rotulo: 'Título', obrig: true },
    { nome: 'categoria', rotulo: 'Categoria', tipo: 'select', opcoes: ['Hidráulica', 'Elétrica', 'Esquadrias', 'Impermeabilização', 'Acabamento', 'Convivência', 'Outro'] },
    { nome: 'local', rotulo: 'Local' }, { nome: 'descricao', rotulo: 'Descrição', tipo: 'textarea' },
    ...(morador ? [] : [{ nome: 'prazo_horas', rotulo: 'Prazo (horas)', tipo: 'number', valor: 72, min: 1 }, { nome: 'garantia', rotulo: 'Na garantia da construtora', tipo: 'checkbox' }]),
  ], { rotulo: 'Abrir', fechar, enviar: async (v) => { const r = await post('/api/chamados', v); toast(`Chamado ${r.protocolo} aberto`); fechar(); recarregar?.(); } }));
}

// ===================================================================== Financeiro
export async function financeiro(el, args, competencia) {
  const d = await get(`/api/financeiro${competencia ? '?competencia=' + competencia : ''}`);
  let filtro = 'todos';
  const recarregar = () => financeiro(el, args, d.competencia);
  const corpo = h('tbody');
  const chips = h('div', { class: 'chips' });
  const tipos = ['condominio', 'luz', 'agua', 'gas'];
  const filtros = { todos: () => true, aberto: (l) => tipos.some((t) => l.contas[t] && !l.contas[t].pago_em), atraso: (l) => l.dias_atraso > 0 };
  function render() {
    chips.replaceChildren(...[['todos', 'Todos'], ['aberto', 'Com conta em aberto'], ['atraso', 'Em atraso']].map(([k, t]) => h('button', { class: `chip-btn ${filtro === k ? 'on' : ''}`, onclick: () => { filtro = k; render(); } }, `${t} ${d.linhas.filter(filtros[k]).length}`)));
    corpo.replaceChildren(...d.linhas.filter(filtros[filtro]).map((l) => h('tr', {},
      h('td', {}, h('strong', {}, l.numero)), h('td', {}, l.morador || '—'),
      ...tipos.map((t) => { const c = l.contas[t]; if (!c) return h('td', {}, '—');
        return h('td', { class: 'num' }, h('div', { class: c.vencida ? 'txt-bad' : '' }, fmt.brl(c.valor_atualizado)),
          c.pago_em ? h('small', { class: 'txt-ok' }, 'pago') : h('div', {}, h('small', {}, c.vencida ? `venc. ${fmt.data(c.vencimento)}` : `vence ${fmt.data(c.vencimento)}`), ' ', h('button', { class: 'link', onclick: async () => { const r = await post(`/api/contas/${c.id}/pagar`); toast(`Recebido ${fmt.brl(r.valor_recebido)}`); recarregar(); } }, 'Marcar pago'))); }),
      h('td', {}, l.dias_atraso ? tag(`${l.dias_atraso} dias`, 'bad') : tag('Em dia', 'ok')),
      h('td', { class: 'acoes-linha' }, l.dias_atraso ? h('a', { class: 'botao pequeno', target: '_blank', rel: 'noopener', href: whatsapp('', `Olá! Consta(m) conta(s) em aberto do Apto ${l.numero}. Valor atualizado: ${fmt.brl(tipos.reduce((s, t) => s + (l.contas[t] && !l.contas[t].pago_em ? l.contas[t].valor_atualizado : 0), 0))}.`) }, 'Cobrar') : null,
        h('a', { class: 'botao pequeno', href: `#/condominio/${l.numero}` }, 'Ficha')))));
  }
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Financeiro'), h('p', { class: 'sub' }, `Contas de ${fmt.mes(d.competencia)} · condomínio, luz, água e gás · multa 2% + juros 1% a.m. pro rata`)),
      h('div', { class: 'acoes' },
        h('select', { 'aria-label': 'Competência', onchange: (e) => financeiro(el, args, e.target.value) }, d.competencias.map((c) => h('option', { value: c, selected: c === d.competencia }, fmt.mes(c)))),
        h('a', { class: 'botao', href: `/api/financeiro.csv?emp=${estado.emp}&competencia=${d.competencia}` }, '⬇ Exportar CSV'),
        h('button', { onclick: () => { const nums = [...new Set(d.contas_atrasadas.map((c) => c.numero))]; toast(`Cobrança preparada para ${nums.length} apto(s): ${nums.join(', ')}`); } }, '💬 Cobrar inadimplentes'))),
    h('div', { class: 'cartoes kpis' }, cartao('Emitido', fmt.brl(d.emitido)), cartao('Recebido', fmt.brl(d.recebido), d.emitido ? fmt.pct(d.recebido / d.emitido) : ''),
      cartao('Em atraso atualizado', fmt.brl(d.em_atraso), `${d.contas_atrasadas.length} conta(s)`), cartao('Inadimplência', fmt.pct(d.inadimplencia, 1), 'das unidades')),
    h('div', { class: 'filtros' }, chips),
    h('div', { class: 'rolagem' }, h('table', { class: 'tabela' }, h('thead', {}, h('tr', {}, ['Apto', 'Morador', 'Condomínio', 'Luz', 'Água', 'Gás', 'Situação', ''].map((t) => h('th', {}, t)))), corpo))));
  render();
  return { aoMudar: (m) => m.tipo === 'conta' && recarregar() };
}

// ===================================================================== Reservas de áreas comuns
export async function reservas(el) {
  const [d, cond] = await Promise.all([get('/api/areas'), get('/api/condominio')]);
  const recarregar = () => reservas(el);
  const habitadas = cond.unidades.filter((u) => u.habitada);
  const nova = (area, data) => modal('Nova reserva', (fechar) => formulario([
    { nome: 'area_id', rotulo: 'Área', tipo: 'select', opcoes: d.areas.map((a) => [a.id, `${a.icone} ${a.nome}`]), valor: area?.id },
    { nome: 'unidade_id', rotulo: 'Apartamento', tipo: 'select', opcoes: [['', 'Evento do condomínio'], ...habitadas.map((u) => [u.id, `Apto ${u.numero}`])] },
    { nome: 'titulo', rotulo: 'Título do evento', mostrarSe: (v) => !v.unidade_id },
    { nome: 'data', rotulo: 'Data', tipo: 'date', valor: data || d.dias[1], obrig: true },
    { nome: 'inicio', rotulo: 'Início (h)', tipo: 'number', valor: 18, min: 0, max: 23 }, { nome: 'fim', rotulo: 'Fim (h)', tipo: 'number', valor: 22, min: 1, max: 24 },
  ], { rotulo: 'Reservar', fechar, enviar: async (v) => { await post('/api/reservas-area', v); toast('Reserva criada'); fechar(); recarregar(); } }));
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('h1', {}, 'Reservas de áreas comuns'), h('button', { class: 'primario', onclick: () => nova() }, '+ Nova reserva')),
    h('div', { class: 'cartoes kpis' }, d.areas.map((a) => cartao(`${a.icone} ${a.nome}`, `${a.capacidade} pessoas`, a.taxa ? fmt.brl0(a.taxa) : 'sem taxa'))),
    h('h2', {}, 'Próximos 14 dias'),
    h('div', { class: 'rolagem' }, h('table', { class: 'tabela grade-reservas' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Área'), d.dias.map((dia) => h('th', {}, new Date(dia + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' }))))),
      h('tbody', {}, d.areas.map((a) => h('tr', {}, h('th', {}, `${a.icone} ${a.nome}`), d.dias.map((dia) => {
        const rs = d.reservas.filter((r) => r.area_id === a.id && r.data === dia);
        return h('td', { class: rs.length ? 'ocupado' : '' }, rs.length ? rs.map((r) => h('small', { title: `${r.inicio}h–${r.fim}h` }, r.titulo ? '🏛️' : r.numero)) : h('button', { class: 'mais', 'aria-label': `Reservar ${a.nome} em ${dia}`, onclick: () => nova(a, dia) }, '+'));
      })))))),
    h('h2', {}, 'Reservas'),
    d.reservas.length ? h('div', { class: 'rolagem' }, h('table', { class: 'tabela' }, h('thead', {}, h('tr', {}, ['Área', 'Apto / evento', 'Data', 'Horário', 'Status', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, d.reservas.map((r) => h('tr', {}, h('td', {}, r.area), h('td', {}, r.titulo || `Apto ${r.numero}`), h('td', {}, fmt.data(r.data)), h('td', {}, `${r.inicio}h – ${r.fim}h`),
        h('td', {}, tag(r.status === 'confirmada' ? 'Confirmada' : 'Pendente', r.status === 'confirmada' ? 'ok' : 'warn')),
        h('td', { class: 'acoes-linha' }, r.status === 'pendente' ? h('button', { class: 'pequeno', onclick: () => post(`/api/reservas-area/${r.id}/confirmar`).then(recarregar) }, 'Confirmar') : null,
          h('button', { class: 'pequeno', onclick: () => post(`/api/reservas-area/${r.id}/cancelar`).then(recarregar) }, 'Cancelar'))))))) : vazio('Nenhuma reserva.')));
  return { aoMudar: (m) => m.tipo === 'reserva_area' && recarregar() };
}

// ===================================================================== Comunicados
export async function comunicados(el) {
  const lista = await get('/api/comunicados');
  const recarregar = () => comunicados(el);
  const PUB = { todos: 'Todos', proprietarios: 'Proprietários', inquilinos: 'Inquilinos' };
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Comunicados'), h('p', { class: 'sub' }, 'Enviados para o app dos moradores')),
      h('button', { class: 'primario', onclick: () => modal('Novo comunicado', (fechar) => formulario([
        { nome: 'titulo', rotulo: 'Título', obrig: true }, { nome: 'texto', rotulo: 'Texto', tipo: 'textarea', obrig: true, linhas: 5 },
        { nome: 'publico', rotulo: 'Público', tipo: 'select', opcoes: Object.entries(PUB) }, { nome: 'fixado', rotulo: 'Fixar no topo', tipo: 'checkbox' },
      ], { rotulo: 'Publicar', fechar, enviar: async (v) => { await post('/api/comunicados', v); toast('Comunicado publicado'); fechar(); recarregar(); } })) }, '+ Novo comunicado')),
    lista.length ? lista.map((c) => h('article', { class: 'card-comunicado' },
      h('div', { class: 'linha' }, h('span', {}, c.fixado ? '📌 Fixado · ' : '', tag(PUB[c.publico], 'info'), ` · ${c.autor || '—'} · ${fmt.rel(c.criado_em)}`)),
      h('h3', {}, c.titulo), h('p', {}, c.texto),
      h('div', { class: 'leitura' }, h('div', { class: 'barra-progresso' }, h('span', { class: 'seg ok', style: { width: `${c.destinatarios ? (Math.min(c.lidos, c.destinatarios) / c.destinatarios) * 100 : 0}%` } })), h('small', {}, `lido por ${Math.min(c.lidos, c.destinatarios)} de ${c.destinatarios}`)),
      h('div', { class: 'acoes-linha' },
        h('button', { class: 'pequeno', onclick: () => post(`/api/comunicados/${c.id}/fixar`).then(recarregar) }, c.fixado ? 'Desafixar' : 'Fixar'),
        h('a', { class: 'botao pequeno', target: '_blank', rel: 'noopener', href: whatsapp('', `*${c.titulo}*\n${c.texto}`) }, '💬 WhatsApp'),
        h('button', { class: 'pequeno', onclick: () => { if (confirm('Excluir este comunicado?')) del(`/api/comunicados/${c.id}`).then(recarregar); } }, 'Excluir')))) : vazio('Nenhum comunicado.')));
}

// ===================================================================== Moradores
export async function moradores(el) {
  const lista = await get('/api/moradores');
  let busca = '';
  const grade = h('div', { class: 'grade-moradores' });
  function render() {
    const b = busca.toLowerCase();
    const l = lista.filter((u) => !b || u.numero.includes(b) || (u.morador || '').toLowerCase().includes(b));
    grade.replaceChildren(...(l.length ? l.map((u) => h('article', { class: 'card-morador' },
      h('div', { class: 'titular' }, h('span', { class: 'avatar' }, iniciais(u.morador)), h('div', {}, h('strong', {}, u.morador), h('small', {}, `Apto ${u.numero} · ${u.vinculo === 'inquilino' ? 'inquilino' : 'proprietário'} · desde ${u.desde ? fmt.mes(u.desde) : '—'}`))),
      h('div', { class: 'selos' }, h('span', {}, `👥 ${u.n_pessoas}`), u.pets ? h('span', {}, `🐾 ${u.pets}`) : null, u.vaga ? h('span', {}, `🚗 ${u.vaga}`) : null,
        u.encomendas ? h('span', {}, `📦 ${u.encomendas}`) : null, u.chamados ? h('span', {}, `🔧 ${u.chamados}`) : null, u.atraso ? h('span', { class: 'txt-bad' }, `💸 ${fmt.brl(u.atraso)}`) : null),
      h('div', { class: 'acoes-linha' }, h('a', { class: 'botao pequeno', href: `#/condominio/${u.numero}` }, 'Abrir ficha'), h('a', { class: 'botao pequeno', target: '_blank', rel: 'noopener', href: whatsapp(u.telefone, `Olá, ${(u.morador || '').split(' ')[0]}!`) }, '💬')))) : [vazio('Nenhum morador encontrado.')]));
  }
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Moradores'), h('p', { class: 'sub' }, `${lista.length} apartamentos com morador · ${lista.reduce((s, u) => s + u.n_pessoas, 0)} pessoas`))),
    h('div', { class: 'filtros' }, h('input', { type: 'search', placeholder: 'Buscar por nome ou apartamento', 'aria-label': 'Buscar morador', oninput: (e) => { busca = e.target.value; render(); } })),
    grade));
  render();
}

export { baixar };
