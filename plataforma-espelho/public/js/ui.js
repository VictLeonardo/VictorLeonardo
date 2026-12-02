// Utilidades de interface: criação de elementos, modais, avisos e formatação.

export function h(tag, attrs = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const f of filhos.flat(Infinity)) {
    if (f === null || f === undefined || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return el;
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export const fmt = {
  brl: (v) => (v == null ? '—' : brl.format(v)),
  brl0: (v) => (v == null ? '—' : brl0.format(v)),
  mi: (v) => `R$ ${(v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`,
  pct: (v, d = 0) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: d })}%`,
  n: (v) => Number(v).toLocaleString('pt-BR'),
  data: (iso) => (iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('pt-BR') : '—'),
  dataHora: (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'),
  mes: (aaaamm) => { const [a, m] = aaaamm.split('-'); return new Date(Date.UTC(a, m - 1, 15)).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('.', ''); },
  mesCurto: (aaaamm) => new Date(aaaamm + '-15T12:00:00Z').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''),
  rel(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    const fut = s < 0, a = Math.abs(s);
    const t = a < 3600 ? `${Math.max(1, Math.round(a / 60))} min` : a < 86400 ? `${Math.round(a / 3600)} h` : `${Math.round(a / 86400)} dia${Math.round(a / 86400) > 1 ? 's' : ''}`;
    return fut ? `em ${t}` : `há ${t}`;
  },
};

export const STATUS = {
  disponivel: { rotulo: 'Disponível', cls: 'ok', simbolo: '●' },
  reservado: { rotulo: 'Reservado', cls: 'warn', simbolo: '◐' },
  vendido: { rotulo: 'Vendido', cls: 'bad', simbolo: '■' },
  bloqueado: { rotulo: 'Bloqueado', cls: 'mute', simbolo: '⊘' },
};
// Acessibilidade (RNF-07): o status sempre tem texto e símbolo, não só cor.
export const chip = (status, texto) => { const s = STATUS[status] || { rotulo: status, cls: 'mute', simbolo: '•' }; return h('span', { class: `chip ${s.cls}` }, `${s.simbolo} ${texto || s.rotulo}`); };
export const tag = (texto, cls = 'mute') => h('span', { class: `chip ${cls}` }, texto);

export function toast(msg, tipo = 'ok') {
  const t = h('div', { class: `toast ${tipo}`, role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('sai'), 3200);
  setTimeout(() => t.remove(), 3700);
}

/** Modal com Esc para fechar. `conteudo` pode ser função que recebe fechar(). */
export function modal(titulo, conteudo, { largura = 520 } = {}) {
  const anterior = document.activeElement;
  const fundo = h('div', { class: 'modal-fundo' });
  const fechar = () => { fundo.remove(); document.removeEventListener('keydown', esc); anterior?.focus?.(); };
  const esc = (e) => { if (e.key === 'Escape') fechar(); };
  document.addEventListener('keydown', esc);
  const corpo = typeof conteudo === 'function' ? conteudo(fechar) : conteudo;
  const caixa = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo, style: { maxWidth: largura + 'px' } },
    h('div', { class: 'modal-topo' }, h('h2', {}, titulo), h('button', { class: 'icone', 'aria-label': 'Fechar', onclick: fechar }, '✕')),
    corpo);
  fundo.addEventListener('mousedown', (e) => { if (e.target === fundo) fechar(); });
  fundo.append(caixa);
  document.body.append(fundo);
  setTimeout(() => caixa.querySelector('input,select,textarea,button.primario')?.focus(), 30);
  return fechar;
}

/** Formulário declarativo. campos: [{nome, rotulo, tipo, opcoes, valor, obrig, ajuda, mostrarSe}] */
export function formulario(campos, { enviar, rotulo = 'Salvar', fechar, aoMudar, extra } = {}) {
  const form = h('form', { class: 'form' });
  const els = {};
  const valores = () => Object.fromEntries(Object.entries(els).map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : el.value]));
  for (const c of campos) {
    let el;
    if (c.tipo === 'select') el = h('select', { name: c.nome, required: c.obrig }, (c.opcoes || []).map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: String(v) === String(c.valor ?? '') }, t); }));
    else if (c.tipo === 'textarea') el = h('textarea', { name: c.nome, rows: c.linhas || 3, required: c.obrig, placeholder: c.placeholder || '' }, c.valor ?? '');
    else if (c.tipo === 'checkbox') el = h('input', { type: 'checkbox', name: c.nome, checked: !!c.valor });
    else el = h('input', { type: c.tipo || 'text', name: c.nome, value: c.valor ?? '', required: c.obrig, min: c.min, max: c.max, step: c.step, placeholder: c.placeholder || '' });
    els[c.nome] = el;
    const linha = c.tipo === 'checkbox'
      ? h('label', { class: 'check' }, el, ' ', c.rotulo)
      : h('label', {}, h('span', {}, c.rotulo, c.obrig ? ' *' : ''), el, c.ajuda ? h('small', {}, c.ajuda) : null);
    linha.dataset.campo = c.nome;
    form.append(linha);
  }
  const atualizar = () => {
    const v = valores();
    for (const c of campos) if (c.mostrarSe) form.querySelector(`[data-campo="${c.nome}"]`).style.display = c.mostrarSe(v) ? '' : 'none';
    aoMudar?.(v, form);
  };
  form.addEventListener('input', atualizar);
  form.addEventListener('change', atualizar);
  if (extra) form.append(extra);
  const erro = h('div', { class: 'erro', role: 'alert' });
  const botao = h('button', { class: 'primario', type: 'submit' }, rotulo);
  form.append(erro, h('div', { class: 'acoes' }, fechar ? h('button', { type: 'button', onclick: fechar }, 'Cancelar') : null, botao));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.textContent = '';
    botao.disabled = true;
    try { await enviar(valores()); } catch (err) { erro.textContent = err.message; } finally { botao.disabled = false; }
  });
  setTimeout(atualizar);
  return form;
}

export const vazio = (texto) => h('div', { class: 'vazio' }, texto);

export function whatsapp(telefone, texto) {
  const num = String(telefone || '').replace(/\D/g, '');
  return `https://wa.me/${num ? (num.startsWith('55') ? num : '55' + num) : ''}?text=${encodeURIComponent(texto)}`;
}

