// Capturas del README (docs/capturas). Uso, con la vista previa andando en :5199:
//   node tests/drive.mjs tests/capturas.mjs
import { mkdirSync } from 'node:fs';
const OUT = process.env.OUT ?? new URL('../../docs/capturas', import.meta.url).pathname;

// --- ayudas para armar tableros (corren dentro de la página) ---
export const HELPERS = `
  window.B = {
    clear() { tiza.board.remove(tiza.board.all().map((e) => e.id)); tiza.select([]); },
    add: (e) => tiza.board.add({ w: 0, h: 0, ...e }),
    note: (x, y, text, fill = '#fff9b1', w = 150, h = w) => B.add({ type: 'sticky', x, y, w, h, text, fill }),
    text: (x, y, text, fontSize = 18, o = {}) => B.add({ type: 'text', x, y, w: 420, h: fontSize * 1.4, text, fontSize, ...o }),
    box: (x, y, w, h, text, fill, shape = 'round') => B.add({ type: 'shape', shape, x, y, w, h, text, fill, stroke: '#1a1a1a', strokeWidth: 2, fontSize: 16 }),
    frame: (x, y, w, h, text, fill = '#ffffff') => B.add({ type: 'frame', x, y, w, h, text, fill }),
    link: (from, to, route = 'straight', o = {}) => B.add({ type: 'line', x: 0, y: 0, pts: [0, 0, 0, 0], from, to, route, endCap: 'arrow', stroke: '#1a1a1a', strokeWidth: 2, ...o }),
    emoji: (x, y, text, s = 48) => B.add({ type: 'emoji', x, y, w: s, h: s, text }),
    // trazo a mano: f(t) → [x, y], t de 0 a 1
    ink(f, stroke = '#e5484d', strokeWidth = 4, highlighter = false) {
      const p = []; for (let i = 0; i <= 70; i++) p.push(f(i / 70));
      const xs = p.map((a) => a[0]), ys = p.map((a) => a[1]);
      const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(1, Math.max(...xs) - x), h = Math.max(1, Math.max(...ys) - y);
      return B.add({ type: 'stroke', x, y, w, h, w0: w, h0: h, pts: p.flatMap(([a, b]) => [a - x, b - y]), stroke, strokeWidth, highlighter });
    },
    title(t) { tiza.board.title = t; tiza.emit('board'); },
    view(x, y, zoom) { tiza.cam = { x, y, zoom }; tiza.emit('camera'); tiza.select([]); tiza.redraw(); },
  }`;

// Tablero de muestra: ideas, diagrama, tareas y trazos a mano
export const DEMO = `(() => {
  B.clear(); B.title('Lanzamiento');
  B.text(0, -84, 'Lanzamiento de la app', 40, { bold: true, w: 620 });
  B.ink((t) => [4 + t * 440, -22 + Math.sin(t * 9) * 4], '#ffd94d', 14, true);
  // ideas
  B.note(0, 20, 'Demo de 30 segundos'); B.note(170, 20, 'Que ande sin internet', '#a6ccf5'); B.note(340, 20, 'Logo nuevo', '#ffcce6');
  B.note(0, 190, 'Encuesta a 10 usuarios', '#d1f19b'); B.note(170, 190, 'Precio: gratis', '#ffd94d'); B.note(340, 190, 'Versión para Windows', '#b4a7f5');
  B.ink((t) => { const a = -2 + t * 7; return [245 + Math.cos(a) * (102 + t * 8), 266 + Math.sin(a) * (96 + t * 6)]; });
  B.text(20, 385, '¡esto primero!', 24, { color: '#e5484d', bold: true, w: 200 });
  B.ink((t) => [150 + t * 22, 388 - t * 14]);
  // diagrama
  const a = B.box(600, 20, 170, 70, 'Idea', '#c6dcff'), b = B.box(600, 150, 170, 70, 'Prototipo', '#ffffff', 'rect');
  const c = B.box(595, 280, 180, 120, '¿Gusta?', '#fff6b6', 'diamond'), d = B.box(860, 305, 160, 70, 'Publicar', '#adf0c7');
  const e = B.box(860, 150, 160, 70, 'Ajustar', '#ffc6c6');
  B.link(a, b); B.link(b, c); B.link(c, d); B.link(c, e, 'straight', { fromAt: [0.75, 0.25], toAt: [0.12, 1] }); B.link(e, b);
  B.emoji(1035, 300, '🚀', 64);
  // tareas
  B.frame(0, 470, 330, 330, 'Pendiente', '#f2f3f5'); B.frame(350, 470, 330, 330, 'En curso', '#fef8e2'); B.frame(700, 470, 330, 330, 'Hecho', '#eaf7e4');
  B.note(20, 490, 'Grabar el video', '#fff9b1', 140); B.note(170, 490, 'Escribir la ayuda', '#fff9b1', 140); B.note(20, 640, 'Probar en otra PC', '#fff9b1', 140);
  B.note(370, 490, 'Página web', '#ffd94d', 140); B.note(520, 490, 'Atajos de teclado', '#ffd94d', 140);
  B.note(720, 490, 'Guardado automático', '#6cd68a', 140); B.note(870, 490, 'Exportar a PDF', '#6cd68a', 140); B.note(720, 640, 'Tema oscuro', '#6cd68a', 140);
  B.emoji(900, 675, '🎉', 72);
  return 1;
})()`;

export async function setup(t, scale = 2) {
  await t.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 860, deviceScaleFactor: scale, mobile: false });
  await t.wait(300);
  await t.eval(`(() => { ${HELPERS}; return 1; })()`);
}

