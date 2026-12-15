// La foto del tablero (photo.ts) tiene que ser idéntica a repintar todo, después de cualquier cosa que se haga.
// Acciones al azar con semilla fija: PASOS=600 SEMILLA=1 node tests/drive.mjs tests/igualdad.mjs
import { escena } from './escena.mjs';
const PASOS = Number(process.env.PASOS ?? 600);
// hasta 12 px juntos es ruido del suavizado en el borde de una zona; un error de verdad deja cientos
let s = Number(process.env.SEMILLA ?? 1) * 7919 + 1;
const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

export default async function (t) {
  if (process.env.ESCALA) await t.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 800, deviceScaleFactor: Number(process.env.ESCALA), mobile: false });
  console.log('elementos', await t.eval(escena));
  await t.eval(`(async () => { document.getElementById('board').setPointerCapture = () => {}; tiza.cam = { x: -720, y: -260, zoom: .8 }; tiza.setSetting('minimap', true); tiza.emit('camera'); tiza.redraw(); })()`);
  await t.wait(400);
  // los eventos se mandan dentro de la página: es mucho más rápido que por el depurador
  const frame = `new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`;
  const ev = `const cv = document.getElementById('board'); const ev = (type, x, y, o = {}) => cv.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: 1, pointerId: 1, ...o }));`;
  const drag = (tool, pts, extra = '') => `(async () => { ${ev} tiza.setTool('${tool}'); const P = ${JSON.stringify(pts)}; ev('pointerdown', ...P[0]); for (const p of P.slice(1)) { ev('pointermove', ...p); await ${frame}; ${extra} } const mid = tizaTest.checkPhoto(); ev('pointerup', ...P[P.length - 1]); await ${frame}; return mid; })()`;
  const path = (n = 4) => { let x = int(100, 1200), y = int(80, 700); const p = [[x, y]]; for (let i = 0; i < n; i++) p.push([x += int(-90, 90), y += int(-60, 60)]); return p; };
  const at = `(() => { const v = tiza.viewport(); return tiza.board.all().filter(e => e.type !== 'line' && e.x > v.x && e.x + e.w < v.x + v.w && e.y > v.y && e.y + e.h < v.y + v.h); })()`;
  const grab = async () => { const l = await t.eval(`${at}.map(e => { const p = e.type === 'stroke' ? [e.x + e.pts[0] * e.w / e.w0, e.y + e.pts[1] * e.h / e.h0] : [e.x + e.w / 2, e.y + e.h / 2]; return tiza.toScreen(...p).map(Math.round); })`); return l.length ? l[int(0, l.length - 1)] : [500, 400]; };
  const actions = {
    desplazar: () => drag('hand', path()),
    mover: async () => { const [x, y] = await grab(); return drag('select', [[x, y], [x + int(-80, 80), y + int(-60, 60)], [x + int(-150, 150), y + int(-90, 90)]]); },
    moverVarios: async () => `(async () => { const l = ${at}; tiza.select(l.filter((_, i) => i % ${int(2, 9)} === 0).map(e => e.id)); const e = tiza.selected().find(e => e.type !== 'stroke'); if (!e) return; const [x, y] = tiza.toScreen(e.x + e.w / 2, e.y + e.h / 2).map(Math.round); return await ${drag('select', [[0, 0]]).replace('const P = [[0,0]]', `const P = [[x, y], [x + ${int(-60, 60)}, y + ${int(-60, 60)}], [x + ${int(-60, 60)}, y + 5]]`)}; })()`,
    agrandar: () => `(async () => { const l = ${at}.filter(e => e.type !== 'comment'); if (!l.length) return; tiza.select([l[${int(0, 1e6)} % l.length].id]); const b = tiza.selectionBounds(); const [x, y] = tiza.toScreen(b.x + b.w, b.y + b.h); return await ${drag('select', [[0, 0]]).replace('const P = [[0,0]]', `const P = [[x, y], [x + ${int(-30, 60)}, y + ${int(-30, 60)}], [x + ${int(-30, 60)}, y + 9]]`)}; })()`,
    lapiz: () => drag(rnd() < 0.3 ? 'highlighter' : 'pen', path(8)),
    goma: () => drag(rnd() < 0.5 ? 'eraser' : 'precision', path(5)),
    flecha: () => drag('line', path(2)),
    forma: () => drag('shape', path(2)),
    zoom: () => `(async () => { tiza.zoomAt(${int(200, 1200)}, ${int(100, 700)}, ${(0.3 + rnd() * 1.6).toFixed(3)}); await new Promise(r => setTimeout(r, 450)); })()`,
    zoomYMano: () => `(async () => { tiza.zoomAt(600, 400, ${(0.4 + rnd()).toFixed(3)}); await ${frame}; tiza.pan(${int(-40, 40)}, ${int(-40, 40)}); await ${frame}; await new Promise(r => setTimeout(r, 450)); })()`,
    deshacer: () => `(async () => { for (let i = 0; i < ${int(1, 3)}; i++) tiza.board.undo.undo(); tiza.redraw(); })()`,
    rehacer: () => `(async () => { tiza.board.undo.redo(); tiza.redraw(); })()`,
    borrar: () => `(async () => { const a = tiza.board.all(); tiza.board.remove([a[${int(0, 1e6)} % a.length].id]); })()`,
    estilo: () => `(async () => { const a = tiza.board.all(), e = a[${int(0, 1e6)} % a.length]; tiza.board.update(e.id, ${['{ z: 999 }', '{ z: -999 }', "{ fill: '#1a1a1a' }", "{ fill: 'transparent' }", "{ strokeWidth: 12 }", "{ text: 'Otro texto, bastante más largo que el anterior' }", "{ fontSize: 40 }"][int(0, 6)]}); })()`,
    editar: () => `(async () => { const l = ${at}.filter(e => ['text', 'shape', 'sticky'].includes(e.type)); if (!l.length) return; const e = l[${int(0, 1e6)} % l.length], [x, y] = tiza.toScreen(e.x + e.w / 2, e.y + e.h / 2); document.getElementById('board').dispatchEvent(new MouseEvent('dblclick', { clientX: x, clientY: y, bubbles: true })); await ${frame}; document.execCommand('insertText', false, ' más'); await ${frame}; const mid = tizaTest.checkPhoto(); document.activeElement.blur(); await new Promise(r => setTimeout(r, 30)); return mid; })()`,
    ajustes: () => `(async () => { ${["tiza.setSetting('dark', !tiza.settings.dark)", "tiza.setSetting('grid', ['lines', 'dots', 'none'][Math.floor(" + rnd() + " * 3)])", "tiza.setSetting('comments', !tiza.settings.comments)", "tiza.board.meta.set('bg', ['', '#000000', '#eaf5fd'][Math.floor(" + rnd() + " * 3)])"][int(0, 3)]}; })()`,
  };
  const names = Object.keys(actions), weight = { ajustes: 0.4, borrar: 0.5, goma: 0.6 }, used = {};
  let bad = 0, raw = 0;
  const check = async (r, what) => { raw = Math.max(raw, r?.raw ?? 0); if (r?.diff > 12) { bad++;  if (bad <= 12) { console.log('DIFERENCIA', what, JSON.stringify(r)); if (bad <= 6) console.log(await t.eval(`JSON.stringify((() => { const [a, b, c, d] = ${JSON.stringify(r.box)}, p = tiza.toWorld(a, b), q = tiza.toWorld(c, d); return tiza.board.all().filter(e => (e.type === 'line' && 0) || (e.x < q[0] + 9 && e.x + e.w > p[0] - 9 && e.y < q[1] + 9 && e.y + e.h > p[1] - 9)).map(e => e.id + ' ' + e.type + ' ' + (e.shape ?? '') + ' ' + (e.strokeStyle ?? '')); })())`)); } } };
  for (let i = 0; i < PASOS; i++) {
    let n = names[int(0, names.length - 1)];
    if (rnd() > (weight[n] ?? 1)) n = 'desplazar';
    used[n] = (used[n] ?? 0) + 1;
    await check(await t.eval(await actions[n]()), `${i} ${n} (durante)`);
    await check(await t.eval(`(async () => { await ${frame}; return tizaTest.checkPhoto(); })()`), `${i} ${n}`);
    // si se perdió de vista todo, volver
    if (i % 25 === 24) await t.eval(`(async () => { if (${at}.length < 12) { tiza.cam = { x: -720, y: -260, zoom: .8 }; tiza.redraw(); } await new Promise(r => setTimeout(r, 450)); })()`);
  }
  console.log(JSON.stringify(used), JSON.stringify(await t.eval('tizaTest.stats')), 'quedan', await t.eval('tiza.board.all().length'));
  if (bad) throw new Error(`${bad} comprobaciones con diferencias`);
  console.log('OK: foto idéntica en', PASOS, 'acciones · píxeles de borde distintos, como mucho', raw);
}
