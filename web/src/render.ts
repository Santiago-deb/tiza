// Dibujo del tablero en Canvas2D. Se usa para la pantalla y para exportar.
import { app } from './app';
import { bounds, intersects, linePoints, opaque, type Board, type El, type Lookup, type Rect, type ShapeKind } from './model';

export const FONT_FALLBACK = 'system-ui, "Noto Sans", "Segoe UI", sans-serif';

export function fontOf(e: El, size: number): string {
  return `${e.italic ? 'italic ' : ''}${e.bold ? 700 : 400} ${size}px "${e.font ?? 'Noto Sans'}", ${FONT_FALLBACK}`;
}

// --- tinta según el fondo --------------------------------------------------
// Sobre un fondo oscuro, los textos, líneas y trazos negros (o grises oscuros) se dibujan claros. Es solo al
// dibujar: el archivo guarda el color original. Encima de una nota, forma o marco claros siguen negros.

let paper = '#f2f2f2';          // fondo con el que se está dibujando
let paperDark = false;
// lo que puede tapar el fondo, de abajo hacia arriba (se arma si hace falta; vale para una `surfaceVersion`)
let surfaces: { e: El; dark: boolean }[] = [];
let surfacesVersion = -1;
let surfacesOf: Board | null = null;

const rgb = (c: string): [number, number, number] | null => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (!m) return null;
  const s = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
  const n = parseInt(s, 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const isDark = (c: string) => { const v = rgb(c); return !!v && (v[0] * 299 + v[1] * 587 + v[2] * 114) / 1000 < 100; };

/** Negro → casi blanco, gris oscuro → gris claro; los demás colores no cambian. */
function flip(c: string): string {
  let f = flips.get(c);
  if (f === undefined) {
    const v = rgb(c);
    f = !v || Math.max(...v) - Math.min(...v) > 24 || Math.max(...v) > 110 ? c : '#' + v.map((x) => (255 - x).toString(16).padStart(2, '0')).join('');
    flips.set(c, f);
  }
  return f;
}
const flips = new Map<string, string>();

/** Fondo para los próximos dibujos. */
export function setPaper(b: Board, bg: string) {
  if (bg !== paper) { paper = bg; paperDark = isDark(bg); }
  surfacesOf = b;
}

/** ¿Ese punto, justo debajo de `e`, es oscuro? */
function darkUnder(e: Pick<El, 'id' | 'z'>, x: number, y: number): boolean {
  const b = surfacesOf ?? app.board;
  if (surfacesVersion !== b.surfaceVersion) {
    surfaces = b.all().filter(opaque).map((s) => ({ e: s, dark: s.type !== 'image' && isDark(s.fill ?? '#ffffff') }));
    surfacesVersion = b.surfaceVersion;
  }
  for (let i = surfaces.length - 1; i >= 0; i--) {
    const s = surfaces[i].e;
    if (s.id === e.id || x < s.x || y < s.y || x > s.x + s.w || y > s.y + s.h) continue;
    if (s.type !== 'frame' && s.z > e.z) continue;
    return surfaces[i].dark;
  }
  return true;
}

/** Color con el que se dibuja la tinta `c` de `e`, mirando qué hay debajo en la mayoría de `pts` ([x, y, …]). */
export function inkOn(e: Pick<El, 'id' | 'z'>, c: string, pts: number[]): string {
  if (!paperDark || flip(c) === c) return c;
  let dark = 0;
  for (let i = 0; i < pts.length; i += 2) if (darkUnder(e, pts[i], pts[i + 1])) dark++;
  return dark * 2 > pts.length / 2 ? flip(c) : c;
}

// La tinta depende del elemento y de lo que tiene debajo: se recuerda hasta que cambie uno u otro
// (Board.get entrega un objeto nuevo cuando el elemento cambia). Las líneas no van acá: siguen a otros elementos.
const inks = new WeakMap<El, { v: number; m: Map<string, string> }>();
function remember(e: El, key: string, make: () => string): string {
  const v = (surfacesOf ?? app.board).surfaceVersion;
  let c = inks.get(e);
  if (!c || c.v !== v) inks.set(e, c = { v, m: new Map() });
  let r = c.m.get(key);
  if (r === undefined) c.m.set(key, r = make());
  return r;
}
/** Como `inkOn`, con memoria. */
function ink(e: El, c: string, pts: () => number[]): string {
  return !paperDark || flip(c) === c ? c : remember(e, c, () => inkOn(e, c, pts()));
}

const center = (e: El) => [e.x + e.w / 2, e.y + e.h / 2];
/** Hasta 5 puntos repartidos a lo largo de un recorrido. */
function along(p: readonly number[]): number[] {
  const n = p.length / 2;
  if (n === 2) return [0.1, 0.3, 0.5, 0.7, 0.9].flatMap((t) => [p[0] + (p[2] - p[0]) * t, p[1] + (p[3] - p[1]) * t]);
  return [0.1, 0.3, 0.5, 0.7, 0.9].flatMap((t) => { const i = Math.min(n - 1, Math.floor(t * n)) * 2; return [p[i], p[i + 1]]; });
}

/** Color de lo que se está por dibujar en un punto (encima de todo). */
export const inkAt = (c: string, x: number, y: number) => inkOn({ id: '_', z: Infinity }, c, [x, y]);
/** ¿El tablero se ve oscuro en ese punto? */
export const darkAt = (x: number, y: number) => paperDark && darkUnder({ id: '_', z: Infinity }, x, y);

/** Color del texto de un elemento (también para el editor). */
export function textColor(e: El): string {
  if (e.type === 'sticky') return e.color ?? (e.fill === '#1f1f1f' ? '#ffffff' : '#1a1a1a');
  const c = e.color ?? '#1a1a1a';
  return opaque(e) || e.highlight ? c : ink(e, c, () => center(e));
}

// --- texto ---------------------------------------------------------------

const measureCtx = document.createElement('canvas').getContext('2d')!;
const wrapCache = new Map<string, string[]>();

export function wrap(text: string, font: string, maxW: number): string[] {
  const key = `${font}|${maxW | 0}|${text}`;
  const hit = wrapCache.get(key);
  if (hit) return hit;
  measureCtx.font = font;
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const test = line + w;
      if (measureCtx.measureText(test).width <= maxW || !line) {
        // palabra más larga que el ancho: se corta por letras
        if (!line && measureCtx.measureText(w).width > maxW && w.trim()) {
          let chunk = '';
          for (const ch of w) {
            if (measureCtx.measureText(chunk + ch).width > maxW && chunk) { out.push(chunk); chunk = ''; }
            chunk += ch;
          }
          line = chunk;
        } else line = test;
      } else {
        out.push(line.trimEnd());
        line = w.trimStart();
      }
    }
    out.push(line.trimEnd());
  }
  if (wrapCache.size > 30000) wrapCache.clear();
  wrapCache.set(key, out);
  return out;
}

