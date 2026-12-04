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

(async () => {
  let wsUrl; for (let k = 0; k < 50 && !wsUrl; k++) { try { const j = await (await fetch('http://127.0.0.1:9334/json/list')).json(); const pg = j.find(t => t.type === 'page'); wsUrl = pg && pg.webSocketDebuggerUrl; } catch (e) { } if (!wsUrl) await sleep(200); }
  ws = new WebSocket(wsUrl); await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d.result || {}); delete pend[d.id]; } if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description); if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(JSON.stringify(d.params.args.map(a => a.value))); };
  await send('Runtime.enable'); await send('Page.enable'); await send('DOM.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: path.resolve(OUT) });
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url }); await sleep(800);
  await ev('localStorage.clear(); location.reload()'); await sleep(800);
  await shot('01_vazio');
  check((await txt('#rPreco')) === '—' && (await txt('#rLucro')) === '—', 'formulario vazio mostra — (sem preco falso)');
  check((await ev(`document.querySelector('#trab').value`)) === '15', 'preparo padrao inicia em 15 min');

  // manual: 100 g, 5 h, 15 min preparo -> R$ 35,50 com padroes realistas
  await type('#cliente', 'Cliente Teste'); await type('#peca', 'Suporte de headset');
  await type('#gramas', '100'); await type('#hh', '5'); await type('#mm', '0');
  check((await txt('#rPreco')).includes('35,50'), 'preco manual 100 g / 5 h / 15 min = R$ 35,50 -> ' + await txt('#rPreco'));
  check(!(await ev(`document.querySelector('#rMercado').hidden`)), 'termometro de mercado visivel');
  await type('#gramas', '12,5'); check((await ev(`document.querySelector('#rCusto').innerText`)) !== 'R$ 0,00', 'aceita virgula no peso');
  await type('#gramas', '100');
  await ev(`document.querySelector('details.custos').open=true`); await shot('02_manual');

  // canal Shopee sobe o preco para cobrir 20% + R$ 4
  const pDireto = await txt('#rPreco');
  await click('#canais .chip[data-ch="shopee"]');
  check((await txt('#rPreco')) !== pDireto && (await txt('#rUnit')).includes('Shopee'), 'canal Shopee ajusta preco -> ' + await txt('#rPreco'));
  await click('#canais .chip[data-ch="direto"]');

  // pedido minimo (zerando preparo)
  await type('#trab', '0'); await type('#gramas', '5'); await type('#hh', '0'); await type('#mm', '30');
  check((await txt('#rPreco')).includes('15,00') && !(await ev(`document.querySelector('#rAviso').hidden`)), 'pedido minimo aplicado com aviso');
  await type('#trab', '15');

  // arquivo real
  if (REAL && fs.existsSync(REAL)) {
    const doc = await send('DOM.getDocument'); const n = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#arquivo' });
    await send('DOM.setFileInputFiles', { nodeId: n.nodeId, files: [path.resolve(REAL)] }); await sleep(800);
    check((await ev(`document.querySelector('#gramas').value`)) === '72,26', 'arquivo real: peso 72,26 g');
    check((await ev(`document.querySelector('#hh').value+':'+document.querySelector('#mm').value`)) === '1:30', 'arquivo real: tempo 1h30');
    await shot('03_arquivo');
  }

  // lucro 150% sobe o preco
  await type('#gramas', '100'); await type('#hh', '5'); await type('#mm', '0');
  const p100 = await txt('#rPreco'); await type('#lucro', '150');
  check((await txt('#rPreco')) !== p100 && (await txt('#lucroTx')) === '150%', 'slider de lucro muda o preco');
  await type('#lucro', '100');

  // imagem e salvar
  await ev('navigator.canShare = undefined'); await click('#btnImg'); await sleep(1500);
  check(fs.existsSync(path.join(OUT, 'orcamento.png')), 'imagem do orcamento gerada');
  await click('#btnSalvar'); await sleep(200);
  await click('.tabs button[data-t="hist"]'); await sleep(200);
  check((await ev(`document.querySelectorAll('.h-item').length`)) === 1, 'salvou 1 orcamento (imagem + salvar nao duplica)');
  await click('.h-item button[data-a="vend"]'); await sleep(200);
  check(!(await txt('#retVal')).includes('0,00') && !(await ev(`document.querySelector('#retStats').hidden`)), 'investimento recuperado e resumo de vendas atualizados -> ' + await txt('#retVal'));
  await shot('04_historico');

  await click('.tabs button[data-t="cfg"]'); await sleep(200);
  await type('#c_nomeNegocio', 'Ateliê Exemplo'); await type('#c_tarifaKwh', '1,10');
  check((await ev(`JSON.parse(localStorage.getItem('orca3d.v1')).cfg.tarifaKwh`)) === 1.1, 'ajuste salvo (tarifa 1,10)');
  await shot('05_ajustes');
  check((await ev('window.appBack()')) === true && (await ev(`document.querySelector('#tab-novo').classList.contains('on')`)), 'voltar leva ao orcamento');

  console.log('erros JS na pagina:', errors.length ? errors : 'nenhum');
  ws.close(); ch.kill(); process.exit(fails || errors.length ? 1 : 0);
})().catch(e => { console.error('FALHOU:', e.message); try { ch.kill(); } catch (_) { } process.exit(2); });
