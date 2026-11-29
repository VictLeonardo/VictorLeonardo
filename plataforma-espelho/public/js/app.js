import { h, toast, fmt } from './ui.js';
import { estado, get, post, pode, ouvirMudancas, pararMudancas } from './api.js';
import * as vendas from './views/vendas.js';
import * as cond from './views/condominio.js';
import * as outros from './views/outros.js';
import { cadastros } from './views/cadastros.js';

const MENU = [
  { grupo: 'Vendas', itens: [
    { rota: 'espelho', rotulo: 'Espelho 3D', icone: '🏢', perm: 'vendas.ver' },
    { rota: 'geral', rotulo: 'Visão geral', icone: '📊', perm: 'dashboard' },
    { rota: 'unidades', rotulo: 'Unidades', icone: '☰', perm: 'vendas.ver' },
    { rota: 'clientes', rotulo: 'Clientes', icone: '👥', perm: 'vendas.ver' },
    { rota: 'propostas', rotulo: 'Propostas', icone: '📝', perm: 'vendas.ver' },
    { rota: 'precos', rotulo: 'Tabela de preços', icone: '🏷️', perm: 'vendas.gerir' },
  ] },
  { grupo: 'Condomínio', itens: [
    { rota: 'condominio', rotulo: 'Prédio · condomínio', icone: '🏛️', perm: 'condominio.ver', semVendas: true },
    { rota: 'portaria', rotulo: 'Portaria', icone: '📦', perm: 'portaria', badge: 'volumes' },
    { rota: 'chamados', rotulo: 'Chamados', icone: '🔧', perm: 'chamados', badge: 'chamados_ativos' },
    { rota: 'financeiro', rotulo: 'Financeiro', icone: '💳', perm: 'financeiro' },
    { rota: 'reservas', rotulo: 'Reservas', icone: '📅', perm: 'reservas' },
    { rota: 'comunicados', rotulo: 'Comunicados', icone: '📣', perm: 'comunicados' },
    { rota: 'moradores', rotulo: 'Moradores', icone: '🏠', perm: 'moradores.ver', badge: 'habitadas' },
  ] },
  { grupo: 'Morador', itens: [{ rota: 'app', rotulo: 'Meu apartamento', icone: '📱', perm: 'app' }] },
  { grupo: 'Gestão', itens: [
    { rota: 'cadastros', rotulo: 'Cadastros', icone: '🗂️', perm: ['cadastros', 'condominio.cadastros'] },
    { rota: 'cadastros/importacao', rotulo: 'Importar planilha', icone: '📥', perm: 'cadastros' },
    { rota: 'cadastros/usuarios', rotulo: 'Usuários', icone: '🔑', perm: 'usuarios' },
    { rota: 'auditoria', rotulo: 'Auditoria', icone: '🧾', perm: 'auditoria' },
  ] },
];

const ROTAS = {
  espelho: vendas.espelho, condominio: vendas.espelhoCondominio, geral: vendas.geral, unidades: vendas.unidades, clientes: vendas.clientes,
  propostas: vendas.propostas, precos: vendas.precos,
  portaria: cond.portaria, chamados: cond.chamados, financeiro: cond.financeiro, reservas: cond.reservas, comunicados: cond.comunicados, moradores: cond.moradores,
  app: outros.appMorador, auditoria: outros.auditoria, ajustes: outros.ajustes, cadastros,
};

const raiz = document.getElementById('app');
let telaAtual = null;
let ouvindoEmps = false;
let badges = {};

async function iniciar() {
  try { estado.me = await get('/api/me'); } catch { estado.me = null; }
  if (!estado.me) return telaLogin();
  const salvo = Number(localStorageGet('emp'));
  const emps = estado.me.empreendimentos;
  estado.emp = emps.find((e) => e.id === salvo)?.id || emps[0]?.id;
  ouvirMudancas((m) => { telaAtual?.aoMudar?.(m); atualizarBadges(); });
  montarShell();
  if (!ouvindoEmps) {
    ouvindoEmps = true;
    // Cadastro/importação criou ou renomeou um empreendimento: atualiza o seletor e troca para ele.
    window.addEventListener('empreendimentos', async (e) => {
      estado.me = await get('/api/me');
      if (e.detail?.id) { estado.emp = e.detail.id; localStorageSet('emp', estado.emp); }
      ouvirMudancas((m) => { telaAtual?.aoMudar?.(m); atualizarBadges(); });
      montarShell();
      rotear();
    });
  }
  window.addEventListener('hashchange', rotear);
  rotear();
}