export function textWidth(text: string, font: string): number {
  measureCtx.font = font;
  return Math.max(...text.split('\n').map((l) => measureCtx.measureText(l).width), 0);
}

const autoCache = new Map<string, number>();

/** Tamaño de letra automático de las notas: el mayor que entra. */
export function autoSize(e: El, maxW: number, maxH: number): number {
  const text = e.text ?? '';
  const key = `${text}|${maxW | 0}|${maxH | 0}|${e.bold}|${e.font}|${e.list}`;
  const c = autoCache.get(key);
  if (c) return c;
  let size = 48;
  const lh = e.lineHeight ?? 1.3;
  const words = listify(e, text).split(/\s+/).filter(Boolean);
  while (size > 6) {
    const f = fontOf(e, size);
    const lines = wrap(listify(e, text), f, maxW);
    // que ninguna palabra quede cortada al medio ("Compr / ar")
    if (lines.length * size * lh <= maxH && lines.every((l) => textWidth(l, f) <= maxW) && words.every((w) => textWidth(w, f) <= maxW)) break;
    size -= size > 20 ? 2 : 1;
  }
  if (autoCache.size > 30000) autoCache.clear();
  autoCache.set(key, size);
  return size;
}

function listify(e: El, t: string) {
  return e.list ? t.split('\n').map((l) => '•  ' + l).join('\n') : t;
}

export const TEXT_PAD = 8;

export function textSize(e: El): number {
  if (e.type === 'sticky' && !e.fontSize) return autoSize(e, e.w - 24, e.h - 24);
  return e.fontSize || (e.type === 'text' ? 16 : 14);
}

