// Modelo del tablero sobre Yjs (mismo formato que crates/tiza-core en Rust).
import * as Y from 'yjs';

export type ElType = 'sticky' | 'text' | 'shape' | 'line' | 'stroke' | 'frame' | 'image' | 'comment' | 'emoji';

export type ShapeKind =
  | 'rect' | 'round' | 'ellipse' | 'diamond' | 'star' | 'triangle' | 'bubble' | 'arrow'
  | 'parallelogram' | 'hexagon' | 'pentagon' | 'octagon' | 'cross' | 'cylinder' | 'cloud' | 'trapezoid';

export interface El {
  id: string;
  type: ElType;
  x: number; y: number; w: number; h: number;
  z: number;
  locked?: boolean;
  link?: string;
  group?: string;
  // texto
  text?: string;
  font?: string;
  fontSize?: number; // 0 = automático (notas)
  bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  list?: boolean;
  lineHeight?: number;
  color?: string; // color del texto
  highlight?: string;
  // relleno y borde
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
  strokeOpacity?: number;
  shape?: ShapeKind;
  // líneas y conectores
  pts?: number[]; // línea: [x1,y1,x2,y2] absolutos | trazo: relativos a (x,y) con escala w/w0
  w0?: number; h0?: number;
  from?: string; fromAt?: [number, number];
  to?: string; toAt?: [number, number];
  route?: 'straight' | 'elbow' | 'curve';
  startCap?: 'none' | 'arrow' | 'dot';
  endCap?: 'none' | 'arrow' | 'dot';
  // trazos
  highlighter?: boolean;
  // imagen
  asset?: string;
  // comentario
  thread?: string; // JSON: Comment[]
  resolved?: boolean;
}

export interface Comment { author: string; text: string; at: number }

export const LOCAL = { origin: 'local' };

export function uid(): string {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
}

export class Board {
  doc = new Y.Doc();
  meta = this.doc.getMap<unknown>('meta');
  elements = this.doc.getMap<Y.Map<unknown>>('elements');
  assets = this.doc.getMap<Uint8Array>('assets');
  undo: Y.UndoManager;
  private cache = new Map<string, El>();
  private sorted: El[] | null = null;

  constructor() {
    this.undo = new Y.UndoManager([this.elements, this.assets], { trackedOrigins: new Set([LOCAL]), captureTimeout: 450 });
    this.elements.observeDeep((events) => {
      for (const ev of events) {
        if (ev.target === this.elements) {
          for (const k of ev.changes.keys.keys()) this.cache.delete(k);
        } else {
          const id = ev.path[0] as string | undefined;
          if (id) this.cache.delete(id);
        }
      }
      this.sorted = null;
    });
  }

  load(update: Uint8Array) {
    if (update.length) Y.applyUpdate(this.doc, stripMagic(update), 'load');
    this.undo.clear();
  }

  encode(): Uint8Array {
    return withMagic(Y.encodeStateAsUpdate(this.doc));
  }

  get title(): string { return (this.meta.get('title') as string) || 'Sin título'; }
  set title(t: string) { this.doc.transact(() => this.meta.set('title', t), LOCAL); }

  get(id: string): El | undefined {
    let e = this.cache.get(id);
    if (e) return e;
    const m = this.elements.get(id);
    if (!m) return undefined;
    e = { ...(m.toJSON() as El), id };
    this.cache.set(id, e);
    return e;
  }

  /** Elementos de abajo hacia arriba. */
  all(): El[] {
    if (!this.sorted) {
      const v: El[] = [];
      for (const id of this.elements.keys()) {
        const e = this.get(id);
        if (e) v.push(e);
      }
      // los marcos siempre debajo
      v.sort((a, b) => (a.type === 'frame' ? 0 : 1) - (b.type === 'frame' ? 0 : 1) || a.z - b.z);
      this.sorted = v;
    }
    return this.sorted;
  }

  maxZ(): number {
    let z = 0;
    for (const e of this.all()) z = Math.max(z, e.z);
    return z;
  }

  minZ(): number {
    let z = 0;
    for (const e of this.all()) z = Math.min(z, e.z);
    return z;
  }

  transact(fn: () => void) { this.doc.transact(fn, LOCAL); }

