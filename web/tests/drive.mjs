// Conductor mínimo de Chromium por CDP (sin dependencias) para probar Tiza de punta a punta.
// Uso: node tests/drive.mjs escenario.mjs   (el escenario exporta `default async (t) => {...}`)
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const URL = process.env.TIZA_URL ?? 'http://localhost:5199/';
const W = 1600, H = 900;

const profile = mkdtempSync(join(tmpdir(), 'tiza-chromium-'));
const chrome = spawn(process.env.CHROMIUM ?? 'chromium', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  `--window-size=${W},${H}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  'about:blank',
], { stdio: 'ignore' });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Puerto propio: Chromium elige uno libre y lo anota en su perfil (nunca nos colgamos de otro navegador).
async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const f = join(profile, 'DevToolsActivePort');
      if (!existsSync(f)) throw new Error('aún no');
      const [port, path] = readFileSync(f, 'utf8').trim().split('\n');
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      void path;
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* todavía arrancando */ }
    await wait(200);
  }
  throw new Error('Chromium no respondió');
}

const ws = new WebSocket(await target());
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const pending = new Map();
const logs = [];
ws.addEventListener('message', (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.consoleAPICalled') logs.push(msg.params.type + ': ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
  if (msg.method === 'Runtime.exceptionThrown') logs.push('EXCEPCIÓN: ' + (msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text));
});
const send = (method, params = {}) => new Promise((ok, err) => {
  const id = ++seq;
  pending.set(id, (msg) => (msg.error ? err(new Error(method + ': ' + msg.error.message)) : ok(msg.result)));
  ws.send(JSON.stringify({ id, method, params }));
});

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: URL });
await wait(1500);

let buttons = 0;
const t = {
  W, H, logs, wait, send,
  async eval(expr) {
    const r = await send('Runtime.evaluate', { expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result.value;
  },
  async mouse(type, x, y, extra = {}) {
    await send('Input.dispatchMouseEvent', { type, x, y, button: extra.button ?? 'left', buttons: extra.buttons ?? buttons, clickCount: extra.clickCount ?? 1, modifiers: extra.modifiers ?? 0 });
  },
  async click(x, y, extra = {}) {
    await t.mouse('mouseMoved', x, y, { buttons: 0 });
    buttons = 1;
    await t.mouse('mousePressed', x, y, extra);
    buttons = 0;
    await t.mouse('mouseReleased', x, y, extra);
    await wait(80);
  },
  async dblclick(x, y) {
    await t.click(x, y);
    buttons = 1;
    await t.mouse('mousePressed', x, y, { clickCount: 2 });
    buttons = 0;
    await t.mouse('mouseReleased', x, y, { clickCount: 2 });
    await wait(120);
  },
  async drag(points, extra = {}) {
    const [x0, y0] = points[0];
    await t.mouse('mouseMoved', x0, y0, { buttons: 0 });
    buttons = 1;
    await t.mouse('mousePressed', x0, y0, extra);
    for (const [x, y] of points.slice(1)) { await t.mouse('mouseMoved', x, y, { ...extra, buttons: 1 }); await wait(8); }
    const [x1, y1] = points[points.length - 1];
    buttons = 0;
    await t.mouse('mouseReleased', x1, y1, extra);
    await wait(120);
  },
  async key(key, { code, modifiers = 0, text } = {}) {
    const vk = { Enter: 13, Escape: 27, Delete: 46, Backspace: 8, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[key] ?? key.toUpperCase().charCodeAt(0);
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code: code ?? key, windowsVirtualKeyCode: vk, modifiers, text });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: code ?? key, windowsVirtualKeyCode: vk, modifiers });
    await wait(60);
  },
  async type(text) {
    await send('Input.insertText', { text });
    await wait(60);
  },
  async shot(file) {
    await wait(150);
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  },
};

let code = 0;
try {
  const scenario = await import(resolve(process.argv[2]));
  await scenario.default(t);
} catch (e) {
  console.error('FALLÓ:', e.message);
  code = 1;
} finally {
  if (logs.length) console.log('--- consola ---\n' + logs.join('\n'));
  ws.close();
  chrome.kill();
  await wait(300);
  rmSync(profile, { recursive: true, force: true });
  process.exit(code);
}
