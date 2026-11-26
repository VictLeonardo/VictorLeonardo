// Cliente da API. O empreendimento ativo vai no cabeçalho x-empreendimento.
export const estado = { me: null, emp: null };

export async function api(metodo, caminho, corpo) {
  const res = await fetch(caminho, {
    method: metodo,
    credentials: 'same-origin',
    headers: { ...(estado.emp ? { 'x-empreendimento': String(estado.emp) } : {}), ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  if (res.status === 401 && caminho !== '/api/login') { location.hash = '#/login'; throw new Error('Sessão expirada. Entre novamente.'); }
  const dados = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(dados.erro || `Erro ${res.status}`);
  return dados;
}
export const get = (c) => api('GET', c);
export const post = (c, b = {}) => api('POST', c, b);
export const patch = (c, b = {}) => api('PATCH', c, b);
export const del = (c) => api('DELETE', c);

export const pode = (perm) => {
  const p = estado.me?.permissoes || [];
  return p.includes('*') || p.includes(perm) || (perm.endsWith('.ver') && p.includes(perm.slice(0, -4)));
};

/** Tempo real: Server-Sent Events por empreendimento. */
let fonte = null;
export function ouvirMudancas(callback) {
  fonte?.close();
  if (!estado.emp) return;
  fonte = new EventSource(`/api/eventos?emp=${estado.emp}`);
  fonte.addEventListener('mudanca', (e) => callback(JSON.parse(e.data)));
}
export const pararMudancas = () => { fonte?.close(); fonte = null; };

/** Mesma regra da simulação do servidor (para o resumo em tempo real no formulário). */
export function simular(valorTabela, descontoPct = 0, entradaPct = 20, parcelas = 36) {
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  const valorFinal = r2(valorTabela * (1 - descontoPct / 100));
  const entrada = r2(valorFinal * (entradaPct / 100));
  const restante = valorFinal - entrada;
  const totalParcelas = r2(restante * 0.15);
  return { valorFinal, entrada, parcela: r2(totalParcelas / parcelas), parcelas, saldo: r2(restante - totalParcelas) };
}
