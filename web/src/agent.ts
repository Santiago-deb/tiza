// Asistentes conectados por MCP (Claude, Codex, …): cursores con nombre que siguen al usuario,
// herramientas que actúan sobre el tablero y registro de lo que hace el usuario.
//
// Cada agente es un proceso `tiza-mcp` que escucha en 127.0.0.1 y se anota en la carpeta de datos.
// Tiza (escritorio) lista esa carpeta, se conecta a cada uno por long-poll y ejecuta sus pedidos acá.
import * as Y from 'yjs';
import { app } from './app';
import { Board, bounds, unionRect, type El, type Rect, type ShapeKind } from './model';
import { renderRegion } from './io';
import { canvas } from './canvas';
import { storage, isTauri } from './storage';
import { toast, h } from './ui/dom';

export interface AgentInfo { name: string; role?: 'chat' | 'session'; linked?: boolean; color?: string; port: number; token: string; pid: number; model?: string; effort?: string; session?: string; title?: string; chat?: boolean }

/** Lo que cuenta el mod «tiza» de la sesión vinculada (ver claude-code/tiza/hooks/register.ts). */
export type ChatEvent =
  | { k: 'vos' | 'text' | 'info'; text: string }
  | { k: 'start' | 'wait' | 'go' }
  | { k: 'tool'; name: string }
  | { k: 'end'; reason: string; text: string };

interface Presence {
  key: string;
  name: string;
  color: string;
  x: number; y: number;      // posición actual (mundo)
  tx: number; ty: number;    // destino (mundo)
  busyUntil: number;         // mientras trabaja no sigue al usuario
  bubble: string;
  bubbleUntil: number;
  seen: number;
}

// la primera que coincide gana: "Claude Code" (tu sesión) va más oscuro que "Claude" (el chat)
const COLORS: Record<string, string> = { 'claude code': '#7f3419', claude: '#d97757', codex: '#10a37f', gemini: '#4285f4' };
const PALETTE = ['#7b61ff', '#e5484d', '#12a594', '#f76b15', '#3e63dd', '#d6409f'];

export function agentColor(name: string, given?: string) {
  if (given) return given;
  const k = name.toLowerCase();
  for (const [n, c] of Object.entries(COLORS)) if (k.includes(n)) return c;
  let s = 0;
  for (const ch of k) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[s % PALETTE.length];
}

export const presences = new Map<string, Presence>();
const connected = new Map<string, AbortController>();
/** Sesiones vinculables (terminal, Codex…): no las que lanza el chat para una sola respuesta. */
export const sessions = new Map<string, AgentInfo>();
/** Avisos cuando una sesión vinculada se conecta o cambia de modelo/esfuerzo (para que el chat use los mismos). */
export const sessionModelListeners = new Set<(a: AgentInfo) => void>();
const listeners = new Set<() => void>();
export function onAgents(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }
function changed() { listeners.forEach((f) => f()); app.redraw(); }

// ---------------------------------------------------------------------------------------------
// Puntero del usuario (para seguirlo) y registro de actividad
// ---------------------------------------------------------------------------------------------
let userPointer: [number, number] = [innerWidth / 2, innerHeight / 2];
document.addEventListener('pointermove', (ev) => { userPointer = [ev.clientX, ev.clientY]; if ([...presences.values()].some((p) => !idle(p))) app.redraw(); }, { passive: true });

app.agentActing = () => acting > 0;
let acting = 0; // > 0 mientras un agente modifica el tablero (no cuenta como actividad del usuario)
const activity: string[] = [];
function note(s: string) { activity.push(`${new Date().toLocaleTimeString()} ${s}`); if (activity.length > 80) activity.shift(); }

