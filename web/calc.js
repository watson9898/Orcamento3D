// Motor de calculo do Orca3D (sem dependencias; funciona no navegador e no Node)
(function (root) {
  'use strict';

  const DEFAULTS = {
    filPreco: 200,        // R$ pagos no lote de filamento
    filRolos: 3,          // quantos rolos no lote
    filGramasRolo: 1000,  // gramas por rolo
    impPreco: 2500,       // R$ da impressora
    impVidaHoras: 5000,   // horas de vida util estimada
    manutHora: 0.10,      // R$/h de manutencao (bico, PEI, graxa, correias)
    kwhPorHora: 0.10,     // consumo medio da impressora (kWh por hora imprimindo)
    tarifaKwh: 0.95,      // R$/kWh da conta de luz
    falhaPct: 10,         // % de impressoes que falham
    valorHora: 20,        // R$/h do seu trabalho (modelagem, acabamento, atendimento)
    lucroPct: 100,        // % de lucro sobre o custo
    taxaPlataforma: 0,    // % cobrada por Shopee/Mercado Livre etc.
    minimo: 15,           // pedido minimo em R$
    arredondar: 0.5,      // arredonda o preco para cima neste passo (0 = nao arredonda)
    investimento: 2700,   // impressora + primeiro filamento, para o painel de retorno
    nomeNegocio: '',
    validadeDias: 7,
  };

  function parseNum(v) {
    if (typeof v === 'number') return isFinite(v) && v > 0 ? v : 0;
    let s = String(v == null ? '' : v).trim().replace(/[^\d.,-]/g, '');
    if (!s) return 0;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(s);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function fmtBRL(n) {
    return 'R$ ' + (Number(n) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function calcQuote(job, cfg) {
    const c = Object.assign({}, DEFAULTS, cfg || {});
    const gramas = parseNum(job.gramas), horas = parseNum(job.horas);
    const qtd = Math.max(1, Math.round(parseNum(job.qtd) || 1));
    const precoGrama = parseNum(c.filPreco) / Math.max(1, parseNum(c.filRolos) * parseNum(c.filGramasRolo));
    const maqHora = parseNum(c.impPreco) / Math.max(1, parseNum(c.impVidaHoras)) + parseNum(c.manutHora);
    const falha = Math.min(parseNum(c.falhaPct), 90) / 100;

    const fil = gramas * precoGrama * qtd;
    const ene = horas * parseNum(c.kwhPorHora) * parseNum(c.tarifaKwh) * qtd;
    const maq = horas * maqHora * qtd;
    const resFalha = (fil + ene + maq) * (1 / (1 - falha) - 1);
    const trab = parseNum(job.horasTrabalho) * parseNum(c.valorHora);
    const extras = parseNum(job.extras);

    const itens = [
      { nome: 'Filamento', valor: fil },
      { nome: 'Energia', valor: ene },
      { nome: 'Desgaste da impressora', valor: maq },
      { nome: 'Reserva p/ falhas', valor: resFalha },
      { nome: 'Seu trabalho', valor: trab },
      { nome: 'Extras', valor: extras },
    ];
    const custo = itens.reduce((s, i) => s + i.valor, 0);
    const taxa = Math.min(parseNum(c.taxaPlataforma), 90) / 100;
    let preco = custo * (1 + parseNum(c.lucroPct) / 100) / (1 - taxa);
    const passo = parseNum(c.arredondar);
    if (passo) preco = Math.ceil(preco / passo - 1e-9) * passo;
    const minimo = parseNum(c.minimo);
    const minimoAplicado = preco < minimo;
    if (minimoAplicado) preco = minimo;
    preco = Math.round(preco * 100) / 100;
    const taxaValor = preco * taxa;
    const lucro = preco - taxaValor - custo;
    return {
      itens, custo, preco, precoUnit: preco / qtd, taxaValor, lucro,
      margem: preco ? lucro / preco : 0, minimoAplicado, qtd, gramas, horas,
    };
  }

  const api = { DEFAULTS, parseNum, fmtBRL, calcQuote };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Calc = api;
})(this);
