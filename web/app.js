// Telas do Orca3D
(function () {
  'use strict';
  const { calcQuote, parseNum, fmtBRL, findCoupon, DEFAULTS, FILAMENT_PRESETS, CHANNELS, DEFAULT_COUPONS } = window.Calc;
  const $ = id => document.getElementById(id);
  let db = window.Store.load();
  let lastFile = null;      // info do ultimo arquivo lido
  let previewUrl = null;    // dataURL da foto da peca ou previa 3D
  let editId = null;        // orcamento do historico sendo reaberto
  let filtro = 'todos';
  let canal = 'direto';
  let material = 'PLA';
  let activeCoupon = null;  // objeto { codigo, tipo, valor }

  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtH = h => { const t = Math.round(h * 60); return Math.floor(t / 60) + 'h ' + String(t % 60).padStart(2, '0') + 'min'; };
  const num = v => String(Math.round(v * 100) / 100).replace('.', ',');
  const slug = s => String(s || 'orcamento').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'orcamento';

  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2400);
  }

  // ---------- abas ----------
  function showTab(t) {
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === 'tab-' + t));
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    if (t === 'cat') renderCatalogo();
    if (t === 'hist') renderHist();
    if (t === 'ia') renderIaTab();
    if (t === 'cfg') { renderCfg(); renderCfgCupons(); renderCfgAi(); renderBackupStatus(); }
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.t));
  window.appBack = () => {
    const em = $('catEditModal');
    if (em && !em.hidden) { fecharEditorCatalogo(); return true; }
    const m = $('catModal');
    if (m && !m.hidden) { fecharModalCatalogo(); return true; }
    if (!$('tab-novo').classList.contains('on')) { showTab('novo'); return true; }
    return false;
  };

  // ---------- foto / previa da peca ----------
  function setPreview(dataUrl, label) {
    previewUrl = dataUrl || null;
    if (previewUrl) {
      $('fotoThumb').innerHTML = `<img src="${previewUrl}" alt="Prévia">`;
      $('fotoTx').textContent = label || 'Imagem pronta para aparecer no PDF do cliente';
      $('btnRemFoto').hidden = false;
    } else {
      $('fotoThumb').innerHTML = '<span>Sem foto</span>';
      $('fotoTx').textContent = 'Automática ao anexar .STL/.3MF ou escolha uma foto sua';
      $('btnRemFoto').hidden = true;
    }
  }
  function handleFotoFile(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      // redimensiona para manter leve no historico e PDF
      const img = new Image();
      img.onload = () => {
        const MAX = 900;
        let w = img.width, h = img.height;
        if (w > MAX || h > MAX) {
          if (w > h) { h = Math.round(h * MAX / w); w = MAX; }
          else { w = Math.round(w * MAX / h); h = MAX; }
        }
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        setPreview(cv.toDataURL('image/jpeg', 0.88), 'Foto selecionada: ' + f.name);
        toast('Foto anexada ao orçamento!');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  }
  $('fotoInput').addEventListener('change', handleFotoFile);
  $('fotoDriveInput').addEventListener('change', handleFotoFile);
  $('btnRemFoto').onclick = () => setPreview(null);

  // ---------- material e preco/kg ----------
  function defaultPrecoKg(mat) {
    if (db.precosKg && db.precosKg[mat] > 0) return db.precosKg[mat];
    if (mat === 'PLA') {
      return Math.round((parseNum(db.cfg.filPreco) / Math.max(1, parseNum(db.cfg.filRolos) * parseNum(db.cfg.filGramasRolo)) * 1000) * 100) / 100;
    }
    return (FILAMENT_PRESETS && FILAMENT_PRESETS[mat] && FILAMENT_PRESETS[mat].precoKgPadrao) || 95;
  }
  function setMaterial(mat, customPrecoKg) {
    material = FILAMENT_PRESETS && FILAMENT_PRESETS[mat] ? mat : 'PLA';
    document.querySelectorAll('#matChips .chip').forEach(b => b.classList.toggle('on', b.dataset.mat === material));
    const pkg = customPrecoKg > 0 ? customPrecoKg : defaultPrecoKg(material);
    $('precoKg').value = num(pkg);
    if (lastFile && lastFile.estimado && !lastFile.manualOverride) recalcFromStlOpts();
    else update();
  }
  document.querySelectorAll('#matChips .chip').forEach(b => b.onclick = () => setMaterial(b.dataset.mat));
  $('precoKg').addEventListener('input', () => {
    const v = parseNum($('precoKg').value);
    if (v > 0) {
      db.precosKg = db.precosKg || {};
      db.precosKg[material] = v;
      window.Store.save(db);
    }
    update();
  });

  // ---------- canais ----------
  function setCanal(ch) {
    canal = CHANNELS[ch] ? ch : 'direto';
    document.querySelectorAll('#canais .chip').forEach(b => b.classList.toggle('on', b.dataset.ch === canal));
    update();
  }
  document.querySelectorAll('#canais .chip').forEach(b => b.onclick = () => setCanal(b.dataset.ch));

  // ---------- cupons ----------
  function renderCouponChips() {
    $('cupomChips').innerHTML = (db.cupons || []).map(c => {
      const desc = c.tipo === 'fixo' ? fmtBRL(c.valor) : c.valor + '%';
      const on = activeCoupon && activeCoupon.codigo.toUpperCase() === c.codigo.toUpperCase();
      return `<button type="button" class="chip ${on ? 'on' : ''}" data-cp="${esc(c.codigo)}">${esc(c.codigo)} (-${desc})</button>`;
    }).join('');
  }
  function applyCouponCode(raw, silent) {
    const code = String(raw || '').trim().toUpperCase();
    if (!code) {
      activeCoupon = null;
      $('cupomInput').value = '';
      $('cupomStatus').hidden = true;
      renderCouponChips(); update();
      return;
    }
    const found = findCoupon(code, db.cupons);
    if (!found) {
      activeCoupon = null;
      $('cupomStatus').hidden = false;
      $('cupomStatus').className = 'cupom-status err';
      $('cupomStatus').textContent = 'Cupom "' + code + '" não encontrado. Cadastre novos cupons em Ajustes.';
      renderCouponChips(); update();
      return;
    }
    activeCoupon = found;
    $('cupomInput').value = found.codigo;
    const desc = found.tipo === 'fixo' ? fmtBRL(found.valor) : found.valor + '%';
    $('cupomStatus').hidden = false;
    $('cupomStatus').className = 'cupom-status';
    $('cupomStatus').textContent = `✓ Cupom ${found.codigo} ativo (-${desc} no valor para o cliente)`;
    renderCouponChips(); update();
    if (!silent) toast('Cupom ' + found.codigo + ' aplicado!');
  }
  $('btnCupom').onclick = () => applyCouponCode($('cupomInput').value);
  $('cupomInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applyCouponCode($('cupomInput').value); } });
  $('cupomChips').onclick = e => {
    const b = e.target.closest('button[data-cp]'); if (!b) return;
    if (activeCoupon && activeCoupon.codigo.toUpperCase() === b.dataset.cp.toUpperCase()) applyCouponCode('');
    else applyCouponCode(b.dataset.cp);
  };

  // ---------- orcamento ----------
  const campos = ['cliente', 'fone', 'peca', 'dimL', 'dimP', 'dimA', 'gramas', 'hh', 'mm', 'qtd', 'trab', 'extras', 'prazo', 'pix', 'precoManual'];
  const cmStr = mm => String(Math.round((mm / 10) * 10) / 10).replace('.', ',');
  function formatDims(l, p, a) {
    const parts = [l, p, a].map(parseNum);
    if (!parts.some(v => v > 0)) return '';
    return parts.map(v => v > 0 ? num(v) : '—').join(' × ') + ' cm';
  }
  function readJob() {
    const v = id => $(id).value;
    const dimL = parseNum(v('dimL')), dimP = parseNum(v('dimP')), dimA = parseNum(v('dimA'));
    return {
      cliente: v('cliente').trim(), fone: v('fone').trim(), peca: v('peca').trim(),
      dimL, dimP, dimA,
      tamanho: formatDims(dimL, dimP, dimA),
      prazo: Math.round(parseNum(v('prazo'))), pix: v('pix').trim(),
      material,
      precoKg: parseNum(v('precoKg')),
      gramas: parseNum(v('gramas')),
      horas: parseNum(v('hh')) + parseNum(v('mm')) / 60,
      qtd: Math.max(1, Math.round(parseNum(v('qtd')) || 1)),
      horasTrabalho: parseNum(v('trab')) / 60, extras: parseNum(v('extras')),
      lucroPct: Number($('lucro').value),
      canal,
      cupom: activeCoupon ? activeCoupon.codigo : '',
      cupomObj: activeCoupon,
      precoManual: parseNum(v('precoManual')),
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
    const ok = (job.gramas > 0 && job.horas > 0) || job.precoManual > 0;

    if (ok && q.desconto > 0 && q.precoCalc > q.preco) {
      $('rSub').hidden = false;
      $('rSub').textContent = fmtBRL(q.precoCalc) + (q.cupom ? '  ·  cupom ' + q.cupom.codigo + ' (-' + fmtBRL(q.desconto) + ')' : '');
    } else {
      $('rSub').hidden = true;
    }

    $('rPreco').textContent = ok ? fmtBRL(q.preco) : '—';
    const unitParts = [];
    if (ok && q.qtd > 1) unitParts.push(fmtBRL(q.precoUnit) + ' cada · ' + q.qtd + ' un.');
    if (ok && canal !== 'direto' && CHANNELS[canal]) unitParts.push(CHANNELS[canal].nome);
    if (ok && q.precoEditado) unitParts.push('preço definido por você');
    $('rUnit').textContent = unitParts.join(' · ');

    $('rLucro').textContent = ok ? fmtBRL(q.lucro) : '—';
    $('rLucro').className = 'res-l' + (ok && q.lucro < 0 ? ' neg' : '');
    $('rGanho').textContent = ok && job.horasTrabalho > 0 ? 'total no bolso: ' + fmtBRL(q.ganhoTotal) : '';
    const specParts = [];
    if (job.tamanho) specParts.push('Dimensões: ' + job.tamanho);
    if (job.gramas > 0) specParts.push('Peso: ' + Math.round(job.gramas) + ' g');
    if (job.material) specParts.push('Material: ' + job.material);
    $('rSpecs').hidden = !ok || !specParts.length;
    $('rSpecs').textContent = specParts.join('  ·  ');
    $('rCusto').textContent = fmtBRL(q.custo);
    $('btnResetPreco').hidden = !q.precoEditado;

    const itens = q.itens.filter(i => i.valor > 0.004);
    if (q.taxaValor > 0.004) {
      const descTaxa = q.taxaFixa ? `Taxa ${CHANNELS[canal]?.nome || 'plataforma'} (${q.taxaPct}% + ${fmtBRL(q.taxaFixa)})` : `Taxa da plataforma (${q.taxaPct}%)`;
      itens.push({ nome: descTaxa, valor: q.taxaValor });
    }
    $('rItens').innerHTML = itens.map(i => `<div class="it"><span>${esc(i.nome)}</span><span>${fmtBRL(i.valor)}</span></div>`).join('') ||
      '<div class="it"><span>Preencha peso e tempo ou anexe o .STL</span><span></span></div>';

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
    if (!ok) av.push('Anexe o arquivo .STL / .3MF ou preencha peso e tempo.');
    else if (q.lucro < 0) av.push('Atenção: com esse preço/desconto você está vendendo abaixo do custo!');
    else if (q.minimoAplicado) av.push('Pedido mínimo aplicado: ' + fmtBRL(db.cfg.minimo) + '. Ajuste em Ajustes.');
    $('rAviso').hidden = !av.length; $('rAviso').textContent = av.join(' ');
  }
  campos.forEach(id => $(id).addEventListener('input', () => {
    if ((id === 'gramas' || id === 'hh' || id === 'mm') && lastFile) lastFile.manualOverride = true;
    update();
  }));
  $('lucro').addEventListener('input', update);
  $('btnResetPreco').onclick = () => { $('precoManual').value = ''; update(); };

  function recalcFromStlOpts() {
    if (!lastFile || !lastFile.estimado || !window.Parse || !window.Parse.estimateFromGeometry) return;
    const mat = material || 'PLA';
    const infillPct = Number($('stlInfill').value || 15);
    const est = window.Parse.estimateFromGeometry(lastFile.volCm3, lastFile.areaCm2, { material: mat, infillPct });
    lastFile.gramas = est.gramas;
    lastFile.horas = est.horas;
    lastFile.material = mat;
    lastFile.infillPct = infillPct;
    $('gramas').value = num(est.gramas);
    const t = Math.round(est.horas * 60);
    $('hh').value = Math.floor(t / 60); $('mm').value = t % 60;
    const d = lastFile.dim;
    const tag = lastFile.origem === 'stl' ? 'STL' : '3MF';
    $('fileInfo').innerHTML = `✓ ${esc(lastFile.nome)} (${tag} · ${esc(mat)} ${infillPct}%)<br>${num(est.gramas)} g · ${fmtH(est.horas)} estimados · ${d.x} × ${d.y} × ${d.z} mm`;
    update();
  }
  $('stlInfill').addEventListener('change', recalcFromStlOpts);

  $('arquivo').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const box = $('fileInfo'); box.hidden = false; box.className = 'file-info'; box.textContent = 'Analisando ' + f.name + '…';
    $('stlOpts').hidden = true;
    try {
      const mat = material || 'PLA';
      const infillPct = Number($('stlInfill').value || 15);
      const r = await window.Parse.readPrintFile(f.name, await f.arrayBuffer(), { material: mat, infillPct });
      lastFile = { nome: f.name, material: mat, infillPct, ...r };
      $('gramas').value = num(r.gramas);
      const t = Math.round(r.horas * 60);
      $('hh').value = Math.floor(t / 60); $('mm').value = t % 60;
      if (!$('peca').value) $('peca').value = f.name.replace(/\.gcode\.3mf$|\.3mf$|\.gcode$|\.stl$/i, '').replace(/[_-]+/g, ' ');
      if (r.previewDataUrl) {
        setPreview(r.previewDataUrl, r.origem === 'stl' ? 'Prévia 3D gerada do STL (você pode trocar por uma foto)' : 'Imagem extraída do arquivo 3MF');
      }
      if (r.dim) {
        $('dimL').value = cmStr(r.dim.x);
        $('dimP').value = cmStr(r.dim.y);
        $('dimA').value = cmStr(r.dim.z);
      }
      if (r.estimado && r.dim) {
        const d = r.dim;
        const tag = r.origem === 'stl' ? 'STL' : '3MF';
        box.innerHTML = `✓ ${esc(f.name)} (${tag} · ${esc(mat)} ${infillPct}%)<br>${num(r.gramas)} g · ${fmtH(r.horas)} estimados · ${cmStr(d.x)} × ${cmStr(d.y)} × ${cmStr(d.z)} cm`;
        $('stlDimTx').textContent = `${cmStr(d.x)} × ${cmStr(d.y)} × ${cmStr(d.z)} cm · ${num(r.volCm3)} cm³`;
        $('stlOpts').hidden = false;
      } else {
        const cores = (r.filamentos || []).map(x => x.cor ? `<span class="dot" style="background:${esc(x.cor)}"></span>` : '').join('');
        const dimTxt = r.dim ? ` · ${cmStr(r.dim.x)} × ${cmStr(r.dim.y)} × ${cmStr(r.dim.z)} cm` : '';
        box.innerHTML = `✓ ${esc(f.name)}<br>${num(r.gramas)} g · ${fmtH(r.horas)} · ${r.placas} placa${r.placas > 1 ? 's' : ''}${dimTxt} ${cores}`;
      }
      update();
      toast('Arquivo lido e orçamento calculado!');
    } catch (err) {
      box.className = 'file-info err'; box.textContent = err.message;
    }
  });

  // Texto simples e transparente para o cliente (sem custos internos)
  function textoCliente(job, q) {
    const c = db.cfg, L = [];
    if (job.cliente) L.push('Olá, ' + job.cliente + '! Segue seu orçamento:');
    L.push('*' + (c.nomeNegocio ? 'Orçamento — ' + c.nomeNegocio : 'Orçamento de Impressão 3D') + '*');
    L.push('Produto: ' + (job.peca || 'Peça personalizada'));
    if (job.material) L.push('Material: ' + job.material);
    if (job.tamanho) L.push('Dimensões (L × P × A): ' + job.tamanho);
    if (job.gramas > 0) L.push('Peso aproximado: ' + Math.round(job.gramas) + ' g' + (q.qtd > 1 ? ' (cada)' : ''));
    if (q.qtd > 1) L.push('Quantidade: ' + q.qtd + ' un. (' + fmtBRL(q.precoUnit) + ' cada)');
    if (q.desconto > 0 && q.precoCalc > q.preco) {
      L.push('Subtotal: ' + fmtBRL(q.precoCalc));
      L.push('Desconto' + (q.cupom ? ' (cupom ' + q.cupom.codigo + ')' : '') + ': -' + fmtBRL(q.desconto));
    }
    L.push('*Valor final: ' + fmtBRL(q.preco) + '*');
    if (job.prazo) L.push('Prazo estimado: ' + job.prazo + (job.prazo > 1 ? ' dias úteis' : ' dia útil'));
    const pixVal = job.pix || c.chavePix || '';
    if (pixVal) L.push('Chave Pix (telefone): ' + pixVal);
    L.push('Orçamento válido por ' + c.validadeDias + ' dias.');
    return L.join('\n');
  }

  function validar(job) {
    if ((!job.gramas || !job.horas) && !job.precoManual) {
      toast('Anexe o .STL ou preencha peso e tempo primeiro');
      return false;
    }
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

  function loadImg(src) {
    return new Promise(res => {
      if (!src) return res(null);
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = src;
    });
  }

  // Desenha folha A4 limpa e profissional para o cliente (sem detalhes tecnicos)
  async function desenharPdfCanvas(job, q) {
    const W = 1240, H = 1754; // A4 @ 150 DPI
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'), c = db.cfg;
    const font = (w, s) => w + ' ' + s + 'px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';

    // Fundo branco limpo
    x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, W, H);

    // Cabecalho escuro Carbon com faixa verde Bambu Lab
    x.fillStyle = '#101518'; x.fillRect(0, 0, W, 230);
    x.fillStyle = '#00AE42'; x.fillRect(0, 220, W, 10);

    x.fillStyle = '#24E06B'; x.font = font(700, 26); x.fillText('ORÇAMENTO · ENGENHEIRO MAKER 3D', 84, 88);
    x.fillStyle = '#FFFFFF'; x.font = font(800, 56);
    x.fillText(c.nomeNegocio || 'Engenheiro Maker 3D', 84, 156);

    x.fillStyle = '#B8C4CE'; x.font = font(400, 26);
    const dt = 'Emitido em ' + new Date().toLocaleDateString('pt-BR');
    x.textAlign = 'right'; x.fillText(dt, W - 84, 152); x.textAlign = 'left';

    let y = 300;
    const drawField = (label, val) => {
      x.fillStyle = '#7A7167'; x.font = font(600, 24); x.fillText(label.toUpperCase(), 84, y);
      x.fillStyle = '#1E1914'; x.font = font(700, 38);
      let t = String(val); while (x.measureText(t).width > W - 168 && t.length > 4) t = t.slice(0, -2) + '…';
      x.fillText(t, 84, y + 46);
      y += 104;
    };

    if (job.cliente) drawField('Cliente', job.cliente);
    drawField('Produto', job.peca || 'Peça personalizada');

    // Imagem da peca (quando houver)
    const img = await loadImg(previewUrl);
    if (img) {
      const boxX = 84, boxY = y, boxW = W - 168, boxH = 420;
      x.fillStyle = '#F7F4F0';
      x.beginPath(); x.roundRect(boxX, boxY, boxW, boxH, 24); x.fill();
      x.strokeStyle = '#E6DFD6'; x.lineWidth = 2; x.stroke();

      const pad = 20;
      const maxW = boxW - pad * 2, maxH = boxH - pad * 2;
      const ratio = Math.min(maxW / img.width, maxH / img.height);
      const dw = img.width * ratio, dh = img.height * ratio;
      const dx = boxX + (boxW - dw) / 2, dy = boxY + (boxH - dh) / 2;
      x.save();
      x.beginPath(); x.roundRect(dx, dy, dw, dh, 14); x.clip();
      x.drawImage(img, dx, dy, dw, dh);
      x.restore();

      y += boxH + 34;
    }

    // Especificacoes transparentes da peca (Dimensoes, Peso, Material, Prazo/Qtd)
    const specs = [];
    if (job.tamanho) specs.push(['Dimensões (L × P × A)', job.tamanho]);
    if (job.gramas > 0) specs.push(['Peso aproximado', Math.round(job.gramas) + ' g' + (q.qtd > 1 ? ' (cada)' : '')]);
    if (job.material) specs.push(['Material', job.material]);
    if (q.qtd > 1) specs.push(['Quantidade', q.qtd + ' unidades']);
    if (job.prazo) specs.push(['Prazo estimado', job.prazo + (job.prazo > 1 ? ' dias úteis' : ' dia útil')]);

    if (specs.length) {
      const cols = 2, gap = 22, cellW = (W - 168 - gap) / cols, cellH = 88;
      const rows = Math.ceil(specs.length / cols);
      for (let i = 0; i < specs.length; i++) {
        const col = i % cols, row = Math.floor(i / cols);
        const cx = 84 + col * (cellW + gap), cy = y + row * (cellH + 16);
        x.fillStyle = '#F7F4F0';
        x.beginPath(); x.roundRect(cx, cy, cellW, cellH, 16); x.fill();
        x.strokeStyle = '#E6DFD6'; x.lineWidth = 2; x.stroke();
        x.fillStyle = '#7A7167'; x.font = font(600, 20); x.fillText(specs[i][0].toUpperCase(), cx + 22, cy + 32);
        x.fillStyle = '#1E1914'; x.font = font(700, 30);
        let sv = String(specs[i][1]);
        while (x.measureText(sv).width > cellW - 44 && sv.length > 4) sv = sv.slice(0, -2) + '…';
        x.fillText(sv, cx + 22, cy + 68);
      }
      y += rows * (cellH + 16) + 18;
    }

    // Card de Valor Final (posicionado confortavelmente sem sobrepor)
    const hasDisc = q.desconto > 0 && q.precoCalc > q.preco;
    const cardH = hasDisc ? 275 : 205;
    const pixVal = job.pix || c.chavePix || '';
    const minBottom = pixVal ? (cardH + 220) : (cardH + 100);
    const cardY = Math.max(y, H - minBottom);
    x.fillStyle = '#F2F9F4';
    x.beginPath(); x.roundRect(84, cardY, W - 168, cardH, 26); x.fill();
    x.strokeStyle = '#00AE42'; x.lineWidth = 3; x.stroke();

    let vy = cardY + 52;
    if (hasDisc) {
      x.fillStyle = '#7A7167'; x.font = font(500, 26);
      x.fillText('Subtotal', 132, vy);
      x.textAlign = 'right'; x.fillText(fmtBRL(q.precoCalc), W - 132, vy); x.textAlign = 'left';
      vy += 42;
      x.fillStyle = '#1B8A4B'; x.font = font(700, 26);
      x.fillText('Desconto' + (q.cupom ? ' (Cupom ' + q.cupom.codigo + ')' : ''), 132, vy);
      x.textAlign = 'right'; x.fillText('-' + fmtBRL(q.desconto), W - 132, vy); x.textAlign = 'left';
      vy += 24;
      x.fillStyle = '#E6DFD6'; x.fillRect(132, vy, W - 264, 2);
      vy += 46;
    }

    x.fillStyle = '#7A7167'; x.font = font(700, 24); x.fillText('VALOR FINAL', 132, vy);
    x.fillStyle = '#1E1914'; x.font = font(900, 80); x.fillText(fmtBRL(q.preco), 132, vy + 86);
    if (q.qtd > 1) {
      x.fillStyle = '#7A7167'; x.font = font(500, 26);
      x.textAlign = 'right'; x.fillText(fmtBRL(q.precoUnit) + ' por unidade', W - 132, vy + 76); x.textAlign = 'left';
    }

    // Bloco Chave Pix (quando preenchida)
    if (pixVal) {
      const pixY = cardY + cardH + 26;
      x.fillStyle = '#F2FBF5';
      x.beginPath(); x.roundRect(84, pixY, W - 168, 106, 20); x.fill();
      x.strokeStyle = '#B8E4C8'; x.lineWidth = 2; x.stroke();
      x.fillStyle = '#1B8A4B'; x.font = font(700, 22); x.fillText('PAGAMENTO VIA PIX (TELEFONE)', 124, pixY + 40);
      x.fillStyle = '#1E1914'; x.font = font(800, 34);
      let pk = pixVal; while (x.measureText(pk).width > W - 248 && pk.length > 6) pk = pk.slice(0, -2) + '…';
      x.fillText(pk, 124, pixY + 84);
    }

    // Rodape
    x.fillStyle = '#8C8379'; x.font = font(400, 24);
    x.fillText('Orçamento válido por ' + c.validadeDias + ' dias.', 84, H - 70);
    return cv;
  }

  $('btnPdf').onclick = async () => {
    const { job, q } = current();
    if (!validar(job)) return;
    toast('Gerando PDF…');
    const cv = await desenharPdfCanvas(job, q);
    const fname = 'Orcamento_' + slug(job.peca || job.cliente || '3D') + '.pdf';
    const texto = textoCliente(job, q);
    salvar(true);

    if (window.Android && Android.sharePdf) {
      Android.sharePdf(window.PdfGen.canvasToPdfBase64(cv, 0.92), fname, texto);
      return;
    }
    const blob = window.PdfGen.canvasToPdfBlob(cv, 0.92);
    const file = new File([blob], fname, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text: texto }); return; } catch (e) { /* cancelado */ }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname; a.click();
    toast('PDF baixado: ' + fname);
  };

  function salvar(silencioso) {
    const { job, q } = current();
    if (!validar(job)) return;
    const reg = {
      job: Object.assign({}, job, { cupomObj: null }),
      preco: q.preco, custo: q.custo, lucro: q.lucro, data: Date.now(), status: 'pendente',
      arquivo: lastFile && lastFile.nome,
    };
    const old = editId && db.hist.find(h => h.id === editId);
    if (old) Object.assign(old, reg, { status: old.status, data: old.data });
    else { reg.id = ++db.seq; db.hist.unshift(reg); editId = reg.id; }
    window.Store.save(db, true);
    window.Store.triggerAutoBackup(db, true);
    if (!silencioso) toast('Orçamento salvo no histórico (backup automático feito)');
  }
  $('btnSalvar').onclick = () => salvar(false);
  $('btnLimpar').onclick = () => limpar();
  $('btnAjudaIa').onclick = () => showTab('ia');
  function limpar() {
    campos.forEach(id => $(id).value = '');
    $('qtd').value = 1; $('prazo').value = 3;
    $('trab').value = db.cfg.preparoMin || '';
    $('pix').value = db.cfg.chavePix || '';
    $('lucro').value = db.cfg.lucroPct;
    $('fileInfo').hidden = true; $('stlOpts').hidden = true; lastFile = null; editId = null;
    setPreview(null);
    applyCouponCode('', true);
    setMaterial(material);
    setCanal('direto');
  }
  function abrir(h) {
    const j = h.job, t = Math.round(j.horas * 60);
    Object.assign($('cliente'), { value: j.cliente || '' }); $('fone').value = j.fone || ''; $('peca').value = j.peca || '';
    $('dimL').value = j.dimL ? num(j.dimL) : '';
    $('dimP').value = j.dimP ? num(j.dimP) : '';
    $('dimA').value = j.dimA ? num(j.dimA) : '';
    $('gramas').value = j.gramas ? num(j.gramas) : ''; $('hh').value = Math.floor(t / 60) || ''; $('mm').value = t % 60 || '';
    $('qtd').value = j.qtd || 1;
    $('trab').value = Math.round((j.horasTrabalho || 0) * 60) || ''; $('extras').value = j.extras ? num(j.extras) : '';
    $('prazo').value = j.prazo || ''; $('pix').value = j.pix || db.cfg.chavePix || '';
    $('precoManual').value = j.precoManual ? num(j.precoManual) : '';
    $('lucro').value = j.lucroPct != null ? j.lucroPct : db.cfg.lucroPct;
    $('fileInfo').hidden = true; $('stlOpts').hidden = true; lastFile = null; editId = h.id;
    applyCouponCode(j.cupom || '', true);
    setMaterial(j.material || 'PLA', j.precoKg);
    setCanal(j.canal || 'direto');
    showTab('novo');
  }

  // ---------- backup ----------
  function fmtBackupDate(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  function renderBackupStatus() {
    const n = db.hist.length;
    const vend = db.hist.filter(h => h.status === 'vendido').length;
    const isApk = !!(window.Android && Android.autoSaveBackup);
    const lastTs = Math.max(Number(db.lastAutoBackup) || 0, Number(db.lastBackup) || 0);
    let txt;
    if (lastTs) {
      const onde = isApk ? 'em Downloads/Orcamento3D' : 'neste aparelho';
      txt = `✓ Salvo automaticamente ${onde} (${fmtBackupDate(lastTs)}) · ${n} orçamento(s), ${vend} vendido(s)`;
    } else if (n) {
      txt = `✓ Backup automático ativo · ${n} orçamento(s), ${vend} vendido(s)`;
    } else {
      txt = isApk
        ? '✓ Backup automático ativo — salva sozinho em Downloads/Orcamento3D a cada venda.'
        : '✓ Backup automático ativo — salva sozinho a cada venda ou alteração.';
    }
    if ($('backupStatus')) $('backupStatus').textContent = txt;
    if ($('cfgBackupStatus')) $('cfgBackupStatus').textContent = txt;
  }
  window.Store.setOnAutoSaved(() => renderBackupStatus());
  window.onAutoBackupDone = ok => {
    if (!ok) return;
    db.lastAutoBackup = Date.now();
    window.Store.save(db, true);
    renderBackupStatus();
  };
  window.onBackupSaved = ok => {
    if (!ok) return;
    db.lastBackup = Date.now();
    window.Store.save(db, true);
    renderBackupStatus();
    toast('Cópia de backup salva com sucesso!');
  };
  function salvarBackup() {
    const now = new Date();
    const pad = v => String(v).padStart(2, '0');
    const fname = `Orcamento3D_backup_${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
    const jsonText = JSON.stringify(window.Store.exportBackup(db), null, 2);
    if (window.Android && Android.saveBackup) {
      Android.saveBackup(jsonText, fname);
      return;
    }
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fname; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    db.lastBackup = Date.now();
    window.Store.save(db);
    renderBackupStatus();
    toast('Backup salvo: ' + fname);
  }
  function restaurarBackupFile(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = window.Store.parseBackup(reader.result);
        const res = window.Store.mergeBackup(db, parsed);
        db = res.db;
        window.Store.save(db);
        $('lucro').value = db.cfg.lucroPct;
        $('trab').value = db.cfg.preparoMin || '';
        $('pix').value = db.cfg.chavePix || '';
        setMaterial(material);
        renderCouponChips();
        renderHist();
        renderCfg();
        renderCfgCupons();
        renderBackupStatus();
        update();
        toast(`Backup restaurado! ${res.total} orçamento(s) (${res.vendidos} vendido(s)).`);
      } catch (err) {
        toast(err.message || 'Erro ao restaurar backup');
      }
    };
    reader.onerror = () => toast('Não foi possível ler o arquivo de backup');
    reader.readAsText(f, 'utf-8');
  }
  $('btnBackupSave').onclick = salvarBackup;
  $('btnCfgBackupSave').onclick = salvarBackup;
  $('backupFileInput').addEventListener('change', restaurarBackupFile);

  // ---------- historico ----------
  function renderHist() {
    renderBackupStatus();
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
          <div><div class="h-tit">${esc(h.job.peca || 'Peça 3D')}<span class="tag ${h.status === 'vendido' ? 'v' : ''}">${h.status}</span></div>
            <div class="h-sub">${esc(h.job.cliente || 'Sem cliente')} · ${new Date(h.data).toLocaleDateString('pt-BR')}${h.job.cupom ? ' · cupom ' + esc(h.job.cupom) : ''}</div></div>
          <div><div class="h-preco">${fmtBRL(h.preco)}</div><div class="h-luc">lucro ${fmtBRL(h.lucro)}</div></div>
        </div>
        <div class="h-acts">
          <button class="btn sm" data-a="vend">${h.status === 'vendido' ? 'Desfazer venda' : 'Marcar vendido'}</button>
          <button class="btn sm ghost" data-a="pdf">PDF</button>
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
    if (b.dataset.a === 'pdf') { abrir(h); setTimeout(() => $('btnPdf').click(), 80); return; }
    if (b.dataset.a === 'del') {
      if (b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Confirmar?'; return; }
      db.hist = db.hist.filter(x => x.id !== id); if (editId === id) editId = null;
    }
    window.Store.save(db, true);
    window.Store.triggerAutoBackup(db, true);
    renderHist();
  };
  document.querySelectorAll('.filtros .chip').forEach(c => c.onclick = () => {
    filtro = c.dataset.f; document.querySelectorAll('.filtros .chip').forEach(x => x.classList.toggle('on', x === c)); renderHist();
  });

  // ---------- ajustes ----------
  const CFG = [
    ['Seu negócio', [
      ['nomeNegocio', 'Nome que aparece no PDF e WhatsApp', 'text', 'Ex.: Ateliê 3D'],
      ['chavePix', 'Chave Pix padrão (preenche automático no orçamento)', 'text', 'CPF, e-mail, celular ou aleatória'],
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
  function renderCfgCupons() {
    $('cfgCuponsLista').innerHTML = (db.cupons || []).length ? db.cupons.map((c, i) => `
      <div class="cupom-row">
        <span><b>${esc(c.codigo)}</b> — ${c.tipo === 'fixo' ? fmtBRL(c.valor) + ' de desconto' : c.valor + '% de desconto'}</span>
        <button type="button" class="btn sm ghost" data-delcp="${i}">Apagar</button>
      </div>`).join('') : '<div class="muted" style="padding:6px 0">Nenhum cupom cadastrado.</div>';
  }
  $('cfgCuponsLista').onclick = e => {
    const b = e.target.closest('button[data-delcp]'); if (!b) return;
    const removed = db.cupons.splice(Number(b.dataset.delcp), 1)[0];
    if (activeCoupon && removed && activeCoupon.codigo === removed.codigo) applyCouponCode('', true);
    window.Store.save(db); renderCfgCupons(); renderCouponChips();
  };
  $('btnAddCupom').onclick = () => {
    const cod = $('ncCod').value.trim().toUpperCase().replace(/\s+/g, '');
    const tipo = $('ncTipo').value;
    const val = parseNum($('ncVal').value);
    if (!cod || !val) { toast('Preencha o código e o valor do cupom'); return; }
    db.cupons = (db.cupons || []).filter(c => c.codigo.toUpperCase() !== cod);
    db.cupons.push({ codigo: cod, tipo, valor: val });
    $('ncCod').value = ''; $('ncVal').value = '';
    window.Store.save(db); renderCfgCupons(); renderCouponChips();
    toast('Cupom ' + cod + ' adicionado!');
  };

  $('cfgForm').addEventListener('input', e => {
    const k = e.target.dataset.k; if (!k) return;
    db.cfg[k] = TEXT_KEYS.has(k) ? e.target.value : parseNum(e.target.value);
    if (k === 'lucroPct') $('lucro').value = db.cfg.lucroPct;
    if (k === 'chavePix' && !$('pix').value) $('pix').value = db.cfg.chavePix;
    if (k === 'filPreco' || k === 'filRolos' || k === 'filGramasRolo') {
      const plaKg = Math.round((parseNum(db.cfg.filPreco) / Math.max(1, parseNum(db.cfg.filRolos) * parseNum(db.cfg.filGramasRolo)) * 1000) * 100) / 100;
      if (plaKg > 0) {
        db.precosKg = db.precosKg || {};
        db.precosKg.PLA = plaKg;
        if (material === 'PLA') $('precoKg').value = num(plaKg);
      }
    }
    window.Store.save(db); update();
  });
  $('btnPadrao').onclick = () => {
    db.cfg = Object.assign({}, DEFAULTS, { nomeNegocio: db.cfg.nomeNegocio, chavePix: db.cfg.chavePix });
    db.precosKg = {
      PLA: Math.round((DEFAULTS.filPreco / (DEFAULTS.filRolos * DEFAULTS.filGramasRolo) * 1000) * 100) / 100,
      PETG: FILAMENT_PRESETS.PETG.precoKgPadrao,
      ABS: FILAMENT_PRESETS.ABS.precoKgPadrao,
      TPU: FILAMENT_PRESETS.TPU.precoKgPadrao,
    };
    db.cupons = DEFAULT_COUPONS.map(c => Object.assign({}, c));
    window.Store.save(db); renderCfg(); renderCfgCupons(); renderCouponChips();
    $('lucro').value = db.cfg.lucroPct; $('trab').value = db.cfg.preparoMin || '';
    setMaterial(material);
    update(); toast('Valores padrão restaurados');
  };

  // ---------- agente IA (ajuda em ultimo caso, chave API do usuario) ----------
  let iaBusy = false;

  function buildAiContext() {
    const { job, q } = current();
    const lines = [];
    const ok = (job.gramas > 0 && job.horas > 0) || job.precoManual > 0;
    if (ok) {
      lines.push('ORÇAMENTO ATUAL NA TELA:');
      lines.push(`- Peça: ${job.peca || 'Não informada'} | Cliente: ${job.cliente || 'Não informado'} | Qtd: ${q.qtd}`);
      lines.push(`- Material: ${job.material || 'PLA'} (rolo R$ ${num(job.precoKg || defaultPrecoKg(job.material || 'PLA'))}/kg)`);
      lines.push(`- Peso: ${num(job.gramas)} g | Tempo impressão: ${fmtH(job.horas)} | Preparo: ${Math.round(job.horasTrabalho * 60)} min | Extras: ${fmtBRL(job.extras)}`);
      if (lastFile && lastFile.dim) {
        lines.push(`- Arquivo 3D: ${lastFile.nome} (${lastFile.origem}, ${lastFile.material || 'PLA'}, preenchimento ${lastFile.infillPct || 15}%, dimensões ${lastFile.dim.x}×${lastFile.dim.y}×${lastFile.dim.z} mm, volume ${lastFile.volCm3} cm³)`);
      }
      lines.push(`- Canal: ${CHANNELS[canal]?.nome || canal} | Lucro alvo: ${job.lucroPct}%${q.cupom ? ' | Cupom: ' + q.cupom.codigo + ' (-' + fmtBRL(q.desconto) + ')' : ''}`);
      lines.push(`- Custo interno total: ${fmtBRL(q.custo)} | Preço cliente: ${fmtBRL(q.preco)} | Lucro líquido: ${fmtBRL(q.lucro)} | Ganho no bolso (lucro + trabalho): ${fmtBRL(q.ganhoTotal)}`);
      if (q.mercado) lines.push(`- Mercado BR estimado: ${fmtBRL(q.mercado.baixo)} a ${fmtBRL(q.mercado.alto)} (${q.mercado.label})`);
    } else {
      lines.push('ORÇAMENTO ATUAL: formulário vazio (nenhum STL/peso preenchido ainda).');
    }
    const c = db.cfg;
    lines.push(`\nCONFIGURAÇÕES DO USUÁRIO: Impressora R$ ${num(c.impPreco)} (Bambu Lab A1), filamento R$ ${num(c.filPreco)}/${c.filRolos} rolos de ${c.filGramasRolo}g, energia R$ ${num(c.tarifaKwh)}/kWh, falhas ${c.falhaPct}%, hora trabalho R$ ${num(c.valorHora)}, pedido mínimo ${fmtBRL(c.minimo)}.`);
    const vend = db.hist.filter(h => h.status === 'vendido');
    const rec = vend.reduce((s, h) => s + h.lucro, 0);
    lines.push(`HISTÓRICO: ${db.hist.length} orçamento(s) salvos, ${vend.length} vendido(s), lucro acumulado ${fmtBRL(rec)} de ${fmtBRL(c.investimento)} investidos.`);
    return lines.join('\n');
  }

  function showProvInfo(key, el) {
    if (!window.OrcaAI || !el) return;
    const p = window.OrcaAI.detectAiProvider(key);
    el.textContent = key.trim() ? `${p.nome} — ${p.desc}` : '';
  }

  function renderIaMsgs() {
    const box = $('iaMsgs');
    const chat = (db.ai && db.ai.chat) || [];
    if (!chat.length) {
      box.innerHTML = `<div class="ia-msg bot">Olá! Sou seu Especialista 3D de ajuda em último caso.\n\nPode perguntar sobre o orçamento atual, como precificar ou dar desconto, dicas de fatiamento do seu STL na Bambu Lab A1 ou pedir uma mensagem pronta pro WhatsApp.</div>`;
      return;
    }
    box.innerHTML = chat.map(m => `<div class="ia-msg ${m.err ? 'err' : m.role === 'user' ? 'user' : 'bot'}">${esc(m.text)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  function renderIaTab() {
    const hasKey = !!(db.ai && db.ai.apiKey && db.ai.apiKey.trim());
    $('iaOnb').hidden = hasKey;
    $('iaChatWrap').hidden = !hasKey;
    if (hasKey) {
      const p = window.OrcaAI.detectAiProvider(db.ai.apiKey);
      $('iaModelInfo').textContent = `${p.nome} · ${db.ai.model || p.model}`;
      renderIaMsgs();
    } else {
      $('iaOnbKey').value = '';
      $('iaOnbProv').textContent = '';
      $('iaOnbStatus').hidden = true;
    }
  }

  $('iaOnbKey').addEventListener('input', e => showProvInfo(e.target.value, $('iaOnbProv')));
  $('btnIaOnbSave').onclick = async () => {
    const key = $('iaOnbKey').value.trim();
    const st = $('iaOnbStatus');
    if (!key) { toast('Cole sua chave da API primeiro'); return; }
    st.hidden = false; st.className = 'ia-status'; st.textContent = 'Testando chave…';
    try {
      const r = await window.OrcaAI.testApiKey(key);
      db.ai = Object.assign({ chat: [] }, db.ai || {}, { apiKey: key, model: r.model });
      window.Store.save(db);
      st.textContent = r.msg;
      toast('Agente IA ativado!');
      setTimeout(() => renderIaTab(), 500);
    } catch (e) {
      st.className = 'ia-status err';
      st.textContent = '✗ ' + e.message;
    }
  };

  async function sendIaQuestion(raw) {
    const q = String(raw || '').trim();
    if (!q || iaBusy) return;
    if (!db.ai || !db.ai.apiKey) { renderIaTab(); return; }
    iaBusy = true;
    $('btnIaSend').disabled = true;
    const histSnap = (db.ai.chat || []).filter(m => !m.err).slice(-8);
    db.ai.chat = db.ai.chat || [];
    db.ai.chat.push({ role: 'user', text: q });
    const pending = { role: 'bot', text: 'Pensando…' };
    db.ai.chat.push(pending);
    renderIaMsgs();
    try {
      const res = await window.OrcaAI.askAgent({
        apiKey: db.ai.apiKey,
        model: db.ai.model,
        history: histSnap,
        question: q,
        context: buildAiContext(),
      });
      pending.text = res.text;
      if (res.model && res.model !== db.ai.model) db.ai.model = res.model;
    } catch (e) {
      pending.err = true;
      pending.text = e.message;
    }
    if (db.ai.chat.length > 40) db.ai.chat = db.ai.chat.slice(-40);
    window.Store.save(db);
    iaBusy = false;
    $('btnIaSend').disabled = false;
    renderIaMsgs();
  }

  $('btnIaSend').onclick = () => {
    const t = $('iaInput').value.trim();
    if (!t) return;
    $('iaInput').value = '';
    sendIaQuestion(t);
  };
  $('iaInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('btnIaSend').click(); }
  });
  $('iaSugs').onclick = e => {
    const b = e.target.closest('button[data-q]'); if (!b) return;
    sendIaQuestion(b.dataset.q);
  };
  $('btnIaClear').onclick = () => {
    if (!db.ai) return;
    db.ai.chat = [];
    window.Store.save(db);
    renderIaMsgs();
    toast('Conversa limpa');
  };
  $('btnIaCfg').onclick = () => showTab('cfg');

  function renderCfgAi() {
    const key = (db.ai && db.ai.apiKey) || '';
    $('cfgApiKey').value = key;
    showProvInfo(key, $('cfgApiProv'));
    $('cfgApiStatus').hidden = true;
  }
  $('cfgApiKey').addEventListener('input', e => {
    const k = e.target.value.trim();
    db.ai = Object.assign({ chat: [] }, db.ai || {}, { apiKey: k });
    const p = window.OrcaAI.detectAiProvider(k);
    if (p.model) db.ai.model = p.model;
    window.Store.save(db);
    showProvInfo(k, $('cfgApiProv'));
  });
  $('btnShowKey').onclick = () => {
    const inp = $('cfgApiKey');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    $('btnShowKey').textContent = show ? 'Ocultar' : 'Mostrar';
  };
  $('btnDelKey').onclick = () => {
    db.ai = Object.assign({ chat: [] }, db.ai || {}, { apiKey: '', model: '' });
    window.Store.save(db);
    renderCfgAi();
    toast('Chave removida');
  };
  $('btnTestKey').onclick = async () => {
    const key = $('cfgApiKey').value.trim();
    const st = $('cfgApiStatus');
    st.hidden = false; st.className = 'ia-status'; st.textContent = 'Testando chave…';
    try {
      const r = await window.OrcaAI.testApiKey(key);
      db.ai = Object.assign({ chat: [] }, db.ai || {}, { apiKey: key, model: r.model });
      window.Store.save(db);
      st.textContent = r.msg;
      toast('Chave validada!');
    } catch (e) {
      st.className = 'ia-status err';
      st.textContent = '✗ ' + e.message;
    }
  };

  // ---------- catálogo visual de peças (Engenheiro Maker 3D — editável) ----------
  const BASE_CATALOGO = Array.isArray(window.CATALOGO_PECAS) ? window.CATALOGO_PECAS : [];
  let catFiltro = 'Todos';
  let catBusca = '';
  let catEditMode = false;
  let catModalItem = null;
  let catModalFoto = null;
  let catEditId = null;      // null => nova peça
  let catEditFotoTmp = null; // undefined = manter, null = resetar p/ original, string = dataURL nova

  function ensureCatStore() {
    if (!db.catalogoCustom || typeof db.catalogoCustom !== 'object') {
      db.catalogoCustom = { order: [], deleted: [], overrides: {}, customItems: [] };
    }
    const cs = db.catalogoCustom;
    if (!Array.isArray(cs.order)) cs.order = [];
    if (!Array.isArray(cs.deleted)) cs.deleted = [];
    if (!cs.overrides || typeof cs.overrides !== 'object') cs.overrides = {};
    if (!Array.isArray(cs.customItems)) cs.customItems = [];
    return cs;
  }

  function saveCatStore() {
    window.Store.save(db, true);
    window.Store.triggerAutoBackup(db, true);
    updateCatShortcut();
  }

  function getCatalogoLista() {
    const cs = ensureCatStore();
    const deletedSet = new Set(cs.deleted);
    const byId = new Map();

    BASE_CATALOGO.forEach(p => {
      if (deletedSet.has(p.id)) return;
      const ov = cs.overrides[p.id] || {};
      const fotosOrig = Array.isArray(p.fotos) ? p.fotos.slice() : [];
      let fotos = fotosOrig;
      if (ov.fotoCustom) {
        fotos = [{ label: 'Foto personalizada', src: ov.fotoCustom }, ...fotosOrig];
      }
      byId.set(p.id, Object.assign({}, p, {
        nome: ov.nome || p.nome,
        categoria: ov.categoria || p.categoria,
        preco: ov.preco > 0 ? ov.preco : (p.preco || 0),
        dimsCm: ov.dimsCm || p.dimsCm,
        pesoEstG: ov.pesoEstG != null ? ov.pesoEstG : p.pesoEstG,
        horasEst: ov.horasEst != null ? ov.horasEst : p.horasEst,
        fotos,
        hasFotoCustom: !!ov.fotoCustom,
        isCustom: false,
      }));
    });

    cs.customItems.forEach(p => {
      if (deletedSet.has(p.id)) return;
      const ov = cs.overrides[p.id] || {};
      const fotoSrc = ov.fotoCustom || p.fotoCustom || '';
      const fotos = fotoSrc ? [{ label: 'Foto da peça', src: fotoSrc }] : [];
      byId.set(p.id, Object.assign({}, p, {
        nome: ov.nome || p.nome,
        categoria: ov.categoria || p.categoria || 'Personalizados',
        preco: ov.preco != null ? ov.preco : (p.preco || 0),
        dimsCm: ov.dimsCm || p.dimsCm,
        pesoEstG: ov.pesoEstG != null ? ov.pesoEstG : p.pesoEstG,
        horasEst: ov.horasEst != null ? ov.horasEst : p.horasEst,
        fotos,
        hasFotoCustom: !!fotoSrc,
        isCustom: true,
      }));
    });

    // Ordenação persistida
    const result = [];
    const seen = new Set();
    cs.order.forEach(id => {
      if (byId.has(id) && !seen.has(id)) {
        result.push(byId.get(id));
        seen.add(id);
      }
    });
    byId.forEach((item, id) => {
      if (!seen.has(id)) {
        result.push(item);
        seen.add(id);
      }
    });
    return result;
  }

  function updateCatShortcut() {
    if ($('catShortcutSub')) {
      const total = getCatalogoLista().length;
      $('catShortcutSub').textContent = `${total} peça(s) pronta(s) com fotos de estúdio e preços`;
    }
  }

  function moverPecaCatalogo(id, delta) {
    const cs = ensureCatStore();
    const lista = getCatalogoLista();
    const ids = lista.map(p => p.id);
    const idx = ids.indexOf(id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= ids.length) return;
    const tmp = ids[idx];
    ids[idx] = ids[target];
    ids[target] = tmp;
    cs.order = ids;
    saveCatStore();
    renderCatalogo();
  }

  function excluirPecaCatalogo(id) {
    const lista = getCatalogoLista();
    const item = lista.find(p => p.id === id);
    if (!item) return;
    if (!confirm(`Excluir "${item.nome}" do catálogo?`)) return;
    const cs = ensureCatStore();
    if (item.isCustom) {
      cs.customItems = cs.customItems.filter(p => p.id !== id);
    } else if (!cs.deleted.includes(id)) {
      cs.deleted.push(id);
    }
    delete cs.overrides[id];
    cs.order = cs.order.filter(x => x !== id);
    saveCatStore();
    fecharEditorCatalogo();
    fecharModalCatalogo();
    renderCatalogo();
    toast('Peça removida do catálogo');
  }

  function restaurarCatalogoPadrao() {
    if (!confirm('Restaurar todas as peças, ordem e fotos originais do catálogo? (Os preços personalizados também serão limpos.)')) return;
    db.catalogoCustom = { order: [], deleted: [], overrides: {}, customItems: [] };
    saveCatStore();
    renderCatalogo();
    toast('Catálogo padrão restaurado!');
  }

  function renderCatCategorias(listaCompleta) {
    const wrap = $('catCats');
    if (!wrap) return;
    const cats = ['Todos'];
    listaCompleta.forEach(p => { if (p.categoria && !cats.includes(p.categoria)) cats.push(p.categoria); });
    if (!cats.includes(catFiltro)) catFiltro = 'Todos';
    wrap.innerHTML = cats.map(c => `<button type="button" class="chip${c === catFiltro ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
    wrap.querySelectorAll('.chip').forEach(b => b.onclick = () => {
      catFiltro = b.dataset.cat;
      renderCatalogo();
    });
    const dl = $('ceCatList');
    if (dl) dl.innerHTML = cats.filter(c => c !== 'Todos').map(c => `<option value="${esc(c)}">`).join('');
  }

  function renderCatalogo() {
    const todos = getCatalogoLista();
    renderCatCategorias(todos);
    const grid = $('catGrid');
    const countEl = $('catCountTx');
    const hintEl = $('catHintTx');
    const banner = $('catEditBanner');
    const btnEdit = $('btnCatEditMode');
    if (banner) banner.hidden = !catEditMode;
    if (btnEdit) {
      btnEdit.textContent = catEditMode ? '✓ Concluir' : '✏️ Editar';
      btnEdit.className = catEditMode ? 'btn sm' : 'btn sm ghost';
    }
    if (hintEl) hintEl.textContent = catEditMode ? 'Use ↑↓ para posição · ✏️ preço/foto' : 'Toque para ver ângulos';
    if (!grid) return;

    const q = catBusca.trim().toLowerCase();
    const lista = todos.filter(p => {
      if (catFiltro !== 'Todos' && p.categoria !== catFiltro) return false;
      if (q && !p.nome.toLowerCase().includes(q) && !p.categoria.toLowerCase().includes(q)) return false;
      return true;
    });
    if (countEl) countEl.textContent = `${lista.length} peça(s) pronta(s)`;
    if (!lista.length) {
      grid.innerHTML = '<div class="vazio" style="grid-column:1/-1">Nenhuma peça encontrada com esse filtro.</div>';
      return;
    }
    grid.innerHTML = lista.map((p, idx) => {
      const capa = (p.fotos && p.fotos[0]) ? p.fotos[0].src : '';
      const dimsTx = p.dimsCm ? `${num(p.dimsCm[0])}×${num(p.dimsCm[1])}×${num(p.dimsCm[2])} cm` : p.categoria;
      const nFotos = (p.fotos && p.fotos.length) || 0;
      const precoTag = p.preco > 0 ? `<span class="cat-price-tag">${esc(fmtBRL(p.preco))}</span>` : '';
      const tools = catEditMode
        ? `<div class="cat-card-tools">
            <button type="button" data-act="up" data-id="${esc(p.id)}" title="Subir posição"${idx === 0 ? ' disabled style="opacity:.35"' : ''}>↑</button>
            <button type="button" data-act="down" data-id="${esc(p.id)}" title="Descer posição"${idx === lista.length - 1 ? ' disabled style="opacity:.35"' : ''}>↓</button>
            <button type="button" data-act="edit" data-id="${esc(p.id)}" title="Editar preço e foto">✏️</button>
            <button type="button" class="del" data-act="del" data-id="${esc(p.id)}" title="Excluir peça">🗑</button>
          </div>`
        : '';
      const badgeTx = p.videoMontagem ? '⚙ Montagem + 360°' : ((p.video360 || p.animWebp) ? '↻ 360°' : (nFotos > 1 ? `${nFotos} ângulos` : ''));
      return `<article class="cat-card" data-id="${esc(p.id)}" role="button" tabindex="0" aria-label="Abrir ${esc(p.nome)} (${esc(fmtBRL(p.preco || 0))})">
        <div class="cat-img-wrap">
          ${capa ? `<img src="${esc(capa)}" alt="${esc(p.nome)}" width="400" height="400" loading="lazy" decoding="async">` : '<div style="display:grid;place-items:center;height:100%;color:var(--mut);font-size:12px">Sem foto</div>'}
          ${precoTag}
          ${badgeTx ? `<span class="cat-badge">${badgeTx}</span>` : ''}
        </div>
        <div class="cat-body">
          <div class="cat-name">${esc(p.nome)}</div>
          <div class="cat-meta"><span>${esc(p.categoria)}</span><span>${esc(dimsTx)}</span></div>
        </div>
        ${tools}
      </article>`;
    }).join('');

    grid.querySelectorAll('.cat-card').forEach(card => {
      const activateCard = () => {
        const item = getCatalogoLista().find(x => x.id === card.dataset.id);
        if (item) {
          if (catEditMode) abrirEditorCatalogo(item.id);
          else abrirModalCatalogo(item);
        }
      };
      card.onclick = e => {
        const btn = e.target.closest('button[data-act]');
        if (btn) {
          e.stopPropagation();
          const act = btn.dataset.act;
          const id = btn.dataset.id;
          if (act === 'up') moverPecaCatalogo(id, -1);
          else if (act === 'down') moverPecaCatalogo(id, 1);
          else if (act === 'edit') abrirEditorCatalogo(id);
          else if (act === 'del') excluirPecaCatalogo(id);
          return;
        }
        activateCard();
      };
      card.addEventListener('keydown', e => {
        if (e.target !== card) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activateCard();
        }
      });
    });
  }

  function setModalMedia(mediaObj, idx) {
    const vid = $('catModalVid');
    const img = $('catModalImg');
    if (mediaObj.type === 'video') {
      img.hidden = true;
      vid.hidden = false;
      if (vid.getAttribute('src') !== mediaObj.src) {
        vid.src = mediaObj.src;
        vid.load();
      }
      vid.play().catch(() => {});
      $('catModalImgLbl').textContent = mediaObj.label || '↻ Giro 360°';
    } else {
      vid.pause();
      vid.hidden = true;
      img.hidden = false;
      img.src = mediaObj.src;
      $('catModalImgLbl').textContent = mediaObj.label || `Vista ${idx + 1}`;
      if (mediaObj.type === 'foto') catModalFoto = mediaObj;
    }
    document.querySelectorAll('#catModalThumbs .cat-thumb').forEach((b, i) => b.classList.toggle('on', i === idx));
  }

  function abrirModalCatalogo(item) {
    catModalItem = item;
    catModalFoto = (item.fotos && item.fotos[0]) || null;
    $('catModalCat').textContent = item.categoria;
    $('catModalNome').textContent = item.nome;

    const medias = [];
    if (item.videoMontagem) medias.push({ type: 'video', shortTag: '⚙', shortTxt: 'Montar', label: '⚙ Montagem Animada (Peças + Rosca)', src: item.videoMontagem });
    if (item.video360) medias.push({ type: 'video', shortTag: '↻', shortTxt: '360°', label: '↻ Giro 360° (MP4)', src: item.video360 });
    else if (item.animWebp) medias.push({ type: 'anim', shortTag: '↻', shortTxt: '360°', label: '↻ Giro 360°', src: item.animWebp });
    (item.fotos || []).forEach(f => medias.push({ type: 'foto', label: f.label, src: f.src }));

    const thumbs = $('catModalThumbs');
    thumbs.innerHTML = medias.map((m, i) => {
      if (m.type === 'video' || m.type === 'anim') {
        return `<button type="button" class="cat-thumb cat-thumb-360${i === 0 ? ' on' : ''}" data-i="${i}" title="${esc(m.label)}"><span>${m.shortTag || '↻'}</span>${m.shortTxt || '360°'}</button>`;
      }
      return `<button type="button" class="cat-thumb${i === 0 ? ' on' : ''}" data-i="${i}" title="${esc(m.label)}"><img src="${esc(m.src)}" alt="${esc(m.label)}"></button>`;
    }).join('');
    thumbs.querySelectorAll('.cat-thumb').forEach(b => {
      b.onclick = () => {
        const i = Number(b.dataset.i);
        setModalMedia(medias[i], i);
      };
    });
    if (medias.length) setModalMedia(medias[0], 0);
    else {
      $('catModalVid').pause(); $('catModalVid').hidden = true;
      $('catModalImg').hidden = false; $('catModalImg').src = '';
      $('catModalImgLbl').textContent = 'Sem mídia';
    }

    const pills = [];
    if (item.preco > 0) pills.push(`<span class="cat-spec-pill">Preço: <b>${esc(fmtBRL(item.preco))}</b></span>`);
    if (item.dimsCm) pills.push(`<span class="cat-spec-pill">Medidas: <b>${num(item.dimsCm[0])} × ${num(item.dimsCm[1])} × ${num(item.dimsCm[2])} cm</b></span>`);
    if (item.pesoEstG) pills.push(`<span class="cat-spec-pill">Peso est.: <b>~${item.pesoEstG} g</b></span>`);
    if (item.horasEst) pills.push(`<span class="cat-spec-pill">Tempo A1: <b>~${fmtH(item.horasEst)}</b></span>`);
    $('catModalSpecs').innerHTML = pills.join('');
    $('catModal').hidden = false;
  }

  function fecharModalCatalogo() {
    const vid = $('catModalVid');
    if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); }
    $('catModal').hidden = true;
  }

  function abrirEditorCatalogo(id) {
    fecharModalCatalogo();
    const item = id ? getCatalogoLista().find(p => p.id === id) : null;
    catEditId = item ? item.id : null;
    catEditFotoTmp = undefined;

    $('catEditTitle').textContent = item ? 'Editar peça' : 'Nova peça no catálogo';
    $('ceNome').value = item ? item.nome : '';
    $('cePreco').value = item && item.preco > 0 ? num(item.preco) : '';
    $('ceCat').value = item ? item.categoria : 'Personalizados';
    $('ceL').value = item && item.dimsCm ? num(item.dimsCm[0]) : '';
    $('ceP').value = item && item.dimsCm ? num(item.dimsCm[1]) : '';
    $('ceA').value = item && item.dimsCm ? num(item.dimsCm[2]) : '';
    $('cePeso').value = item && item.pesoEstG ? num(item.pesoEstG) : '';
    $('ceHoras').value = item && item.horasEst ? num(item.horasEst) : '';

    const capa = item && item.fotos && item.fotos[0] ? item.fotos[0].src : '';
    $('catEditThumb').innerHTML = capa ? `<img src="${esc(capa)}" alt="Foto">` : '<span>Sem foto</span>';
    $('btnCatEditResetFoto').hidden = !(item && item.hasFotoCustom && !item.isCustom);
    $('btnCatEditDel').hidden = !item;
    $('catEditModal').hidden = false;
  }

  function fecharEditorCatalogo() {
    $('catEditModal').hidden = true;
  }

  function handleCatEditFoto(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const MAX = 600;
        let w = img.width, h = img.height;
        if (w > MAX || h > MAX) {
          if (w > h) { h = Math.round(h * MAX / w); w = MAX; }
          else { w = Math.round(w * MAX / h); h = MAX; }
        }
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        catEditFotoTmp = cv.toDataURL('image/jpeg', 0.8);
        $('catEditThumb').innerHTML = `<img src="${catEditFotoTmp}" alt="Nova foto">`;
        $('btnCatEditResetFoto').hidden = false;
        toast('Nova imagem carregada (toque em Salvar)');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  }

  function salvarEditorCatalogo() {
    const nome = $('ceNome').value.trim();
    if (!nome) { toast('Digite o nome da peça'); $('ceNome').focus(); return; }
    const preco = parseNum($('cePreco').value);
    const categoria = $('ceCat').value.trim() || 'Personalizados';
    const dL = parseNum($('ceL').value), dP = parseNum($('ceP').value), dA = parseNum($('ceA').value);
    const dimsCm = (dL > 0 && dP > 0 && dA > 0) ? [dL, dP, dA] : null;
    const pesoEstG = parseNum($('cePeso').value) || 0;
    const horasEst = parseNum($('ceHoras').value) || 0;

    const cs = ensureCatStore();
    if (!catEditId) {
      const newId = 'custom_' + Date.now();
      cs.customItems.unshift({
        id: newId,
        nome,
        categoria,
        preco: preco > 0 ? preco : 0,
        dimsCm,
        pesoEstG: pesoEstG || 35,
        horasEst: horasEst || 2,
        fotoCustom: typeof catEditFotoTmp === 'string' ? catEditFotoTmp : '',
      });
      cs.order = [newId, ...getCatalogoLista().map(p => p.id).filter(x => x !== newId)];
      toast('Nova peça adicionada ao catálogo!');
    } else {
      const ov = Object.assign({}, cs.overrides[catEditId] || {}, {
        nome,
        categoria,
        preco: preco > 0 ? preco : 0,
        pesoEstG: pesoEstG || undefined,
        horasEst: horasEst || undefined,
      });
      if (dimsCm) ov.dimsCm = dimsCm;
      if (catEditFotoTmp === null) delete ov.fotoCustom;
      else if (typeof catEditFotoTmp === 'string') ov.fotoCustom = catEditFotoTmp;
      cs.overrides[catEditId] = ov;
      toast('Peça atualizada!');
    }
    saveCatStore();
    fecharEditorCatalogo();
    renderCatalogo();
  }

  async function selecionarPecaCatalogo() {
    if (!catModalItem) return;
    const item = catModalItem;
    const foto = catModalFoto || (item.fotos && item.fotos[0]);
    $('peca').value = item.nome;
    if (item.dimsCm && item.dimsCm.length === 3) {
      $('dimL').value = num(item.dimsCm[0]);
      $('dimP').value = num(item.dimsCm[1]);
      $('dimA').value = num(item.dimsCm[2]);
    }
    if (item.pesoEstG) $('gramas').value = num(item.pesoEstG);
    if (item.horasEst) {
      const totMin = Math.round(item.horasEst * 60);
      $('hh').value = Math.floor(totMin / 60) || '';
      $('mm').value = totMin % 60 || '';
    }
    $('precoManual').value = item.preco > 0 ? num(item.preco) : '';

    if (foto && foto.src) {
      const im = await loadImg(foto.src);
      if (im) {
        const cv = document.createElement('canvas');
        cv.width = im.naturalWidth || im.width;
        cv.height = im.naturalHeight || im.height;
        cv.getContext('2d').drawImage(im, 0, 0);
        try {
          setPreview(cv.toDataURL('image/jpeg', 0.9), `Catálogo (${foto.label}): ${item.nome}`);
        } catch (e) {
          setPreview(foto.src, `Catálogo (${foto.label}): ${item.nome}`);
        }
      } else {
        setPreview(foto.src, `Catálogo (${foto.label}): ${item.nome}`);
      }
    }
    fecharModalCatalogo();
    update();
    showTab('novo');
    toast(`Peça escolhida: ${item.nome}` + (item.preco > 0 ? ` (${fmtBRL(item.preco)})` : ''));
  }

  if ($('btnAbrirCat')) $('btnAbrirCat').onclick = () => showTab('cat');
  if ($('catSearch')) $('catSearch').addEventListener('input', e => { catBusca = e.target.value; renderCatalogo(); });
  if ($('btnCatEditMode')) $('btnCatEditMode').onclick = () => { catEditMode = !catEditMode; renderCatalogo(); };
  if ($('btnCatNova')) $('btnCatNova').onclick = () => abrirEditorCatalogo(null);
  if ($('btnCatRestaurar')) $('btnCatRestaurar').onclick = restaurarCatalogoPadrao;
  if ($('catModalClose')) $('catModalClose').onclick = fecharModalCatalogo;
  if ($('catModal')) $('catModal').addEventListener('click', e => { if (e.target === $('catModal')) fecharModalCatalogo(); });
  if ($('btnUsarPecaCat')) $('btnUsarPecaCat').onclick = selecionarPecaCatalogo;
  if ($('btnEditarPecaModal')) $('btnEditarPecaModal').onclick = () => { if (catModalItem) abrirEditorCatalogo(catModalItem.id); };
  if ($('catEditClose')) $('catEditClose').onclick = fecharEditorCatalogo;
  if ($('catEditModal')) $('catEditModal').addEventListener('click', e => { if (e.target === $('catEditModal')) fecharEditorCatalogo(); });
  if ($('catEditFotoInput')) $('catEditFotoInput').addEventListener('change', handleCatEditFoto);
  if ($('btnCatEditResetFoto')) $('btnCatEditResetFoto').onclick = () => {
    catEditFotoTmp = null;
    const orig = BASE_CATALOGO.find(p => p.id === catEditId);
    const capa = orig && orig.fotos && orig.fotos[0] ? orig.fotos[0].src : '';
    $('catEditThumb').innerHTML = capa ? `<img src="${esc(capa)}" alt="Original">` : '<span>Sem foto</span>';
    $('btnCatEditResetFoto').hidden = true;
    toast('Foto original restaurada (toque em Salvar)');
  };
  if ($('btnCatEditSave')) $('btnCatEditSave').onclick = salvarEditorCatalogo;
  if ($('btnCatEditDel')) $('btnCatEditDel').onclick = () => { if (catEditId) excluirPecaCatalogo(catEditId); };
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if ($('catEditModal') && !$('catEditModal').hidden) fecharEditorCatalogo();
    else if ($('catModal') && !$('catModal').hidden) fecharModalCatalogo();
  });
  updateCatShortcut();

  const APP_VERSION = 'v2.2';
  const verEl = $('verBadge');
  if (verEl) verEl.textContent = APP_VERSION + ' · ' + (window.Android ? 'APK' : 'WEB');

  $('lucro').value = db.cfg.lucroPct;
  $('trab').value = db.cfg.preparoMin || '';
  $('pix').value = db.cfg.chavePix || '';
  setMaterial('PLA');
  renderCouponChips();
  renderBackupStatus();
  update();

  // Se o historico local estiver vazio (ex.: cache limpo), tenta restaurar automaticamente do backup
  window.Store.tryAutoRestore(db).then(res => {
    if (!res) return;
    db = res.db;
    $('lucro').value = db.cfg.lucroPct;
    $('trab').value = db.cfg.preparoMin || '';
    $('pix').value = db.cfg.chavePix || '';
    setMaterial(material);
    renderCouponChips();
    renderHist();
    renderBackupStatus();
    update();
    toast(`Histórico restaurado automaticamente (${res.total} orçamento(s))!`);
  });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
