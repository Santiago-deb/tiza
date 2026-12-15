// Foto del tablero: fondo, grilla y elementos ya dibujados en un lienzo fuera de pantalla.
// Cada cuadro copia la foto y dibuja encima solo lo que se mueve (selección, borradores, cursores…).
// La foto se corre al desplazarse y se repinta por zonas al editar; entera, solo si cambia el zoom, el tamaño o el fondo.
// Regla: el resultado tiene que ser idéntico a repintar todo (lo controla tests/igualdad.mjs).
import { app } from './app';
import { bounds, intersects, opaque, unionRect, type Board, type Lookup, type Rect } from './model';
import { drawBoard, imagesVersion, paintBounds, setPaper, textsDrawn } from './render';

const layer = () => document.createElement('canvas').getContext('2d')!;
let front = layer(), back = layer();
let key = '';
let shown: Board | null = null;
let cam = { x: 0, y: 0 };
let editing: string | null = null;
// zoom en movimiento con muchos textos: la foto se pinta con letras escalonadas hasta que frena
let quick = false, texts = 0, zoom = 0, settleTimer = 0;
const MANY_TEXTS = 60;

function settle() {
  if (app.busy()) { settleTimer = window.setTimeout(settle, 60); return; }
  quick = false;
  key = '';
  app.redraw();
}

export const stats = { full: 0, partial: 0, reused: 0 };

/** La próxima vez se repinta entera. */
export function invalidatePhoto() { key = ''; }

/** Copia en `out` el tablero al día. */
export function drawPhoto(out: CanvasRenderingContext2D) {
  const { width: W, height: H } = out.canvas;
  const b = app.board, dpr = devicePixelRatio || 1, { grid, comments } = app.settings;
  const k = [W, H, dpr, app.bg, grid, comments, app.cam.zoom, imagesVersion, b.assetsVersion].join('|');
  setPaper(b, app.bg); // aunque no se repinte: lo usan el editor de texto y los cursores
  let direct = false;
  const zones = k === key && b === shown ? update(b, W, H, dpr) : null;
  if (!zones) {
    for (const c of [front, back]) if (c.canvas.width !== W || c.canvas.height !== H) { c.canvas.width = W; c.canvas.height = H; }
    cam = { x: app.cam.x, y: app.cam.y };
    let moving = false;
    if (b !== shown) { quick = false; clearTimeout(settleTimer); }
    else if (zoom !== app.cam.zoom && (quick || texts > MANY_TEXTS)) {
      quick = moving = true;
      clearTimeout(settleTimer);
      settleTimer = window.setTimeout(settle, 140);
    }
    zoom = app.cam.zoom;
    // a mitad del zoom la foto no serviría para el cuadro siguiente: se pinta directo
    paint(moving ? out : front, { x: 0, y: 0, w: W, h: H }, dpr);
    texts = textsDrawn;
    if (moving) direct = true;
    stats.full++;
  } else {
    for (const z of zones) paint(front, z, dpr);
    if (zones.length) stats.partial++; else stats.reused++;
  }
  key = direct ? '' : k;
  shown = b;
  editing = app.editing;
  b.touched.clear();
  if (direct) return;
  out.setTransform(1, 0, 0, 1, 0, 0);
  out.drawImage(front.canvas, 0, 0);
}