let observed: Board | null = null;
function observe() {
  if (observed === app.board) return;
  observed = app.board;
  const b = app.board;
  b.elements.observe((ev, tr) => {
    if (acting || tr.origin === 'load' || tr.origin === 'remote') return;
    ev.changes.keys.forEach((c, id) => {
      const e = b.get(id);
      if (c.action === 'add' && e) note(`creó ${e.type} ${id}${e.text ? ` "${short(e.text)}"` : ''} en (${Math.round(e.x)}, ${Math.round(e.y)})`);
      if (c.action === 'delete') note(`borró ${id}`);
    });
  });
  b.elements.observeDeep((evs, tr) => {
    if (acting || tr.origin === 'load' || tr.origin === 'remote') return;
    const ids = new Set<string>();
    for (const ev of evs) if (ev.target !== b.elements && ev.path[0]) ids.add(ev.path[0] as string);
    for (const id of ids) { const e = b.get(id); if (e) note(`editó ${e.type} ${id}${e.text ? ` "${short(e.text)}"` : ''}`); }
  });
}
app.on('board', observe);
app.on('tool', () => note(`eligió la herramienta ${app.tool}`));
let selTimer = 0;
app.on('selection', () => {
  clearTimeout(selTimer);
  selTimer = window.setTimeout(() => { if (!acting && app.sel.size) note(`seleccionó ${[...app.sel].slice(0, 10).join(', ')}`); }, 400);
});

const short = (t: string, n = 60) => (t.length > n ? t.slice(0, n - 1) + '…' : t).replace(/\s+/g, ' ');
const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const round = (r: Rect) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });

function compact(e: El) {
  const r = bounds(app.board, e);
  const o: Record<string, unknown> = { id: e.id, type: e.type, ...round(r) };
  if (e.type === 'shape') o.shape = e.shape;
  if (e.text) o.text = short(e.text, 120);
  if (e.fill && e.type === 'sticky') o.fill = e.fill;
  if (e.type === 'line') { o.from = e.from; o.to = e.to; }
  if (e.type === 'comment' && e.thread) o.text = short(JSON.parse(e.thread).map((c: { text: string }) => c.text).join(' / '), 120);
  return o;
}

// ---------------------------------------------------------------------------------------------
// Animación de los cursores
// ---------------------------------------------------------------------------------------------
/** Cursor de un agente (uno por nombre: el mismo "Claude" sigue en pantalla entre respuestas). */
export function presenceFor(a: { name: string; color?: string }): Presence {
  const key = a.name.toLowerCase();
  let p = presences.get(key);
  if (!p) {
    const [wx, wy] = app.toWorld(userPointer[0] + 60, userPointer[1] + 60);
    p = { key, name: a.name, color: agentColor(a.name, a.color), x: wx, y: wy, tx: wx, ty: wy, busyUntil: 0, bubble: '', bubbleUntil: 0, seen: Date.now() };
    presences.set(key, p);
    changed();
  }
  return p;
}

/** Agentes que se muestran aunque no tengan un proceso conectado (el del chat, mientras está abierto). */
const pinned = new Set<string>();
export function pinPresence(name: string, on: boolean) {
  const key = name.toLowerCase();
  if (on) { pinned.add(key); presenceFor({ name }); }
  else { pinned.delete(key); if (![...connectedNames.values()].includes(key)) { presences.delete(key); changed(); } }
}
const connectedNames = new Map<string, string>(); // pid → nombre

/** Lleva el cursor del agente a un punto del mundo y espera a que llegue. */
function moveTo(p: Presence, x: number, y: number, ms = 450): Promise<void> {
  p.tx = x; p.ty = y;
  p.busyUntil = Date.now() + ms + 1500;
  app.redraw();
  return new Promise((ok) => setTimeout(ok, ms));
}

/** Una sesión vinculada que no hace nada hace rato: el cursor se esconde (su botón de chat queda). */
const idle = (p: Presence) => !pinned.has(p.key) && Date.now() - p.seen > 10 * 60e3;

let last = performance.now();

