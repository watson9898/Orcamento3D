// Leitura de arquivos fatiados: .gcode.3mf / .3mf (Bambu Studio, OrcaSlicer) e .gcode
(function (root) {
  'use strict';

  const MSG_FATIAR = 'Este arquivo ainda nao foi fatiado. No Bambu Studio, clique em "Fatiar placa" e ' +
    'depois em "Exportar arquivo de placa fatiada" (.gcode.3mf). Ou digite o peso e o tempo a mao.';

  function parseDuration(s) {
    let h = 0, ok = false;
    const re = /(\d+(?:\.\d+)?)\s*([dhms])/gi;
    let m;
    while ((m = re.exec(String(s)))) {
      ok = true;
      const v = parseFloat(m[1]);
      h += { d: 24, h: 1, m: 1 / 60, s: 1 / 3600 }[m[2].toLowerCase()] * v;
    }
    return ok ? h : 0;
  }

  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // le uma entrada do zip pelo diretorio central (sem dependencias)
  function zipIndex(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Nao consegui ler este arquivo. Ele parece corrompido ou nao e um .3mf.');
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const entries = {};
    const dec = new TextDecoder();
    for (let k = 0; k < n && p + 46 <= buf.byteLength; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
      entries[name] = { method, csize, off };
      p += 46 + nl + xl + cl;
    }
    return entries;
  }

  async function readZipEntry(buf, entries, name) {
    const e = entries[name];
    if (!e) return null;
    const dv = new DataView(buf);
    const start = e.off + 30 + dv.getUint16(e.off + 26, true) + dv.getUint16(e.off + 28, true);
    const raw = new Uint8Array(buf, start, e.csize);
    const data = e.method === 0 ? raw : e.method === 8 ? await inflateRaw(raw) : null;
    if (!data) throw new Error('Formato de compressao nao suportado neste arquivo.');
    return new TextDecoder().decode(data);
  }

  function attr(tag, key) {
    const m = new RegExp('\\b' + key + '="([^"]*)"').exec(tag);
    return m ? m[1] : '';
  }

  function fromSliceInfo(xml) {
    const plates = xml.match(/<plate>[\s\S]*?<\/plate>/g) || [];
    let gramas = 0, seg = 0, placas = 0;
    const fil = {};
    for (const p of plates) {
      const meta = k => { const m = new RegExp('key="' + k + '"\\s+value="([^"]*)"').exec(p); return m ? parseFloat(m[1]) : 0; };
      const w = meta('weight'), t = meta('prediction');
      if (!w && !t) continue;
      placas++; gramas += w; seg += t;
      for (const f of p.match(/<filament\b[^>]*>/g) || []) {
        const key = attr(f, 'type') + attr(f, 'color');
        fil[key] = fil[key] || { tipo: attr(f, 'type') || 'Filamento', cor: attr(f, 'color'), gramas: 0 };
        fil[key].gramas += parseFloat(attr(f, 'used_g')) || 0;
      }
    }
    if (!placas) return null;
    return { gramas: Math.round(gramas * 100) / 100, horas: seg / 3600, placas, filamentos: Object.values(fil) };
  }

  function fromGcodeText(t) {
    const num = re => { const m = re.exec(t); return m ? parseFloat(m[1]) : 0; };
    const gramas = num(/total filament weight \[g\]\s*:\s*([\d.]+)/i) || num(/filament used \[g\]\s*=\s*([\d.]+)/i) ||
      num(/total filament used \[g\]\s*=\s*([\d.]+)/i);
    const tm = /model printing time:\s*([^;\n]+)/i.exec(t) || /estimated printing time[^=\n]*=\s*([^\n]+)/i.exec(t);
    const horas = tm ? parseDuration(tm[1]) : 0;
    if (!gramas || !horas) throw new Error('Nao encontrei o peso ou o tempo dentro deste G-code. Digite os valores a mao.');
    return { gramas, horas, placas: 1, filamentos: [] };
  }

  async function readPrintFile(name, buf) {
    let lower = String(name).toLowerCase();
    // sem extensao conhecida (alguns seletores do Android): reconhece pelo conteudo
    if (!/\.(3mf|gcode|stl|obj|step|stp)$/.test(lower)) {
      const h = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
      if (h[0] === 0x50 && h[1] === 0x4b) lower += '.3mf';
      else if (/^\s*(;|G\d|M\d)/.test(new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(64, buf.byteLength))))) lower += '.gcode';
    }
    if (/\.(stl|obj|step|stp)$/.test(lower)) throw new Error(MSG_FATIAR);
    if (lower.endsWith('.gcode')) {
      // estatisticas ficam no comeco (Bambu) ou no fim (Orca/Prusa): le so as pontas
      const u8 = new Uint8Array(buf), N = 262144, dec = new TextDecoder();
      const text = u8.length <= 2 * N ? dec.decode(u8) : dec.decode(u8.subarray(0, N)) + '\n' + dec.decode(u8.subarray(u8.length - N));
      return Object.assign(fromGcodeText(text), { origem: 'gcode' });
    }
    if (!lower.endsWith('.3mf')) throw new Error('Envie um arquivo .gcode.3mf, .3mf ou .gcode.');
    const entries = zipIndex(buf);
    const si = await readZipEntry(buf, entries, 'Metadata/slice_info.config');
    const r = si && fromSliceInfo(si);
    if (r) return Object.assign(r, { origem: '3mf' });
    const g = Object.keys(entries).find(n => /^Metadata\/plate_\d+\.gcode$/.test(n));
    if (g) return Object.assign(fromGcodeText(await readZipEntry(buf, entries, g)), { origem: '3mf' });
    throw new Error(MSG_FATIAR);
  }

  const api = { readPrintFile, parseDuration };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Parse = api;
})(this);
