// Chat con una sesión vinculada: puente real (tiza-mcp) + un mod simulado por HTTP. No usa Claude.
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
const OUT = process.env.SHOTS ?? '/tmp';
const DIR = OUT + '/../tizadir-sesion';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export default async function (t) {
  rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true });
  const ok = (name, v) => console.log(v ? 'OK ' : 'MAL', name, v === true ? '' : JSON.stringify(v));
  const ch = spawn('node', [new URL('../../mcp/tiza-mcp.mjs', import.meta.url).pathname, '--name', 'Claude Code'], { env: { ...process.env, TIZA_DIR: DIR, TIZA_IDLE_MS: '1500', CLAUDE_CODE_SESSION_ID: 'prueba00-x' }, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = ''; const pend = new Map(); let n = 0;
  ch.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); pend.get(m.id)?.(m); } });
  const call = (name, args = {}) => new Promise((done) => { const id = ++n; pend.set(id, (m) => done(m.result.content.map((c) => c.text).join(' '))); ch.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }) + '\n'); });
  const reg = () => { try { return JSON.parse(readFileSync(DIR + '/agentes/' + readdirSync(DIR + '/agentes')[0])); } catch { return null; } };
  // los tres marcos de la captura: en el minimapa no se tienen que encimar los títulos
  await t.eval(`(() => { tiza.setSetting('dark', true); tiza.board.clear?.(); for (const [x, w, h, n] of [[0, 640, 760, '0 · Plan y progreso'], [700, 640, 980, '1A · Derivadas: cómo se hace'], [1400, 1280, 1480, '1B · Tu turno (15 min, sin mirar 1A)']]) tiza.board.add({ type: 'frame', x, y: 0, w, h, fill: '#ffffff', text: n }); tiza.cam.x = -300; tiza.cam.y = -150; tiza.cam.zoom = 0.5; tiza.setSetting('minimap', true); tiza.emit('camera'); tiza.redraw(); return 1; })()`);
  await wait(400);
  ok('sin sesión no hay botón', (await t.eval(`document.querySelectorAll('.ai-btn.session').length`)) === 0);
  const first = call('board_overview');
  await wait(300);
  let r = reg();
  await t.eval(`tizaAgents.connect(${JSON.stringify({ ...r, title: 'estudio cálculo' })})`);
  await first; await wait(500);
  ok('con sesión aparece', (await t.eval(`document.querySelectorAll('.ai-btn.session.show').length`)) === 1);
  // el mod
  const H = { 'tiza-token': r.token, 'content-type': 'application/json' };
  const inbox = () => fetch(`http://127.0.0.1:${r.port}/inbox`, { headers: H });
  const ev = async (...events) => { await fetch(`http://127.0.0.1:${r.port}/event`, { method: 'POST', headers: H, body: JSON.stringify({ events }) }); await wait(150); };
  const log = () => t.eval(`[...document.querySelectorAll('.assistant.session .msg')].map((m) => m.className.replace('msg ', '') + ':' + m.querySelector('.msg-body').innerText).join(' | ')`);
  const waitMsg = call('wait_message', { timeout_s: 60 });
  await wait(200);
  let poll = inbox();
  ok('wait_message se corta al engancharse el mod', /ya está puenteado/.test(await waitMsg));
  ok('el registro avisa que hay chat', reg()?.chat === true);
  await t.eval(`document.querySelector('.ai-btn.session').click()`); await wait(300);
  await t.type('Listo el 1B, ¿me corregís?'); await t.key('Enter', { code: 'Enter' });
  const got = await (await poll).json();
  ok('el mensaje llega al mod', got.messages[0]?.text === 'Listo el 1B, ¿me corregís?');
  poll = inbox();
  await ev({ k: 'start' }); 
  ok('estado', (await t.eval(`document.querySelector('.assistant.session .msg-status').innerText`)).includes('Pensando'));
  await ev({ k: 'tool', name: 'mcp__tiza__screenshot' });
  await ev({ k: 'text', text: 'La **a)** está ' }, { k: 'text', text: 'bien.\n\n- Falta el paréntesis en la *b)*' });
  await t.shot(OUT + '/sesion-1.png');
  await t.eval(`document.querySelector('.assistant.session .assistant-send').click()`);
  ok('Detener llega al mod', (await (await poll).json()).stop === true);
  poll = inbox();
  await ev({ k: 'end', reason: 'answer', text: 'La **a)** está bien.' });
  ok('sin duplicar la respuesta', await log());
  await ev({ k: 'vos', text: 'desde la terminal' }, { k: 'start' }, { k: 'text', text: 'Te leo.' }, { k: 'wait' });
  ok('avisa la pregunta', (await t.eval(`document.querySelector('.assistant.session .msg-status').innerText`)).includes('terminal'));
  const say = await call('say', { text: 'Hola en globo' });
  await ev({ k: 'go' }, { k: 'end', reason: 'aborted', text: '' });
  ok('say no se duplica', !(await log()).includes('globo') && await log());
  await t.eval(`document.querySelector('.ai-btn:not(.session)').click()`); await wait(400);
  ok('uno abierto a la vez', (await t.eval(`document.querySelectorAll('.assistant.open').length + ' ' + document.querySelectorAll('.assistant.open.session').length`)) === '1 0');
  ok('el chat de Claude no se mezcla', (await t.eval(`document.querySelectorAll('.assistant:not(.session) .msg').length`)) === 0);
  await ev({ k: 'start' }, { k: 'text', text: 'Otra cosa' }, { k: 'end', reason: 'answer', text: 'Otra cosa' });
  ok('punto de aviso', (await t.eval(`document.querySelectorAll('.ai-btn.session.unread').length`)) === 1);
  await t.shot(OUT + '/sesion-2.png');
  await wait(2500);
  ok('quieta sigue vinculada', reg() !== null);
  ok('se guardó en su charla', await t.eval(`Object.keys(localStorage).filter((k) => k.startsWith('tiza.ai.sesiones.')).map((k) => JSON.parse(localStorage[k]).map((c) => c.id + ' ' + c.messages.length)).join()`));
  await call('disconnect');
  ok('al desconectar el mod se entera', (await poll).status === 410 && reg() === null);
  ch.stdin.end(); // en la app alcanza con desvincularse; acá no se relee la carpeta, así que se cierra el puente
  await wait(5000);
  ok('y el botón se va', (await t.eval(`document.querySelectorAll('.ai-btn.session').length + ' ' + document.querySelectorAll('.assistant.session').length`)) === '0 0');
  // de lejos en el tablero
  await t.eval(`(() => { tiza.cam.zoom = 0.06; tiza.cam.x = -9000; tiza.cam.y = -5000; tiza.emit('camera'); tiza.redraw(); return 1; })()`); await wait(300);
  await t.shot(OUT + '/sesion-3.png');
}
