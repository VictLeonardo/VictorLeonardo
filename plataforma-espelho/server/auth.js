import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';

export function hashSenha(senha) {
  const sal = randomBytes(16);
  const h = scryptSync(senha, sal, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${sal.toString('hex')}$${h.toString('hex')}`;
}

export function conferirSenha(senha, armazenado) {
  const [alg, salHex, hHex] = String(armazenado).split('$');
  if (alg !== 'scrypt') return false;
  const h = scryptSync(senha, Buffer.from(salHex, 'hex'), 64, { N: 16384, r: 8, p: 1 });
  const esperado = Buffer.from(hHex, 'hex');
  return esperado.length === h.length && timingSafeEqual(esperado, h);
}

export const novoToken = () => randomBytes(32).toString('base64url');
export const SESSAO_HORAS = 12;

/**
 * RF-02 — permissões por papel. Cada rota declara a permissão que exige.
 * vendas.ver / vendas.operar (reservar, propor) / vendas.gerir (bloquear, aprovar desconto, preços)
 * cadastros (empreendimento, plantas, unidades, importação) / condominio.cadastros (áreas e armários) / usuarios (só admin)
 */
export const PERMISSOES = {
  admin: ['*'],
  gestor: ['vendas.ver', 'vendas.operar', 'vendas.gerir', 'dashboard', 'auditoria', 'condominio.ver', 'cadastros'],
  corretor: ['vendas.ver', 'vendas.operar', 'dashboard'],
  sindico: ['condominio.ver', 'portaria', 'chamados', 'financeiro', 'reservas', 'comunicados', 'moradores', 'auditoria', 'vendas.ver', 'condominio.cadastros'],
  porteiro: ['condominio.ver', 'portaria', 'moradores.ver'],
  morador: ['app'],
};

export function pode(papel, permissao) {
  const lista = PERMISSOES[papel] || [];
  if (lista.includes('*') || lista.includes(permissao)) return true;
  // "moradores" inclui "moradores.ver"
  return permissao.endsWith('.ver') && lista.includes(permissao.slice(0, -4));
}
