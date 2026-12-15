// Zoom (abajo a la derecha), ayuda y minimapa.
import { app } from '../app';
import { zoomToSelection } from '../actions';
import { bounds, unionRect } from '../model';
import { drawBoard, imagesVersion } from '../render';
import { h, icon, iconButton } from './dom';
import { menu, togglePopover } from './menu';
import { gridItems, toggleFullscreen } from './topbar';
import { openShortcuts, dialog } from './panels';

const bar = h('div.panel.zoombar');
const pct = h('button.zoom-pct', { 'data-tip': 'Zoom al 100 %', 'data-key': 'Ctrl+0', 'data-tip-pos': 'top' });
pct.addEventListener('click', () => app.zoomTo(1));
const step = (k: number) => {
  const levels = [0.02, 0.05, 0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 20];
  const z = app.cam.zoom;
  const next = k > 0 ? levels.find((l) => l > z * 1.01) : [...levels].reverse().find((l) => l < z * 0.99);
  app.zoomTo(next ?? z);
};
const fit = iconButton('fit', 'Ajustar a la pantalla', () => app.fitAll(), 'Alt+1', 'top');
const minus = iconButton('minus', 'Alejar', () => step(-1), 'Ctrl+−', 'top');
const plus = iconButton('plus', 'Acercar', () => step(1), 'Ctrl++', 'top');
const more = iconButton('chevron-down', 'Opciones de vista', () => togglePopover(more, () => menu([
  { label: 'Pantalla completa', icon: 'maximize', action: toggleFullscreen },
  { label: 'Minimapa', icon: 'map', shortcut: 'M', toggle: () => app.settings.minimap, action: () => app.setSetting('minimap', !app.settings.minimap) },
  { label: 'Grilla', icon: 'grid', submenu: gridItems },
  { label: 'Dimensiones de los objetos', icon: 'maximize', toggle: () => app.settings.dims, action: () => app.setSetting('dims', !app.settings.dims) },
  { separator: true },
  { label: 'Ajustar a la pantalla', icon: 'fit', shortcut: 'Alt 1', action: () => app.fitAll() },
  { label: 'Zoom a la selección', icon: 'fit', shortcut: 'Alt 2', action: zoomToSelection, disabled: !app.sel.size },
  ...[0.5, 0.7, 1, 4, 12, 20].map((z) => ({ label: `${z * 100} %`, icon: 'search', shortcut: z === 1 ? 'Ctrl 0' : undefined, action: () => app.zoomTo(z) })),
]), 'top-end'), undefined, 'top');
const help = iconButton('help', 'Ayuda', () => togglePopover(help, () => menu([
  { label: 'Atajos de teclado', icon: 'keyboard', action: openShortcuts },
  { label: 'Cómo se usa Tiza', icon: 'info', action: howTo },
  { label: 'Novedades', icon: 'sparkles', action: () => dialog('Novedades', h('div.form', {}, h('p', {}, 'Versión 0.1: lienzo infinito, notas, textos, formas, conectores, dibujo con reconocimiento de formas, marcos, comentarios, pegado de imágenes y PDF, exportación a PDF/PNG/Markdown/CSV e historial de versiones, todo sin conexión.'))) },
]), 'top-end'), undefined, 'top');
bar.append(fit, minus, pct, plus, more, help);

function howTo() {
  dialog('Cómo se usa Tiza', h('div.form', {},
    h('p', {}, h('b', {}, 'Moverse: '), 'rueda para zoom, espacio + arrastrar o clic medio para mover. En trackpad: dos dedos mueven, pellizcar hace zoom.'),
    h('p', {}, h('b', {}, 'Crear: '), 'doble clic en el vacío hace una nota. N nota, T texto, R rectángulo, O óvalo, L flecha, P lápiz, F marco.'),
    h('p', {}, h('b', {}, 'Conectar: '), 'seleccioná una nota o forma y arrastrá uno de los puntos azules. Si lo soltás en el vacío, se crea una copia conectada.'),
    h('p', {}, h('b', {}, 'Dibujo inteligente: '), 'en el lápiz, la varita convierte tu trazo en línea recta, círculo, rectángulo, rombo o triángulo.'),
    h('p', {}, h('b', {}, 'Pegar: '), 'Ctrl+V pega imágenes (también PNG transparentes), PDF (una imagen por página), texto o una lista (una nota por línea).'),
    h('p', {}, h('b', {}, 'Guardar: '), 'todo se guarda solo en este equipo, sin internet. El historial guarda versiones cada 10 minutos.'),
  ));
}