export function baixar(nome, conteudo, tipo = 'application/json') {
  const a = h('a', { href: URL.createObjectURL(new Blob([conteudo], { type: tipo })), download: nome });
  document.body.append(a); a.click(); a.remove();
}

export const iniciais = (nome) => String(nome || '?').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

/**
 * Espelho em grade (andar × coluna), um bloco por torre. `celula(u, texto)` monta cada célula;
 * com várias torres o texto da célula é o número dentro da torre e o título do bloco traz a torre.
 */
export function gradeTorres(torres, unidades, celula) {
  const varias = torres.length > 1;
  return torres.map((t) => {
    const us = unidades.filter((u) => u.torre_id === t.id);
    if (!us.length) return null;
    const andares = [...new Set(us.map((u) => u.andar))].sort((a, b) => b - a);
    const colunas = [...new Set(us.map((u) => u.coluna))].sort((a, b) => a - b);
    return h('div', { class: 'grade-torre' },
      varias ? h('h4', {}, `${t.nome} `, h('small', {}, `· ${us.length} unidades`)) : null,
      h('div', { class: 'grade-espelho', style: { gridTemplateColumns: `auto repeat(${colunas.length}, 1fr)` } },
        andares.flatMap((a) => [h('span', { class: 'andar' }, `${a}º`), ...colunas.map((c) => {
          const u = us.find((x) => x.andar === a && x.coluna === c);
          return u ? celula(u, varias ? u.numero_torre : u.numero) : h('span');
        })])));
  });
}
