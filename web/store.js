// Dados salvos so no aparelho (localStorage)
(function (root) {
  'use strict';
  const KEY = 'orca3d.v1';
  function load() {
    const defCoupons = root.Calc && root.Calc.DEFAULT_COUPONS ? root.Calc.DEFAULT_COUPONS.map(c => Object.assign({}, c)) : [];
    try {
      const d = JSON.parse(localStorage.getItem(KEY)) || {};
      const defPrecosKg = {
        PLA: Math.round((root.Calc.DEFAULTS.filPreco / (root.Calc.DEFAULTS.filRolos * root.Calc.DEFAULTS.filGramasRolo) * 1000) * 100) / 100,
        PETG: 95,
        ABS: 110,
        TPU: 130,
      };
      const cfg = Object.assign({}, root.Calc.DEFAULTS, d.cfg || {});
      if (!cfg.chavePix) cfg.chavePix = root.Calc.DEFAULTS.chavePix;
      return {
        cfg,
        precosKg: Object.assign({}, defPrecosKg, d.precosKg || {}),
        hist: Array.isArray(d.hist) ? d.hist : [],
        cupons: Array.isArray(d.cupons) ? d.cupons : defCoupons,
        ai: Object.assign({ apiKey: '', model: '', chat: [] }, d.ai || {}),
        seq: d.seq || 0,
        lastBackup: d.lastBackup || null,
      };
    } catch (e) {
      return {
        cfg: Object.assign({}, root.Calc.DEFAULTS),
        precosKg: { PLA: 66.67, PETG: 95, ABS: 110, TPU: 130 },
        hist: [], cupons: defCoupons, ai: { apiKey: '', model: '', chat: [] }, seq: 0,
        lastBackup: null,
      };
    }
  }
  function save(db) { localStorage.setItem(KEY, JSON.stringify(db)); }

  function exportBackup(db) {
    return {
      app: 'Orcamento3D',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      data: {
        cfg: Object.assign({}, db.cfg || {}),
        precosKg: Object.assign({}, db.precosKg || {}),
        hist: Array.isArray(db.hist) ? db.hist : [],
        cupons: Array.isArray(db.cupons) ? db.cupons : [],
        seq: Number(db.seq) || 0,
      },
    };
  }

  function parseBackup(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(String(rawText || ''));
    } catch (e) {
      throw new Error('Arquivo inválido: não é um backup JSON do Orçamento 3D.');
    }
    const data = parsed && parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    if (!data || !Array.isArray(data.hist)) {
      throw new Error('Backup incompatível: histórico de vendas não encontrado.');
    }
    return data;
  }

  function histKey(h) {
    const j = (h && h.job) || {};
    return [
      Number(h && h.data) || 0,
      Math.round((Number(h && h.preco) || 0) * 100),
      String(j.peca || '').trim().toLowerCase(),
      String(j.cliente || '').trim().toLowerCase(),
    ].join('|');
  }

  function mergeBackup(currentDb, backupData) {
    const curHist = Array.isArray(currentDb.hist) ? currentDb.hist.map(h => Object.assign({}, h)) : [];
    const byKey = new Map();
    const usedIds = new Set();
    let maxId = Math.max(Number(currentDb.seq) || 0, Number(backupData.seq) || 0);

    curHist.forEach(h => {
      byKey.set(histKey(h), h);
      if (h.id) {
        usedIds.add(h.id);
        if (h.id > maxId) maxId = h.id;
      }
    });

    let added = 0;
    backupData.hist.forEach(raw => {
      if (!raw || typeof raw !== 'object' || !raw.job) return;
      const item = Object.assign({}, raw, { job: Object.assign({}, raw.job) });
      const k = histKey(item);
      const existing = byKey.get(k);
      if (existing) {
        if (item.status === 'vendido') existing.status = 'vendido';
        return;
      }
      if (!item.id || usedIds.has(item.id)) {
        item.id = ++maxId;
      } else if (item.id > maxId) {
        maxId = item.id;
      }
      usedIds.add(item.id);
      byKey.set(k, item);
      curHist.push(item);
      added++;
    });

    curHist.sort((a, b) => (Number(b.data) || 0) - (Number(a.data) || 0));

    const mergedCfg = Object.assign({}, root.Calc.DEFAULTS, currentDb.cfg || {}, backupData.cfg || {});
    if (!mergedCfg.chavePix) mergedCfg.chavePix = root.Calc.DEFAULTS.chavePix;
    const mergedPrecosKg = Object.assign({}, currentDb.precosKg || {}, backupData.precosKg || {});
    const mergedCupons = Array.isArray(backupData.cupons) && backupData.cupons.length
      ? backupData.cupons.map(c => Object.assign({}, c))
      : (currentDb.cupons || []);

    const mergedDb = {
      cfg: mergedCfg,
      precosKg: mergedPrecosKg,
      hist: curHist,
      cupons: mergedCupons,
      ai: currentDb.ai || { apiKey: '', model: '', chat: [] },
      seq: maxId,
      lastBackup: currentDb.lastBackup || null,
    };
    const vendidos = curHist.filter(h => h.status === 'vendido').length;
    return { db: mergedDb, added, total: curHist.length, vendidos };
  }

  root.Store = { load, save, exportBackup, parseBackup, mergeBackup };
})(this);
