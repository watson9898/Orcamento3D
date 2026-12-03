// Telas do Orca3D
(function () {
  'use strict';
  const { calcQuote, parseNum, fmtBRL, DEFAULTS } = window.Calc;
  const $ = id => document.getElementById(id);
  let db = window.Store.load();
  let lastFile = null;      // info do ultimo arquivo lido
  let editId = null;        // orcamento do historico sendo reaberto
  let filtro = 'todos';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtH = h => { const t = Math.round(h * 60); return Math.floor(t / 60) + 'h ' + String(t % 60).padStart(2, '0') + 'min'; };
  const num = v => String(Math.round(v * 100) / 100).replace('.', ',');

  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2400);
  }

  // ---------- abas ----------
  function showTab(t) {
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === 'tab-' + t));
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    if (t === 'hist') renderHist();
    if (t === 'cfg') renderCfg();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.t));
  window.appBack = () => {
    if (!$('tab-novo').classList.contains('on')) { showTab('novo'); return true; }
    return false;
  };

  // ---------- orcamento ----------
  const campos = ['cliente', 'fone', 'peca', 'gramas', 'hh', 'mm', 'qtd', 'trab', 'extras', 'material', 'prazo'];
  function readJob() {
    const v = id => $(id).value;
    return {
      cliente: v('cliente').trim(), fone: v('fone').trim(), peca: v('peca').trim(), material: v('material').trim() || 'PLA',
      prazo: Math.round(parseNum(v('prazo'))), gramas: parseNum(v('gramas')),
      horas: parseNum(v('hh')) + parseNum(v('mm')) / 60, qtd: Math.max(1, Math.round(parseNum(v('qtd')) || 1)),
      horasTrabalho: parseNum(v('trab')) / 60, extras: parseNum(v('extras')), lucroPct: Number($('lucro').value),
    };
  }
  function current() {
    const job = readJob();
    return { job, q: calcQuote(job, Object.assign({}, db.cfg, { lucroPct: job.lucroPct })) };
  }
  function update() {
    const { job, q } = current();
    $('lucroTx').textContent = job.lucroPct + '%';
    $('margemTx').textContent = job.lucroPct ? '(margem de ' + Math.round(job.lucroPct / (100 + job.lucroPct) * 100) + '% do preço)' : '';
    const ok = job.gramas > 0 && job.horas > 0;
    $('rPreco').textContent = ok ? fmtBRL(q.preco) : '—';
    $('rUnit').textContent = ok && q.qtd > 1 ? fmtBRL(q.precoUnit) + ' cada · ' + q.qtd + ' peças' : '';
    $('rLucro').textContent = ok ? fmtBRL(q.lucro) : '—';
    $('rCusto').textContent = fmtBRL(q.custo);
    const itens = q.itens.filter(i => i.valor > 0.004);
    if (q.taxaValor) itens.push({ nome: 'Taxa da plataforma', valor: q.taxaValor });
    $('rItens').innerHTML = itens.map(i => `<div class="it"><span>${esc(i.nome)}</span><span>${fmtBRL(i.valor)}</span></div>`).join('') ||
      '<div class="it"><span>Preencha peso e tempo</span><span></span></div>';
    const av = [];
    if (!job.gramas || !job.horas) av.push('Preencha o peso e o tempo de impressão (ou anexe o arquivo).');
    else if (q.minimoAplicado) av.push('Pedido mínimo aplicado: ' + fmtBRL(db.cfg.minimo) + '. Ajuste em Ajustes.');
    $('rAviso').hidden = !av.length; $('rAviso').textContent = av.join(' ');
  }
  campos.forEach(id => $(id).addEventListener('input', update));
  $('lucro').addEventListener('input', update);

  $('arquivo').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const box = $('fileInfo'); box.hidden = false; box.className = 'file-info'; box.textContent = 'Lendo ' + f.name + '…';
    try {
      const r = await window.Parse.readPrintFile(f.name, await f.arrayBuffer());
      lastFile = { nome: f.name, ...r };
      $('gramas').value = num(r.gramas);
      const t = Math.round(r.horas * 60);
      $('hh').value = Math.floor(t / 60); $('mm').value = t % 60;
      if (!$('peca').value) $('peca').value = f.name.replace(/\.gcode\.3mf$|\.3mf$|\.gcode$/i, '').replace(/[_-]+/g, ' ');
      if (r.filamentos && r.filamentos[0] && r.filamentos[0].tipo) $('material').value = [...new Set(r.filamentos.map(x => x.tipo))].join(' + ');
      const cores = (r.filamentos || []).map(x => x.cor ? `<span class="dot" style="background:${esc(x.cor)}"></span>` : '').join('');
      box.innerHTML = `✓ ${esc(f.name)}<br>${num(r.gramas)} g · ${fmtH(r.horas)} · ${r.placas} placa${r.placas > 1 ? 's' : ''} ${cores}`;
      update();
    } catch (err) {
      box.className = 'file-info err'; box.textContent = err.message;
    }
  });

  function textoCliente(job, q) {
    const c = db.cfg, L = [];
    L.push('*Orçamento' + (c.nomeNegocio ? ' — ' + c.nomeNegocio : '') + '*');
    if (job.cliente) L.push('Cliente: ' + job.cliente);
    L.push('Peça: ' + (job.peca || 'Impressão 3D'));
    L.push('Material: ' + job.material);
    if (q.qtd > 1) L.push('Quantidade: ' + q.qtd + ' (' + fmtBRL(q.precoUnit) + ' cada)');
    L.push('*Valor: ' + fmtBRL(q.preco) + '*');
    if (job.prazo) L.push('Prazo de produção: ' + job.prazo + (job.prazo > 1 ? ' dias úteis' : ' dia útil'));
    L.push('Orçamento válido por ' + c.validadeDias + ' dias.');
    return L.join('\n');
  }
  function validar(job) {
    if (!job.gramas || !job.horas) { toast('Preencha o peso e o tempo primeiro'); return false; }
    return true;
  }

  $('btnZap').onclick = () => {
    const { job, q } = current();
    if (!validar(job)) return;
    let fone = job.fone.replace(/\D/g, '');
    if (fone && fone.length <= 11) fone = '55' + fone;
    const url = 'https://wa.me/' + fone + '?text=' + encodeURIComponent(textoCliente(job, q));
    if (window.Android && Android.openUrl) Android.openUrl(url); else window.open(url, '_blank');
    salvar(true);
  };

  function desenharImagem(job, q) {
    const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'), c = db.cfg;
    const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#2B2014'); g.addColorStop(1, '#14110D');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = '#F2A33A'; x.fillRect(0, 0, W, 14);
    const font = (w, s) => w + ' ' + s + 'px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    x.fillStyle = '#A89C8E'; x.font = font(600, 34); x.fillText('ORÇAMENTO', 80, 130);
    x.fillStyle = '#F4EEE6'; x.font = font(800, 64); x.fillText(c.nomeNegocio || 'Impressão 3D', 80, 215);
    x.fillStyle = '#A89C8E'; x.font = font(400, 30); x.fillText(new Date().toLocaleDateString('pt-BR'), 80, 268);
    let y = 400;
    const linha = (k, v) => {
      x.fillStyle = '#A89C8E'; x.font = font(400, 34); x.fillText(k, 80, y);
      x.fillStyle = '#F4EEE6'; x.font = font(600, 40);
      let t = String(v); while (x.measureText(t).width > W - 160 && t.length > 4) t = t.slice(0, -2) + '…';
      x.fillText(t, 80, y + 52); y += 130;
    };
    if (job.cliente) linha('Cliente', job.cliente);
    linha('Peça', job.peca || 'Impressão 3D');
    linha('Material', job.material + (q.qtd > 1 ? '  ·  ' + q.qtd + ' unidades' : ''));
    if (job.prazo) linha('Prazo de produção', job.prazo + (job.prazo > 1 ? ' dias úteis' : ' dia útil'));
    x.fillStyle = '#2E2418'; x.beginPath(); x.roundRect(60, H - 400, W - 120, 250, 36); x.fill();
    x.fillStyle = '#A89C8E'; x.font = font(600, 32); x.fillText('VALOR', 110, H - 320);
    x.fillStyle = '#FFC877'; x.font = font(900, 110); x.fillText(fmtBRL(q.preco), 110, H - 200);
    if (q.qtd > 1) { x.fillStyle = '#A89C8E'; x.font = font(400, 30); x.fillText(fmtBRL(q.precoUnit) + ' cada', 110, H - 165); }
    x.fillStyle = '#A89C8E'; x.font = font(400, 28); x.fillText('Válido por ' + c.validadeDias + ' dias', 80, H - 80);
    return cv;
  }

  $('btnImg').onclick = async () => {
    const { job, q } = current();
    if (!validar(job)) return;
    const cv = desenharImagem(job, q), texto = textoCliente(job, q);
    salvar(true);
    if (window.Android && Android.shareImage) { Android.shareImage(cv.toDataURL('image/png').split(',')[1], texto); return; }
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    const file = new File([blob], 'orcamento.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text: texto }); } catch (e) { /* cancelado */ }
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'orcamento.png'; a.click();
      toast('Imagem baixada');
    }
  };

  function salvar(silencioso) {
    const { job, q } = current();
    if (!validar(job)) return;
    const reg = { job, preco: q.preco, custo: q.custo, lucro: q.lucro, data: Date.now(), status: 'pendente', arquivo: lastFile && lastFile.nome };
    const old = editId && db.hist.find(h => h.id === editId);
    if (old) Object.assign(old, reg, { status: old.status, data: old.data });
    else { reg.id = ++db.seq; db.hist.unshift(reg); editId = reg.id; }
    window.Store.save(db);
    if (!silencioso) toast('Orçamento salvo no histórico');
  }
  $('btnSalvar').onclick = () => salvar(false);
  $('btnLimpar').onclick = () => limpar();
  function limpar() {
    campos.forEach(id => $(id).value = '');
    $('qtd').value = 1; $('material').value = 'PLA'; $('prazo').value = 3; $('lucro').value = db.cfg.lucroPct;
    $('fileInfo').hidden = true; lastFile = null; editId = null; update();
  }
  function abrir(h) {
    const j = h.job, t = Math.round(j.horas * 60);
    Object.assign($('cliente'), { value: j.cliente }); $('fone').value = j.fone || ''; $('peca').value = j.peca;
    $('gramas').value = num(j.gramas); $('hh').value = Math.floor(t / 60); $('mm').value = t % 60; $('qtd').value = j.qtd;
    $('trab').value = Math.round(j.horasTrabalho * 60) || ''; $('extras').value = j.extras ? num(j.extras) : '';
    $('material').value = j.material; $('prazo').value = j.prazo || ''; $('lucro').value = j.lucroPct;
    $('fileInfo').hidden = true; editId = h.id; update(); showTab('novo');
  }

  // ---------- historico ----------
  function renderHist() {
    const vend = db.hist.filter(h => h.status === 'vendido');
    const rec = vend.reduce((s, h) => s + h.lucro, 0), tot = parseNum(db.cfg.investimento);
    $('retVal').textContent = fmtBRL(rec); $('retTot').textContent = fmtBRL(tot);
    $('retBar').style.width = Math.min(100, tot ? rec / tot * 100 : 0) + '%';
    $('retTx').textContent = !vend.length ? 'Marque os orçamentos como vendidos para acompanhar.'
      : rec >= tot ? 'Investimento pago! Daqui pra frente é lucro.' : 'Faltam ' + fmtBRL(tot - rec) + ' · ' + vend.length + ' venda(s)';
    const lista = db.hist.filter(h => filtro === 'todos' || h.status === filtro);
    $('histLista').innerHTML = lista.length ? lista.map(h => `
      <div class="h-item" data-id="${h.id}">
        <div class="h-top">
          <div><div class="h-tit">${esc(h.job.peca || 'Impressão 3D')}<span class="tag ${h.status === 'vendido' ? 'v' : ''}">${h.status}</span></div>
            <div class="h-sub">${esc(h.job.cliente || 'Sem cliente')} · ${new Date(h.data).toLocaleDateString('pt-BR')} · ${num(h.job.gramas)} g · ${fmtH(h.job.horas)}</div></div>
          <div><div class="h-preco">${fmtBRL(h.preco)}</div><div class="h-luc">lucro ${fmtBRL(h.lucro)}</div></div>
        </div>
        <div class="h-acts">
          <button class="btn sm" data-a="vend">${h.status === 'vendido' ? 'Desfazer venda' : 'Marcar vendido'}</button>
          <button class="btn sm ghost" data-a="abrir">Abrir</button>
          <button class="btn sm ghost" data-a="del">Apagar</button>
        </div>
      </div>`).join('') : '<div class="vazio">Nenhum orçamento ainda.</div>';
  }
  $('histLista').onclick = e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const id = Number(b.closest('.h-item').dataset.id), h = db.hist.find(x => x.id === id);
    if (b.dataset.a === 'vend') h.status = h.status === 'vendido' ? 'pendente' : 'vendido';
    if (b.dataset.a === 'abrir') return abrir(h);
    if (b.dataset.a === 'del') {
      if (b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Confirmar?'; return; }
      db.hist = db.hist.filter(x => x.id !== id); if (editId === id) editId = null;
    }
    window.Store.save(db); renderHist();
  };
  document.querySelectorAll('.chip').forEach(c => c.onclick = () => {
    filtro = c.dataset.f; document.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === c)); renderHist();
  });

  // ---------- ajustes ----------
  const CFG = [
    ['Seu negócio', [['nomeNegocio', 'Nome que aparece no orçamento', 'text', 'Ex.: Ateliê 3D'], ['validadeDias', 'Validade do orçamento (dias)']]],
    ['Filamento', [['filPreco', 'Quanto pagou no lote (R$)'], ['filRolos', 'Quantos rolos'], ['filGramasRolo', 'Gramas por rolo']]],
    ['Impressora', [['impPreco', 'Preço da impressora (R$)'], ['impVidaHoras', 'Vida útil (horas)', 0, 'Uso comum: 3.000 a 6.000 h'],
      ['manutHora', 'Manutenção por hora (R$)', 0, 'Bico, placa PEI, correias, graxa']]],
    ['Energia', [['kwhPorHora', 'Consumo (kWh por hora)', 0, 'Bambu A1 ≈ 0,10 com PLA'], ['tarifaKwh', 'Tarifa da luz (R$/kWh)', 0, 'Veja na sua conta, com impostos']]],
    ['Preço', [['lucroPct', 'Lucro sobre o custo (%)', 0, '100% = preço é o dobro do custo'], ['falhaPct', 'Impressões que falham (%)'],
      ['valorHora', 'Valor da sua hora (R$)'], ['minimo', 'Pedido mínimo (R$)'], ['taxaPlataforma', 'Taxa da loja online (%)', 0, 'Shopee/Mercado Livre ≈ 20%. Deixe 0 para venda direta'],
      ['arredondar', 'Arredondar para cima em (R$)', 0, '0,50 deixa o preço redondo']]],
    ['Retorno do investimento', [['investimento', 'Total investido (R$)', 0, 'Impressora + filamento inicial']]],
  ];
  function renderCfg() {
    $('cfgForm').innerHTML = CFG.map(([g, fs]) => `<fieldset><legend>${g}</legend>${fs.map(([k, l, type, hint]) => `
      <div class="f"><label for="c_${k}">${l}</label>
      <input id="c_${k}" data-k="${k}" ${type === 'text' ? `placeholder="${hint || ''}"` : 'inputmode="decimal"'} value="${esc(type === 'text' ? db.cfg[k] : num(db.cfg[k]))}">
      ${hint && type !== 'text' ? `<div class="hint">${hint}</div>` : ''}</div>`).join('')}</fieldset>`).join('');
  }
  $('cfgForm').addEventListener('input', e => {
    const k = e.target.dataset.k; if (!k) return;
    db.cfg[k] = k === 'nomeNegocio' ? e.target.value : parseNum(e.target.value);
    if (k === 'lucroPct') $('lucro').value = db.cfg.lucroPct;
    window.Store.save(db); update();
  });
  $('btnPadrao').onclick = () => { db.cfg = Object.assign({}, DEFAULTS, { nomeNegocio: db.cfg.nomeNegocio }); window.Store.save(db); renderCfg(); $('lucro').value = db.cfg.lucroPct; update(); toast('Valores padrão restaurados'); };

  $('lucro').value = db.cfg.lucroPct;
  update();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
