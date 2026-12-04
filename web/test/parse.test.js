// node web/test/parse.test.js [arquivo_real.gcode.3mf]
const assert = require('assert');
const fs = require('fs');
const zlib = require('zlib');
const { readPrintFile, parseDuration } = require('../parse.js');

// monta um zip simples (deflate) em memoria
function makeZip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), comp = zlib.deflateRawSync(data), nm = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, nm, comp); centrals.push(ch, nm);
    offset += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(centrals), eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(centrals.length / 2, 8); eocd.writeUInt16LE(centrals.length / 2, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  const b = Buffer.concat([...locals, cd, eocd]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const plate = (i, s, g) => `<plate><metadata key="index" value="${i}"/><metadata key="prediction" value="${s}"/>` +
  `<metadata key="weight" value="${g}"/><filament id="1" type="PLA" color="#00AE42" used_g="${g}"/></plate>`;
const ab = s => { const b = Buffer.from(s); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };

(async () => {
  // duracoes
  assert.strictEqual(parseDuration('1h 29m 23s').toFixed(4), (1 + 29 / 60 + 23 / 3600).toFixed(4));
  assert.strictEqual(parseDuration('1d 2h 3m 4s').toFixed(4), (26 + 3 / 60 + 4 / 3600).toFixed(4));
  assert.strictEqual(parseDuration('45m'), 0.75);

  // 3mf com 2 placas: soma
  let r = await readPrintFile('peca.gcode.3mf', makeZip({
    '[Content_Types].xml': '<x/>',
    'Metadata/slice_info.config': `<config>${plate(1, 3600, 10)}${plate(2, 1800, 5)}</config>`,
  }));
  assert.strictEqual(r.gramas, 15); assert.strictEqual(r.horas, 1.5); assert.strictEqual(r.placas, 2);
  assert.strictEqual(r.filamentos[0].tipo, 'PLA');

  // nome sem extensao (alguns gerenciadores de arquivo do Android): reconhece pelo conteudo
  r = await readPrintFile('document:1234', makeZip({ 'Metadata/slice_info.config': `<config>${plate(1, 3600, 10)}</config>` }));
  assert.strictEqual(r.gramas, 10);
  r = await readPrintFile('msf:99', ab('; total filament weight [g] : 5\n; model printing time: 30m\n'));
  assert.strictEqual(r.horas, 0.5);

  // 3mf nao fatiado
  await assert.rejects(readPrintFile('projeto.3mf', makeZip({ '3D/3dmodel.model': '<model/>' })), /fatia/i);
  // arquivo que nao e zip
  await assert.rejects(readPrintFile('ruim.3mf', ab('isso nao e zip')), /ler/i);
  // STL binario (cubo 40x40x40 mm = 64 cm3): calcula peso, tempo e dimensoes automaticamente
  function makeCubeStl(s) {
    const faces = [
      [[0,0,0],[s,s,0],[s,0,0]], [[0,0,0],[0,s,0],[s,s,0]],
      [[0,0,s],[s,0,s],[s,s,s]], [[0,0,s],[s,s,s],[0,s,s]],
      [[0,0,0],[s,0,0],[s,0,s]], [[0,0,0],[s,0,s],[0,0,s]],
      [[0,s,0],[s,s,s],[s,s,0]], [[0,s,0],[0,s,s],[s,s,s]],
      [[0,0,0],[0,0,s],[0,s,s]], [[0,0,0],[0,s,s],[0,s,0]],
      [[s,0,0],[s,s,s],[s,0,s]], [[s,0,0],[s,s,0],[s,s,s]],
    ];
    const b = Buffer.alloc(84 + faces.length * 50);
    b.writeUInt32LE(faces.length, 80);
    faces.forEach((f, i) => {
      let off = 84 + i * 50 + 12;
      f.forEach(([x, y, z]) => { b.writeFloatLE(x, off); b.writeFloatLE(y, off + 4); b.writeFloatLE(z, off + 8); off += 12; });
    });
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  }
  r = await readPrintFile('cubo40.stl', makeCubeStl(40));
  assert.strictEqual(r.origem, 'stl');
  assert.strictEqual(r.dim.x, 40); assert.strictEqual(r.dim.y, 40); assert.strictEqual(r.dim.z, 40);
  assert.ok(r.gramas > 15 && r.gramas < 40, 'peso estimado cubo 40mm: ' + r.gramas);
  assert.ok(r.horas > 0.3 && r.horas < 2, 'tempo estimado cubo 40mm: ' + r.horas);

  // STL vazio/invalido rejeita
  await assert.rejects(readPrintFile('vazio.stl', ab('solid x\nendsolid x')), /triangulo/i);

  // gcode Bambu
  r = await readPrintFile('a.gcode', ab('; model printing time: 1h 29m 23s; total estimated time: 1h 29m 42s\n; total filament weight [g] : 72.26\nG1 X0'));
  assert.strictEqual(r.gramas, 72.26); assert.ok(Math.abs(r.horas - 1.4897) < 0.001);
  // gcode Orca/Prusa
  r = await readPrintFile('b.gcode', ab('G1 X0\n; filament used [g] = 12.34\n; estimated printing time (normal mode) = 2h 0m 0s\n'));
  assert.strictEqual(r.gramas, 12.34); assert.strictEqual(r.horas, 2);
  // gcode sem dados
  await assert.rejects(readPrintFile('c.gcode', ab('G1 X0\n')), /peso|tempo/i);

  // arquivo real do Bambu Studio (opcional, so no PC)
  const real = process.argv[2];
  if (real && fs.existsSync(real)) {
    const b = fs.readFileSync(real);
    r = await readPrintFile(real, b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    console.log('arquivo real:', r.gramas, 'g', r.horas.toFixed(3), 'h');
    assert.strictEqual(r.gramas, 72.26); assert.strictEqual(r.horas, 5382 / 3600);
  }
  console.log('ok');
})().catch(e => { console.error(e); process.exit(1); });
