// Mini-roteador HTTP sem dependências.
import { RegraErro } from './rules.js';

export class Router {
  constructor() { this.rotas = []; }
  add(metodo, caminho, opcoes, handler) {
    if (typeof opcoes === 'function') { handler = opcoes; opcoes = {}; }
    const nomes = [];
    const re = new RegExp('^' + caminho.replace(/:(\w+)/g, (_, n) => { nomes.push(n); return '([^/]+)'; }) + '$');
    this.rotas.push({ metodo, re, nomes, opcoes, handler });
  }
  get(c, o, h) { this.add('GET', c, o, h); }
  post(c, o, h) { this.add('POST', c, o, h); }
  patch(c, o, h) { this.add('PATCH', c, o, h); }
  delete(c, o, h) { this.add('DELETE', c, o, h); }
  match(metodo, caminho) {
    for (const r of this.rotas) {
      if (r.metodo !== metodo) continue;
      const m = r.re.exec(caminho);
      if (m) return { ...r, params: Object.fromEntries(r.nomes.map((n, i) => [n, decodeURIComponent(m[i + 1])])) };
    }
    return null;
  }
}

export async function lerJson(req, limite = 1_000_000) {
  const partes = [];
  let total = 0;
  for await (const p of req) {
    total += p.length;
    if (total > limite) throw new RegraErro('Corpo da requisição muito grande.', 413);
    partes.push(p);
  }
  if (!partes.length) return {};
  try { return JSON.parse(Buffer.concat(partes).toString('utf8')); }
  catch { throw new RegraErro('JSON inválido.', 400); }
}

export function enviar(res, status, corpo, headers = {}) {
  const bruto = typeof corpo === 'string' || Buffer.isBuffer(corpo);
  const txt = bruto ? corpo : JSON.stringify(corpo);
  res.writeHead(status, { 'content-type': bruto ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', ...headers });
  res.end(txt);
}

/** Validação simples de campos obrigatórios. */
export function exigir(obj, ...campos) {
  for (const c of campos) {
    const v = obj[c];
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) throw new RegraErro(`Campo obrigatório: ${c}.`, 400);
  }
}
