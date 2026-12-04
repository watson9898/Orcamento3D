// Telas do Orca3D
(function () {
  'use strict';
  const { calcQuote, parseNum, fmtBRL, DEFAULTS, CHANNELS } = window.Calc;
  const $ = id => document.getElementById(id);
  let db = window.Store.load();
  let lastFile = null;      // info do ultimo arquivo lido
  let editId = null;        // orcamento do historico sendo reaberto
  let filtro = 'todos';
  let canal = 'direto';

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

  // ---------- canais ----------
  function setCanal(ch) {
    canal = CHANNELS[ch] ? ch : 'direto';
    document.querySelectorAll('#canais .chip').forEach(b => b.classList.toggle('on', b.dataset.ch === canal));
    update();
  }
  document.querySelectorAll('#canais .chip').forEach(b => b.onclick = () => setCanal(b.dataset.ch));

  // ---------- orcamento ----------
  const campos = ['cliente', 'fone', 'peca', 'gramas', 'hh', 'mm', 'qtd', 'trab', 'extras', 'material', 'prazo'];
  function readJob() {
    const v = id => $(id).value;
    return {
      cliente: v('cliente').trim(), fone: v('fone').trim(), peca: v('peca').trim(), material: v('material').trim() || 'PLA',
      prazo: Math.round(parseNum(v('prazo'))), gramas: parseNum(v('gramas')),
      horas: parseNum(v('hh')) + parseNum(v('mm')) / 60, qtd: Math.max(1, Math.round(parseNum(v('qtd')) || 1)),
      horasTrabalho: parseNum(v('trab')) / 60, extras: parseNum(v('extras')), lucroPct: Number($('lucro').value),
      canal,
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
    const unitParts = [];
    if (ok && q.qtd > 1) unitParts.push(fmtBRL(q.precoUnit) + ' cada · ' + q.qtd + ' peças');
    if (ok && canal !== 'direto' && CHANNELS[canal]) unitParts.push(CHANNELS[canal].nome);
    $('rUnit').textContent = unitParts.join(' · ');
    $('rLucro').textContent = ok ? fmtBRL(q.lucro) : '—';
    $('rGanho').textContent = ok && job.horasTrabalho > 0 ? 'total no bolso: ' + fmtBRL(q.ganhoTotal) : '';
    $('rCusto').textContent = fmtBRL(q.custo);

    const itens = q.itens.filter(i => i.valor > 0.004);
    if (q.taxaValor > 0.004) {
      const descTaxa = q.taxaFixa ? `Taxa ${CHANNELS[canal]?.nome || 'plataforma'} (${q.taxaPct}% + ${fmtBRL(q.taxaFixa)})` : `Taxa da plataforma (${q.taxaPct}%)`;
      itens.push({ nome: descTaxa, valor: q.taxaValor });
    }
    $('rItens').innerHTML = itens.map(i => `<div class="it"><span>${esc(i.nome)}</span><span>${fmtBRL(i.valor)}</span></div>`).join('') ||
      '<div class="it"><span>Preencha peso e tempo</span><span></span></div>';

    if (ok && q.mercado) {
      $('rMercado').hidden = false;
      $('mBadge').className = 'merc-badge ' + q.mercado.status;
      $('mBadge').textContent = q.mercado.label;
      $('mFaixa').textContent = 'Mercado BR: ' + fmtBRL(q.mercado.baixo) + ' a ' + fmtBRL(q.mercado.alto);
      $('mDica').textContent = q.mercado.dica;
    } else {
      $('rMercado').hidden = true;
    }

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
    if (job.cliente) L.push('Olá, ' + job.cliente + '! Segue seu orçamento:');
    L.push('*Orçamento' + (c.nomeNegocio ? ' — ' + c.nomeNegocio : ' de Impressão 3D') + '*');
    L.push('Peça: ' + (job.peca || 'Impressão 3D'));
    L.push('Material: ' + job.material);
    if (q.qtd > 1) L.push('Quantidade: ' + q.qtd + ' un. (' + fmtBRL(q.precoUnit) + ' cada)');
    L.push('*Valor total: ' + fmtBRL(q.preco) + '*');
    if (job.prazo) L.push('Prazo de produção: ' + job.prazo + (job.prazo > 1 ? ' dias úteis' : ' dia útil'));
    if (c.chavePix) L.push('Pix: ' + c.chavePix);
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

  $('btnCopiar').onclick = async () => {
    const { job, q } = current();
    if (!validar(job)) return;
    const txt = textoCliente(job, q);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(txt);
      else {
        const ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
      }
      salvar(true);
      toast('Orçamento copiado!');
    } catch (e) {
      toast('Não foi possível copiar');
    }
  };

  function desenharImagem(job, q) {
    const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'), c = db.cfg;
    const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#2B2014'); g.addColorStop(1, '#14110D');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = '#F2A33A'; x.fillRect(0, 0, W, 14);
    const font = (w, s) => w + ' ' + s + 'px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    x.fillStyle = '#A89C8E'; x.font = font(600, 32); x.fillText('ORÇAMENTO DE IMPRESSÃO 3D', 80, 120);
    x.fillStyle = '#F4EEE6'; x.font = font(800, 62); x.fillText(c.nomeNegocio || 'Orça3D', 80, 200);
    x.fillStyle = '#A89C8E'; x.font = font(400, 28); x.fillText(new Date().toLocaleDateString('pt-BR'), 80, 250);
    x.fillStyle = '#3A332B'; x.fillRect(80, 290, W - 160, 2);

    let y = 370;
    const linha = (k, v) => {
      x.fillStyle = '#A89C8E'; x.font = font(400, 30); x.fillText(k, 80, y);
      x.fillStyle = '#F4EEE6'; x.font = font(600, 38);
      let t = String(v); while (x.measureText(t).width > W - 160 && t.length > 4) t = t.slice(0, -2) + '…';
      x.fillText(t, 80, y + 48); y += 116;
    };
    if (job.cliente) linha('Cliente', job.cliente);
    linha('Peça', job.peca || 'Impressão 3D');
    linha('Material', job.material + (q.qtd > 1 ? '  ·  ' + q.qtd + ' unidades' : ''));
    if (job.prazo) linha('Prazo de produção', job.prazo + (job.prazo > 1 ? ' dias úteis' : ' dia útil'));

    x.fillStyle = '#2E2418'; x.beginPath(); x.roundRect(60, H - 410, W - 120, 255, 36); x.fill();
    x.strokeStyle = '#5A4325'; x.lineWidth = 2; x.stroke();
    x.fillStyle = '#A89C8E'; x.font = font(600, 30); x.fillText('VALOR TOTAL', 110, H - 335);
    x.fillStyle = '#FFC877'; x.font = font(900, 108); x.fillText(fmtBRL(q.preco), 110, H - 220);
    if (q.qtd > 1) { x.fillStyle = '#A89C8E'; x.font = font(400, 30); x.fillText(fmtBRL(q.precoUnit) + ' cada', 110, H - 178); }
    x.fillStyle = '#A89C8E'; x.font = font(400, 26);
    const rodape = 'Válido por ' + c.validadeDias + ' dias' + (c.chavePix ? '  ·  Pix: ' + c.chavePix : '');
    let r = rodape; while (x.measureText(r).width > W - 160 && r.length > 4) r = r.slice(0, -2) + '…';
    x.fillText(r, 80, H - 80);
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
    $('qtd').value = 1; $('material').value = 'PLA'; $('prazo').value = 3;
    $('trab').value = db.cfg.preparoMin || '';
    $('lucro').value = db.cfg.lucroPct;
    $('fileInfo').hidden = true; lastFile = null; editId = null;
    setCanal('direto');
  }
  function abrir(h) {
    const j = h.job, t = Math.round(j.horas * 60);
    Object.assign($('cliente'), { value: j.cliente }); $('fone').value = j.fone || ''; $('peca').value = j.peca;
    $('gramas').value = num(j.gramas); $('hh').value = Math.floor(t / 60); $('mm').value = t % 60; $('qtd').value = j.qtd;
    $('trab').value = Math.round(j.horasTrabalho * 60) || ''; $('extras').value = j.extras ? num(j.extras) : '';
    $('material').value = j.material; $('prazo').value = j.prazo || ''; $('lucro').value = j.lucroPct;
    $('fileInfo').hidden = true; editId = h.id;
    setCanal(j.canal || 'direto');
    showTab('novo');
  }

  // ---------- historico ----------
  function renderHist() {
    const vend = db.hist.filter(h => h.status === 'vendido');
    const rec = vend.reduce((s, h) => s + h.lucro, 0), tot = parseNum(db.cfg.investimento);
    const fat = vend.reduce((s, h) => s + h.preco, 0);
    $('retVal').textContent = fmtBRL(rec); $('retTot').textContent = fmtBRL(tot);
    $('retBar').style.width = Math.min(100, tot ? rec / tot * 100 : 0) + '%';
    $('retTx').textContent = !vend.length ? 'Marque os orçamentos como vendidos para acompanhar.'
      : rec >= tot ? 'Investimento pago! Daqui pra frente é lucro.' : 'Faltam ' + fmtBRL(tot - rec) + ' · ' + vend.length + ' venda(s)';
    if (vend.length) {
      $('retStats').hidden = false;
      $('retStats').innerHTML = `<span>Faturado: <b>${fmtBRL(fat)}</b></span><span>Lucro: <b>${fmtBRL(rec)}</b></span><span>Ticket médio: <b>${fmtBRL(fat / vend.length)}</b></span>`;
    } else {
      $('retStats').hidden = true;
    }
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
  document.querySelectorAll('.filtros .chip').forEach(c => c.onclick = () => {
    filtro = c.dataset.f; document.querySelectorAll('.filtros .chip').forEach(x => x.classList.toggle('on', x === c)); renderHist();
  });

  // ---------- ajustes ----------
  const CFG = [
    ['Seu negócio', [
      ['nomeNegocio', 'Nome que aparece no orçamento', 'text', 'Ex.: Ateliê 3D'],
      ['chavePix', 'Chave Pix (opcional)', 'text', 'Aparece no texto e na imagem do orçamento'],
      ['validadeDias', 'Validade do orçamento (dias)'],
    ]],
    ['Filamento', [['filPreco', 'Quanto pagou no lote (R$)'], ['filRolos', 'Quantos rolos'], ['filGramasRolo', 'Gramas por rolo']]],
    ['Impressora', [['impPreco', 'Preço da impressora (R$)'], ['impVidaHoras', 'Vida útil (horas)', 0, 'Uso comercial: 3.000 a 5.000 h'],
      ['manutHora', 'Manutenção por hora (R$)', 0, 'Bico, placa PEI, correias, graxa']]],
    ['Energia', [['kwhPorHora', 'Consumo (kWh por hora)', 0, 'Bambu A1 ≈ 0,15 kWh/h com PLA'], ['tarifaKwh', 'Tarifa da luz (R$/kWh)', 0, 'Média Brasil: R$ 0,85 a R$ 1,10']]],
    ['Preço e mão de obra', [
      ['lucroPct', 'Lucro sobre o custo (%)', 0, '100% = preço é o dobro do custo'],
      ['falhaPct', 'Impressões que falham (%)', 0, 'Recomendado: 5% a 10%'],
      ['valorHora', 'Valor da sua hora (R$)', 0, 'Média mercado: R$ 20 a R$ 40/h'],
      ['preparoMin', 'Preparo padrão por orçamento (min)', 0, 'Fatiar, limpar mesa, tirar suportes, atender'],
      ['minimo', 'Pedido mínimo (R$)', 0, 'Padrão de mercado: R$ 15 a R$ 25'],
      ['arredondar', 'Arredondar para cima em (R$)', 0, '0,50 deixa o preço redondo'],
    ]],
    ['Canal personalizado ("Outro")', [
      ['taxaPlataforma', 'Taxa percentual (%)', 0, 'Ex.: maquininha, Elo7 ou loja própria'],
      ['taxaFixa', 'Taxa fixa por pedido (R$)', 0, 'Ex.: R$ 4,00 na Shopee ou R$ 6,00 no ML'],
    ]],
    ['Retorno do investimento', [['investimento', 'Total investido (R$)', 0, 'Impressora + filamento inicial']]],
  ];
  const TEXT_KEYS = new Set(['nomeNegocio', 'chavePix']);
  function renderCfg() {
    $('cfgForm').innerHTML = CFG.map(([g, fs]) => `<fieldset><legend>${g}</legend>${fs.map(([k, l, type, hint]) => `
      <div class="f"><label for="c_${k}">${l}</label>
      <input id="c_${k}" data-k="${k}" ${type === 'text' ? `placeholder="${hint || ''}"` : 'inputmode="decimal"'} value="${esc(type === 'text' ? db.cfg[k] : num(db.cfg[k]))}">
      ${hint && type !== 'text' ? `<div class="hint">${hint}</div>` : ''}</div>`).join('')}</fieldset>`).join('');
  }
  $('cfgForm').addEventListener('input', e => {
    const k = e.target.dataset.k; if (!k) return;
    db.cfg[k] = TEXT_KEYS.has(k) ? e.target.value : parseNum(e.target.value);
    if (k === 'lucroPct') $('lucro').value = db.cfg.lucroPct;
    window.Store.save(db); update();
  });
  $('btnPadrao').onclick = () => {
    db.cfg = Object.assign({}, DEFAULTS, { nomeNegocio: db.cfg.nomeNegocio, chavePix: db.cfg.chavePix });
    window.Store.save(db); renderCfg(); $('lucro').value = db.cfg.lucroPct; $('trab').value = db.cfg.preparoMin || '';
    update(); toast('Valores padrão restaurados');
  };

  $('lucro').value = db.cfg.lucroPct;
  $('trab').value = db.cfg.preparoMin || '';
  update();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
