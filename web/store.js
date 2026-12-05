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
      };
    } catch (e) {
      return {
        cfg: Object.assign({}, root.Calc.DEFAULTS),
        precosKg: { PLA: 66.67, PETG: 95, ABS: 110, TPU: 130 },
        hist: [], cupons: defCoupons, ai: { apiKey: '', model: '', chat: [] }, seq: 0,
      };
    }
  }
  function save(db) { localStorage.setItem(KEY, JSON.stringify(db)); }
  root.Store = { load, save };
})(this);
