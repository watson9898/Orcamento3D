// node web/test/calc.test.js
const assert = require('assert');
const { DEFAULTS, parseNum, calcQuote, fmtBRL } = require('../calc.js');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.005, `${msg}: ${a} != ${b}`);
const item = (q, nome) => q.itens.find(i => i.nome === nome).valor;

// parseNum aceita virgula, ponto de milhar e vazio
assert.strictEqual(parseNum('12,5'), 12.5);
assert.strictEqual(parseNum('1.234,5'), 1234.5);
assert.strictEqual(parseNum('7.5'), 7.5);
assert.strictEqual(parseNum(''), 0);
assert.strictEqual(parseNum('abc'), 0);
assert.strictEqual(parseNum(-3), 0);

// 100 g, 5 h, padroes
let q = calcQuote({ gramas: 100, horas: 5, horasTrabalho: 0, extras: 0, qtd: 1 }, DEFAULTS);
near(item(q, 'Filamento'), 6.6667, 'filamento');
near(item(q, 'Energia'), 0.475, 'energia');
near(item(q, 'Desgaste da impressora'), 3.0, 'maquina');
near(item(q, 'Reserva p/ falhas'), (6.6667 + 0.475 + 3) * (1 / 0.9 - 1), 'falha');
near(q.custo, 11.2685, 'custo');
assert.strictEqual(q.preco, 23.0);            // 22,54 arredondado p/ cima em R$ 0,50
assert.strictEqual(q.minimoAplicado, false);
near(q.lucro, 23 - 11.2685, 'lucro');

// mao de obra e extras entram no custo; quantidade multiplica so a impressao
q = calcQuote({ gramas: 100, horas: 5, horasTrabalho: 1, extras: 4, qtd: 2 }, DEFAULTS);
near(q.custo, 11.2685 * 2 + 20 + 4, 'custo com trabalho/extras/qtd');
near(q.precoUnit, q.preco / 2, 'preco unitario');

// abaixo do minimo sobe para o minimo
q = calcQuote({ gramas: 10, horas: 1, horasTrabalho: 0, extras: 0, qtd: 1 }, DEFAULTS);
assert.strictEqual(q.preco, 15);
assert.strictEqual(q.minimoAplicado, true);

// taxa de plataforma 20%: preco cobre a taxa e o lucro continua 100% do custo
q = calcQuote({ gramas: 100, horas: 5, horasTrabalho: 0, extras: 0, qtd: 1 }, { ...DEFAULTS, taxaPlataforma: 20 });
assert.ok(q.preco >= 11.2685 * 2 / 0.8, 'preco com taxa');
assert.ok(q.lucro >= 11.2685 - 0.01, 'lucro apos taxa');

assert.strictEqual(fmtBRL(1234.5), 'R$ 1.234,50');
console.log('ok');
