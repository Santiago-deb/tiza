// Lienzo: dibujo en pantalla y todo lo que se hace con el puntero.
import { app } from './app';
import { bounds, contains, intersects, linePoints, uid, type El, type Rect } from './model';
import { invalidatePhoto, drawPhoto } from './photo';
import { darkAt, drawElement, inkAt, routePoints, shapePath, smoothPath, strokeWorldPoints, textHeight } from './render';
import { recognize } from './recognize';
import { startEdit } from './textedit';

export const canvas = document.createElement('canvas');
canvas.id = 'board';
const ctx = canvas.getContext('2d')!;

type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'e' | 'w';

type Drag =
  | { kind: 'pan'; sx: number; sy: number }
  | { kind: 'move'; wx: number; wy: number; orig: Map<string, El>; moved: boolean }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; base: Set<string>; last?: Set<string> }
  | { kind: 'resize'; handle: Handle; box: Rect; orig: Map<string, El>; shift: boolean }
  | { kind: 'create'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'line'; x0: number; y0: number; x1: number; y1: number; from?: string; fromAt?: [number, number]; to?: string; toAt?: [number, number] }
  | { kind: 'endpoint'; id: string; end: 0 | 1 }
  | { kind: 'stroke'; pts: number[]; straight?: number }
  | { kind: 'erase'; x: number; y: number }
  | { kind: 'lasso'; pts: number[] }
  | { kind: 'laser' };

let drag: Drag | null = null;
let hover: string | null = null;
let guides: [number, number, number, number][] = [];
let spaceDown = false;
let lastPointer = { x: 0, y: 0, wx: 0, wy: 0 };
const laser: { x: number; y: number; t: number }[] = [];
let pointerInside = false;
const DRAW_CURSOR = new Set(['pen', 'highlighter', 'smart', 'eraser', 'precision']);

export function setSpace(down: boolean) {
  spaceDown = down;
  canvas.style.cursor = down ? 'grab' : cursorFor();
}

export function pointerWorld(): [number, number] {
  return [lastPointer.wx, lastPointer.wy];
}

function cursorFor(): string {
  switch (app.tool) {
    case 'hand': return 'grab';
    case 'select': return 'default';
    case 'text': return 'text';
    case 'eraser': case 'precision': case 'pen': case 'highlighter': case 'smart': return 'none'; // el lienzo dibuja el cursor
    default: return 'crosshair';
  }
}
app.on('tool', () => (canvas.style.cursor = cursorFor()));

// --- dibujo en pantalla --------------------------------------------------

function resize() {
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  canvas.style.width = innerWidth + 'px';
  canvas.style.height = innerHeight + 'px';
  invalidatePhoto();
  app.redraw();
}
addEventListener('resize', resize);
resize();

const ACCENT = '#3b5bfd';

function handlesFor(box: Rect): [Handle, number, number][] {
  const [x0, y0] = app.toScreen(box.x, box.y);
  const [x1, y1] = app.toScreen(box.x + box.w, box.y + box.h);
  const h: [Handle, number, number][] = [['nw', x0, y0], ['ne', x1, y0], ['sw', x0, y1], ['se', x1, y1]];
  const one = app.selected();
  if (one.length === 1 && one[0].type === 'text') h.push(['w', x0, (y0 + y1) / 2], ['e', x1, (y0 + y1) / 2]);
  return h;
}

/** Puntos azules para sacar conectores desde los lados. */
function connectDots(): [number, number, [number, number], string][] {
  const s = app.selected();
  if (s.length !== 1 || !['sticky', 'shape', 'text', 'image', 'frame'].includes(s[0].type) || s[0].locked) return [];
  const e = s[0];
  const [x0, y0] = app.toScreen(e.x, e.y);
  const [x1, y1] = app.toScreen(e.x + e.w, e.y + e.h);
  const d = 16;
  return [
    [(x0 + x1) / 2, y0 - d, [0.5, 0], e.id], [x1 + d, (y0 + y1) / 2, [1, 0.5], e.id],
    [(x0 + x1) / 2, y1 + d, [0.5, 1], e.id], [x0 - d, (y0 + y1) / 2, [0, 0.5], e.id],
  ];
}

function outline(e: El, color: string, width: number) {
  const z = app.cam.zoom;
  ctx.strokeStyle = color;
  ctx.lineWidth = width / z;
  if (e.type === 'line') {
    const p = routePoints(app.board, e);
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.stroke();
    return;
  }
  if (e.type === 'comment') return;
  const b = bounds(app.board, e);
  ctx.strokeRect(b.x, b.y, b.w, b.h);
}