app.on('render', () => {
  if (!presences.size && !pulses.length) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const now = performance.now();
  const dt = Math.min(64, now - last);
  last = now;
  const dpr = devicePixelRatio || 1;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawPulses(ctx, now);
  let moving = false;
  placeFollowers(ctx);
  for (const p of presences.values()) {
    if (idle(p)) continue;
    const k = 1 - Math.pow(Date.now() > p.busyUntil ? 0.9 : 0.8, dt / 16);
    p.x += (p.tx - p.x) * k;
    p.y += (p.ty - p.y) * k;
    if (Math.hypot(p.tx - p.x, p.ty - p.y) * app.cam.zoom > 0.5) moving = true;
    drawCursor(ctx, p);
  }
  ctx.restore();
  if (moving || pulses.length) { app.redraw(); return; }
  // quietos: un cuadro más recién cuando venza un globo, un cursor deje de trabajar o se esconda por inactivo
  const t = Date.now();
  const next = Math.min(...[...presences.values()].flatMap((p) => [p.bubbleUntil, p.busyUntil, p.seen + 10 * 60e3]).filter((x) => x > t));
  clearTimeout(wake);
  if (isFinite(next)) wake = window.setTimeout(() => app.redraw(), next - t + 20);
});
let wake = 0;

const LABEL_FONT = '600 12px system-ui, "Noto Sans", sans-serif';
const BUBBLE_FONT = '13px system-ui, "Noto Sans", sans-serif';
const bubbleLines = (ctx: CanvasRenderingContext2D, p: Presence) =>
  p.bubble && p.bubbleUntil > Date.now() ? wrapText(ctx, p.bubble, 260).slice(0, 6) : [];

/** Lugar que ocupa un cursor (flecha, nombre y globo) medido desde su punta, en píxeles de pantalla. */
function cursorSize(ctx: CanvasRenderingContext2D, p: Presence) {
  ctx.font = LABEL_FONT;
  let w = 12 + ctx.measureText(p.name).width + 16, hgt = 42;
  ctx.font = BUBBLE_FONT;
  const lines = bubbleLines(ctx, p);
  if (lines.length) {
    w = Math.max(w, 12 + Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20);
    hgt = 46 + lines.length * 18 + 14;
  }
  return { w, h: hgt };
}

/** Los que observan siguen al usuario a una distancia prudente, en fila hacia abajo para no taparse entre sí ni a los que trabajan. */
function placeFollowers(ctx: CanvasRenderingContext2D) {
  const all = [...presences.values()].filter((p) => !idle(p)).map((p) => ({ p, busy: Date.now() <= p.busyUntil, ...cursorSize(ctx, p) }));
  const taken = all.filter((a) => a.busy).map((a) => { const [x, y] = app.toScreen(a.p.tx, a.p.ty); return { x, y, w: a.w, h: a.h }; });
  for (const a of all) {
    if (a.busy) continue;
    const x = userPointer[0] + 46;
    let y = userPointer[1] + 40;
    for (const t of taken.sort((m, n) => m.y - n.y)) {
      if (x < t.x + t.w && t.x < x + a.w && y < t.y + t.h + 8 && t.y < y + a.h + 8) y = t.y + t.h + 8;
    }
    taken.push({ x, y, w: a.w, h: a.h });
    [a.p.tx, a.p.ty] = app.toWorld(x, y);
  }
}

function drawCursor(ctx: CanvasRenderingContext2D, p: Presence) {
  const [sx, sy] = app.toScreen(p.x, p.y);
  ctx.save();
  ctx.translate(sx, sy);
  // flecha
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(0, 17); ctx.lineTo(4.5, 13); ctx.lineTo(8, 20.5); ctx.lineTo(10.8, 19.3); ctx.lineTo(7.4, 12); ctx.lineTo(13, 12);
  ctx.closePath();
  ctx.fillStyle = p.color;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.stroke();
  // etiqueta con el nombre (y el mensaje, si hay)
  ctx.textAlign = 'left';
  ctx.font = LABEL_FONT;
  const label = p.name;
  const lw = ctx.measureText(label).width + 16;
  roundRect(ctx, 12, 20, lw, 22, 11);
  ctx.fillStyle = p.color;
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 20, 31.5);
  ctx.font = BUBBLE_FONT;
  const lines = bubbleLines(ctx, p);
  if (lines.length) {
    const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20;
    const bh = lines.length * 18 + 14;
    roundRect(ctx, 12, 46, bw, bh, 10);
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#1a1a1a';
    lines.forEach((l, i) => ctx.fillText(l, 22, 46 + 16 + i * 18));
  }
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const w of para.split(' ')) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > max && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}