/** Alto que necesita un texto para su ancho (los textos crecen hacia abajo). */
export function textHeight(e: El): number {
  const size = textSize(e);
  const lines = wrap(listify(e, e.text || ' '), fontOf(e, size), Math.max(10, e.w - TEXT_PAD * 2));
  return Math.ceil(lines.length * size * (e.lineHeight ?? 1.4) + TEXT_PAD * 2);
}

// Tamaño, fuente y renglones de cada texto, hasta que el elemento cambie.
const layouts = new WeakMap<El, { size: number; font: string; maxW: number; lines: string[] }>();
function layout(e: El, maxW: number) {
  let l = layouts.get(e);
  if (!l || l.maxW !== maxW) {
    const size = textSize(e), font = fontOf(e, size);
    layouts.set(e, l = { size, font, maxW, lines: wrap(listify(e, e.text ?? ''), font, maxW) });
  }
  return l;
}

let currentZoom = 1;

// Zoom en movimiento: cada escala nueva obliga a generar todas las letras otra vez (era el 70 % del cuadro). Mientras dura el
// gesto se dibujan desde una letra única de 32 px con escalas fijas de a 3 %, que se repiten y ya están hechas: salen igual de
// nítidas, con un error de hasta 1,5 % en el ancho. Al frenar, la foto se repinta exacta (photo.ts).
let base: { a: number; e: number; f: number } | null = null; // transformación del lienzo mientras se dibuja así
const STEP = Math.log(1.03);
const quicks = new WeakMap<El, { font: string; k: number }>();
/** Fuente de 32 px del elemento y escala que le da el ancho real al renglón más largo. */
function quickFont(e: El, font: string, size: number, lines: string[]) {
  let q = quicks.get(e);
  if (!q) {
    const f = fontOf(e, 32), long = lines.reduce((a, l) => (l.length > a.length ? l : a), '');
    const w = textWidth(long, f);
    quicks.set(e, q = { font: f, k: w ? textWidth(long, font) / w : size / 32 });
  }
  return q;
}
/** Textos dibujados en la última pasada completa. */
export let textsDrawn = 0;

function drawText(ctx: CanvasRenderingContext2D, e: El, box: Rect, pad: number, defaultV: 'top' | 'middle') {
  const text = e.text;
  if (!text || app.editing === e.id) return;
  if ((e.fontSize || 14) * currentZoom < 2) {
    ctx.fillStyle = isDark(textColor(e)) ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.2)';
    ctx.fillRect(box.x + pad, box.y + box.h / 2 - box.h * 0.06, Math.max(4, box.w - pad * 2), box.h * 0.12);
    return;
  }
  const { size, font, lines } = layout(e, Math.max(10, box.w - pad * 2));
  const lh = size * (e.lineHeight ?? (e.type === 'text' ? 1.4 : 1.3));
  const total = lines.length * lh;
  const v = e.valign ?? defaultV;
  let y = box.y + pad + (v === 'middle' ? (box.h - pad * 2 - total) / 2 : v === 'bottom' ? box.h - pad * 2 - total : 0);
  const align = e.align ?? (e.type === 'text' ? 'left' : 'center');
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  const x = align === 'left' ? box.x + pad : align === 'right' ? box.x + box.w - pad : box.x + box.w / 2;
  const color = textColor(e);
  const clip = e.type !== 'text', measure = !!(e.highlight || e.underline || e.strike);
  if (clip) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
  }
  textsDrawn++;
  if (base && !measure) {
    const s = base.a, q = quickFont(e, font, size, lines);
    const k = Math.fround(Math.exp(Math.round(Math.log(q.k * s) / STEP) * STEP));
    ctx.font = q.font;
    ctx.fillStyle = color;
    for (const line of lines) {
      ctx.setTransform(k, 0, 0, k, x * s + base.e, (y + lh / 2) * s + base.f);
      ctx.fillText(line, 0, 0);
      y += lh;
    }
    ctx.setTransform(s, 0, 0, s, base.e, base.f);
    if (clip) ctx.restore();
    return;
  }
  ctx.font = font;
  for (const line of lines) {
    const lw = measure ? ctx.measureText(line).width : 0;
    const lx = align === 'left' ? x : align === 'right' ? x - lw : x - lw / 2;
    if (e.highlight && line) {
      ctx.fillStyle = e.highlight;
      ctx.fillRect(lx - 1, y, lw + 2, lh);
    }
    ctx.fillStyle = color;
    ctx.fillText(line, x, y + lh / 2);
    if (e.underline || e.strike) {
      ctx.fillRect(lx, e.strike ? y + lh / 2 : y + lh / 2 + size * 0.55, lw, Math.max(1, size / 14));
    }
    y += lh;
  }
  if (clip) ctx.restore();
}