function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } }

function telaLogin() {
  pararMudancas();
  raiz.replaceChildren();
  const erro = h('div', { class: 'erro', role: 'alert' });
  const email = h('input', { type: 'email', name: 'email', required: true, autocomplete: 'username', value: 'gestor@demo.local' });
  const senha = h('input', { type: 'password', name: 'senha', required: true, autocomplete: 'current-password', value: 'demo123' });
  const form = h('form', { class: 'login-caixa' },
    h('div', { class: 'marca grande' }, h('span', { class: 'logo' }, '▦'), ' Plataforma Espelho'),
    h('p', { class: 'sub' }, 'Vendas e condomínio no mesmo prédio.'),
    h('label', {}, h('span', {}, 'E-mail'), email),
    h('label', {}, h('span', {}, 'Senha'), senha),
    erro,
    h('button', { class: 'primario largo', type: 'submit' }, 'Entrar'),
    h('details', { class: 'demo' }, h('summary', {}, 'Acessos de demonstração (senha demo123)'),
      h('div', { class: 'chips' }, ['admin', 'gestor', 'corretor', 'sindico', 'porteiro', 'morador'].map((p) =>
        h('button', { type: 'button', class: 'chip-btn', onclick: () => { email.value = `${p}@demo.local`; senha.value = 'demo123'; } }, p)))),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.textContent = '';
    try {
      await post('/api/login', { email: email.value, senha: senha.value });
      location.hash = '';
      window.removeEventListener('hashchange', rotear);
      iniciar();
    } catch (err) { erro.textContent = err.message; }
  });
  raiz.append(h('div', { class: 'login' }, form));
}

let elMenu, elConteudo, elSino;
function montarShell() {
  raiz.replaceChildren();
  const me = estado.me;
  elMenu = h('nav', { class: 'menu', 'aria-label': 'Menu principal' });
  elConteudo = h('main', { class: 'conteudo', id: 'conteudo' });
  elSino = h('button', { class: 'sino', 'aria-label': 'Notificações', onclick: abrirNotificacoes }, '🔔', h('span', { class: 'contador', hidden: true }));
  const seletor = h('select', { class: 'seletor-emp', 'aria-label': 'Empreendimento', onchange: (e) => { estado.emp = Number(e.target.value); localStorageSet('emp', estado.emp); ouvirMudancas((m) => { telaAtual?.aoMudar?.(m); atualizarBadges(); }); atualizarBadges(); rotear(); } },
    me.empreendimentos.map((e) => h('option', { value: e.id, selected: e.id === estado.emp }, e.nome)));
  const topo = h('header', { class: 'topo' },
    h('button', { class: 'icone so-celular', 'aria-label': 'Abrir menu', onclick: () => document.body.classList.toggle('menu-aberto') }, '☰'),
    h('div', { class: 'marca' }, h('span', { class: 'logo' }, '▦'), h('span', { class: 'so-desktop' }, ' Plataforma Espelho')),
    me.empreendimentos.length > 1 ? seletor : h('strong', { class: 'nome-emp' }, me.empreendimentos[0]?.nome || ''),
    h('div', { class: 'espaco' }),
    elSino,
    h('div', { class: 'usuario' }, h('span', { class: 'so-desktop' }, me.usuario.nome), tag(me.usuario.papel)),
    h('button', { class: 'icone', title: 'Sair', 'aria-label': 'Sair', onclick: async () => { await post('/api/logout'); location.hash = ''; window.removeEventListener('hashchange', rotear); iniciar(); } }, '⎋'),
  );
  raiz.append(topo, h('div', { class: 'corpo' }, elMenu, elConteudo));
  montarMenu();
  atualizarBadges();
}
const tag = (t) => h('span', { class: 'chip mute' }, t);

