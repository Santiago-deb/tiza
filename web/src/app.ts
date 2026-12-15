// Estado central de la app: tablero, cámara, selección, herramienta y preferencias.
import { Board, bounds, unionRect, type El, type Rect, type ShapeKind } from './model';

export type Tool =
  | 'select' | 'hand' | 'sticky' | 'text' | 'shape' | 'line' | 'pen' | 'highlighter' | 'smart'
  | 'eraser' | 'precision' | 'lasso' | 'frame' | 'comment' | 'emoji' | 'laser';

export type LineKind = 'straight' | 'arrow' | 'elbow' | 'curve';

export interface Settings {
  grid: 'none' | 'lines' | 'dots';
  snap: boolean;
  align: boolean;
  dims: boolean;
  minimap: boolean;
  scrollbars: boolean;
  undoControls: boolean;
  comments: boolean;
  cursors: boolean;
  input: 'auto' | 'mouse' | 'trackpad';
  reduceMotion: boolean;
  singleKey: boolean;
  dark: boolean;
  laserLonger: boolean;
  name: string;
  color: string;
}

const DEFAULTS: Settings = {
  grid: 'lines', snap: false, align: true, dims: false, minimap: false, scrollbars: true, undoControls: true,
  comments: true, cursors: true, input: 'auto', reduceMotion: false, singleKey: true, dark: false,
  laserLonger: false, name: 'Yo', color: '#3b5bfd',
};

export const STICKY_COLORS = [
  '#fff9b1', '#ffd94d', '#ffb27a', '#ff9d9d', '#ffcce6', '#f59ee6', '#a6ccf5', '#b4a7f5',
  '#8fdcf5', '#7ab4ff', '#7fe0cf', '#6cd68a', '#d1f19b', '#b8e05f', '#f2f3f5', '#1f1f1f',
];

// Paleta del selector de color (como la de las capturas: 29 tonos).
export const PALETTE = [
  'transparent', '#fff6b6', '#ffd94d', '#b38600', '#ffffff',
  '#f9d4b4', '#ffa24a', '#9a4b0e', '#e6e6e6', '#ffc6c6',
  '#ff6b6b', '#c3120a', '#b3b3b3', '#adf0c7', '#2ec56b',
  '#0b7a32', '#525252', '#c6dcff', '#62a1f8', '#2d5db0',
  '#1a1a1a', '#dedbff', '#9789f4', '#6a2ce0',
];

export const BG_COLORS: [string, string][] = [
  ['Blanco', '#ffffff'], ['Gris claro', '#f2f2f2'], ['Gris', '#6b6b6b'], ['Gris oscuro', '#2e2e2e'],
  ['Negro', '#000000'], ['Celeste', '#eaf5fd'], ['Lila claro', '#eceefe'], ['Violeta claro', '#f2eafa'],
  ['Rosa claro', '#fde9ef'], ['Amarillo claro', '#fef8e2'], ['Verde claro', '#eaf7e4'],
];

export class App {
  board = new Board();
  boardId = '';
  cam = { x: 0, y: 0, zoom: 1 };
  sel = new Set<string>();
  tool: Tool = 'select';
  shapeKind: ShapeKind = 'rect';
  lineKind: LineKind = 'arrow';
  stickyColor = STICKY_COLORS[0];
  stickyStack = false;
  pen = { color: '#1a1a1a', width: 2, presets: ['#1a1a1a', '#e0301e', '#2d5db0'] as string[], active: 0 };
  highlighter = { color: '#ffd94d', width: 18 };
  emoji = '👍';
  framePreset: [number, number] | null = null;
  editing: string | null = null;
  settings: Settings;
  styleClipboard: Partial<El> | null = null;
  /** Elementos efímeros que no se guardan: láser, cursores, reacciones. */
  overlays: { draw: (ctx: CanvasRenderingContext2D) => boolean }[] = [];
  // los define el lienzo (canvas.ts)
  busy = () => false;
  dragging = () => false;
  /** Un gesto del usuario está juntando cambios en una sola entrada de deshacer. */
  grouping = false;
  /** Un agente está en medio de una acción (que se deshace entera). */
  agentActing = () => false;
  settle = () => {};
  private listeners = new Map<string, Set<() => void>>();
  private frame = 0;

  constructor() {
    let saved: Partial<Settings> = {};
    try { saved = JSON.parse(localStorage.getItem('tiza.settings') ?? '{}'); } catch { /* preferencias rotas: se usan las de fábrica */ }
    this.settings = { ...DEFAULTS, ...saved };
  }

  setSetting<K extends keyof Settings>(k: K, v: Settings[K]) {
    this.settings[k] = v;
    localStorage.setItem('tiza.settings', JSON.stringify(this.settings));
    this.emit('settings');
    this.redraw();
  }