// --- formas --------------------------------------------------------------

export function shapePath(ctx: CanvasRenderingContext2D | Path2D, kind: ShapeKind, x: number, y: number, w: number, h: number) {
  const p = ctx;
  const poly = (pts: [number, number][]) => {
    p.moveTo(x + pts[0][0] * w, y + pts[0][1] * h);
    for (const [a, b] of pts.slice(1)) p.lineTo(x + a * w, y + b * h);
    p.closePath();
  };
  switch (kind) {
    case 'ellipse': p.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'round': p.roundRect(x, y, w, h, Math.min(w, h) * 0.18); break;
    case 'diamond': poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]); break;
    case 'triangle': poly([[0.5, 0], [1, 1], [0, 1]]); break;
    case 'parallelogram': poly([[0.22, 0], [1, 0], [0.78, 1], [0, 1]]); break;
    case 'trapezoid': poly([[0.2, 0], [0.8, 0], [1, 1], [0, 1]]); break;
    case 'hexagon': poly([[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]); break;
    case 'pentagon': poly([[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]]); break;
    case 'octagon': poly([[0.3, 0], [0.7, 0], [1, 0.3], [1, 0.7], [0.7, 1], [0.3, 1], [0, 0.7], [0, 0.3]]); break;
    case 'arrow': poly([[0, 0.25], [0.6, 0.25], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.75], [0, 0.75]]); break;
    case 'cross': poly([[0.33, 0], [0.67, 0], [0.67, 0.33], [1, 0.33], [1, 0.67], [0.67, 0.67], [0.67, 1], [0.33, 1], [0.33, 0.67], [0, 0.67], [0, 0.33], [0.33, 0.33]]); break;
    case 'bubble': {
      const r = Math.min(w, h) * 0.12, bh = h * 0.8;
      p.moveTo(x + r, y);
      p.arcTo(x + w, y, x + w, y + bh, r);
      p.arcTo(x + w, y + bh, x, y + bh, r);
      p.lineTo(x + w * 0.35, y + bh);
      p.lineTo(x + w * 0.18, y + h);
      p.lineTo(x + w * 0.2, y + bh);
      p.arcTo(x, y + bh, x, y, r);
      p.arcTo(x, y, x + w, y, r);
      p.closePath();
      break;
    }
    case 'star': {
      const cx = x + w / 2, cy = y + h / 2;
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 0.4 : 1;
        const px = cx + Math.cos(a) * (w / 2) * r, py = cy + Math.sin(a) * (h / 2) * r * 1.05 + h * 0.03;
        if (i) p.lineTo(px, py); else p.moveTo(px, py);
      }
      p.closePath();
      break;
    }
    case 'cylinder': {
      const ry = Math.min(h * 0.12, w * 0.25);
      p.moveTo(x, y + ry);
      p.ellipse(x + w / 2, y + ry, w / 2, ry, 0, Math.PI, 0, false);
      p.lineTo(x + w, y + h - ry);
      p.ellipse(x + w / 2, y + h - ry, w / 2, ry, 0, 0, Math.PI, false);
      p.closePath();
      p.moveTo(x + w, y + ry);
      p.ellipse(x + w / 2, y + ry, w / 2, ry, 0, 0, Math.PI, false);
      break;
    }
    case 'cloud': {
      const bumps: [number, number, number][] = [[0.25, 0.55, 0.22], [0.42, 0.35, 0.24], [0.65, 0.38, 0.22], [0.8, 0.58, 0.18], [0.55, 0.68, 0.22], [0.3, 0.7, 0.18]];
      for (const [bx, by, br] of bumps) {
        p.moveTo(x + (bx + br) * w, y + by * h);
        p.ellipse(x + bx * w, y + by * h, br * w, br * h * 1.2, 0, 0, Math.PI * 2);
      }
      break;
    }
    default: p.rect(x, y, w, h);
  }
}

function dash(ctx: CanvasRenderingContext2D, style: El['strokeStyle'], width: number) {
  ctx.setLineDash(style === 'dashed' ? [width * 4, width * 3] : style === 'dotted' ? [width, width * 2] : []);
}