export function render() {
  const dpr = devicePixelRatio || 1;
  const { zoom } = app.cam;
  drawPhoto(ctx);
  // lo de acá abajo no hereda nada de los elementos ni del cuadro anterior
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.textBaseline = 'middle';
  ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -app.cam.x * zoom * dpr, -app.cam.y * zoom * dpr);

  // borradores de lo que se está creando
  if (drag?.kind === 'create') drawCreateDraft(drag);
  if (drag?.kind === 'line') {
    const tmp: El = { id: '_', type: 'line', x: 0, y: 0, w: 0, h: 0, z: Infinity, pts: [drag.x0, drag.y0, drag.x1, drag.y1], from: drag.from, fromAt: drag.fromAt, to: drag.to, toAt: drag.toAt, ...lineStyle() };
    ctx.globalAlpha = 0.85;
    drawElement(ctx, app.board, tmp, zoom);
    ctx.globalAlpha = 1;
  }
  if (drag?.kind === 'stroke') {
    const hl = app.tool === 'highlighter';
    ctx.save();
    const [px, py] = drag.pts;
    if (hl) { ctx.globalAlpha = 0.4; ctx.globalCompositeOperation = darkAt(px, py) ? 'screen' : 'multiply'; }
    ctx.strokeStyle = inkAt(hl ? app.highlighter.color : app.pen.color, px, py);
    ctx.lineWidth = hl ? app.highlighter.width : app.pen.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    smoothPath(ctx, drag.pts);
    ctx.stroke();
    ctx.restore();
  }

  // hover y selección
  if (hover && !app.sel.has(hover) && app.tool !== 'pen') {
    const h = app.board.get(hover);
    if (h && h.type !== 'frame') outline(h, ACCENT + '88', 1.5);
  }
  for (const e of app.selected()) outline(e, ACCENT, e.type === 'line' ? 3 : 1.5);

  // guías de alineación
  if (guides.length) {
    ctx.strokeStyle = '#ff4fa3';
    ctx.lineWidth = 1 / zoom;
    ctx.beginPath();
    for (const [a, b, c, d] of guides) { ctx.moveTo(a, b); ctx.lineTo(c, d); }
    ctx.stroke();
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawSelectionChrome();
  if (drag?.kind === 'marquee') {
    const [x0, y0] = app.toScreen(drag.x0, drag.y0), [x1, y1] = app.toScreen(drag.x1, drag.y1);
    ctx.fillStyle = 'rgba(59,91,253,0.08)';
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1;
    ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
  }
  if (drag?.kind === 'lasso' && drag.pts.length > 2) {
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = ACCENT;
    ctx.fillStyle = 'rgba(59,91,253,0.06)';
    ctx.beginPath();
    for (let i = 0; i < drag.pts.length; i += 2) {
      const [sx, sy] = app.toScreen(drag.pts[i], drag.pts[i + 1]);
      if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  }
  drawToolCursor();
  drawLaser();
  // capas efímeras (reacciones, etc.): se quitan solas cuando devuelven false
  app.overlays = app.overlays.filter((o) => o.draw(ctx));
  if (app.overlays.length || laser.length) app.redraw();
}

function drawCreateDraft(d: Extract<Drag, { kind: 'create' }>) {
  const r = normRect(d.x0, d.y0, d.x1, d.y1);
  ctx.save();
  ctx.lineWidth = 1.5 / app.cam.zoom;
  ctx.strokeStyle = ACCENT;
  ctx.fillStyle = 'rgba(59,91,253,0.05)';
  ctx.beginPath();
  if (app.tool === 'shape') shapePath(ctx, app.shapeKind, r.x, r.y, r.w, r.h);
  else ctx.rect(r.x, r.y, r.w, r.h);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawSelectionChrome() {
  const sel = app.selected();
  if (!sel.length || app.editing) return;
  if (sel.length === 1 && sel[0].type === 'line') {
    const p = linePoints(app.board, sel[0]);
    for (const [x, y] of [[p[0], p[1]], [p[2], p[3]]]) {
      const [sx, sy] = app.toScreen(x, y);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    return;
  }
  const box = app.selectionBounds();
  if (!box) return;
  if (sel.length > 1) {
    const [x0, y0] = app.toScreen(box.x, box.y), [x1, y1] = app.toScreen(box.x + box.w, box.y + box.h);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0);
  }
  if (sel.some((e) => e.locked)) return;
  for (const [, x, y] of handlesFor(box)) {
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#8a8a8a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  for (const [x, y] of connectDots()) {
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (app.settings.dims) {
    const [x0, , x1, y1] = [...app.toScreen(box.x, box.y), ...app.toScreen(box.x + box.w, box.y + box.h)];
    const label = `${Math.round(box.w)} × ${Math.round(box.h)}`;
    ctx.font = '11px system-ui, sans-serif';
    const w = ctx.measureText(label).width + 10;
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    ctx.roundRect((x0 + x1) / 2 - w / 2, y1 + 26, w, 18, 4);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, (x0 + x1) / 2, y1 + 35);
  }
}

// --- cursores de las herramientas de trazo -----------------------------
// Lápiz y resaltador: un círculo del tamaño real del trazo (crece con el grosor y el zoom), del color elegido.
// Goma: círculo; mientras se aprieta deja una estela gris que se desvanece.
const eraseTrail: { x: number; y: number; t: number }[] = [];
const TRAIL_LIFE = 260;

function drawToolCursor() {
  if (!pointerInside) return;
  const { x, y } = lastPointer;
  if (app.tool === 'eraser' || app.tool === 'precision') {
    const r = app.tool === 'eraser' ? 10 : 6;
    const now = performance.now();
    while (eraseTrail.length && now - eraseTrail[0].t > TRAIL_LIFE) eraseTrail.shift();
    if (eraseTrail.length > 1) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < eraseTrail.length; i++) {
        const a = eraseTrail[i - 1], b = eraseTrail[i];
        const k = 1 - (now - b.t) / TRAIL_LIFE;
        ctx.strokeStyle = `rgba(120,120,128,${0.35 * k})`;
        ctx.lineWidth = r * 2 * (0.4 + 0.6 * k);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      app.redraw();
    }
    ctx.fillStyle = drag?.kind === 'erase' ? 'rgba(120,120,128,0.25)' : 'rgba(255,255,255,0.6)';
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    return;
  }
  if (app.tool === 'pen' || app.tool === 'highlighter' || app.tool === 'smart') {
    const hl = app.tool === 'highlighter';
    const color = inkAt(hl ? app.highlighter.color : app.pen.color, ...app.toWorld(x, y));
    const r = Math.max(2, ((hl ? app.highlighter.width : app.pen.width) * app.cam.zoom) / 2);
    ctx.save();
    ctx.globalAlpha = hl ? 0.45 : 1;
    ctx.fillStyle = color;
    ctx.beginPath();
    if (hl) ctx.rect(x - r, y - r, r * 2, r * 2); else ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    // borde fino para que se vea sobre cualquier fondo
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
}

function drawLaser() {
  const now = performance.now();
  const life = app.settings.laserLonger ? 2500 : 900;
  while (laser.length && now - laser[0].t > life) laser.shift();
  if (laser.length < 2) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 1; i < laser.length; i++) {
    const a = laser[i - 1], b = laser[i];
    const k = 1 - (now - b.t) / life;
    ctx.strokeStyle = `rgba(255,40,40,${k})`;
    ctx.lineWidth = 2 + 4 * k;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

app.on('render', render);
canvas.addEventListener('pointerleave', () => { pointerInside = false; app.redraw(); });

// --- búsqueda de elementos bajo el puntero ------------------------------

function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function nearPolyline(p: readonly number[], x: number, y: number, tol: number) {
  for (let i = 2; i < p.length; i += 2) if (distSeg(x, y, p[i - 2], p[i - 1], p[i], p[i + 1]) <= tol) return true;
  return p.length === 2 && Math.hypot(x - p[0], y - p[1]) <= tol;
}

export function hitTest(x: number, y: number, opts: { skipFrames?: boolean; only?: (e: El) => boolean } = {}): El | null {
  const tol = 6 / app.cam.zoom;
  const all = app.board.all();
  for (let i = all.length - 1; i >= 0; i--) {
    const e = all[i];
    if (opts.only && !opts.only(e)) continue;
    if (e.type === 'frame') {
      if (opts.skipFrames) continue;
      // marco: se toma por el título o por el área vacía
      const titleH = 20 / app.cam.zoom;
      if (x >= e.x && x <= e.x + e.w && y >= e.y - titleH && y <= e.y + e.h) return e;
      continue;
    }
    if (e.type === 'line') {
      if (nearPolyline(routePoints(app.board, e), x, y, tol + (e.strokeWidth ?? 2) / 2)) return e;
      continue;
    }
    if (e.type === 'stroke') {
      const m = tol + 20;
      if (x < e.x - m || y < e.y - m || x > e.x + e.w + m || y > e.y + e.h + m) continue;
      if (nearPolyline(strokeWorldPoints(e), x, y, tol + (e.strokeWidth ?? 2) / 2)) return e;
      continue;
    }
    if (e.type === 'comment') {
      if (!app.settings.comments) continue;
      const s = 1.3 / app.cam.zoom;
      if (x >= e.x && x <= e.x + 24 * s && y >= e.y - 24 * s && y <= e.y) return e;
      continue;
    }
    if (x >= e.x - tol && x <= e.x + e.w + tol && y >= e.y - tol && y <= e.y + e.h + tol) return e;
  }
  return null;
}

function handleAt(sx: number, sy: number): Handle | null {
  const box = app.selectionBounds();
  if (!box || app.selected().some((e) => e.locked || e.type === 'line' || e.type === 'comment')) return null;
  for (const [h, x, y] of handlesFor(box)) if (Math.hypot(sx - x, sy - y) <= 8) return h;
  return null;
}

function normRect(x0: number, y0: number, x1: number, y1: number): Rect {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
}

function snap(v: number) {
  return app.settings.snap ? Math.round(v / 20) * 20 : v;
}

function lineStyle(): Partial<El> {
  const k = app.lineKind;
  return { route: k === 'elbow' ? 'elbow' : k === 'curve' ? 'curve' : 'straight', endCap: k === 'straight' ? 'none' : 'arrow', stroke: '#1a1a1a', strokeWidth: 2 };
}

/** Anclaje más cercano en un elemento: lado (si está cerca) o centro. */
function anchorOn(e: El, x: number, y: number): [number, number] {
  const cands: [number, number][] = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
  let best: [number, number] = [0.5, 0.5], bd = 22 / app.cam.zoom;
  for (const c of cands) {
    const d = Math.hypot(e.x + e.w * c[0] - x, e.y + e.h * c[1] - y);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

/** Elementos que se arrastran junto con un marco. */
function frameChildren(f: El): El[] {
  return app.board.all().filter((e) => e.id !== f.id && contains(f, bounds(app.board, e)) && !(e.type === 'line' && (e.from || e.to)));
}

// --- alineación inteligente ---------------------------------------------

function alignGuides(moving: Rect, skip: Set<string>): [number, number] {
  guides = [];
  if (!app.settings.align) return [0, 0];
  const tol = 6 / app.cam.zoom;
  const xs = [moving.x, moving.x + moving.w / 2, moving.x + moving.w];
  const ys = [moving.y, moving.y + moving.h / 2, moving.y + moving.h];
  let bx: [number, number, Rect] | null = null, by: [number, number, Rect] | null = null;
  const view = app.viewport();
  for (const e of app.board.all()) {
    if (skip.has(e.id) || e.type === 'line' || e.type === 'stroke' || e.type === 'comment') continue;
    const r = bounds(app.board, e);
    if (!intersects(r, view)) continue;
    for (const tx of [r.x, r.x + r.w / 2, r.x + r.w]) for (const mx of xs) {
      const d = tx - mx;
      if (Math.abs(d) < tol && (!bx || Math.abs(d) < Math.abs(bx[0]))) bx = [d, tx, r];
    }
    for (const ty of [r.y, r.y + r.h / 2, r.y + r.h]) for (const my of ys) {
      const d = ty - my;
      if (Math.abs(d) < tol && (!by || Math.abs(d) < Math.abs(by[0]))) by = [d, ty, r];
    }
  }
  if (bx) guides.push([bx[1], Math.min(moving.y, bx[2].y), bx[1], Math.max(moving.y + moving.h, bx[2].y + bx[2].h)]);
  if (by) guides.push([Math.min(moving.x, by[2].x), by[1], Math.max(moving.x + moving.w, by[2].x + by[2].w), by[1]]);
  return [bx?.[0] ?? 0, by?.[0] ?? 0];
}

// --- creación ------------------------------------------------------------

export function createSticky(x: number, y: number, edit = true): string {
  const id = app.board.add({ type: 'sticky', x: snap(x - 100), y: snap(y - 100), w: 200, h: 200, fill: app.stickyColor, text: '' });
  app.select([id]);
  if (edit) startEdit(id);
  return id;
}

function createText(x: number, y: number, w = 220): string {
  const id = app.board.add({ type: 'text', x: snap(x), y: snap(y - 14), w, h: 36, text: '', fontSize: 16, align: 'left' });
  app.select([id]);
  startEdit(id);
  return id;
}

async function finishStroke(pts: number[]) {
  if (pts.length < 2) return;
  const hl = app.tool === 'highlighter';
  const color = hl ? app.highlighter.color : app.pen.color;
  const width = hl ? app.highlighter.width : app.pen.width;
  if (app.tool === 'smart') {
    const r = await recognize(pts);
    if (r.kind === 'line') {
      app.board.add({ type: 'line', x: 0, y: 0, w: 0, h: 0, pts: [r.x1, r.y1, r.x2, r.y2], stroke: color, strokeWidth: width, route: 'straight', endCap: 'none' });
      return;
    }
    if (r.kind !== 'none') {
      const box = r.kind === 'triangle'
        ? normRect(Math.min(r.pts[0], r.pts[2], r.pts[4]), Math.min(r.pts[1], r.pts[3], r.pts[5]), Math.max(r.pts[0], r.pts[2], r.pts[4]), Math.max(r.pts[1], r.pts[3], r.pts[5]))
        : r;
      app.board.add({ type: 'shape', shape: r.kind, x: box.x, y: box.y, w: box.w, h: box.h, fill: 'transparent', stroke: color, strokeWidth: width });
      return;
    }
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]); y0 = Math.min(y0, pts[i + 1]);
    x1 = Math.max(x1, pts[i]); y1 = Math.max(y1, pts[i + 1]);
  }
  const rel = pts.map((v, i) => Math.round((v - (i % 2 ? y0 : x0)) * 10) / 10);
  const w = Math.max(x1 - x0, 1), h = Math.max(y1 - y0, 1);
  app.board.add({ type: 'stroke', x: x0, y: y0, w, h, w0: w, h0: h, pts: rel, stroke: color, strokeWidth: width, highlighter: hl || undefined });
}

function eraseAt(x: number, y: number) {
  const r = (app.tool === 'eraser' ? 10 : 6) / app.cam.zoom;
  const hit = hitTest(x, y, { only: (e) => e.type === 'stroke' });
  if (!hit) return;
  if (app.tool === 'eraser') { app.board.remove([hit.id]); return; }
  // borrador de precisión: corta el trazo en pedazos
  const world = strokeWorldPoints(hit);
  const parts: number[][] = [[]];
  for (let i = 0; i < world.length; i += 2) {
    if (Math.hypot(world[i] - x, world[i + 1] - y) <= r + (hit.strokeWidth ?? 2) / 2) { if (parts[parts.length - 1].length) parts.push([]); }
    else parts[parts.length - 1].push(world[i], world[i + 1]);
  }
  app.board.transact(() => {
    app.board.remove([hit.id]);
    for (const p of parts) {
      if (p.length < 4) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); y0 = Math.min(y0, p[i + 1]); x1 = Math.max(x1, p[i]); y1 = Math.max(y1, p[i + 1]); }
      const w = Math.max(x1 - x0, 1), h = Math.max(y1 - y0, 1);
      app.board.add({ type: 'stroke', x: x0, y: y0, w, h, w0: w, h0: h, z: hit.z, pts: p.map((v, i) => v - (i % 2 ? y0 : x0)), stroke: hit.stroke, strokeWidth: hit.strokeWidth, highlighter: hit.highlighter });
    }
  });
}

function pointInPoly(x: number, y: number, p: number[]) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const [xi, yi, xj, yj] = [p[i], p[i + 1], p[j], p[j + 1]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// --- eventos del puntero -------------------------------------------------

function snapshot(ids: Iterable<string>): Map<string, El> {
  const m = new Map<string, El>();
  for (const id of ids) {
    const e = app.board.get(id);
    if (!e) continue;
    m.set(id, { ...e, pts: e.pts ? [...e.pts] : undefined });
    if (e.type === 'frame') for (const c of frameChildren(e)) m.set(c.id, { ...c, pts: c.pts ? [...c.pts] : undefined });
  }
  return m;
}

function beginUndoGroup() {
  app.board.undo.stopCapturing();
  app.board.undo.captureTimeout = 1e9;
  app.grouping = true;
}
/** Escribe el arrastre. Si justo hay un agente trabajando, queda como un paso de deshacer aparte del suyo. */
function commitDrag() {
  if (app.agentActing()) app.board.undo.stopCapturing();
  app.board.commitPreview();
  endUndoGroup();
}
function endUndoGroup() {
  if (!app.agentActing()) app.board.undo.captureTimeout = 450;
  app.grouping = false;
  app.board.undo.stopCapturing();
}

let lastWheel = 0;
/** ¿Hay algo en curso con el puntero o la rueda? (mientras tanto no se guarda) */
app.busy = () => drag !== null || performance.now() - lastWheel < 250;
/** ¿Se está moviendo, agrandando o marcando algo? (la barra contextual espera) */
app.dragging = () => drag !== null && ['move', 'resize', 'endpoint', 'marquee'].includes(drag.kind);
/** Cierra un arrastre a medias escribiendo dónde quedó (antes de deshacer, borrar, guardar…). */
app.settle = () => {
  if (drag?.kind === 'move' || drag?.kind === 'resize' || drag?.kind === 'endpoint') {
    commitDrag();
    drag = null;
    guides = [];
    app.redraw();
    app.emit('gesture-end');
  }
};

canvas.addEventListener('pointerdown', (ev) => {
  if (drag) endDrag(ev); // otro puntero, o un arrastre que nunca avisó que terminaba
  canvas.setPointerCapture(ev.pointerId);
  (document.activeElement as HTMLElement | null)?.blur?.();
  const [wx, wy] = app.toWorld(ev.clientX, ev.clientY);
  lastPointer = { x: ev.clientX, y: ev.clientY, wx, wy };
  app.emit('pointerdown');

  if (ev.button === 1 || ev.button === 2 || spaceDown || app.tool === 'hand') {
    drag = { kind: 'pan', sx: ev.clientX, sy: ev.clientY };
    canvas.style.cursor = 'grabbing';
    return;
  }
  if (ev.button !== 0) return;

  switch (app.tool) {
    case 'select': {
      // puntos azules: sacar un conector
      for (const [sx, sy, at, id] of connectDots()) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) <= 8) {
          const e = app.board.get(id)!;
          const [ax, ay] = [e.x + e.w * at[0], e.y + e.h * at[1]];
          drag = { kind: 'line', x0: ax, y0: ay, x1: wx, y1: wy, from: id, fromAt: at };
          return;
        }
      }
      const sel = app.selected();
      if (sel.length === 1 && sel[0].type === 'line' && !sel[0].locked) {
        const p = linePoints(app.board, sel[0]);
        for (const end of [0, 1] as const) {
          const [sx, sy] = app.toScreen(p[end * 2], p[end * 2 + 1]);
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) <= 9) { beginUndoGroup(); drag = { kind: 'endpoint', id: sel[0].id, end }; return; }
        }
      }
      const h = handleAt(ev.clientX, ev.clientY);
      if (h) {
        beginUndoGroup();
        drag = { kind: 'resize', handle: h, box: app.selectionBounds()!, orig: snapshot(app.sel), shift: ev.shiftKey };
        return;
      }
      const hit = hitTest(wx, wy);
      if (!hit) {
        drag = { kind: 'marquee', x0: wx, y0: wy, x1: wx, y1: wy, base: ev.shiftKey || ev.ctrlKey ? new Set(app.sel) : new Set() };
        if (!ev.shiftKey && !ev.ctrlKey) app.select([]);
        return;
      }
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
        const s = new Set(app.sel);
        if (s.has(hit.id)) s.delete(hit.id); else s.add(hit.id);
        app.select(s);
        return;
      }
      if (!app.sel.has(hit.id)) app.select([hit.id]);
      if (app.selected().some((e) => e.locked)) return;
      beginUndoGroup();
      if (ev.altKey) {
        // Alt+arrastrar duplica
        const copies = duplicate([...app.sel], 0);
        app.select(copies);
      }
      drag = { kind: 'move', wx, wy, orig: snapshot(app.sel), moved: false };
      return;
    }
    case 'sticky': createSticky(wx, wy); app.setToolKeep('select'); return;
    case 'text': drag = { kind: 'create', x0: wx, y0: wy, x1: wx, y1: wy }; return;
    case 'shape': case 'frame': drag = { kind: 'create', x0: snap(wx), y0: snap(wy), x1: snap(wx), y1: snap(wy) }; return;
    case 'line': {
      const hit = hitTest(wx, wy, { skipFrames: true, only: (e) => e.type !== 'line' && e.type !== 'stroke' });
      drag = { kind: 'line', x0: wx, y0: wy, x1: wx, y1: wy, from: hit?.id, fromAt: hit ? anchorOn(hit, wx, wy) : undefined };
      return;
    }
    case 'pen': case 'highlighter': case 'smart': drag = { kind: 'stroke', pts: [wx, wy] }; return;
    case 'eraser': case 'precision': beginUndoGroup(); drag = { kind: 'erase', x: wx, y: wy }; eraseAt(wx, wy); return;
    case 'lasso': drag = { kind: 'lasso', pts: [wx, wy] }; return;
    case 'laser': drag = { kind: 'laser' }; laser.push({ x: ev.clientX, y: ev.clientY, t: performance.now() }); return;
    case 'emoji': {
      const id = app.board.add({ type: 'emoji', x: wx - 32, y: wy - 32, w: 64, h: 64, text: app.emoji });
      app.setTool('select');
      app.select([id]);
      return;
    }
    case 'comment': {
      const id = app.board.add({ type: 'comment', x: wx, y: wy, w: 1, h: 1, thread: '[]' });
      app.setTool('select');
      app.select([id]);
      app.emit('open-comment');
      return;
    }
  }
});