function sync() {
  const t = Math.round(app.cam.zoom * 100) + '%';
  if (pct.textContent !== t) pct.textContent = t;
}
app.on('camera', sync);

// --- minimapa ---
const mini = h('canvas.minimap') as HTMLCanvasElement;
const mctx = mini.getContext('2d')!;
let miniTimer = 0;

// La miniatura se guarda y solo se rehace si cambió el tablero; el recuadro de la vista se dibuja encima en cada cuadro.
const photo = document.createElement('canvas').getContext('2d')!;
const W = 220, H = 150;
let photoKey = '', photoOf: unknown = null, photoAt = 0;
let place = { s: 1, ox: 0, oy: 0 };

function takePhoto(dpr: number) {
  photo.canvas.width = mini.width; photo.canvas.height = mini.height;
  const content = unionRect(app.board.all().map((e) => bounds(app.board, e)));
  // zona fija del mundo (contenido + margen, mínimo 4000×2700): el recuadro de la vista crece y se achica con el zoom
  const cx = content ? content.x + content.w / 2 : 0, cy = content ? content.y + content.h / 2 : 0;
  const base = { x: cx - 2000, y: cy - 1350, w: 4000, h: 2700 };
  const pad = content ? Math.max(content.w, content.h) * 0.15 : 0;
  const r = unionRect(content ? [base, { x: content.x - pad, y: content.y - pad, w: content.w + pad * 2, h: content.h + pad * 2 }] : [base])!;
  const s = Math.min(W / r.w, H / r.h) * 0.9;
  place = { s, ox: (W - r.w * s) / 2 - r.x * s, oy: (H - r.h * s) / 2 - r.y * s };
  photo.setTransform(dpr, 0, 0, dpr, 0, 0);
  photo.fillStyle = app.bg;
  photo.fillRect(0, 0, W, H);
  photo.setTransform(dpr * s, 0, 0, dpr * s, place.ox * dpr, place.oy * dpr);
  drawBoard(photo, app.board, null, s, undefined, undefined, false);
}

function drawMini() {
  const on = app.settings.minimap, dpr = devicePixelRatio || 1;
  mini.style.display = on ? '' : 'none';
  if (!on) return;
  if (mini.width !== Math.floor(W * dpr)) { mini.width = W * dpr; mini.height = H * dpr; }
  const b = app.board;
  const key = [b.version, b.assetsVersion, app.bg, app.settings.comments, app.editing, imagesVersion, dpr].join('|');
  if (key !== photoKey || b !== photoOf) {
    // con el tablero cambiando sin parar (un arrastre), como mucho cada 150 ms
    const left = photoAt + 150 - performance.now();
    clearTimeout(miniTimer);
    if (left > 0 && b === photoOf) miniTimer = window.setTimeout(drawMini, left);
    else { takePhoto(dpr); photoKey = key; photoOf = b; photoAt = performance.now(); }
  }
  const view = app.viewport(), { s, ox, oy } = place;
  mctx.setTransform(1, 0, 0, 1, 0, 0);
  mctx.drawImage(photo.canvas, 0, 0);
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  mctx.save();
  mctx.beginPath();
  mctx.rect(1, 1, W - 2, H - 2);
  mctx.clip();
  mctx.strokeStyle = '#3b5bfd';
  mctx.lineWidth = 1.5;
  mctx.fillStyle = 'rgba(59,91,253,0.06)';
  mctx.fillRect(view.x * s + ox, view.y * s + oy, view.w * s, view.h * s);
  mctx.strokeRect(view.x * s + ox, view.y * s + oy, view.w * s, view.h * s);
  mctx.restore();
}
app.on('render', drawMini);
app.on('settings', drawMini);
const jump = (ev: PointerEvent) => {
  const { s, ox, oy } = place;
  const r = mini.getBoundingClientRect();
  const wx = (ev.clientX - r.left - ox) / s, wy = (ev.clientY - r.top - oy) / s;
  app.cam.x = wx - innerWidth / 2 / app.cam.zoom;
  app.cam.y = wy - innerHeight / 2 / app.cam.zoom;
  app.emit('camera');
  app.redraw();
};
mini.addEventListener('pointerdown', (ev) => { mini.setPointerCapture(ev.pointerId); jump(ev); });
mini.addEventListener('pointermove', (ev) => { if (ev.buttons) jump(ev); });

export function mountZoombar(root: HTMLElement) {
  root.append(mini, bar);
  sync();
  drawMini();
  void icon;
}
