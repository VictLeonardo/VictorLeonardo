import { h, fmt, tag, toast, vazio, baixar, formulario } from '../ui.js';
import { estado, get, post, pode } from '../api.js';
import { modalChamado } from './condominio.js';

const TIPO_CONTA = { condominio: 'Condomínio', luz: 'Luz', agua: 'Água', gas: 'Gás' };

/** QR simples desenhado em SVG a partir do código (identificador visual; a validação é o código de 4 dígitos). */
function qr(texto) {
  let x = 2166136261;
  const bits = [];
  for (let i = 0; i < 21 * 21; i++) { x ^= texto.charCodeAt(i % texto.length) + i; x = Math.imul(x, 16777619) >>> 0; bits.push(x & 1); }
  const marca = (r, c) => (r < 7 && c < 7) || (r < 7 && c > 13) || (r > 13 && c < 7);
  const cel = [];
  for (let r = 0; r < 21; r++) for (let c = 0; c < 21; c++) {
    let on = bits[r * 21 + c];
    if (marca(r, c)) { const rr = r > 13 ? r - 14 : r, cc = c > 13 ? c - 14 : c; on = rr === 0 || rr === 6 || cc === 0 || cc === 6 || (rr > 1 && rr < 5 && cc > 1 && cc < 5); }
    if (on) cel.push(`<rect x="${c}" y="${r}" width="1" height="1"/>`);
  }
  return h('span', { class: 'qr', html: `<svg viewBox="-1 -1 23 23" role="img" aria-label="QR de retirada"><rect x="-1" y="-1" width="23" height="23" fill="#fff"/><g fill="#0f172a">${cel.join('')}</g></svg>` });
}

export async function appMorador(el) {
  const d = await get('/api/app');
  const recarregar = () => appMorador(el);
  el.replaceChildren(h('div', { class: 'pagina app-morador' },
    h('div', { class: 'celular' },
      h('h1', {}, `Olá, ${d.nome.split(' ')[0]} 👋`), h('p', { class: 'sub' }, `Apto ${d.unidade.numero}`),
      h('h2', {}, `📦 Encomendas na portaria (${d.encomendas.length})`),
      d.encomendas.length ? d.encomendas.map((e) => h('div', { class: 'enc-app' }, qr(e.codigo + e.codigo_retirada),
        h('div', {}, h('strong', {}, `${e.loja || 'Encomenda'} · ${e.tipo || ''}`), h('small', {}, `${e.codigo} · ${e.local} · ${fmt.rel(e.chegada)}`),
          h('div', { class: 'codigo' }, 'Código de retirada ', h('b', {}, e.codigo_retirada))))) : vazio('Nada na portaria.'),
      h('h2', {}, '💳 Boletos'),
      h('ul', { class: 'lista' }, d.contas.map((c) => h('li', { class: 'linha' }, h('span', {}, `${TIPO_CONTA[c.tipo]} · ${fmt.mes(c.competencia)}`), h('span', {}, fmt.brl(c.valor_atualizado), ' ',
        c.pago_em ? tag('pago', 'ok') : c.vencida ? tag(`${c.dias_atraso} dias`, 'bad') : tag(`vence ${fmt.data(c.vencimento)}`, 'info'))))),
      h('h2', {}, '📣 Avisos'),
      d.comunicados.length ? d.comunicados.map((c) => h('div', { class: 'aviso-app' }, h('strong', {}, (c.fixado ? '📌 ' : '') + c.titulo), h('p', {}, c.texto), h('small', {}, fmt.rel(c.criado_em)))) : vazio('Sem avisos.'),
      h('h2', {}, '🔧 Meus chamados'),
      d.chamados.map((c) => h('div', { class: 'linha' }, h('span', {}, `${c.protocolo} · ${c.titulo}`), tag(c.status === 'concluido' ? 'Concluído' : c.status === 'andamento' ? 'Em andamento' : 'Aberto', c.status === 'concluido' ? 'ok' : 'info'))),
      h('button', { class: 'primario largo', onclick: () => modalChamado(recarregar) }, '+ Abrir chamado'))));
}

export async function auditoria(el) {
  const l = await get('/api/auditoria');
  el.replaceChildren(h('div', { class: 'pagina' },
    h('div', { class: 'pagina-cab' }, h('div', {}, h('h1', {}, 'Auditoria'), h('p', { class: 'sub' }, 'Quem alterou o quê e quando (últimos 300 registros)'))),
    l.length ? h('div', { class: 'rolagem' }, h('table', { class: 'tabela' }, h('thead', {}, h('tr', {}, ['Quando', 'Usuário', 'Entidade', 'Ação', 'Antes', 'Depois'].map((t) => h('th', {}, t)))),
      h('tbody', {}, l.map((a) => h('tr', {}, h('td', {}, fmt.dataHora(a.em)), h('td', {}, a.usuario || 'sistema'), h('td', {}, `${a.entidade}${a.entidade_id ? ' #' + a.entidade_id : ''}`), h('td', {}, tag(a.acao, 'info')),
        h('td', {}, h('code', {}, a.antes_json || '')), h('td', {}, h('code', {}, a.depois_json || ''))))))) : vazio('Sem registros.')));
}

export async function ajustes(el) {
  const me = estado.me;
  el.replaceChildren(h('div', { class: 'pagina' },
    h('h1', {}, 'Ajustes'),
    h('section', { class: 'bloco' }, h('h3', {}, 'Sua conta'), h('p', {}, `${me.usuario.nome} · ${me.usuario.email} · perfil `, tag(me.usuario.papel, 'info')),
      h('p', { class: 'sub' }, `Permissões: ${me.permissoes.join(', ')}`), me.alcada_desconto ? h('p', { class: 'sub' }, `Alçada de desconto: até ${me.alcada_desconto}%`) : null),
    h('section', { class: 'bloco estreito' }, h('h3', {}, 'Trocar senha'),
      formulario([
        { nome: 'atual', rotulo: 'Senha atual', tipo: 'password', obrig: true },
        { nome: 'nova', rotulo: 'Nova senha (mín. 8 caracteres)', tipo: 'password', obrig: true },
        { nome: 'confirma', rotulo: 'Repita a nova senha', tipo: 'password', obrig: true },
      ], { rotulo: 'Trocar senha', enviar: async (v) => {
        if (v.nova !== v.confirma) throw new Error('As senhas novas não conferem.');
        await post('/api/me/senha', { atual: v.atual, nova: v.nova });
        toast('Senha alterada. Outras sessões foram encerradas.');
        document.querySelectorAll('.estreito input').forEach((i) => { i.value = ''; });
      } })),
    pode('admin') || me.usuario.papel === 'admin' ? h('section', { class: 'bloco' }, h('h3', {}, 'Dados'),
      h('button', { onclick: async () => { const d = await get('/api/exportar'); baixar(`exportacao-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(d, null, 2)); toast('Exportado'); } }, '⬇ Exportar dados (JSON)'),
      h('p', { class: 'sub' }, 'Para restaurar a demonstração: pare o servidor e rode `npm run reset`, depois `npm start`.')) : null,
    h('section', { class: 'bloco' }, h('h3', {}, 'Sobre'), h('p', { class: 'sub' }, 'Fase 1 (MVP) · veja docs/ para a documentação, as decisões e o roadmap.'))));
}
