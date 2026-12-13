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
      const precosKg = Object.assign({}, defPrecosKg, d.precosKg || {});
      let migrated = false;
      if (!d.pla100Migrated) {
        if (d.cfg && Number(d.cfg.filPreco) === 200 && (d.cfg.filRolos == null || Number(d.cfg.filRolos) === 3) && (d.cfg.filGramasRolo == null || Number(d.cfg.filGramasRolo) === 1000)) {
          cfg.filPreco = 300;
          migrated = true;
        }
        if (d.precosKg && Math.abs(Number(d.precosKg.PLA) - 66.67) < 0.05) {
          precosKg.PLA = 100;
          migrated = true;
        }
      }
      const loaded = {
        cfg,
        precosKg,
        hist: Array.isArray(d.hist) ? d.hist : [],
        cupons: Array.isArray(d.cupons) ? d.cupons : defCoupons,
        ai: Object.assign({ apiKey: '', model: '', chat: [] }, d.ai || {}),
        seq: d.seq || 0,
        lastBackup: d.lastBackup || null,
        lastAutoBackup: d.lastAutoBackup || null,
        pla100Migrated: true,
      };
      if (migrated) {
        try { localStorage.setItem(KEY, JSON.stringify(loaded)); } catch (_) {}
      }
      return loaded;
    } catch (e) {
      return {
        cfg: Object.assign({}, root.Calc.DEFAULTS),
        precosKg: { PLA: 100, PETG: 95, ABS: 110, TPU: 130 },
        hist: [], cupons: defCoupons, ai: { apiKey: '', model: '', chat: [] }, seq: 0,
        lastBackup: null,
        lastAutoBackup: null,
      };
    }
  }

  // ---------- IndexedDB mirror (backup automatico no navegador/PWA) ----------
  const IDB_NAME = 'orca3d_backup_db';
  const IDB_STORE = 'backups';
  const IDB_KEY = 'auto';

  function openIdb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return resolve(null);
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }

  async function saveAutoIdb(jsonText) {
    const idb = await openIdb();
    if (!idb) return false;
    return new Promise(resolve => {
      try {
        const tx = idb.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(jsonText, IDB_KEY);
        tx.oncomplete = () => { idb.close(); resolve(true); };
        tx.onerror = () => { idb.close(); resolve(false); };
      } catch (e) {
        try { idb.close(); } catch (_) {}
        resolve(false);
      }
    });
  }

  async function readAutoIdb() {
    const idb = await openIdb();
    if (!idb) return null;
    return new Promise(resolve => {
      try {
        const tx = idb.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => { idb.close(); resolve(req.result || null); };
        req.onerror = () => { idb.close(); resolve(null); };
      } catch (e) {
        try { idb.close(); } catch (_) {}
        resolve(null);
      }
    });
  }

  let autoTimer = null;
  let onAutoSavedCb = null;

  function setOnAutoSaved(fn) { onAutoSavedCb = fn; }

  function triggerAutoBackup(db, immediate) {
    const run = () => {
      autoTimer = null;
      const jsonText = JSON.stringify(exportBackup(db), null, 2);
      const now = Date.now();
      db.lastAutoBackup = now;
      try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (_) {}
      saveAutoIdb(jsonText).then(ok => {
        if (ok && onAutoSavedCb) onAutoSavedCb(now, 'local');
      });
      if (root.Android && root.Android.autoSaveBackup) {
        try { root.Android.autoSaveBackup(jsonText); } catch (_) {}
      }
    };
    clearTimeout(autoTimer);
    if (immediate) run();
    else autoTimer = setTimeout(run, 600);
  }

  async function tryAutoRestore(currentDb) {
    // So tenta restauracao automatica se o historico atual estiver vazio
    if (currentDb && Array.isArray(currentDb.hist) && currentDb.hist.length > 0) return null;
    let raw = null;
    if (root.Android && root.Android.readAutoBackup) {
      try {
        const nativeJson = root.Android.readAutoBackup();
        if (nativeJson && nativeJson.trim()) raw = nativeJson;
      } catch (_) {}
    }
    if (!raw) {
      raw = await readAutoIdb();
    }
    if (!raw) return null;
    try {
      const parsed = parseBackup(raw);
      if (!parsed.hist || !parsed.hist.length) return null;
      const res = mergeBackup(currentDb, parsed);
      save(res.db, true);
      return res;
    } catch (_) {
      return null;
    }
  }

  function save(db, skipAuto) {
    localStorage.setItem(KEY, JSON.stringify(db));
    if (!skipAuto) triggerAutoBackup(db, false);
  }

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
    if (Number(mergedCfg.filPreco) === 200 && Number(mergedCfg.filRolos) === 3 && Number(mergedCfg.filGramasRolo) === 1000) {
      mergedCfg.filPreco = 300;
    }
    const mergedPrecosKg = Object.assign({}, currentDb.precosKg || {}, backupData.precosKg || {});
    if (Math.abs(Number(mergedPrecosKg.PLA) - 66.67) < 0.05) {
      mergedPrecosKg.PLA = 100;
    }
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
      lastAutoBackup: currentDb.lastAutoBackup || null,
    };
    const vendidos = curHist.filter(h => h.status === 'vendido').length;
    return { db: mergedDb, added, total: curHist.length, vendidos };
  }

  // Pede armazenamento persistente no navegador para evitar limpeza automatica
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }

  root.Store = { load, save, exportBackup, parseBackup, mergeBackup, triggerAutoBackup, tryAutoRestore, setOnAutoSaved };
})(this);