  add(e: Omit<El, 'id' | 'z'> & { id?: string; z?: number }): string {
    const id = e.id ?? uid();
    const m = new Y.Map<unknown>();
    const z = e.z ?? this.maxZ() + 1;
    this.transact(() => {
      for (const [k, v] of Object.entries({ ...e, z })) if (k !== 'id' && v !== undefined) m.set(k, v);
      this.elements.set(id, m);
    });
    return id;
  }

  update(id: string, patch: Partial<El>) {
    const m = this.elements.get(id);
    if (!m) return;
    this.transact(() => {
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'id') continue;
        if (v === undefined) m.delete(k);
        else if (JSON.stringify(m.get(k)) !== JSON.stringify(v)) m.set(k, v);
      }
    });
  }

  remove(ids: Iterable<string>) {
    this.transact(() => {
      for (const id of ids) {
        this.elements.delete(id);
        // conectores sueltos que apuntaban a lo borrado
        for (const e of this.all()) {
          if (e.type === 'line' && (e.from === id || e.to === id)) {
            const p = linePoints(this, e);
            this.update(e.id, { from: e.from === id ? undefined : e.from, to: e.to === id ? undefined : e.to, pts: p });
          }
        }
      }
    });
  }

  addAsset(bytes: Uint8Array): string {
    const id = uid();
    this.transact(() => this.assets.set(id, bytes));
    return id;
  }
}

const MAGIC = [0x54, 0x49, 0x5a, 0x41, 0x01]; // "TIZA\x01"

export function withMagic(u: Uint8Array): Uint8Array {
  const out = new Uint8Array(u.length + 5);
  out.set(MAGIC);
  out.set(u, 5);
  return out;
}

export function stripMagic(b: Uint8Array): Uint8Array {
  return MAGIC.every((v, i) => b[i] === v) ? b.subarray(5) : b;
}

// --- geometría compartida ---------------------------------------------------

export interface Rect { x: number; y: number; w: number; h: number }

export function bounds(b: Board, e: El): Rect {
  if (e.type === 'line') {
    const p = linePoints(b, e);
    const x = Math.min(p[0], p[2]), y = Math.min(p[1], p[3]);
    return { x, y, w: Math.abs(p[2] - p[0]) || 1, h: Math.abs(p[3] - p[1]) || 1 };
  }
  return { x: e.x, y: e.y, w: e.w, h: e.h };
}

export function unionRect(rs: Rect[]): Rect | null {
  if (!rs.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rs) {
    x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function contains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

/** Punto de anclaje de un conector sobre un elemento (fx, fy en 0..1). */
export function anchorPoint(e: El, at: [number, number]): [number, number] {
  return [e.x + e.w * at[0], e.y + e.h * at[1]];
}

/** Extremos actuales de una línea, siguiendo a los elementos conectados. */
export function linePoints(b: Board, e: El): [number, number, number, number] {
  const p = (e.pts ?? [e.x, e.y, e.x + e.w, e.y + e.h]) as number[];
  let [x1, y1, x2, y2] = p;
  const f = e.from ? b.get(e.from) : undefined;
  const t = e.to ? b.get(e.to) : undefined;
  if (f) [x1, y1] = anchorPoint(f, e.fromAt ?? [0.5, 0.5]);
  if (t) [x2, y2] = anchorPoint(t, e.toAt ?? [0.5, 0.5]);
  // anclas al centro: recortar contra el borde para que la flecha no quede tapada
  if (f && (!e.fromAt || (e.fromAt[0] === 0.5 && e.fromAt[1] === 0.5))) [x1, y1] = clipToRect(f, x2, y2);
  if (t && (!e.toAt || (e.toAt[0] === 0.5 && e.toAt[1] === 0.5))) [x2, y2] = clipToRect(t, x1, y1);
  return [x1, y1, x2, y2];
}

function clipToRect(r: Rect, tx: number, ty: number): [number, number] {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const s = Math.min(Math.abs((r.w / 2) / (dx || 1e-9)), Math.abs((r.h / 2) / (dy || 1e-9)));
  return [cx + dx * Math.min(s, 1), cy + dy * Math.min(s, 1)];
}