export default async function (t) {
  mkdirSync(OUT, { recursive: true });
  const shot = async (n) => { await t.wait(350); await t.shot(`${OUT}/${n}.png`); console.log(n); };
  const esc = async () => { await t.key('Escape', { code: 'Escape' }); await t.key('Escape', { code: 'Escape' }); };
  await setup(t);
  await t.eval(DEMO);
  await t.eval(`B.view(-365, -172, 0.82)`);
  await shot('tablero');

  // tema oscuro con la paleta de comandos
  await t.eval(`(() => { tiza.setSetting('dark', true); tiza.board.meta.set('bg', '#2e2e2e'); for (const e of tiza.board.all()) if (e.type === 'text' && !e.color) tiza.board.update(e.id, { color: '#ffffff' }); for (const e of tiza.board.all()) if (e.type === 'line') tiza.board.update(e.id, { stroke: '#e6e6e6' }); return 1; })()`);
  await t.click(1300, 500);
  await t.key('k', { code: 'KeyK', modifiers: 2 });
  console.log('paleta', await t.eval(`document.querySelectorAll('.palette').length`));
  await shot('oscuro');
  await esc();
  await t.eval(`(() => { tiza.setSetting('dark', false); tiza.board.meta.set('bg', '#f2f2f2'); return 1; })()`);

  // chat con el selector de modelo
  await t.eval(DEMO);
  await t.eval(`document.querySelector('.ai-btn').click()`);
  await t.wait(2200);
  await t.eval(`document.querySelector('.model-pill').click()`);
  await t.mouse('mouseMoved', 330, 250);
  await t.wait(900);
  await shot('modelo');
  await esc();
  await t.eval(`document.querySelector('.ai-btn.on')?.click()`);
  await t.wait(500);

  // plantillas
  await t.eval(`B.clear()`);
  const rect = (tip) => t.eval(`(() => { const r = document.querySelector('.toolbar-left [data-tip^="${tip}"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  await t.eval(`(() => {
    B.clear(); B.title('Apuntes de historia');
    const c = B.box(0, 0, 220, 90, 'Revolución Industrial', '#ffd94d', 'ellipse');
    [['Causas', -330, -190, '#c6dcff', ['Carbón', 'Comercio']], ['Inventos', 330, -190, '#adf0c7', ['Telar', 'Máquina de vapor']], ['Ciudades', -330, 190, '#ffc6c6', ['Migración', 'Fábricas']], ['Consecuencias', 330, 190, '#dedbff', ['Sindicatos', 'Ferrocarril']]].forEach(([n, x, y, f, kids]) => {
      const r = B.box(x, y, 180, 64, n, f); B.link(c, r, 'curve', { endCap: 'none', fromAt: [x < 0 ? 0 : 1, 0.5], toAt: [x < 0 ? 1 : 0, 0.5] });
      kids.forEach((k, i) => { const n = B.note(x + (x < 0 ? -190 : 220), y - 70 + i * 135, k, f, 125); B.link(r, n, 'curve', { endCap: 'none' }); });
    });
    B.view(-1310, -555, 0.7);
    return 1;
  })()`);
  await t.click(...(await rect('Plantillas')));
  await shot('plantillas');
  await esc();

  // dibujo: lápiz con su menú abierto, resaltador, formas reconocidas
  await t.eval(`(() => {
    B.clear(); B.title('Boceto');
    const s = (cx, cy, r, c, w) => B.ink((t) => [cx + Math.cos(t * 6.5) * r, cy + Math.sin(t * 6.5) * r], c, w);
    s(620, 90, 62, '#ffa24a', 7);
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; B.ink((t) => [620 + Math.cos(a) * (84 + t * 34), 90 + Math.sin(a) * (84 + t * 34)], '#ffa24a', 7); }
    B.ink((t) => [-90 + t * 215, 420 - Math.sin(t * 2.6) * 170 + Math.sin(t * 30) * 3], '#2d5db0', 6);
    B.ink((t) => [470 + t * 310, 425 - Math.sin(t * 3.1) * 130 + Math.sin(t * 30) * 3], '#2d5db0', 6);
    B.ink((t) => [-80 + t * 860, 430 + Math.sin(t * 6) * 10], '#6cd68a', 26, true);
    const ink = (f) => B.ink(f, '#1a1a1a', 5);
    ink((t) => [140 + t * 170, 430]); ink((t) => [140, 430 - t * 110]); ink((t) => [310, 430 - t * 110]); ink((t) => [120 + t * 105, 325 - t * 85]); ink((t) => [225 + t * 105, 240 + t * 85]);
    B.ink((t) => [205, 430 - t * 62], '#9a4b0e', 5); B.ink((t) => [205 + t * 42, 368], '#9a4b0e', 5); B.ink((t) => [247, 368 + t * 62], '#9a4b0e', 5);
    B.ink((t) => [400 + Math.sin(t * 3) * 6, 432 - t * 90], '#9a4b0e', 9);
    B.ink((t) => [400 + Math.cos(t * 20) * (48 + Math.sin(t * 60) * 8), 310 + Math.sin(t * 20) * (44 + Math.sin(t * 50) * 7)], '#0b7a32', 5);
    B.view(-330, -165, 1.15);
    return 1;
  })()`);
  await t.wait(300);
  await t.click(900, 300);
  await t.key('p', { code: 'KeyP' });
  await t.wait(300);
  if (!(await t.eval(`document.querySelectorAll('.popover').length`))) await t.key('p', { code: 'KeyP' });
  await t.mouse('mouseMoved', 900, 600);
  await shot('dibujo');
}
