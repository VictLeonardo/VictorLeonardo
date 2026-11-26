// Regras de negócio puras (sem banco), conferidas com os números da análise.
import { randomInt } from 'node:crypto';

export const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Regra 1 — preço = arred_1000(área × (base + inc × (andar−1) + ágio × frenteMar)). */
export function precoUnidade({ area, andar, frenteMar }, tabela) {
  const m2 = tabela.base_m2 + tabela.incremento_andar * (andar - 1) + tabela.agio_vista * (frenteMar ? 1 : 0);
  return Math.round((area * m2) / 1000) * 1000;
}

/** Regra 2 — simulação da proposta. As parcelas até as chaves somam 15% do restante após a entrada. */
export const PCT_PARCELAS_ATE_CHAVES = 0.15;
export function simularProposta({ valorTabela, descontoPct = 0, entradaPct = 20, parcelas = 36 }) {
  if (!(valorTabela > 0)) throw new RegraErro('Unidade sem preço de tabela.');
  if (descontoPct < 0 || descontoPct >= 100) throw new RegraErro('Desconto inválido.');
  if (entradaPct < 0 || entradaPct > 100) throw new RegraErro('Entrada inválida.');
  if (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > 120) throw new RegraErro('Número de parcelas inválido (1 a 120).');
  const valorFinal = round2(valorTabela * (1 - descontoPct / 100));
  const entrada = round2(valorFinal * (entradaPct / 100));
  const restante = valorFinal - entrada;
  const totalParcelas = round2(restante * PCT_PARCELAS_ATE_CHAVES);
  const parcela = round2(totalParcelas / parcelas);
  const saldo = round2(restante - totalParcelas);
  return { valorTabela, descontoPct, valorFinal, entradaPct, entrada, parcelas, parcela, totalParcelas, saldo };
}

/** RF-18 — alçada de desconto: acima do limite do papel exige aprovação. */
export const ALCADA_DESCONTO = { corretor: 3, gestor: 10, admin: 100 };
export const precisaAprovacao = (papel, descontoPct) => descontoPct > (ALCADA_DESCONTO[papel] ?? 0);

/** Regra 3 — multa 2% + juros 1% a.m. pro rata die. */
export function valorAtualizado(valor, diasAtraso) {
  if (diasAtraso <= 0) return round2(valor);
  return round2(valor * (1 + 0.02 + 0.01 * (diasAtraso / 30)));
}

export function diasEntre(deIso, ateIso) {
  const ms = new Date(ateIso).getTime() - new Date(deIso).getTime();
  return Math.floor(ms / 86400000);
}

/** Conversão: vendidos ÷ (vendidos + clientes no funil, inclusive perdidos). */
export function conversao(vendidos, clientesFunil) {
  const total = vendidos + clientesFunil;
  return total ? vendidos / total : 0;
}

/** Inadimplência: unidades com conta vencida ÷ unidades habitadas. */
export const inadimplencia = (comAtraso, habitadas) => (habitadas ? comAtraso / habitadas : 0);

/** Validade da reserva de unidade. */
export const VALIDADES_RESERVA_H = [48, 72, 168];
export const PRORROGACAO_H = 48;
export const VALIDADE_PROPOSTA_DIAS = 7;
export const ENCOMENDA_PARADA_DIAS = 3;

export const addHoras = (iso, h) => new Date(new Date(iso).getTime() + h * 3600000).toISOString();

/** Inconsistência #5: código de retirada aleatório, 4 dígitos, nunca parecido com um ano. */
export function codigoRetirada() {
  let c;
  do c = String(randomInt(0, 10000)).padStart(4, '0');
  while (/^(19|20)\d\d$/.test(c));
  return c;
}

/** Protocolos: PR-#####, ENC-####, CH-AAMM-###, RC-AAMM-###. */
export function protocoloChamado(tipo, agoraIso, seq) {
  const d = new Date(agoraIso);
  const aamm = String(d.getUTCFullYear()).slice(2) + String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${tipo === 'reclamacao' ? 'RC' : 'CH'}-${aamm}-${String(seq).padStart(3, '0')}`;
}

/** Cor da máscara de uma unidade (caderno de renders): R = andar, G = coluna, B = torre. */
export const corMascara = (andar, coluna, torre = 1) => [andar, coluna, torre];

export class RegraErro extends Error {
  constructor(msg, status = 422) { super(msg); this.status = status; }
}

export const ETAPAS = ['novo', 'visita', 'proposta', 'reserva', 'perdido'];
