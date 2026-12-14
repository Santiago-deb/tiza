// Prueba del puente MCP: lanza tiza-mcp, conecta Tiza (navegador) y llama a cada herramienta por JSON-RPC.
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
const S = process.env.SHOTS ? process.env.SHOTS + '/..' : '/tmp';
const DIR = S + '/tizadir';
export default async function (t) {
  rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true });
  const ch = spawn('node', [new URL('../../mcp/tiza-mcp.mjs', import.meta.url).pathname, '--name', 'Claude'], { env: { ...process.env, TIZA_DIR: DIR } });
  let buf = ''; const pend = new Map(); let n = 0;
  ch.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); pend.get(m.id)?.(m); } });
  ch.stderr.on('data', (d) => process.stdout.write('  [mcp] ' + d));
  const rpc = (method, params) => new Promise((ok) => { const id = ++n; pend.set(id, ok); ch.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const call = async (name, args) => { const r = await rpc('tools/call', { name, arguments: args }); const c = r.result.content; return c.map((x) => x.type === 'image' ? `[imagen ${x.data.length} b64]` : x.text).join(' '); };
  console.log('init', JSON.stringify((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo));
  console.log('tools', (await rpc('tools/list', {})).result.tools.map((x) => x.name).join(','));
  await new Promise((r) => setTimeout(r, 300));
  const regs = () => { try { return readdirSync(DIR + '/agentes'); } catch { return []; } };
  console.log('sin usarla no se anota', regs().length === 0);
  const first = call('board_overview', {}); // la primera herramienta la vincula
  await new Promise((r) => setTimeout(r, 300));
  const reg = JSON.parse(readFileSync(DIR + '/agentes/' + readdirSync(DIR + '/agentes')[0]));
  await t.eval(`tizaAgents.connect(${JSON.stringify(reg)})`);
  await t.mouse('mouseMoved', 700, 400);
  console.log('overview', (await first).slice(0, 200));
  const c = await call('create', { elements: [
    { type: 'sticky', x: -300, y: -150, text: 'Ideas' },
    { type: 'shape', shape: 'ellipse', x: 0, y: -120, w: 180, h: 110, text: 'Objetivo', fill: '#c6dcff' },
    { type: 'line', from: '#0', to: '#1' },
    { type: 'stroke', points: [-300, 120, -250, 80, -200, 140, -150, 90, -100, 130] },
    { type: 'text', x: -300, y: 200, text: 'Dibujado por Claude', fontSize: 20 },
  ] });
  console.log('create', c);
  console.log('find', await call('find', { query: 'objetivo' }));
  const id = JSON.parse(c).ids[1];
  console.log('point', await call('point_at', { ids: [id], message: 'Acá está el objetivo' }));
  console.log('say', await call('say', { text: 'Hola! Te dejé un mini mapa.' }));
  await t.shot((process.env.SHOTS ?? '/tmp') + '/95-agente.png');
  console.log('shot', await call('screenshot', {}));
  console.log('update', await call('update', { changes: [{ id, text: 'Meta' }] }));
  console.log('undo', await call('history', { action: 'undo' }), await t.eval(`tiza.board.get(${JSON.stringify(id)}).text`));
  await t.eval(`tiza.setTool('sticky')`);
  console.log('activity', await call('user_activity', {}));
  console.log('elements', await t.eval(`tiza.board.all().length`));
  // dos cursores siguiendo al usuario: no se tienen que tapar
  await t.eval(`(tizaAgents.presenceFor({ name: 'Claude Code' }), tizaAgents.presences.forEach((p) => { p.busyUntil = 0; p.bubbleUntil = 0; }), 1)`);
  await t.mouse('mouseMoved', 500, 300);
  await new Promise((r) => setTimeout(r, 1500));
  console.log('cursores', await t.eval(`JSON.stringify([...tizaAgents.presences.values()].map((p) => [p.name, p.color, ...tiza.toScreen(p.x, p.y).map(Math.round)]))`));
  await t.shot((process.env.SHOTS ?? '/tmp') + '/96-dos-cursores.png');
  console.log('disconnect', await call('disconnect', {}), regs().length === 0);
  await call('wait_message', { timeout_s: 1 });
  console.log('se vuelve a vincular', regs().length === 1);
  ch.stdin.end();
  await new Promise((r) => setTimeout(r, 400));
  console.log('registro borrado', readdirSync(DIR + '/agentes').length === 0);
}
