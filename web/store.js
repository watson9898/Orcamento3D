// Dados salvos so no aparelho (localStorage)
(function (root) {
  'use strict';
  const KEY = 'orca3d.v1';
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY)) || {};
      return { cfg: Object.assign({}, root.Calc.DEFAULTS, d.cfg || {}), hist: Array.isArray(d.hist) ? d.hist : [], seq: d.seq || 0 };
    } catch (e) {
      return { cfg: Object.assign({}, root.Calc.DEFAULTS), hist: [], seq: 0 };
    }
  }
  function save(db) { localStorage.setItem(KEY, JSON.stringify(db)); }
  root.Store = { load, save };
})(this);
