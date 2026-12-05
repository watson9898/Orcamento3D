// Dados salvos so no aparelho (localStorage)
(function (root) {
  'use strict';
  const KEY = 'orca3d.v1';
  function load() {
    const defCoupons = root.Calc && root.Calc.DEFAULT_COUPONS ? root.Calc.DEFAULT_COUPONS.map(c => Object.assign({}, c)) : [];
    try {
      const d = JSON.parse(localStorage.getItem(KEY)) || {};
      return {
        cfg: Object.assign({}, root.Calc.DEFAULTS, d.cfg || {}),
        hist: Array.isArray(d.hist) ? d.hist : [],
        cupons: Array.isArray(d.cupons) ? d.cupons : defCoupons,
        ai: Object.assign({ apiKey: '', model: '', chat: [] }, d.ai || {}),
        seq: d.seq || 0,
      };
    } catch (e) {
      return { cfg: Object.assign({}, root.Calc.DEFAULTS), hist: [], cupons: defCoupons, ai: { apiKey: '', model: '', chat: [] }, seq: 0 };
    }
  }
  function save(db) { localStorage.setItem(KEY, JSON.stringify(db)); }
  root.Store = { load, save };
})(this);