function montarMenu() {
  elMenu.replaceChildren();
  const caminho = location.hash.replace(/^#\//, '');
  const rotaAtual = caminho.split('/')[0];
  const ativa = (r) => (r.includes('/') ? caminho.startsWith(r) : r === rotaAtual && !MENU.some((g) => g.itens.some((i) => i.rota.includes('/') && caminho.startsWith(i.rota))));
  for (const g of MENU) {
    const itens = g.itens.filter((i) => [].concat(i.perm).some(pode) && !(i.semVendas && pode('vendas.ver') && estado.me.usuario.papel !== 'sindico'));
    if (!itens.length) continue;
    elMenu.append(h('div', { class: 'grupo' }, g.grupo));
    for (const i of itens) {
      elMenu.append(h('a', { href: `#/${i.rota}`, class: ativa(i.rota) ? 'ativo' : '', 'aria-current': ativa(i.rota) ? 'page' : null, onclick: () => document.body.classList.remove('menu-aberto') },
        h('span', { class: 'ic', 'aria-hidden': 'true' }, i.icone), h('span', {}, i.rotulo), i.badge && badges[i.badge] ? h('span', { class: 'badge' }, badges[i.badge]) : null));
    }
  }
  elMenu.append(h('div', { class: 'fim' }, h('a', { href: '#/ajustes', class: rotaAtual === 'ajustes' ? 'ativo' : '' }, h('span', { class: 'ic' }, '⚙️'), h('span', {}, 'Ajustes'))));
}

async function atualizarBadges() {
  try {
    if (pode('condominio.ver')) { const c = await get('/api/condominio'); badges = { volumes: c.volumes, chamados_ativos: c.chamados_ativos, habitadas: c.habitadas }; }
    montarMenu();
    const n = (await get('/api/notificacoes')).filter((x) => !x.lida).length;
    const cont = elSino.querySelector('.contador');
    cont.hidden = !n; cont.textContent = n;
  } catch { /* silencioso */ }
}

async function abrirNotificacoes() {
  document.querySelector('.painel-notif')?.remove();
  const lista = await get('/api/notificacoes');
  const painel = h('div', { class: 'painel-notif', role: 'dialog', 'aria-label': 'Notificações' },
    h('div', { class: 'linha-topo' }, h('strong', {}, 'Notificações'),
      h('button', { class: 'link', onclick: async () => { await post('/api/notificacoes/lidas', { chaves: lista.map((x) => x.chave) }); painel.remove(); atualizarBadges(); } }, 'Marcar todas como lidas')),
    lista.length ? lista.map((n) => h('a', { href: n.link, class: `notif ${n.lida ? 'lida' : ''}`, onclick: () => { post('/api/notificacoes/lidas', { chaves: [n.chave] }).then(atualizarBadges); painel.remove(); } },
      h('span', { class: 'ic' }, n.icone), h('span', {}, n.texto, h('small', {}, fmt.rel(n.em))))) : h('div', { class: 'vazio' }, 'Nada por aqui.'));
  document.body.append(painel);
  setTimeout(() => document.addEventListener('mousedown', function fora(e) { if (!painel.contains(e.target)) { painel.remove(); document.removeEventListener('mousedown', fora); } }), 0);
}

async function rotear() {
  if (!estado.me) return;
  if (location.hash === '#/login') return telaLogin();
  const [rota, ...args] = location.hash.replace(/^#\//, '').split('/');
  const padrao = pode('vendas.ver') ? 'espelho' : pode('portaria') && !pode('chamados') ? 'portaria' : pode('condominio.ver') ? 'condominio' : 'app';
  const fn = ROTAS[rota];
  if (!fn) { location.hash = `#/${padrao}`; return; }
  montarMenu();
  telaAtual?.destruir?.();
  telaAtual = null;
  elConteudo.replaceChildren(h('div', { class: 'carregando' }, 'Carregando…'));
  try {
    const tela = await fn(elConteudo, args);
    telaAtual = tela || null;
  } catch (e) {
    elConteudo.replaceChildren(h('div', { class: 'vazio erro' }, e.message));
  }
}

// Atalho global de erros não tratados → aviso
window.addEventListener('unhandledrejection', (e) => toast(e.reason?.message || 'Erro', 'erro'));

iniciar();