// Resaltado al señalar: anillos que laten alrededor del rectángulo
const pulses: { r: Rect; color: string; until: number; start: number }[] = [];
function drawPulses(ctx: CanvasRenderingContext2D, now: number) {
  for (let i = pulses.length - 1; i >= 0; i--) if (now > pulses[i].until) pulses.splice(i, 1);
  for (const p of pulses) {
    const [x0, y0] = app.toScreen(p.r.x, p.r.y);
    const [x1, y1] = app.toScreen(p.r.x + p.r.w, p.r.y + p.r.h);
    const t = ((now - p.start) % 1100) / 1100;
    const fade = Math.min(1, (p.until - now) / 500);
    for (const [grow, alpha] of [[0, 0.9], [t * 18, 0.6 * (1 - t)]] as const) {
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = alpha * fade;
      ctx.lineWidth = 2.5;
      roundRect(ctx, x0 - 8 - grow, y0 - 8 - grow, x1 - x0 + 16 + grow * 2, y1 - y0 + 16 + grow * 2, 10 + grow / 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------------------------------------
// Herramientas
// ---------------------------------------------------------------------------------------------
type Input = Record<string, unknown>;
const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

function regionOf(input: Input): Rect | null {
  const ids = Array.isArray(input.ids) ? (input.ids as string[]) : [];
  if (ids.length) return unionRect(ids.map((id) => app.board.get(id)).filter((e): e is El => !!e).map((e) => bounds(app.board, e)));
  const r = input.region as Rect | undefined;
  if (r && [r.x, r.y, r.w, r.h].every((v) => typeof v === 'number')) return r;
  return null;
}

function specToEl(s: Input, made: string[]): Omit<El, 'id' | 'z'> | null {
  const type = str(s.type);
  const x = num(s.x, 0), y = num(s.y, 0);
  const text = str(s.text) ?? '';
  const ref = (v: unknown) => { const t = str(v); if (!t) return undefined; const m = /^#(\d+)$/.exec(t); return m ? made[Number(m[1])] : t; };
  const extra: Partial<El> = {};
  for (const k of ['color', 'fontSize', 'bold', 'align', 'strokeWidth', 'stroke'] as const) if (s[k] !== undefined) (extra as Input)[k] = s[k];
  switch (type) {
    case 'sticky': return { type, x, y, w: num(s.w, 200), h: num(s.h, 200), fill: str(s.fill) ?? '#fff9b1', text, ...extra };
    case 'text': {
      const fs = num(s.fontSize, 16);
      return { type, x, y, w: num(s.w, Math.min(520, Math.max(80, text.length * fs * 0.56 + 20))), h: num(s.h, fs * 1.6 * Math.max(1, text.split('\n').length) + 8), text, fontSize: fs, align: 'left', ...extra };
    }
    case 'shape': return { type, shape: (str(s.shape) ?? 'rect') as ShapeKind, x, y, w: num(s.w, 160), h: num(s.h, 100), fill: str(s.fill) ?? '#ffffff', stroke: str(s.stroke) ?? '#1a1a1a', strokeWidth: num(s.strokeWidth, 2), text, align: 'center', ...extra };
    case 'frame': return { type, x, y, w: num(s.w, 800), h: num(s.h, 600), fill: str(s.fill) ?? '#ffffff', text: text || 'Marco' };
    case 'emoji': return { type, x, y, w: num(s.w, 64), h: num(s.h, 64), text: text || '👍' };
    case 'line': {
      const from = ref(s.from), to = ref(s.to);
      const pts = [num(s.x1, x), num(s.y1, y), num(s.x2, x + 120), num(s.y2, y)];
      return { type, x: 0, y: 0, w: 0, h: 0, pts, from, to, route: (str(s.route) ?? 'straight') as El['route'], endCap: (str(s.endCap) ?? 'arrow') as El['endCap'], startCap: (str(s.startCap) ?? 'none') as El['startCap'], stroke: str(s.stroke) ?? '#1a1a1a', strokeWidth: num(s.strokeWidth, 2), text: text || undefined };
    }
    case 'stroke': {
      const p = Array.isArray(s.points) ? (s.points as number[]).filter((v) => typeof v === 'number') : [];
      if (p.length < 4) return null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i + 1 < p.length; i += 2) { x0 = Math.min(x0, p[i]); y0 = Math.min(y0, p[i + 1]); x1 = Math.max(x1, p[i]); y1 = Math.max(y1, p[i + 1]); }
      const w = Math.max(x1 - x0, 1), hh = Math.max(y1 - y0, 1);
      const hl = s.highlighter === true;
      return { type, x: x0, y: y0, w, h: hh, w0: w, h0: hh, pts: p.map((v, i) => v - (i % 2 ? y0 : x0)), stroke: str(s.stroke) ?? (hl ? '#ffd94d' : '#1a1a1a'), strokeWidth: num(s.strokeWidth, hl ? 18 : 3), highlighter: hl || undefined };
    }
  }
  return null;
}

/** Envuelve un cambio del agente: una sola entrada de deshacer, sin contar como actividad del usuario. */
async function asAgent<T>(fn: () => Promise<T> | T): Promise<T> {
  acting++;
  const um = app.board.undo;
  um.stopCapturing();
  um.captureTimeout = 1e9; // toda la llamada = una sola entrada de deshacer
  try { return await fn(); } finally { if (!app.grouping) um.captureTimeout = 450; um.stopCapturing(); setTimeout(() => acting--, 0); }
}

const TOOLS: Record<string, (p: Presence, input: Input) => Promise<unknown> | unknown> = {
  board_overview() {
    const els = app.board.all();
    const byType: Record<string, number> = {};
    for (const e of els) byType[e.type] = (byType[e.type] ?? 0) + 1;
    const all = unionRect(els.map((e) => bounds(app.board, e)));
    const [px, py] = app.toWorld(userPointer[0], userPointer[1]);
    const view = app.viewport();
    const inView = els.filter((e) => { const r = bounds(app.board, e); return r.x < view.x + view.w && r.x + r.w > view.x && r.y < view.y + view.h && r.y + r.h > view.y; });
    return {
      title: app.board.title,
      elements: els.length,
      by_type: byType,
      board_bounds: all ? round(all) : null,
      user_view: round(view),
      user_pointer: { x: Math.round(px), y: Math.round(py) },
      zoom: Math.round(app.cam.zoom * 100) / 100,
      selection: [...app.sel],
      in_view: inView.slice(0, 60).map(compact),
      note: inView.length > 60 ? `hay ${inView.length} elementos a la vista; usá list_elements para el resto` : undefined,
    };
  },

  list_elements(_p, input) {
    let els = app.board.all();
    const t = str(input.type);
    if (t) els = els.filter((e) => e.type === t);
    const q = str(input.text);
    if (q) { const n = norm(q); els = els.filter((e) => e.text && norm(e.text).includes(n)); }
    const r = (input.region as Rect | undefined) ?? (input.in_view ? app.viewport() : undefined);
    if (r) els = els.filter((e) => { const b = bounds(app.board, e); return b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y; });
    const limit = num(input.limit, 200);
    return { total: els.length, elements: els.slice(0, limit).map(compact) };
  },

  get_elements(_p, input) {
    return ((input.ids as string[]) ?? []).map((id) => {
      const e = app.board.get(id);
      if (!e) return { id, error: 'no existe' };
      const o: Input = { ...e };
      if (e.type === 'image') o.asset = '(imagen)';
      return o;
    });
  },

  find(_p, input) {
    const q = norm(str(input.query) ?? '').trim();
    if (!q) return [];
    const words = q.split(/\s+/);
    const hits: { e: El; score: number }[] = [];
    for (const e of app.board.all()) {
      let text = e.text ?? '';
      if (e.type === 'comment' && e.thread) try { text = JSON.parse(e.thread).map((c: { text: string }) => c.text).join(' '); } catch { /* hilo dañado */ }
      if (!text) continue;
      const n = norm(text);
      let score = n.includes(q) ? 10 : 0;
      for (const w of words) if (n.includes(w)) score += 2;
      if (e.type === 'frame') score += 1;
      if (score) hits.push({ e, score });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, 30).map(({ e }) => compact(e));
  },

  screenshot(_p, input) {
    const r = regionOf(input) ?? app.viewport();
    const pad = 24;
    const rr = { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
    // JPEG de hasta 1100 px: alcanza para ver y cuesta mucho menos que un PNG grande
    const scale = Math.min(1.5, 1100 / Math.max(rr.w, rr.h));
    const c = renderRegion(rr, scale);
    return { image: c.toDataURL('image/jpeg', 0.8).split(',')[1], region: round(rr), scale: Math.round(scale * 1000) / 1000 };
  },

  async create(p, input) {
    const specs = Array.isArray(input.elements) ? (input.elements as Input[]) : [];
    const made: string[] = [];
    const errors: string[] = [];
    return asAgent(async () => {
      for (const [i, s] of specs.entries()) {
        const el = specToEl(s, made);
        if (!el) { made.push(''); errors.push(`#${i}: tipo inválido o datos incompletos`); continue; }
        if (el.type === 'stroke' && el.pts) {
          // recorre el trazo con el cursor antes de soltarlo
          const pts = el.pts;
          const step = Math.max(2, Math.floor(pts.length / 2 / 12)) * 2;
          for (let k = 0; k < pts.length; k += step) await moveTo(p, el.x + pts[k], el.y + pts[k + 1], 40);
        } else if (el.type === 'line') {
          const [x1, y1, x2, y2] = el.pts!;
          const f = el.from ? app.board.get(el.from) : null, t = el.to ? app.board.get(el.to) : null;
          await moveTo(p, f ? f.x + f.w / 2 : x1, f ? f.y + f.h / 2 : y1, 220);
          await moveTo(p, t ? t.x + t.w / 2 : x2, t ? t.y + t.h / 2 : y2, 260);
        } else {
          await moveTo(p, el.x + el.w * 0.5, el.y + el.h * 0.5, i ? 230 : 420);
        }
        made.push(app.board.add(el));
      }
      return { ids: made, errors: errors.length ? errors : undefined };
    });
  },

  async update(p, input) {
    const changes = Array.isArray(input.changes) ? (input.changes as Input[]) : [];
    return asAgent(async () => {
      const done: string[] = [];
      for (const c of changes) {
        const id = str(c.id);
        const e = id ? app.board.get(id) : undefined;
        if (!e || !id) continue;
        const r = bounds(app.board, e);
        await moveTo(p, r.x + r.w / 2, r.y + r.h / 2, 260);
        const patch = { ...c };
        delete patch.id;
        delete patch.type;
        app.board.update(id, patch as Partial<El>);
        done.push(id);
      }
      return { updated: done };
    });
  },

  async delete(p, input) {
    const ids = ((input.ids as string[]) ?? []).filter((id) => app.board.get(id));
    const r = unionRect(ids.map((id) => bounds(app.board, app.board.get(id)!)));
    return asAgent(async () => {
      if (r) await moveTo(p, r.x + r.w / 2, r.y + r.h / 2, 300);
      app.board.remove(ids);
      return { deleted: ids };
    });
  },

  async point_at(p, input) {
    const r = regionOf(input);
    if (!r) return { error: 'no encontré qué señalar' };
    const msg = str(input.message) ?? '';
    pulses.push({ r, color: p.color, start: performance.now(), until: performance.now() + 6000 });
    const go = () => app.fit({ x: r.x - 60, y: r.y - 60, w: r.w + 120, h: r.h + 120 }, 1.2);
    const v = app.viewport();
    const visible = r.x >= v.x && r.y >= v.y && r.x + r.w <= v.x + v.w && r.y + r.h <= v.y + v.h;
    if (input.go === true) go();
    else if (!visible) pointToast(p, msg || 'Acá está', go);
    await moveTo(p, r.x + r.w, r.y + r.h, 500);
    if (msg) { p.bubble = msg; p.bubbleUntil = Date.now() + 6000; }
    p.busyUntil = Date.now() + 6000;
    app.redraw();
    return { ok: true, visible_for_user: visible || input.go === true };
  },

  select(_p, input) {
    app.select((input.ids as string[]) ?? []);
    return { selected: [...app.sel] };
  },

  async history(_p, input) {
    const action = str(input.action);
    if (action === 'undo' || action === 'redo') {
      app.settle();
      const ok = await asAgent(() => (action === 'undo' ? app.board.undo.undo() : app.board.undo.redo()) !== null);
      app.redraw();
      return { ok, note: ok ? undefined : 'no había nada para ' + (action === 'undo' ? 'deshacer' : 'rehacer') };
    }
    if (action === 'list') {
      const list = await storage.history(app.boardId);
      return list.map((s) => ({ at: s.at, date: new Date(s.at).toLocaleString(), bytes: s.bytes }));
    }
    if (action === 'restore') {
      const at = num(input.at, NaN);
      if (!isFinite(at)) return { error: 'falta `at` (de history list)' };
      const old = new Board();
      old.load(await storage.snapshot(app.boardId, at));
      await asAgent(() => {
        app.board.transact(() => {
          for (const id of [...app.board.elements.keys()]) app.board.elements.delete(id);
          for (const [k, v] of old.assets.entries()) if (!app.board.assets.has(k)) app.board.assets.set(k, v);
          for (const [id, m] of old.elements.entries()) {
            const copy = new Y.Map<unknown>();
            for (const [k, v] of m.entries()) copy.set(k, v);
            app.board.elements.set(id, copy);
          }
        });
      });
      app.redraw();
      return { ok: true, restored: new Date(at).toLocaleString(), elements: old.elements.size };
    }
    return { error: 'acción desconocida' };
  },

  user_activity() {
    const out = activity.splice(0, activity.length);
    return { events: out, tool: app.tool, selection: [...app.sel] };
  },

  say(p, input) {
    const text = str(input.text) ?? '';
    // con el chat abierto el texto ya se lee ahí; el globo no dibuja Markdown, así que va limpio
    p.bubble = document.body.classList.contains('assistant-open') ? '' : text.replace(/\*\*|__|`|^#+ /gm, '').replace(/\n{2,}/g, '\n');
    p.bubbleUntil = Date.now() + Math.min(12000, 3000 + text.length * 60);
    p.busyUntil = Math.max(p.busyUntil, Date.now() + 1200);
    app.redraw();
    return { ok: true };
  },
};

/** Manda un mensaje del chat de Tiza a una sesión vinculada (entra por el mod «tiza» o, sin él, por wait_message). */
export async function sendToAgent(pid: string, text: string) {
  const a = sessions.get(pid);
  if (!a) throw new Error('La sesión se desconectó');
  const res = await fetch(`http://127.0.0.1:${a.port}/message`, { method: 'POST', headers: { 'tiza-token': a.token, 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  if (!res.ok) throw new Error('No se pudo entregar el mensaje');
}

/** Corta la respuesta en curso de una sesión vinculada. */
export async function stopAgent(pid: string) {
  const a = sessions.get(pid);
  if (a) await fetch(`http://127.0.0.1:${a.port}/stop`, { method: 'POST', headers: { 'tiza-token': a.token } }).catch(() => undefined);
}

export const sayListeners = new Set<(a: AgentInfo, text: string) => void>();
export const chatListeners = new Set<(a: AgentInfo, e: ChatEvent) => void>();

function pointToast(p: Presence, msg: string, go: () => void) {
  const t = h('div.toast.agent-toast', {},
    h('span.agent-dot', { style: `background:${p.color}` }),
    h('span', {}, `${p.name}: ${msg}`),
  );
  const b = h('button.btn', {}, 'Ir');
  b.addEventListener('click', () => { go(); t.remove(); });
  t.append(b);
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 9000);
}

// ---------------------------------------------------------------------------------------------
// Conexión con cada agente (long-poll)
// ---------------------------------------------------------------------------------------------
export function connect(a: AgentInfo) {
  const key = `${a.pid}`;
  if (connected.has(key)) return;
  const ctl = new AbortController();
  connected.set(key, ctl);
  const base = `http://127.0.0.1:${a.port}`;
  const headers = { 'tiza-token': a.token };
  let failures = 0;
  const p = presenceFor(a);
  connectedNames.set(key, p.key);
  if (a.role !== 'chat') {
    sessions.set(key, a);
    toast(`${a.name} se conectó al tablero`);
    if (a.model) sessionModelListeners.forEach((f) => f(a));
    changed();
  }
  (async () => {
    while (!ctl.signal.aborted) {
      try {
        const res = await fetch(`${base}/poll`, { headers, signal: ctl.signal });
        failures = 0;
        if (res.status !== 200) continue;
        const job = (await res.json()) as { id: number; tool: string; input: Input };
        p.seen = Date.now();
        if (job.tool === 'chat_event') { // no es un pedido: nadie espera respuesta
          const s = sessions.get(key);
          if (s) s.chat = true; // antes de que la próxima lectura de la carpeta lo diga
          for (const e of (job.input.events as ChatEvent[]) ?? []) chatListeners.forEach((f) => f(a, e));
          app.redraw();
          continue;
        }
        // con el chat puenteado, lo que dice la sesión ya se lee en el chat: say queda solo como globo
        if (job.tool === 'say' && !sessions.get(key)?.chat) sayListeners.forEach((f) => f(a, str(job.input.text) ?? ''));
        let body: unknown;
        try {
          const fn = TOOLS[job.tool];
          body = fn ? { id: job.id, result: (await fn(p, job.input ?? {})) ?? null } : { id: job.id, error: 'herramienta desconocida' };
        } catch (e) {
          body = { id: job.id, error: String((e as Error)?.message ?? e) };
        }
        await fetch(`${base}/result`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
      } catch {
        if (ctl.signal.aborted) break;
        if (++failures >= 3) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    drop(key);
  })();
}

function drop(pid: string) {
  connected.delete(pid);
  sessions.delete(pid);
  const name = connectedNames.get(pid);
  connectedNames.delete(pid);
  if (name && !pinned.has(name) && ![...connectedNames.values()].includes(name)) presences.delete(name);
  changed();
}

/** Busca agentes nuevos cada 2 s (solo en la app de escritorio). */
export function startAgents() {
  observe();
  if (!isTauri) return;
  const tick = async () => {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      // una sesión abierta no alcanza: solo las que se vincularon porque se lo pediste
      const list = (await invoke<AgentInfo[]>('list_agents')).filter((a) => a.role === 'chat' || a.linked);
      const alive = new Set(list.map((a) => `${a.pid}`));
      for (const a of list) {
        const prev = sessions.get(`${a.pid}`);
        if (prev && (prev.model !== a.model || prev.effort !== a.effort || prev.chat !== a.chat || prev.title !== a.title)) {
          sessions.set(`${a.pid}`, a);
          if (a.model && (prev.model !== a.model || prev.effort !== a.effort)) sessionModelListeners.forEach((f) => f(a));
          changed();
        }
        connect(a);
      }
      for (const [k, ctl] of connected) if (!alive.has(k)) { ctl.abort(); drop(k); }
    } catch { /* sin agentes */ }
  };
  tick();
  setInterval(tick, 2000);
}


// para pruebas desde la consola / el navegador de prueba
(window as unknown as { tizaAgents: unknown }).tizaAgents = { connect, presences, presenceFor };