function withAlpha(color: string, a: number | undefined): string {
  if (a === undefined || a >= 1 || !color.startsWith('#') || color.length !== 7) return color;
  return color + Math.round(Math.max(0, a) * 255).toString(16).padStart(2, '0');
}

// --- líneas --------------------------------------------------------------

/** Puntos de la ruta de un conector (recto, en codo o curvo). */
export function routePoints(b: Lookup, e: El): number[] {
  const [x1, y1, x2, y2] = linePoints(b, e);
  if (e.route === 'elbow') {
    const horizontal = Math.abs(x2 - x1) >= Math.abs(y2 - y1);
    if (horizontal) { const mx = (x1 + x2) / 2; return [x1, y1, mx, y1, mx, y2, x2, y2]; }
    const my = (y1 + y2) / 2;
    return [x1, y1, x1, my, x2, my, x2, y2];
  }
  return [x1, y1, x2, y2];
}

function arrowHead(ctx: CanvasRenderingContext2D, x: number, y: number, fx: number, fy: number, size: number, cap: El['endCap']) {
  if (!cap || cap === 'none') return;
  const a = Math.atan2(y - fy, x - fx);
  ctx.save();
  ctx.setLineDash([]);
  ctx.beginPath();
  if (cap === 'dot') {
    ctx.arc(x, y, size * 0.4, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.moveTo(x - Math.cos(a - 0.45) * size, y - Math.sin(a - 0.45) * size);
    ctx.lineTo(x, y);
    ctx.lineTo(x - Math.cos(a + 0.45) * size, y - Math.sin(a + 0.45) * size);
    ctx.stroke();
  }
  ctx.restore();
}

function drawLine(ctx: CanvasRenderingContext2D, b: Board, e: El) {
  const p = routePoints(b, e);
  const w = e.strokeWidth ?? 2;
  ctx.strokeStyle = ctx.fillStyle = withAlpha(inkOn(e, e.stroke ?? '#1a1a1a', along(p)), e.strokeOpacity);
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  dash(ctx, e.strokeStyle, w);
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  const n = p.length;
  if (e.route === 'curve') {
    const [x1, y1, x2, y2] = p;
    const dx = (x2 - x1) * 0.5;
    ctx.bezierCurveTo(x1 + dx, y1, x2 - dx, y2, x2, y2);
  } else for (let i = 2; i < n; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.stroke();
  const head = 8 + w * 2.5;
  if (e.route === 'curve') {
    arrowHead(ctx, p[2], p[3], p[2] - (p[2] - p[0]) * 0.5, p[3], head, e.endCap);
    arrowHead(ctx, p[0], p[1], p[0] + (p[2] - p[0]) * 0.5, p[1], head, e.startCap);
  } else {
    arrowHead(ctx, p[n - 2], p[n - 1], p[n - 4], p[n - 3], head, e.endCap);
    arrowHead(ctx, p[0], p[1], p[2], p[3], head, e.startCap);
  }
  if (e.text) {
    const mx = (p[0] + p[n - 2]) / 2, my = (p[1] + p[n - 1]) / 2;
    const size = e.fontSize || 14;
    ctx.font = fontOf(e, size);
    const tw = ctx.measureText(e.text).width;
    ctx.fillStyle = paper;
    ctx.fillRect(mx - tw / 2 - 4, my - size * 0.7, tw + 8, size * 1.4);
    ctx.fillStyle = paperDark ? flip(e.color ?? '#1a1a1a') : e.color ?? '#1a1a1a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(e.text, mx, my);
  }
  ctx.setLineDash([]);
}

// --- trazos a mano -------------------------------------------------------

const strokes = new WeakMap<El, { pts: number[]; path?: Path2D }>();
function strokeData(e: El) {
  let d = strokes.get(e);
  if (!d) {
    const p = e.pts ?? [];
    const sx = e.w0 ? e.w / e.w0 : 1, sy = e.h0 ? e.h / e.h0 : 1;
    const pts = new Array<number>(p.length);
    for (let i = 0; i < p.length; i += 2) {
      pts[i] = e.x + p[i] * sx;
      pts[i + 1] = e.y + p[i + 1] * sy;
    }
    strokes.set(e, d = { pts });
  }
  return d;
}

/** Puntos de un trazo en el mundo. Es la copia guardada: no modificarla. */
export const strokeWorldPoints = (e: El): readonly number[] => strokeData(e).pts;

function trace(ctx: CanvasRenderingContext2D | Path2D, p: readonly number[]) {
  if (p.length < 4) {
    ctx.arc(p[0], p[1], 0.01, 0, Math.PI * 2);
    return;
  }
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length - 2; i += 2) {
    ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
  }
  ctx.lineTo(p[p.length - 2], p[p.length - 1]);
}

export function smoothPath(ctx: CanvasRenderingContext2D, p: readonly number[]) {
  ctx.beginPath();
  trace(ctx, p);
}

function drawStroke(ctx: CanvasRenderingContext2D, e: El) {
  const d = strokeData(e);
  // el recorrido se guarda: WebKit reutiliza lo ya calculado solo si es el mismo objeto
  if (!d.path) trace(d.path = new Path2D(), d.pts);
  if (e.highlighter) {
    // «multiply» sobre oscuro no se ve
    const dark = paperDark && !!remember(e, 'resaltador', () => {
      const a = along(d.pts);
      return a.filter((_, i) => i % 2 === 0 && darkUnder(e, a[i], a[i + 1])).length > 2 ? '1' : '';
    });
    ctx.save();
    ctx.globalAlpha = 0.4;
    ctx.globalCompositeOperation = dark ? 'screen' : 'multiply';
  }
  ctx.strokeStyle = ink(e, e.stroke ?? '#1a1a1a', () => along(d.pts));
  ctx.lineWidth = e.strokeWidth ?? 2;
  ctx.lineCap = e.highlighter ? 'square' : 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(d.path);
  if (e.highlighter) ctx.restore();
}

// --- imágenes ------------------------------------------------------------

const images = new Map<string, ImageBitmap | 'loading' | 'error'>();
/** Sube cuando termina de cargar una imagen (hay que volver a dibujar). */
export let imagesVersion = 0;

export function imageFor(b: Board, asset: string | undefined): ImageBitmap | null {
  if (!asset) return null;
  const c = images.get(asset);
  if (c && c !== 'loading' && c !== 'error') return c;
  if (!c) {
    const bytes = b.assets.get(asset);
    if (!bytes) return null;
    images.set(asset, 'loading');
    createImageBitmap(new Blob([bytes as BlobPart]))
      .then((bmp) => { images.set(asset, bmp); imagesVersion++; app.redraw(); })
      .catch(() => images.set(asset, 'error'));
  }
  return null;
}

let titles = true; // el minimapa va sin títulos de marcos

/** Recorta con «…» lo que no entra en `w` (con la fuente ya puesta en `ctx`). */
function fit(ctx: CanvasRenderingContext2D, text: string, w: number): string {
  if (ctx.measureText(text).width <= w) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + '…').width <= w) lo = mid; else hi = mid - 1;
  }
  return lo ? text.slice(0, lo).trimEnd() + '…' : '';
}