  on(ev: string, fn: () => void) {
    if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
    this.listeners.get(ev)!.add(fn);
    return () => this.listeners.get(ev)!.delete(fn);
  }

  emit(ev: string) {
    this.listeners.get(ev)?.forEach((f) => f());
  }

  /** Pide un cuadro nuevo (se agrupan en uno por frame). */
  redraw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.emit('render');
    });
  }

  /** V / 1 / botón Seleccionar: si ya está en seleccionar, pasa a la mano de desplazamiento (y vuelve). */
  toggleSelect() {
    this.setTool(this.tool === 'select' ? 'hand' : 'select');
  }

  setTool(t: Tool) {
    this.tool = t;
    if (t !== 'select' && t !== 'hand') this.select([]);
    this.emit('tool');
    this.redraw();
  }

  select(ids: Iterable<string>) {
    const set = new Set([...ids].filter((id) => this.board.get(id)));
    // los grupos se seleccionan enteros
    const groups = new Set([...set].map((id) => this.board.get(id)!.group).filter(Boolean));
    if (groups.size) for (const e of this.board.all()) if (e.group && groups.has(e.group)) set.add(e.id);
    this.sel = set;
    this.emit('selection');
    this.redraw();
  }

  selected(): El[] {
    return [...this.sel].map((id) => this.board.get(id)).filter((e): e is El => !!e);
  }

  selectionBounds(): Rect | null {
    return unionRect(this.selected().map((e) => bounds(this.board, e)));
  }

  // --- cámara ---
  /** Color elegido a mano para este tablero ('' = automático). */
  get ownBg(): string { return (this.board.meta.get('bg') as string) || ''; }
  /** Fondo en pantalla: el elegido o, si es automático, el del tema. */
  get bg(): string { return this.ownBg || (this.settings.dark ? '#2e2e2e' : '#f2f2f2'); }
  /** Fondo al exportar: el tema de la interfaz no cuenta, así los PDF y las imágenes salen claros. */
  get paper(): string { return this.ownBg || '#f2f2f2'; }

  toScreen(x: number, y: number): [number, number] {
    return [(x - this.cam.x) * this.cam.zoom, (y - this.cam.y) * this.cam.zoom];
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [sx / this.cam.zoom + this.cam.x, sy / this.cam.zoom + this.cam.y];
  }

  viewport(): Rect {
    const [x, y] = this.toWorld(0, 0);
    return { x, y, w: innerWidth / this.cam.zoom, h: innerHeight / this.cam.zoom };
  }

  zoomAt(sx: number, sy: number, zoom: number) {
    zoom = Math.min(20, Math.max(0.02, zoom));
    const [wx, wy] = this.toWorld(sx, sy);
    this.cam.zoom = zoom;
    this.cam.x = wx - sx / zoom;
    this.cam.y = wy - sy / zoom;
    this.emit('camera');
    this.redraw();
  }

  zoomTo(zoom: number) { this.zoomAt(innerWidth / 2, innerHeight / 2, zoom); }

  private rest = { x: 0, y: 0 };
  /** Desplaza en píxeles enteros (lo que sobra queda para la próxima): así se puede correr la foto del tablero sin redibujarla. */
  pan(dx: number, dy: number) {
    const dpr = devicePixelRatio || 1;
    const fx = dx * dpr + this.rest.x, fy = dy * dpr + this.rest.y;
    const ix = Math.round(fx), iy = Math.round(fy);
    this.rest = { x: fx - ix, y: fy - iy };
    this.cam.x -= ix / dpr / this.cam.zoom;
    this.cam.y -= iy / dpr / this.cam.zoom;
    this.emit('camera');
    this.redraw();
  }

  /** Encuadra un rectángulo del mundo, con margen. */
  fit(r: Rect | null, maxZoom = 1.5) {
    if (!r) { this.cam = { x: -innerWidth / 2, y: -innerHeight / 2, zoom: 1 }; this.emit('camera'); this.redraw(); return; }
    const pad = 80;
    const zoom = Math.min(maxZoom, (innerWidth - pad * 2) / Math.max(r.w, 1), (innerHeight - pad * 2) / Math.max(r.h, 1));
    this.cam.zoom = Math.max(0.02, zoom);
    this.cam.x = r.x + r.w / 2 - innerWidth / 2 / this.cam.zoom;
    this.cam.y = r.y + r.h / 2 - innerHeight / 2 / this.cam.zoom;
    this.emit('camera');
    this.redraw();
  }

  fitAll() { this.fit(unionRect(this.board.all().map((e) => bounds(this.board, e)))); }

  /** Centro de la vista en coordenadas del mundo. */
  center(): [number, number] { return this.toWorld(innerWidth / 2, innerHeight / 2); }
}

export const app = new App();