/** Corre la foto si hace falta y devuelve las zonas a repintar, en píxeles; null = conviene repintar todo. */
function update(b: Board, W: number, H: number, dpr: number): Rect[] | null {
  const s = app.cam.zoom * dpr;
  const fx = (cam.x - app.cam.x) * s, fy = (cam.y - app.cam.y) * s;
  const dx = Math.round(fx), dy = Math.round(fy);
  // solo píxeles enteros: con fracciones el texto se vería distinto
  if (Math.abs(fx - dx) > 0.01 || Math.abs(fy - dy) > 0.01 || Math.abs(dx) >= W || Math.abs(dy) >= H) return null;
  // la grilla de líneas redondea a píxeles CSS
  if (app.settings.grid === 'lines' && (!Number.isInteger(dx / dpr) || !Number.isInteger(dy / dpr))) return null;

  const zones: Rect[] = [];
  if (dx) zones.push({ x: dx > 0 ? 0 : W + dx, y: 0, w: Math.abs(dx), h: H });
  if (dy) zones.push({ x: 0, y: dy > 0 ? 0 : H + dy, w: W, h: Math.abs(dy) });
  const d = changed(b);
  if (d) {
    const x0 = Math.max(0, Math.floor((d.x - app.cam.x) * s)), y0 = Math.max(0, Math.floor((d.y - app.cam.y) * s));
    const x1 = Math.min(W, Math.ceil((d.x + d.w - app.cam.x) * s)), y1 = Math.min(H, Math.ceil((d.y + d.h - app.cam.y) * s));
    if (x1 > x0 && y1 > y0) zones.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  if (zones.reduce((a, z) => a + z.w * z.h, 0) > W * H * 0.6) return null;

  if (dx || dy) {
    back.setTransform(1, 0, 0, 1, 0, 0);
    back.drawImage(front.canvas, dx, dy);
    [front, back] = [back, front];
    cam = { x: cam.x - dx / s, y: cam.y - dy / s };
  }
  return zones;
}

/** Zona del mundo que cambió desde la última foto: dónde estaban y dónde están los elementos tocados. */
function changed(b: Board): Rect | null {
  const { touched } = b;
  if (editing !== app.editing) {
    // el texto que se está editando no se dibuja: lo muestra el editor
    for (const id of [editing, app.editing]) if (id && !touched.has(id)) touched.set(id, b.get(id));
  }
  if (!touched.size) return null;
  const zoom = app.cam.zoom;
  const before: Lookup = { get: (id) => (touched.has(id) ? touched.get(id) : b.get(id)) };
  const rs: Rect[] = [], covers: Rect[] = [];
  for (const [id, old] of touched) {
    const now = b.get(id);
    if (old) rs.push(paintBounds(before, old, zoom));
    if (now && now !== old) rs.push(paintBounds(b, now, zoom));
    for (const e of [old, now]) if (e && opaque(e)) covers.push(e);
  }
  const cover = unionRect(covers);
  for (const e of b.all()) {
    if (touched.has(e.id)) continue;
    // conectores que siguen a algo que se movió
    if (e.type === 'line' && ((e.from && touched.has(e.from)) || (e.to && touched.has(e.to)))) rs.push(paintBounds(before, e, zoom), paintBounds(b, e, zoom));
    // al mover algo con relleno puede cambiar la tinta de lo que tiene encima (tema oscuro)
    else if (cover && intersects(cover, bounds(b, e))) rs.push(paintBounds(b, e, zoom));
  }
  return unionRect(rs);
}

/** Dibuja una zona (en píxeles enteros) desde cero. */
function paint(c: CanvasRenderingContext2D, z: Rect, dpr: number) {
  const { zoom, x, y } = app.cam, s = zoom * dpr;
  const whole = z.w === c.canvas.width && z.h === c.canvas.height;
  if (!whole) {
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.beginPath();
    c.rect(z.x, z.y, z.w, z.h);
    c.clip();
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = app.bg;
  c.fillRect(z.x, z.y, z.w, z.h);
  const view = { x: x + z.x / s, y: y + z.y / s, w: z.w / s, h: z.h / s };
  drawGrid(c, view, dpr);
  c.setTransform(s, 0, 0, s, -x * s, -y * s);
  drawBoard(c, app.board, view, zoom, undefined, undefined, true, quick);
  if (!whole) c.restore();
}

/**
 * Para las pruebas: ¿la foto es igual a repintar todo? `raw` son los píxeles distintos. Un trazo cortado por el borde de una
 * zona se suaviza apenas distinto (píxeles sueltos, invisibles); `diff` cuenta solo manchas: el promedio de 3×3 cambió más de 24/255.
 */
export function checkPhoto(): { diff: number; raw: number; box: number[] } {
  const { width: W, height: H } = front.canvas;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  paint(x, { x: 0, y: 0, w: W, h: H }, devicePixelRatio || 1);
  const ref = x.getImageData(0, 0, W, H).data;
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.drawImage(front.canvas, 0, 0);
  const got = x.getImageData(0, 0, W, H).data;
  let diff = 0, raw = 0;
  const box = [W, H, 0, 0], d = new Int16Array(W * H * 3);
  for (let i = 0, j = 0; i < ref.length; i += 4, j += 3) {
    const a = ref[i] - got[i], b = ref[i + 1] - got[i + 1], e = ref[i + 2] - got[i + 2];
    if (a || b || e) { raw++; d[j] = a; d[j + 1] = b; d[j + 2] = e; }
  }
  if (raw) for (let y = 1; y < H - 1; y++) for (let px = 1; px < W - 1; px++) for (let k = 0; k < 3; k++) {
    let sum = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) sum += d[((y + v) * W + px + u) * 3 + k];
    if (Math.abs(sum) <= 24 * 9) continue;
    diff++;
    box[0] = Math.min(box[0], px); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], px); box[3] = Math.max(box[3], y);
    break;
  }
  return { diff, raw, box };
}

function gridStep(): number {
  let step = 20;
  while (step * app.cam.zoom < 14) step *= 5;
  return step;
}

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const dark = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 128;
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + (dark ? 1 : -1) * amount)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function drawGrid(ctx: CanvasRenderingContext2D, v: Rect, dpr: number) {
  const mode = app.settings.grid;
  if (mode === 'none') return;
  const { zoom, x: cx, y: cy } = app.cam;
  const step = gridStep();
  // un paso de más por lado: una línea apenas afuera de la zona puede caer adentro al redondear
  const x0 = (Math.floor(v.x / step) - 1) * step, y0 = (Math.floor(v.y / step) - 1) * step;
  const x1 = v.x + v.w + step, y1 = v.y + v.h + step;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (mode === 'lines') {
    const at = (w: number, c: number) => Math.round((w - c) * zoom + 1e-6) + 0.5; // el 1e-6 evita que un empate caiga distinto al correr la foto
    ctx.strokeStyle = shade(app.bg, 12);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = x0; x < x1; x += step) { const sx = at(x, cx); ctx.moveTo(sx, 0); ctx.lineTo(sx, innerHeight); }
    for (let y = y0; y < y1; y += step) { const sy = at(y, cy); ctx.moveTo(0, sy); ctx.lineTo(innerWidth, sy); }
    ctx.stroke();
  } else {
    ctx.fillStyle = shade(app.bg, 40);
    const r = Math.max(1, Math.min(1.6, zoom));
    for (let x = x0; x < x1; x += step) for (let y = y0; y < y1; y += step) {
      ctx.fillRect((x - cx) * zoom - r / 2, (y - cy) * zoom - r / 2, r, r);
    }
  }
}