// --- elementos -----------------------------------------------------------

const ICON_COMMENT = new Path2D('M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z');

export function drawElement(ctx: CanvasRenderingContext2D, b: Board, e: El, zoom: number) {
  currentZoom = zoom;
  // nada se hereda del elemento anterior: si no, repintar una zona daría distinto que repintar todo
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (e.type) {
    case 'sticky': {
      // de lejos: solo el color y una marca si tiene texto (no se mide nada)
      if (e.w * zoom < 48) {
        ctx.fillStyle = e.fill ?? '#fff9b1';
        ctx.fillRect(e.x, e.y, e.w, e.h);
        if (e.text) { ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fillRect(e.x + e.w * 0.2, e.y + e.h * 0.42, e.w * 0.6, e.h * 0.16); }
        break;
      }
      ctx.save();
      if (zoom > 0.3) {
        ctx.shadowColor = 'rgba(0,0,0,0.16)';
        ctx.shadowBlur = 6 * zoom;
        ctx.shadowOffsetY = 2 * zoom;
      }
      ctx.fillStyle = e.fill ?? '#fff9b1';
      ctx.fillRect(e.x, e.y, e.w, e.h);
      ctx.restore();
      if (zoom * textSize(e) > 2.5) drawText(ctx, e, e, 12, 'middle');
      else if (e.text) { ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(e.x + e.w * 0.2, e.y + e.h * 0.4, e.w * 0.6, e.h * 0.2); }
      break;
    }
    case 'text': {
      if (e.fill && e.fill !== 'transparent') { ctx.fillStyle = withAlpha(e.fill, e.fillOpacity); ctx.fillRect(e.x, e.y, e.w, e.h); }
      if (e.stroke && e.stroke !== 'transparent' && (e.strokeWidth ?? 0) > 0) {
        ctx.strokeStyle = withAlpha(opaque(e) ? e.stroke : ink(e, e.stroke, () => center(e)), e.strokeOpacity);
        ctx.lineWidth = e.strokeWidth!;
        dash(ctx, e.strokeStyle, e.strokeWidth!);
        ctx.strokeRect(e.x, e.y, e.w, e.h);
        ctx.setLineDash([]);
      }
      drawText(ctx, e, e, TEXT_PAD, 'top');
      break;
    }
    case 'shape': {
      ctx.beginPath();
      shapePath(ctx, e.shape ?? 'rect', e.x, e.y, e.w, e.h);
      if (e.fill && e.fill !== 'transparent') { ctx.fillStyle = withAlpha(e.fill, e.fillOpacity); ctx.fill(); }
      const sw = e.strokeWidth ?? 2;
      if (sw > 0 && e.stroke !== 'transparent') {
        ctx.strokeStyle = withAlpha(opaque(e) ? e.stroke ?? '#1a1a1a' : ink(e, e.stroke ?? '#1a1a1a', () => center(e)), e.strokeOpacity);
        ctx.lineWidth = sw;
        ctx.lineJoin = 'round';
        dash(ctx, e.strokeStyle, sw);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const inset = e.shape === 'diamond' || e.shape === 'ellipse' || e.shape === 'triangle' ? 0.15 : 0;
      drawText(ctx, e, { x: e.x + e.w * inset, y: e.y + e.h * (e.shape === 'triangle' ? 0.35 : inset), w: e.w * (1 - inset * 2), h: e.h * (1 - inset * 2 - (e.shape === 'triangle' ? 0.2 : 0)) }, 10, 'middle');
      break;
    }
    case 'line': drawLine(ctx, b, e); break;
    case 'stroke': drawStroke(ctx, e); break;
    case 'frame': {
      ctx.fillStyle = e.fill ?? '#ffffff';
      ctx.fillRect(e.x, e.y, e.w, e.h);
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 1 / zoom;
      ctx.strokeRect(e.x, e.y, e.w, e.h);
      // el título mide siempre 13 px en pantalla: se recorta al ancho del marco, y si el marco es muy chico no va
      // (si no, de lejos y en el minimapa los títulos se encimaban)
      if (!titles || e.w * zoom < 34) break;
      const size = 13 / zoom;
      ctx.font = `500 ${size}px ${FONT_FALLBACK}`;
      ctx.fillStyle = paperDark ? '#b8b8bd' : '#5a5a5a';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(fit(ctx, e.text || 'Marco', e.w), e.x, e.y - 5 / zoom);
      break;
    }
    case 'image': {
      const img = imageFor(b, e.asset);
      if (img) ctx.drawImage(img, e.x, e.y, e.w, e.h);
      else { ctx.fillStyle = 'rgba(0,0,0,0.06)'; ctx.fillRect(e.x, e.y, e.w, e.h); }
      break;
    }
    case 'emoji': {
      ctx.font = `${e.h * 0.85}px "Noto Color Emoji", "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.text ?? '🙂', e.x + e.w / 2, e.y + e.h / 2 + e.h * 0.05);
      break;
    }
    case 'comment': {
      if (!app.settings.comments) break;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.scale(1.3 / zoom, 1.3 / zoom);
      ctx.translate(0, -24);
      ctx.fillStyle = e.resolved ? '#9e9e9e' : '#ffd02f';
      ctx.strokeStyle = '#1a1a1a';
      ctx.lineWidth = 1.5;
      ctx.fill(ICON_COMMENT);
      ctx.stroke(ICON_COMMENT);
      let n = 0;
      try { n = (JSON.parse(e.thread ?? '[]') as unknown[]).length; } catch { /* hilo vacío */ }
      ctx.fillStyle = '#1a1a1a';
      ctx.font = `700 10px ${FONT_FALLBACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(n || ''), 12, 11);
      ctx.restore();
      break;
    }
  }
}

// Lugar que ocupa de verdad cada elemento al dibujarse: flechas, etiquetas, títulos, sombras y textos que se pasan de su caja.
const paints = new WeakMap<El, Rect>();
export function paintBounds(b: Lookup, e: El, zoom: number): Rect {
  return inflate(paintBox(b, e, zoom), 2 / zoom); // 2 px más, por el suavizado de los bordes
}
function paintBox(b: Lookup, e: El, zoom: number): Rect {
  if (e.type === 'line' || e.type === 'frame' || e.type === 'comment') return computePaint(b, e, zoom); // siguen a otros o miden fijo en pantalla
  let r = paints.get(e);
  if (!r) paints.set(e, r = computePaint(b, e, zoom));
  return r;
}

function computePaint(b: Lookup, e: El, zoom: number): Rect {
  switch (e.type) {
    case 'line': {
      const p = linePoints(b, e), w = e.strokeWidth ?? 2;
      let r = inflate({ x: Math.min(p[0], p[2]), y: Math.min(p[1], p[3]), w: Math.abs(p[2] - p[0]), h: Math.abs(p[3] - p[1]) }, 8 + w * 4);
      if (e.text) {
        const size = e.fontSize || 14, tw = textWidth(e.text, fontOf(e, size)) + 8;
        const x0 = Math.min(r.x, (p[0] + p[2] - tw) / 2), x1 = Math.max(r.x + r.w, (p[0] + p[2] + tw) / 2);
        r = inflate({ x: x0, y: r.y, w: x1 - x0, h: r.h }, size);
      }
      return r;
    }
    case 'stroke': return inflate(e, (e.strokeWidth ?? 2) + 1);
    case 'frame': return { x: e.x - 1 / zoom, y: e.y - 28 / zoom, w: e.w + 2 / zoom, h: e.h + 29 / zoom };
    case 'comment': return { x: e.x - 2 / zoom, y: e.y - 34 / zoom, w: 36 / zoom, h: 38 / zoom };
    case 'sticky': return inflate(e, 14);
    case 'emoji': return inflate(e, e.h * 0.4);
    case 'shape': return inflate(e, (e.strokeWidth ?? 2) + Math.abs(e.h) * 0.1);
    case 'text': {
      const { size, lines } = layout(e, Math.max(10, e.w - TEXT_PAD * 2));
      const over = Math.max(0, lines.length * size * (e.lineHeight ?? 1.4) + TEXT_PAD * 2 - e.h);
      return inflate({ x: e.x, y: e.y - over, w: e.w, h: e.h + over * 2 }, (e.strokeWidth ?? 0) + size);
    }
    default: return e;
  }
}

/** Dibuja todos los elementos visibles en `view` (null = todos). `bg`: el fondo sobre el que se dibuja. `quick`: letras escalonadas (zoom en movimiento). */
export function drawBoard(ctx: CanvasRenderingContext2D, b: Board, view: Rect | null, zoom: number, els: El[] = b.all(), bg = app.bg, frameTitles = true, quick = false) {
  setPaper(b, bg);
  const m = quick ? ctx.getTransform() : null;
  base = m && { a: m.a, e: m.e, f: m.f };
  textsDrawn = 0;
  titles = frameTitles;
  const near = view && inflate(view, 2 / zoom);
  // en movimiento, los trazos seguidos de igual color y grosor se dibujan juntos
  let batch = '', n = 0;
  const flush = () => { if (n) ctx.stroke(); n = 0; batch = ''; };
  for (const e of els) {
    if (near && !intersects(near, paintBox(b, e, zoom))) continue;
    if (quick && e.type === 'stroke' && !e.highlighter) {
      const { pts } = strokeData(e), c = ink(e, e.stroke ?? '#1a1a1a', () => along(pts)), w = e.strokeWidth ?? 2, k = c + w;
      if (k !== batch || n >= 40) {
        flush();
        batch = k;
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
      }
      if (pts.length < 4) ctx.moveTo(pts[0] + 0.01, pts[1]);
      trace(ctx, pts);
      n++;
      continue;
    }
    flush();
    drawElement(ctx, b, e, zoom);
  }
  flush();
  base = null;
  titles = true;
}

export function inflate(r: Rect, d: number): Rect {
  return { x: r.x - d, y: r.y - d, w: r.w + d * 2, h: r.h + d * 2 };
}
