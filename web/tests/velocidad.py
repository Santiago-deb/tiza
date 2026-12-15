#!/usr/bin/env python3
"""Banco de velocidad en WebKitGTK (el motor de la app en Linux), sin tocar la pantalla ni los tableros guardados.

    gamescope --backend headless -W 1920 -H 1080 -- python3 tests/velocidad.py <dist> <tablero.tiza | sintetico:N | notas:N>

Carga el tablero en memoria, manda eventos de puntero y mide el tiempo entre cuadros (16-17 ms = 60 por segundo).
Cronometrar render() no alcanza: WebKit dibuja después, fuera de esa medición.
"""
import base64, functools, http.server, os, sys, threading
import gi
gi.require_version('Gtk', '3.0'); gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, WebKit2, GLib

dist, src = os.path.abspath(sys.argv[1]), sys.argv[2]
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=dist))
threading.Thread(target=srv.serve_forever, daemon=True).start()
data = '' if ':' in src else base64.b64encode(open(src, 'rb').read()).decode()

JS = r'''
(async () => {
 const L = (...a) => window.webkit.messageHandlers.b.postMessage(a.join(' '));
 try {
 const wait = (n) => new Promise(r => setTimeout(r, n)), raf = () => new Promise(r => requestAnimationFrame(r));
 for (let i = 0; i < 40 && !(window.tiza && window.tiza.boardId); i++) await wait(250);
 const app = window.tiza, cv = document.getElementById('board'), src = '@SRC@', data = '@DATA@';
 cv.setPointerCapture = () => {};
 if (data) { const bin = Uint8Array.from(atob(data), c => c.charCodeAt(0)); const t = performance.now(); app.board.load(bin); L('cargar', Math.round(performance.now() - t), 'ms'); }
 else {
   const [kind, n] = src.split(':'); let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
   const side = Math.sqrt(+n) * 90;
   app.board.transact(() => { for (let i = 0; i < +n; i++) { const x = rnd() * side * 1.6, y = rnd() * side * .9;
     if (kind === 'notas') app.board.add({ type: 'sticky', x, y, w: 200, h: 200, z: i + 1, fill: '#fff9b1', text: 'Nota número ' + i });
     else if (rnd() < .6) { const pts = []; for (let k = 0; k < 12; k++) pts.push(k * 4, 20 + Math.round(20 * Math.sin(k + rnd()))); app.board.add({ type: 'stroke', x, y, w: 44, h: 40, w0: 44, h0: 40, z: i + 1, pts, stroke: '#1a1a1a', strokeWidth: 2 }); }
     else app.board.add({ type: 'text', x, y, w: 160, h: 36, z: i + 1, text: 'Texto ' + i, fontSize: 16 }); } });
 }
 app.settings.dark = true; app.settings.minimap = false; app.emit('settings');
 const es = app.board.all(), cell = {};
 for (const e of es) { const k = Math.floor(e.x / 1500) + ',' + Math.floor(e.y / 900); (cell[k] ??= []).push(e); }
 const [cx, cy] = Object.entries(cell).sort((a, b) => b[1].length - a[1].length)[0][0].split(',').map(Number);
 const cam = (z) => { app.cam = { x: cx * 1500 + 750 - 960 / z, y: cy * 900 + 450 - 540 / z, zoom: z }; app.emit('camera'); app.redraw(); };
 const st = (a) => { const b = [...a].sort((x, y) => x - y), q = p => Math.round(b[Math.min(b.length - 1, Math.floor(b.length * p))]); return `p50 ${q(.5)} p95 ${q(.95)} max ${q(1)} | >20ms ${Math.round(100 * b.filter(x => x > 20).length / b.length)}%`; };
 const ev = (type, x, y, o = {}) => cv.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: Math.round(x), clientY: Math.round(y), button: type === 'pointermove' ? -1 : 0, buttons: 1, pointerId: 1, ...o }));
 const run = async (name, step, n = 120) => { await wait(1100); for (let i = 0; i < 3; i++) await raf(); const gap = []; let prev = 0; for (let i = 0; i < n; i++) { await raf(); const t = performance.now(); if (prev) gap.push(t - prev); prev = t; step(i); } L(name.padEnd(30), st(gap)); };
 const osc = (i, a) => a * Math.sin(i / 9);
 await run('sin hacer nada', () => {});
 for (const z of [1, .63, .4]) {
   cam(z); app.select([]);
   app.setTool('pen'); await run(`z${z} lapiz en el aire`, i => ev('pointermove', 400 + i * 5, 400 + osc(i, 80), { buttons: 0 }));
   ev('pointerdown', 400, 400); await run(`z${z} trazo`, i => ev('pointermove', 400 + i * 5, 400 + osc(i, 80))); ev('pointerup', 1000, 400);
   app.setTool('hand'); ev('pointerdown', 900, 500); await run(`z${z} desplazar`, i => ev('pointermove', 900 + osc(i, 200), 500 + osc(i, 90))); ev('pointerup', 900, 500);
   app.setTool('select'); cam(z);
   await run(`z${z} zoom`, i => app.zoomAt(960, 540, z * (1 + .3 * Math.sin(i / 20))));
 }
 const vis = (n) => { const v = app.viewport(); return app.board.all().filter(e => e.type !== 'line' && e.type !== 'frame' && e.x > v.x + 60 / v.w && e.y > v.y + 80 && e.x + e.w < v.x + v.w && e.y + e.h < v.y + v.h).slice(0, n); };
 for (const n of [1, 50, 300]) {
   cam(.63); const g = vis(n); app.select(g.map(e => e.id)); const e = app.board.get(g[g.length - 1].id);
   let [x, y] = app.toScreen(e.x + e.w / 2, e.y + e.h / 2); if (e.type === 'stroke') [x, y] = app.toScreen(e.x + e.pts[0], e.y + e.pts[1]);
   const before = app.board.encode().length; ev('pointerdown', x, y);
   await run(`arrastrar ${g.length}`, i => ev('pointermove', x + 10 + osc(i, 100), y + osc(i, 60))); ev('pointerup', x, y); await wait(50);
   L('   bytes sumados', app.board.encode().length - before);
 }
 const enc = []; for (let i = 0; i < 9; i++) { const a = performance.now(); app.board.encode(); enc.push(performance.now() - a); } L('codificar'.padEnd(30), st(enc));
 } catch (e) { L('ERROR', e.message, e.stack); }
 L('FIN');
})(); 0
'''.replace('@SRC@', src.replace("'", '')).replace('@DATA@', data)

w = Gtk.Window(); w.set_default_size(1920, 1080)
v = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_ephemeral())
def msg(_m, r):
    t = r.get_js_value().to_string()
    if t == 'FIN': Gtk.main_quit()
    else: print('B ' + t, flush=True)
m = v.get_user_content_manager(); m.register_script_message_handler('b'); m.connect('script-message-received::b', msg)
v.connect('load-changed', lambda a, e: e == WebKit2.LoadEvent.FINISHED and a.evaluate_javascript(JS, -1, None, None, None, None, None))
w.add(v); w.show_all(); w.fullscreen()
v.load_uri(f'http://127.0.0.1:{srv.server_port}/')
GLib.timeout_add_seconds(170, Gtk.main_quit)
Gtk.main()