canvas.addEventListener('pointermove', (ev) => {
  const [wx, wy] = app.toWorld(ev.clientX, ev.clientY);
  const dxs = ev.clientX - lastPointer.x, dys = ev.clientY - lastPointer.y;
  lastPointer = { x: ev.clientX, y: ev.clientY, wx, wy };
  pointerInside = true;
  if (DRAW_CURSOR.has(app.tool)) app.redraw();
  if (!drag) {
    const h = app.tool === 'select' || app.tool === 'line' ? hitTest(wx, wy, { skipFrames: true })?.id ?? null : null;
    if (h !== hover) { hover = h; app.redraw(); }
    if (app.tool === 'select') {
      const hd = handleAt(ev.clientX, ev.clientY);
      canvas.style.cursor = spaceDown ? 'grab' : hd ? (hd === 'nw' || hd === 'se' ? 'nwse-resize' : hd === 'ne' || hd === 'sw' ? 'nesw-resize' : 'ew-resize') : connectDots().some(([x, y]) => Math.hypot(ev.clientX - x, ev.clientY - y) <= 8) ? 'crosshair' : 'default';
    }
    if (app.tool === 'eraser' || app.tool === 'precision' || app.tool === 'laser') app.redraw();
    return;
  }
  switch (drag.kind) {
    case 'pan': app.pan(dxs, dys); break;
    case 'move': {
      let dx = wx - drag.wx, dy = wy - drag.wy;
      if (!drag.moved && Math.hypot(dx, dy) * app.cam.zoom < 3) return;
      drag.moved = true;
      const ids = new Set(drag.orig.keys());
      const ob = unionOf([...app.sel].map((id) => drag!.kind === 'move' ? drag.orig.get(id) : undefined).filter(Boolean) as El[]);
      if (ob) {
        if (app.settings.snap) { dx = snap(ob.x + dx) - ob.x; dy = snap(ob.y + dy) - ob.y; }
        const [ax, ay] = alignGuides({ ...ob, x: ob.x + dx, y: ob.y + dy }, ids);
        dx += ax; dy += ay;
      }
      for (const [id, o] of drag.orig) {
        if (o.type === 'line') {
          if (!o.pts) continue;
          app.board.preview(id, { pts: [o.pts[0] + (o.from ? 0 : dx), o.pts[1] + (o.from ? 0 : dy), o.pts[2] + (o.to ? 0 : dx), o.pts[3] + (o.to ? 0 : dy)] });
        } else app.board.preview(id, { x: o.x + dx, y: o.y + dy });
      }
      app.redraw();
      break;
    }
    case 'marquee': {
      drag.x1 = wx; drag.y1 = wy;
      const r = normRect(drag.x0, drag.y0, wx, wy);
      const ids = new Set(drag.base);
      for (const e of app.board.all()) {
        const b = bounds(app.board, e);
        // los marcos solo si quedan enteros adentro; lo demás con tocarlo alcanza
        if (e.type === 'frame' ? contains(r, b) : intersects(r, b)) ids.add(e.id);
      }
      const last = drag.last;
      if (last && last.size === ids.size && [...ids].every((id) => last.has(id))) { app.redraw(); break; }
      drag.last = ids;
      app.select(ids);
      break;
    }
    case 'resize': resizeTo(drag, wx, wy, ev.shiftKey); break;
    case 'create': drag.x1 = snap(wx); drag.y1 = snap(wy);
      if (ev.shiftKey) { const s = Math.max(Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0)); drag.x1 = drag.x0 + Math.sign(drag.x1 - drag.x0 || 1) * s; drag.y1 = drag.y0 + Math.sign(drag.y1 - drag.y0 || 1) * s; }
      app.redraw(); break;
    case 'line': {
      const hit = hitTest(wx, wy, { skipFrames: true, only: (e) => e.type !== 'line' && e.type !== 'stroke' && e.id !== (drag as { from?: string }).from });
      drag.to = hit?.id;
      drag.toAt = hit ? anchorOn(hit, wx, wy) : undefined;
      drag.x1 = wx; drag.y1 = wy;
      if (ev.shiftKey && !hit) {
        const a = Math.round(Math.atan2(wy - drag.y0, wx - drag.x0) / (Math.PI / 4)) * (Math.PI / 4);
        const d = Math.hypot(wx - drag.x0, wy - drag.y0);
        drag.x1 = drag.x0 + Math.cos(a) * d; drag.y1 = drag.y0 + Math.sin(a) * d;
      }
      hover = hit?.id ?? null;
      app.redraw();
      break;
    }
    case 'endpoint': {
      const e = app.board.get(drag.id);
      if (!e) break;
      const hit = hitTest(wx, wy, { skipFrames: true, only: (x) => x.type !== 'line' && x.type !== 'stroke' });
      const p = linePoints(app.board, e);
      if (drag.end === 0) app.board.preview(e.id, { pts: [wx, wy, p[2], p[3]], from: hit?.id, fromAt: hit ? anchorOn(hit, wx, wy) : undefined });
      else app.board.preview(e.id, { pts: [p[0], p[1], wx, wy], to: hit?.id, toAt: hit ? anchorOn(hit, wx, wy) : undefined });
      app.redraw();
      break;
    }
    case 'stroke': {
      // Shift: línea recta desde donde se apretó (o desde el último punto si se aprieta a mitad del trazo).
      // Soltar Shift sigue a mano alzada; volver a apretarlo encadena otra recta.
      if (ev.shiftKey) {
        // el punto de quiebre va repetido para que el suavizado deje la esquina en punta
        if (drag.straight === undefined) { const n = drag.pts.length; drag.pts.push(drag.pts[n - 2], drag.pts[n - 1]); drag.straight = drag.pts.length; }
        drag.pts.length = drag.straight;
        drag.pts.push(wx, wy);
        app.redraw();
        break;
      }
      if (drag.straight !== undefined) { const n = drag.pts.length; drag.pts.push(drag.pts[n - 2], drag.pts[n - 1]); drag.straight = undefined; }
      for (const [x, y] of points(ev)) {
        const last = drag.pts.length - 2;
        if (Math.hypot(x - drag.pts[last], y - drag.pts[last + 1]) * app.cam.zoom >= 1.5) drag.pts.push(x, y);
      }
      app.redraw();
      break;
    }
    case 'erase':
      // se recorre el tramo completo: con el mouse rápido los trazos del medio se salteaban
      for (const [x, y] of points(ev)) {
        const n = Math.max(1, Math.min(200, Math.ceil(Math.hypot(x - drag.x, y - drag.y) * app.cam.zoom / 6)));
        for (let i = 1; i <= n; i++) eraseAt(drag.x + (x - drag.x) * i / n, drag.y + (y - drag.y) * i / n);
        drag.x = x; drag.y = y;
      }
      eraseTrail.push({ x: ev.clientX, y: ev.clientY, t: performance.now() }); app.redraw(); break;
    case 'lasso': for (const p of points(ev)) drag.pts.push(...p); app.redraw(); break;
    case 'laser': laser.push({ x: ev.clientX, y: ev.clientY, t: performance.now() }); app.redraw(); break;
  }
});

