// Teste de interface com Chrome headless via CDP (sem dependencias).
// Uso: node web/test/ui_test.js <pasta_saida> [arquivo.gcode.3mf]
const { spawn } = require('child_process'); const fs = require('fs'); const path = require('path'); const os = require('os');
const OUT = process.argv[2] || path.join(os.tmpdir(), 'orca3d_ui'); fs.mkdirSync(OUT, { recursive: true });
const REAL = process.argv[3];
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-'));
const ch = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9334', `--user-data-dir=${prof}`, '--window-size=412,915', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = {}; const errors = []; let fails = 0;
const send = (method, params = {}) => new Promise(res => { const i = ++id; pend[i] = res; ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64')); };
const click = sel => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) throw new Error('nao achei ${sel}'); e.click(); return true})()`);
const type = (sel, v) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); e.value=${JSON.stringify(v)}; e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
const txt = sel => ev(`document.querySelector(${JSON.stringify(sel)}).innerText`);
const check = (cond, msg) => { console.log((cond ? 'OK   ' : 'FALHA ') + msg); if (!cond) fails++; };

// gera um arquivo .stl binario de cubo 40mm para testar upload STL real na UI
function writeSampleStl(filePath) {
  const s = 40;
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
  fs.writeFileSync(filePath, b);
}

(async () => {
  let wsUrl; for (let k = 0; k < 50 && !wsUrl; k++) { try { const j = await (await fetch('http://127.0.0.1:9334/json/list')).json(); const pg = j.find(t => t.type === 'page'); wsUrl = pg && pg.webSocketDebuggerUrl; } catch (e) { } if (!wsUrl) await sleep(200); }
  ws = new WebSocket(wsUrl); await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d.result || {}); delete pend[d.id]; } if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description); if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(JSON.stringify(d.params.args.map(a => a.value))); };
  await send('Runtime.enable'); await send('Page.enable'); await send('DOM.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: path.resolve(OUT) });
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url }); await sleep(800);
  await ev('localStorage.clear(); location.reload()'); await sleep(800);
  check((await txt('#rPreco')) === '—' && (await txt('#rLucro')) === '—', 'formulario vazio mostra — (sem preco falso)');
  check((await ev(`document.querySelector('#pix').value`)) === '(35) 99899-3135', 'chave Pix padrao (35) 99899-3135 preenchida');

  // 1) Upload de STL -> preenche peso, tempo, tamanho e gera previa 3D automaticamente
  const stlPath = path.join(OUT, 'cubo_teste.stl');
  writeSampleStl(stlPath);
  let doc = await send('DOM.getDocument');
  let n = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#arquivo' });
  await send('DOM.setFileInputFiles', { nodeId: n.nodeId, files: [path.resolve(stlPath)] }); await sleep(800);
  check((await txt('#fileInfo')).includes('STL') && (await ev(`!!document.querySelector('#fotoThumb img')`)), 'STL lido automaticamente com previa 3D gerada');
  check((await ev(`document.querySelector('#dimL').value`)) === '4' && (await ev(`document.querySelector('#dimA').value`)) === '4', 'dimensoes L x P x A em cm preenchidas automaticamente pelo STL');
  check((await txt('#rSpecs')).includes('Dimensões: 4 × 4 × 4 cm'), 'resumo de dimensoes e peso visivel no cartao de resultado');
  check((await ev(`!!document.querySelector('#fotoDriveInput')`)), 'botao Google Drive / Arquivos presente para foto');
  check(!(await ev(`document.querySelector('#stlOpts').hidden`)), 'painel de material/preenchimento do STL visivel');
  const g15 = await ev(`document.querySelector('#gramas').value`);
  await ev(`(()=>{const e=document.querySelector('#stlInfill'); e.value='50'; e.dispatchEvent(new Event('change',{bubbles:true}))})()`); await sleep(150);
  const g50 = await ev(`document.querySelector('#gramas').value`);
  check(g50 !== g15, `recalculo STL ao trocar preenchimento (${g15}g -> ${g50}g)`);

  // 2) Manual + PLA/PETG + precoKg + Pix + Cupom + Preco editavel
  await type('#cliente', 'Maria Silva'); await type('#peca', 'Suporte de headset');
  await type('#gramas', '100'); await type('#hh', '5'); await type('#mm', '0');
  await type('#pix', '11999998888');
  check((await txt('#rPreco')).includes('42,50'), 'preco manual PLA 100 g / 5 h / 15 min = R$ 42,50 -> ' + await txt('#rPreco'));

  // Trocar para PETG e informar R$ 110/kg -> preco sobe automaticamente
  await click('#matChips .chip[data-mat="PETG"]'); await sleep(100);
  await type('#precoKg', '110'); await sleep(100);
  const pPetg = await txt('#rPreco');
  check(!pPetg.includes('42,50') && pPetg.startsWith('R$'), 'troca para PETG R$ 110/kg recalcula preco -> ' + pPetg);
  await click('#matChips .chip[data-mat="PLA"]'); await sleep(100);
  check((await txt('#rPreco')).includes('42,50'), 'volta para PLA restaura R$ 42,50');

  // Aplicar cupom BEMVINDO10 (-10%)
  await click('#cupomChips .chip[data-cp="BEMVINDO10"]'); await sleep(150);
  check((await txt('#rPreco')).includes('38,25') && !(await ev(`document.querySelector('#rSub').hidden`)), 'cupom BEMVINDO10 aplicado -> ' + await txt('#rPreco'));

  // Editar preco final manualmente para R$ 40,00
  await type('#precoManual', '40'); await sleep(150);
  check((await txt('#rPreco')).includes('40,00') && !(await ev(`document.querySelector('#btnResetPreco').hidden`)), 'preco final editavel funciona -> ' + await txt('#rPreco'));
  await click('#btnResetPreco'); await sleep(100);
  check((await txt('#rPreco')).includes('38,25'), 'voltar para automatico funciona');
  await shot('02_orcamento_cupom_stl');

  // 3) Gerar PDF real com imagem + cupom + Pix
  await ev('navigator.canShare = undefined');
  await click('#btnPdf'); await sleep(1200);
  const pdfFile = fs.readdirSync(OUT).find(f => f.endsWith('.pdf'));
  const pdfOk = pdfFile && fs.readFileSync(path.join(OUT, pdfFile)).subarray(0, 5).toString() === '%PDF-';
  check(pdfOk, 'PDF valido gerado para o cliente -> ' + pdfFile);

  // 4) Arquivo .gcode.3mf real (se disponivel)
  if (REAL && fs.existsSync(REAL)) {
    doc = await send('DOM.getDocument'); n = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#arquivo' });
    await send('DOM.setFileInputFiles', { nodeId: n.nodeId, files: [path.resolve(REAL)] }); await sleep(800);
    check((await ev(`document.querySelector('#gramas').value`)) === '72,26', 'arquivo real 3mf: peso 72,26 g');
    check((await ev(`document.querySelector('#dimL').value`)) === '24,3' && (await ev(`document.querySelector('#dimA').value`)) === '1,4', 'arquivo real gcode.3mf: dimensoes extraidas automaticamente');
  }

  // 5) Historico, Backup (exportar + restaurar), Ajuda IA e Ajustes (criar cupom novo + chave API IA)
  await click('#btnSalvar'); await sleep(200);
  await click('.tabs button[data-t="hist"]'); await sleep(200);
  check((await ev(`document.querySelectorAll('.h-item').length`)) === 1, 'salvou 1 orcamento no historico');
  await click('.h-item button[data-a="vend"]'); await sleep(200);
  check((await txt('#retVal')) !== 'R$ 0,00', 'marcou orcamento como vendido no historico');

  // Salvar backup JSON pelo botao no Historico
  await click('#btnBackupSave'); await sleep(600);
  const bkpFile = fs.readdirSync(OUT).find(f => f.startsWith('Orcamento3D_backup_') && f.endsWith('.json'));
  const bkpJson = bkpFile ? JSON.parse(fs.readFileSync(path.join(OUT, bkpFile), 'utf8')) : null;
  check(!!(bkpJson && bkpJson.app === 'Orcamento3D' && bkpJson.data && bkpJson.data.hist.length === 1 && bkpJson.data.hist[0].status === 'vendido'), 'backup JSON valido gerado com historico de vendas -> ' + bkpFile);
  check((await txt('#backupStatus')).includes('Salvo automaticamente'), 'status de backup automatico visivel na aba Historico');

  await click('.tabs button[data-t="ia"]'); await sleep(200);
  check(!(await ev(`document.querySelector('#iaOnb').hidden`)), 'aba Ajuda IA abre tela de chave API quando nao configurada');
  await click('.tabs button[data-t="cfg"]'); await sleep(200);
  await type('#cfgApiKey', 'AIzaSyTestKey12345678901234567890'); await sleep(150);
  check((await txt('#cfgApiProv')).includes('Google Gemini'), 'deteccao automatica da chave Google Gemini em Ajustes');
  await click('.tabs button[data-t="ia"]'); await sleep(200);
  check(!(await ev(`document.querySelector('#iaChatWrap').hidden`)), 'aba Ajuda IA libera chat apos informar chave API');
  await click('.tabs button[data-t="cfg"]'); await sleep(200);
  await type('#ncCod', 'NATAL25'); await type('#ncVal', '25'); await click('#btnAddCupom'); await sleep(200);
  check((await txt('#cfgCuponsLista')).includes('NATAL25'), 'novo cupom NATAL25 criado em Ajustes');

  // 6) Restauracao AUTOMATICA: limpar apenas localStorage e recarregar -> recupera sozinho do IndexedDB
  await ev('localStorage.clear(); location.reload()'); await sleep(1000);
  await click('.tabs button[data-t="hist"]'); await sleep(250);
  check((await ev(`document.querySelectorAll('.h-item').length`)) === 1 && (await txt('#retVal')) !== 'R$ 0,00', 'restauracao automatica recuperou historico de vendas sem clicar em nada');

  // 7) Restauracao MANUAL (simular aparelho novo: limpar localStorage + IndexedDB)
  await ev(`new Promise(r => { localStorage.clear(); const d = indexedDB.deleteDatabase('orca3d_backup_db'); d.onsuccess = d.onerror = d.onblocked = () => r(true); })`);
  await ev('location.reload()'); await sleep(800);
  await click('.tabs button[data-t="hist"]'); await sleep(200);
  check((await ev(`document.querySelectorAll('.h-item').length`)) === 0, 'apos limpar todos os dados locais, historico esta vazio');
  doc = await send('DOM.getDocument');
  n = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#backupFileInput' });
  await send('DOM.setFileInputFiles', { nodeId: n.nodeId, files: [path.resolve(path.join(OUT, bkpFile))] }); await sleep(400);
  check((await ev(`document.querySelectorAll('.h-item').length`)) === 1 && (await txt('#retVal')) !== 'R$ 0,00', 'restaurar backup manual recuperou historico de vendas e retorno');
  await shot('03_historico_backup');

  console.log('erros JS na pagina:', errors.length ? errors : 'nenhum');
  ws.close(); ch.kill(); process.exit(fails || errors.length ? 1 : 0);
})().catch(e => { console.error('FALHOU:', e.message); try { ch.kill(); } catch (_) { } process.exit(2); });
