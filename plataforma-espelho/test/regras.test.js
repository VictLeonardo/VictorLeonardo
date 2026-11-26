import { test } from 'node:test';
import assert from 'node:assert/strict';
import { precoUnidade, simularProposta, valorAtualizado, conversao, inadimplencia, codigoRetirada, protocoloChamado, precisaAprovacao } from '../server/rules.js';

const tab = { base_m2: 14169, incremento_andar: 169, agio_vista: 200 };

test('Regra 1 — preço por andar e vista confere com a análise', () => {
  assert.equal(precoUnidade({ area: 98, andar: 1, frenteMar: true }, tab), 1_408_000);
  assert.equal(precoUnidade({ area: 74, andar: 1, frenteMar: false }, tab), 1_049_000);
  assert.equal(precoUnidade({ area: 98, andar: 8, frenteMar: true }, tab), 1_524_000);
});

test('Regra 2 — simulação da proposta do Apto 801', () => {
  const s = simularProposta({ valorTabela: 1_524_000 });
  assert.equal(s.entrada, 304_800);
  assert.equal(s.parcela, 5_080);
  assert.equal(s.saldo, 1_036_320);
  assert.throws(() => simularProposta({ valorTabela: 0 }));
});

test('Regra 3 — multa 2% + juros 1% a.m. pro rata', () => {
  assert.equal(valorAtualizado(1421.2, 29), 1463.36);
  assert.equal(valorAtualizado(1421.2, 38), 1467.63);
  assert.equal(valorAtualizado(1421.2, 0), 1421.2);
});

test('Conversão e inadimplência', () => {
  assert.equal(Math.round(conversao(17, 22) * 100), 44);
  assert.equal(Math.round(inadimplencia(4, 17) * 1000) / 10, 23.5);
});

test('Código de retirada nunca parece um ano e protocolos seguem o padrão', () => {
  for (let i = 0; i < 2000; i++) { const c = codigoRetirada(); assert.match(c, /^\d{4}$/); assert.doesNotMatch(c, /^(19|20)\d\d$/); }
  assert.equal(protocoloChamado('chamado', '2026-11-03T10:00:00Z', 24), 'CH-2611-024');
  assert.equal(protocoloChamado('reclamacao', '2026-11-03T10:00:00Z', 6), 'RC-2611-006');
});

test('Alçada de desconto', () => {
  assert.equal(precisaAprovacao('corretor', 3), false);
  assert.equal(precisaAprovacao('corretor', 5), true);
  assert.equal(precisaAprovacao('gestor', 8), false);
});
