// Zoom (abajo a la derecha), ayuda y minimapa.
import { app } from '../app';
import { zoomToSelection } from '../actions';
import { bounds, unionRect } from '../model';
import { drawBoard } from '../render';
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
  pct.textContent = Math.round(app.cam.zoom * 100) + '%';
}
app.on('camera', sync);

// --- minimapa ---
const mini = h('canvas.minimap') as HTMLCanvasElement;
const mctx = mini.getContext('2d')!;
let miniTimer = 0;

function drawMini() {
  mini.style.display = app.settings.minimap ? '' : 'none';
  if (!app.settings.minimap) return;
  const W = 220, H = 150, dpr = devicePixelRatio || 1;
  mini.width = W * dpr; mini.height = H * dpr;
  const content = unionRect(app.board.all().map((e) => bounds(app.board, e)));
  const view = app.viewport();
  // zona fija del mundo (contenido + margen, mínimo 4000×2700): el recuadro de la vista crece y se achica con el zoom
  const cx = content ? content.x + content.w / 2 : 0, cy = content ? content.y + content.h / 2 : 0;
  const base = { x: cx - 2000, y: cy - 1350, w: 4000, h: 2700 };
  const pad = content ? Math.max(content.w, content.h) * 0.15 : 0;
  const r = unionRect(content ? [base, { x: content.x - pad, y: content.y - pad, w: content.w + pad * 2, h: content.h + pad * 2 }] : [base])!;
  const s = Math.min(W / r.w, H / r.h) * 0.9;
  const ox = (W - r.w * s) / 2 - r.x * s, oy = (H - r.h * s) / 2 - r.y * s;
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  mctx.fillStyle = app.bg;
  mctx.fillRect(0, 0, W, H);
  mctx.setTransform(dpr * s, 0, 0, dpr * s, ox * dpr, oy * dpr);
  drawBoard(mctx, app.board, null, s, undefined, undefined, false);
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
  mini.dataset.s = String(s); mini.dataset.ox = String(ox); mini.dataset.oy = String(oy);
}
app.on('render', () => { clearTimeout(miniTimer); miniTimer = window.setTimeout(drawMini, 60); });
app.on('settings', drawMini);
app.on('camera', () => { clearTimeout(miniTimer); miniTimer = window.setTimeout(drawMini, 30); });
const jump = (ev: PointerEvent) => {
  const s = Number(mini.dataset.s), ox = Number(mini.dataset.ox), oy = Number(mini.dataset.oy);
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
