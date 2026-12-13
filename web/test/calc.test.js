// node web/test/calc.test.js
const assert = require('assert');
const { DEFAULTS, FILAMENT_PRESETS, CHANNELS, parseNum, calcQuote, fmtBRL, marketBenchmark } = require('../calc.js');

// PLA padrao = R$ 100/kg
assert.strictEqual(DEFAULTS.filPreco / (DEFAULTS.filRolos * DEFAULTS.filGramasRolo) * 1000, 100);
assert.strictEqual(FILAMENT_PRESETS.PLA.precoKgPadrao, 100);

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg}: ${a} != ${b}`);
const item = (q, nome) => q.itens.find(i => i.nome === nome).valor;

// parseNum aceita virgula, ponto de milhar e vazio
assert.strictEqual(parseNum('12,5'), 12.5);
assert.strictEqual(parseNum('1.234,5'), 1234.5);
assert.strictEqual(parseNum('7.5'), 7.5);
assert.strictEqual(parseNum(''), 0);
assert.strictEqual(parseNum('abc'), 0);
assert.strictEqual(parseNum(-3), 0);

// 100 g, 5 h, padroes realistas Bambu Lab A1 (PLA R$ 100/kg, 0.15 kWh/h, 4000 h vida util, R$ 0.15/h manut)
let q = calcQuote({ gramas: 100, horas: 5, horasTrabalho: 0, extras: 0, qtd: 1, canal: 'direto' }, DEFAULTS);
near(item(q, 'Filamento'), 10.0, 'filamento');
near(item(q, 'Energia'), 0.7125, 'energia');
near(item(q, 'Desgaste da impressora'), 3.875, 'maquina');
near(item(q, 'Reserva p/ falhas'), (10.0 + 0.7125 + 3.875) * (1 / 0.9 - 1), 'falha');
near(q.custo, 16.2083, 'custo');
assert.strictEqual(q.preco, 32.5);            // 32,42 arredondado p/ cima em R$ 0,50
assert.strictEqual(q.minimoAplicado, false);
near(q.lucro, 32.5 - 16.2083, 'lucro');

// mao de obra e extras entram no custo; quantidade multiplica so a impressao
q = calcQuote({ gramas: 100, horas: 5, horasTrabalho: 1, extras: 4, qtd: 2, canal: 'direto' }, DEFAULTS);
near(q.custo, 16.2083 * 2 + 20 + 4, 'custo com trabalho/extras/qtd');
near(q.precoUnit, q.preco / 2, 'preco unitario');
near(q.ganhoTotal, q.lucro + 20, 'ganho total = lucro + trabalho');

// abaixo do minimo sobe para o minimo
q = calcQuote({ gramas: 10, horas: 1, horasTrabalho: 0, extras: 0, qtd: 1, canal: 'direto' }, DEFAULTS);
assert.strictEqual(q.preco, 15);
assert.strictEqual(q.minimoAplicado, true);

// canal Shopee (20% + R$ 4,00 fixa): preco cobre taxa percentual + fixa e lucro continua >= 100% do custo
q = calcQuote({ gramas: 100, horas: 5, horasTrabalho: 0.25, extras: 0, qtd: 1, canal: 'shopee' }, DEFAULTS);
assert.strictEqual(q.taxaPct, CHANNELS.shopee.taxaPlataforma);
assert.strictEqual(q.taxaFixa, CHANNELS.shopee.taxaFixa);
assert.ok(q.lucro >= q.custo - 0.05, 'lucro apos taxa Shopee');

// canal Mercado Livre (16% + R$ 6,00 fixa)
q = calcQuote({ gramas: 100, horas: 5, horasTrabalho: 0.25, extras: 0, qtd: 1, canal: 'ml' }, DEFAULTS);
assert.strictEqual(q.taxaPct, CHANNELS.ml.taxaPlataforma);
assert.strictEqual(q.taxaFixa, CHANNELS.ml.taxaFixa);
assert.ok(q.lucro >= q.custo - 0.05, 'lucro apos taxa ML');

// taxa personalizada em Ajustes
q = calcQuote({ gramas: 100, horas: 5, horasTrabalho: 0, extras: 0, qtd: 1, canal: 'custom' }, { ...DEFAULTS, taxaPlataforma: 20, taxaFixa: 2 });
assert.ok(q.preco >= (16.2083 * 2 + 2) / 0.8, 'preco com taxa custom');
assert.ok(q.lucro >= 16.2083 - 0.05, 'lucro apos taxa custom');

// termometro de mercado
const mBaixo = marketBenchmark(100, 5, 1, 25);
assert.strictEqual(mBaixo.status, 'baixo');
const mComp = marketBenchmark(100, 5, 1, 75);
assert.strictEqual(mComp.status, 'competitivo');
const mAlto = marketBenchmark(100, 5, 1, 180);
assert.strictEqual(mAlto.status, 'alto');

// cupom percentual (-10%) e preco final editavel
const { findCoupon } = require('../calc.js');
const cp = findCoupon('bemvindo10');
assert.strictEqual(cp.valor, 10);
q = calcQuote({ gramas: 100, horas: 5, horasTrabalho: 0.25, extras: 0, qtd: 1, canal: 'direto', cupomObj: cp }, DEFAULTS);
assert.strictEqual(q.precoCalc, 42.5);
near(q.desconto, 4.25, 'desconto 10%');
near(q.preco, 38.25, 'preco com cupom');

// preco manual sobrescreve o final e recalcula lucro
q = calcQuote({ gramas: 100, horas: 5, horasTrabalho: 0.25, extras: 0, qtd: 1, canal: 'direto', precoManual: 50 }, DEFAULTS);
assert.strictEqual(q.preco, 50);
assert.strictEqual(q.precoEditado, true);
near(q.lucro, 50 - 21.2083, 'lucro recalculado com preco manual');

assert.strictEqual(fmtBRL(1234.5), 'R$ 1.234,50');
assert.strictEqual(fmtBRL(-12.5), '-R$ 12,50');
console.log('ok');