/** Posiciones de un movimiento, en el mundo: si la app se atrasó, WebKit junta varias en un solo evento. */
function points(ev: PointerEvent): [number, number][] {
  const all = ev.getCoalescedEvents?.() ?? [];
  return (all.length ? all : [ev]).map((e) => app.toWorld(e.clientX, e.clientY));
}

function unionOf(es: El[]): Rect | null {
  if (!es.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of es) {
    const b = e.type === 'line' && e.pts ? normRect(e.pts[0], e.pts[1], e.pts[2], e.pts[3]) : e;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const UNIFORM = new Set(['sticky', 'image', 'emoji', 'text']);

function resizeTo(d: Extract<Drag, { kind: 'resize' }>, wx: number, wy: number, shift: boolean) {
  const b = d.box;
  const single = d.orig.size === 1 ? [...d.orig.values()][0] : null;
  // los lados (solo textos) cambian el ancho y el texto se reacomoda
  if (d.handle === 'e' || d.handle === 'w') {
    const e = single!;
    const nx = d.handle === 'w' ? Math.min(wx, e.x + e.w - 30) : e.x;
    const nw = d.handle === 'w' ? e.x + e.w - nx : Math.max(30, wx - e.x);
    const cur = app.board.get(e.id)!;
    app.board.preview(e.id, { x: nx, w: nw, h: textHeight({ ...cur, w: nw }) });
    app.redraw();
    return;
  }
  const ax = d.handle.includes('w') ? b.x + b.w : b.x;
  const ay = d.handle.includes('n') ? b.y + b.h : b.y;
  let sx = Math.abs(wx - ax) / Math.max(b.w, 1);
  let sy = Math.abs(wy - ay) / Math.max(b.h, 1);
  const uniform = shift || !single || UNIFORM.has(single.type);
  if (uniform) sx = sy = Math.max(sx, sy);
  sx = Math.max(sx, 8 / Math.max(b.w, 1)); sy = Math.max(sy, 8 / Math.max(b.h, 1));
  const nx = (x: number) => (d.handle.includes('w') ? ax - (ax - x) * sx : ax + (x - ax) * sx);
  const ny = (y: number) => (d.handle.includes('n') ? ay - (ay - y) * sy : ay + (y - ay) * sy);
  for (const [id, o] of d.orig) {
    if (o.type === 'line') {
      if (o.pts) app.board.preview(id, { pts: [nx(o.pts[0]), ny(o.pts[1]), nx(o.pts[2]), ny(o.pts[3])] });
      continue;
    }
    if (o.type === 'comment') continue;
    const x1 = nx(o.x), y1 = ny(o.y), x2 = nx(o.x + o.w), y2 = ny(o.y + o.h);
    const patch: Partial<El> = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
    if (o.type === 'text' || (o.fontSize && o.type !== 'sticky')) patch.fontSize = Math.max(4, Math.round((o.fontSize || 16) * sx * 10) / 10);
    app.board.preview(id, patch);
  }
  app.redraw();
}

canvas.addEventListener('pointerup', endDrag);
// el sistema cortó el gesto: se cierra igual, sin perder lo hecho (después de un pointerup normal ya no hay nada que cerrar)
for (const t of ['pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(t, (ev) => {
  if (drag && ['create', 'line', 'lasso'].includes(drag.kind)) { drag = null; app.redraw(); app.emit('gesture-end'); } else if (drag) endDrag(ev);
});

async function endDrag(ev: PointerEvent) {
  const d = drag;
  drag = null;
  guides = [];
  canvas.style.cursor = spaceDown ? 'grab' : cursorFor();
  if (!d) return;
  app.emit('gesture-end');
  const [wx, wy] = app.toWorld(ev.clientX, ev.clientY);
  switch (d.kind) {
    case 'move': case 'resize': case 'endpoint': case 'erase': commitDrag(); break;
    case 'create': {
      let r = normRect(d.x0, d.y0, d.x1, d.y1);
      if (app.tool === 'text') {
        createText(d.x0, d.y0, r.w > 30 ? r.w : 220);
        app.setToolKeep('select');
        break;
      }
      if (app.tool === 'frame') {
        if (r.w < 10 || r.h < 10) {
          const [fw, fh] = app.framePreset ?? [800, 600];
          r = { x: wx - fw / 2, y: wy - fh / 2, w: fw, h: fh };
        }
        const n = app.board.all().filter((e) => e.type === 'frame').length + 1;
        const id = app.board.add({ type: 'frame', ...r, fill: '#ffffff', text: `Marco ${n}` });
        app.setTool('select');
        app.select([id]);
        break;
      }
      if (r.w < 10 && r.h < 10) r = { x: d.x0 - 75, y: d.y0 - 50, w: 150, h: app.shapeKind === 'ellipse' || app.shapeKind === 'star' || app.shapeKind === 'triangle' ? 150 : 100 };
      const id = app.board.add({ type: 'shape', shape: app.shapeKind, ...r, fill: '#ffffff', stroke: '#1a1a1a', strokeWidth: 2, text: '', align: 'center' });
      app.setTool('select');
      app.select([id]);
      break;
    }
    case 'line': {
      const len = Math.hypot(d.x1 - d.x0, d.y1 - d.y0) * app.cam.zoom;
      if (len < 6 && !d.to) {
        if (d.from) break; // clic suelto en un punto azul
        // clic sin arrastrar: línea de 150 px
        d.x1 = d.x0 + 150; d.y1 = d.y0;
      }
      const id = app.board.add({ type: 'line', x: 0, y: 0, w: 0, h: 0, pts: [d.x0, d.y0, d.x1, d.y1], from: d.from, fromAt: d.fromAt, to: d.to, toAt: d.toAt, ...lineStyle() });
      hover = null;
      if (app.tool !== 'line') {
        // desde un punto azul: si se suelta en el vacío, se crea una copia conectada (como Miro)
        if (!d.to && d.from) {
          const src = app.board.get(d.from)!;
          if (src.type === 'sticky' || src.type === 'shape') {
            const nid = app.board.add({ ...src, id: undefined, z: undefined, x: d.x1 - src.w / 2, y: d.y1 - src.h / 2, text: '' } as unknown as El);
            app.board.update(id, { to: nid, toAt: undefined });
            app.select([nid]);
            startEdit(nid);
            break;
          }
        }
      }
      app.select([id]);
      break;
    }
    case 'stroke': await finishStroke(d.pts); break;
    case 'lasso': {
      const ids: string[] = [];
      for (const e of app.board.all()) {
        const b = bounds(app.board, e);
        if (pointInPoly(b.x + b.w / 2, b.y + b.h / 2, d.pts)) ids.push(e.id);
      }
      app.setTool('select');
      app.select(ids);
      break;
    }
  }
  app.redraw();
}

canvas.addEventListener('dblclick', (ev) => {
  if (app.tool !== 'select') return;
  const [wx, wy] = app.toWorld(ev.clientX, ev.clientY);
  const hit = hitTest(wx, wy);
  if (hit && !hit.locked) {
    if (['sticky', 'text', 'shape', 'frame', 'line'].includes(hit.type)) startEdit(hit.id);
    else if (hit.type === 'comment') app.emit('open-comment');
    return;
  }
  // doble clic en el vacío: nota nueva (más rápido que Miro)
  if (!hit) createSticky(wx, wy);
});

canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());

// --- rueda: zoom / desplazamiento ---------------------------------------

let trackpadSeen = false;
canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  lastWheel = performance.now();
  const mode = app.settings.input;
  if (mode === 'auto' && (Math.abs(ev.deltaX) > 0 || (ev.deltaMode === 0 && Math.abs(ev.deltaY) < 40 && !Number.isInteger(ev.deltaY)))) trackpadSeen = true;
  const trackpad = mode === 'trackpad' || (mode === 'auto' && trackpadSeen);
  if (ev.ctrlKey || ev.metaKey || !trackpad) {
    const k = ev.deltaMode === 1 ? 0.05 : 0.0018;
    app.zoomAt(ev.clientX, ev.clientY, app.cam.zoom * Math.exp(-ev.deltaY * k * (ev.ctrlKey && trackpad ? 2.5 : 1)));
  } else if (ev.shiftKey) app.pan(-ev.deltaY, 0);
  else app.pan(-ev.deltaX, -ev.deltaY);
}, { passive: false });

/** Duplica elementos con un corrimiento; devuelve los ids nuevos. */
export function duplicate(ids: string[], offset = 20): string[] {
  const map = new Map<string, string>();
  const out: string[] = [];
  app.board.transact(() => {
    const els = ids.map((id) => app.board.get(id)).filter((e): e is El => !!e);
    for (const e of els) map.set(e.id, uid());
    for (const e of els) {
      const c: El = { ...e, id: map.get(e.id)!, x: e.x + offset, y: e.y + offset };
      if (e.type === 'line') {
        c.from = e.from && map.get(e.from); c.to = e.to && map.get(e.to);
        const p = linePoints(app.board, e);
        c.pts = [p[0] + offset, p[1] + offset, p[2] + offset, p[3] + offset];
        if (!c.from) delete c.from;
        if (!c.to) delete c.to;
      }
      out.push(app.board.add({ ...c, z: undefined }));
    }
  });
  return out;
}

declare module './app' {
  interface App { setToolKeep(t: import('./app').Tool): void }
}
/** Vuelve a seleccionar sin perder la selección recién creada. */
app.setToolKeep = function (t) {
  this.tool = t;
  this.emit('tool');
};
