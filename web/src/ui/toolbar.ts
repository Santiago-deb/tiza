// Barra de herramientas izquierda y sus menús desplegables.
import { app, PALETTE, STICKY_COLORS, type LineKind, type Tool } from '../app';
import { redo, undo } from '../actions';
import { type ShapeKind } from '../model';
import { FORMATS, TEMPLATES } from '../templates';
import { h, icon, iconButton } from './dom';
import { closePopovers, popover, togglePopover } from './menu';
import { bindAssistantButton } from './assistant';
import { openEmojiPanel, openToolsPanel, openTemplatesPanel } from './panels';

const bar = h('div.toolbar-left');
const main = h('div.panel.tools');
const undoBox = h('div.panel.tools.undo');
const ai = h('button.ai-btn', { 'data-tip': 'Asistente (Claude, Codex…)', 'data-tip-pos': 'right', 'aria-label': 'Asistente' }, icon('sparkles', 22));
bindAssistantButton(ai as HTMLButtonElement);
bar.append(ai, main, undoBox);

const buttons = new Map<string, HTMLButtonElement>();

// Ícono relleno cuando la herramienta está activa: 'all' rellena todo, 'first' solo la silueta (los detalles quedan claros).
const FILL: Record<string, 'all' | 'first'> = {
  select: 'all', formats: 'first', templates: 'all', sticky: 'first', text: 'all', shapes: 'all', pen: 'all',
  frame: 'all', stickers: 'first', comment: 'first', more: 'all',
};

function toolBtn(key: string, ic: string, tip: string, shortcut: string | undefined, onclick: (b: HTMLButtonElement) => void, tools: Tool[]) {
  const b = iconButton(ic, tip, () => onclick(b), shortcut, 'right');
  b.dataset.fill = FILL[key] ?? 'all';
  // la silueta de la carita es el último trazo: pasarla adelante para rellenarla debajo de ojos y boca
  const svg = b.querySelector('svg');
  if (key === 'stickers' && svg?.lastElementChild) svg.prepend(svg.lastElementChild);
  b.dataset.tools = tools.join(',');
  buttons.set(key, b);
  main.append(b);
  return b;
}

function sync() {
  for (const b of buttons.values()) b.classList.toggle('active', (b.dataset.tools ?? '').split(',').includes(app.tool));
  // el ícono del lápiz refleja la herramienta de dibujo elegida
  const pen = buttons.get('pen')!;
  const penIcon = ({ highlighter: 'highlighter', smart: 'smart', eraser: 'eraser', precision: 'scissors', lasso: 'lasso' } as Record<string, string>)[app.tool] ?? 'pen';
  pen.replaceChildren(icon(penIcon));
}
app.on('tool', sync);

toolBtn('select', 'select', 'Seleccionar (otra vez: mano para desplazar)', 'V', () => { app.toggleSelect(); closePopovers(); }, ['select']);

toolBtn('formats', 'formats', 'Formatos', undefined, (b) => togglePopover(b, () => formatsMenu(), 'right'), []);

toolBtn('templates', 'templates', 'Plantillas', undefined, (b) => openTemplatesPanel(b), []);

toolBtn('sticky', 'sticky', 'Nota adhesiva', 'N', (b) => { app.setTool('sticky'); popover(b, stickyMenu(), 'right'); }, ['sticky']);

toolBtn('text', 'text', 'Texto', 'T', () => { app.setTool('text'); closePopovers(); }, ['text']);

toolBtn('shapes', 'shapes', 'Formas y líneas', 'S', (b) => { popover(b, shapesMenu(false), 'right'); }, ['shape', 'line']);

toolBtn('pen', 'pen', 'Dibujo a mano alzada', 'P', (b) => {
  // P o clic: elige el lápiz y abre su menú; con el lápiz ya elegido, pliega / despliega el menú
  if (!['pen', 'highlighter', 'smart', 'eraser', 'precision', 'lasso'].includes(app.tool)) { app.setTool('pen'); popover(b, penMenu(), 'right'); }
  else togglePopover(b, () => penMenu(), 'right');
}, ['pen', 'highlighter', 'smart', 'eraser', 'precision', 'lasso']);

toolBtn('frame', 'frame', 'Marco', 'F', (b) => { app.setTool('frame'); app.framePreset = null; popover(b, frameMenu(), 'right'); }, ['frame']);

toolBtn('stickers', 'smile', 'Stickers y emojis', undefined, (b) => openEmojiPanel(b), ['emoji']);

toolBtn('comment', 'comment', 'Comentario', 'C', () => { app.setTool('comment'); closePopovers(); }, ['comment']);

toolBtn('more', 'plus', 'Herramientas, medios e integraciones', undefined, (b) => openToolsPanel(b), ['laser']);

const ub = iconButton('undo', 'Deshacer', undo, 'Ctrl+Z', 'right');
const rb = iconButton('redo', 'Rehacer', redo, 'Ctrl+Shift+Z', 'right');
undoBox.append(ub, rb);
function syncUndo() {
  ub.disabled = !app.board.undo.canUndo();
  rb.disabled = !app.board.undo.canRedo();
  undoBox.style.display = app.settings.undoControls ? '' : 'none';
}
app.on('render', syncUndo);
app.on('settings', syncUndo);

// --- menús ---

function formatsMenu() {
  const list = h('div.menu.formats');
  for (const f of FORMATS) {
    const row = h('button.menu-item', {}, h('span.fmt-icon', { style: `color:${f.color}` }, icon(f.icon, 18)), h('span.label', {}, f.name));
    row.addEventListener('click', () => { closePopovers(); f.build(); });
    list.append(row);
  }
  list.append(h('hr'));
  const more = h('button.menu-item', {}, h('span.fmt-icon', { style: 'color:#7c3aed' }, icon('templates', 18)), h('span.label', {}, 'Más plantillas'));
  more.addEventListener('click', () => openTemplatesPanel(buttons.get('templates')!));
  list.append(more);
  return list;
}

function stickyMenu() {
  const wrap = h('div.sticky-menu');
  const grid = h('div.sticky-grid');
  for (const c of STICKY_COLORS) {
    const sw = h('button.sticky-swatch' + (c === app.stickyColor ? '.on' : ''), { style: `background:${c}`, 'aria-label': 'Color ' + c });
    sw.addEventListener('click', () => {
      app.stickyColor = c;
      grid.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
      sw.classList.add('on');
      app.setTool('sticky');
    });
    grid.append(sw);
  }
  const stack = h('button.wide-btn' + (app.stickyStack ? '.on' : ''), { 'data-tip': 'Ctrl+Enter crea la nota siguiente', 'data-tip-pos': 'bottom' }, icon('layers', 18), 'Pila');
  stack.addEventListener('click', () => { app.stickyStack = !app.stickyStack; stack.classList.toggle('on', app.stickyStack); });
  wrap.append(grid, stack);
  return wrap;
}

const BASIC_SHAPES: [ShapeKind, string, string][] = [
  ['rect', 'rect', 'Rectángulo'], ['round', 'round', 'Rectángulo redondeado'], ['ellipse', 'circle', 'Óvalo'], ['diamond', 'diamond', 'Rombo'],
  ['star', 'star', 'Estrella'], ['triangle', 'triangle', 'Triángulo'], ['bubble', 'bubble', 'Globo de diálogo'], ['arrow', 'arrow-big-right', 'Flecha de bloque'],
];
const MORE_SHAPES: [ShapeKind, string, string][] = [
  ['parallelogram', 'parallelogram', 'Paralelogramo'], ['trapezoid', 'trapezoid', 'Trapecio'], ['hexagon', 'hexagon', 'Hexágono'], ['pentagon', 'pentagon', 'Pentágono'],
  ['octagon', 'octagon', 'Octógono'], ['cross', 'cross', 'Cruz'], ['cylinder', 'cylinder', 'Cilindro'], ['cloud', 'cloud', 'Nube'],
];
const LINES: [LineKind, string, string, string][] = [
  ['straight', 'line', 'Línea', 'L'], ['arrow', 'arrow', 'Flecha', 'L'], ['elbow', 'elbow', 'Conector en codo', ''], ['curve', 'curve', 'Conector curvo', ''],
];

function shapesMenu(expanded: boolean): HTMLElement {
  const wrap = h('div.shapes-menu');
  const lines = h('div.icon-grid.four');
  for (const [k, ic, tip, key] of LINES) {
    const b = iconButton(ic, tip, () => { app.lineKind = k; app.setTool('line'); closePopovers(); }, key || undefined, 'bottom');
    b.classList.toggle('active', app.tool === 'line' && app.lineKind === k);
    lines.append(b);
  }
  const shapes = h('div.icon-grid.four');
  for (const [k, ic, tip] of expanded ? [...BASIC_SHAPES, ...MORE_SHAPES] : BASIC_SHAPES) {
    const b = iconButton(ic, tip, () => { app.shapeKind = k; app.setTool('shape'); closePopovers(); }, k === 'rect' ? 'R' : k === 'ellipse' ? 'O' : undefined, 'bottom');
    b.classList.toggle('active', app.tool === 'shape' && app.shapeKind === k);
    shapes.append(b);
  }
  const more = h('button.wide-btn', {}, expanded ? 'Menos formas' : 'Más formas');
  more.addEventListener('click', () => {
    const p = wrap.closest('.popover');
    wrap.replaceWith(shapesMenu(!expanded));
    p?.querySelector('.shapes-menu');
  });
  const diag = h('button.menu-item.center', {}, icon('diagram', 18), h('span.label', {}, 'Crear diagrama'));
  diag.addEventListener('click', () => { closePopovers(); FORMATS[0].build(); });
  wrap.append(lines, h('hr'), shapes, more, h('hr'), diag);
  return wrap;
}

function penMenu(): HTMLElement {
  const col = h('div.pen-menu');
  const tools: [Tool, string, string, string | undefined][] = [
    ['pen', 'pen', 'Lápiz', 'P'], ['highlighter', 'highlighter', 'Resaltador', 'Shift+P'], ['smart', 'smart', 'Dibujo inteligente (detecta líneas y formas)', undefined],
    ['eraser', 'eraser', 'Borrador (trazos enteros)', 'E'], ['precision', 'scissors', 'Borrador de precisión', undefined], ['lasso', 'lasso', 'Lazo', undefined],
  ];
  for (const [t, ic, tip, key] of tools) {
    const b = iconButton(ic, tip, () => { app.setTool(t); col.querySelectorAll('.icon-btn').forEach((x) => x.classList.remove('active')); b.classList.add('active'); }, key, 'right');
    b.classList.toggle('active', app.tool === t);
    col.append(b);
  }
  col.append(h('hr'));
  app.pen.presets.forEach((c, i) => {
    const dot = h('button.pen-preset' + (i === app.pen.active ? '.on' : ''), { 'aria-label': 'Color ' + (i + 1) }, h('span', { style: `background:${c};width:${Math.min(10, 2 + app.pen.width)}px;height:${Math.min(10, 2 + app.pen.width)}px` }));
    dot.addEventListener('click', () => {
      if (app.pen.active === i) { popover(dot, penOptions(i, dot), 'right', 1); return; }
      app.pen.active = i;
      app.pen.color = c;
      if (!['pen', 'smart'].includes(app.tool)) app.setTool('pen');
      col.replaceWith(penMenu());
    });
    col.append(dot);
  });
  return col;
}

function penOptions(i: number, dot: HTMLElement): HTMLElement {
  const wrap = h('div.pen-options');
  const val = h('span.val', {}, String(app.pen.width));
  const range = h('input', { type: 'range', min: 1, max: 24, value: app.pen.width }) as HTMLInputElement;
  range.addEventListener('input', () => { app.pen.width = Number(range.value); val.textContent = range.value; });
  wrap.append(h('div.opt-title', {}, 'Grosor'), h('div.range-row', {}, val, range), h('div.opt-title', {}, 'Colores'), colorGrid(app.pen.presets[i], (c) => {
    app.pen.presets[i] = c;
    app.pen.color = c;
    (dot.firstChild as HTMLElement).style.background = c;
  }, false));
  return wrap;
}

export function colorGrid(current: string | undefined, pick: (c: string) => void, allowNone = true): HTMLElement {
  const grid = h('div.color-grid');
  for (const c of PALETTE) {
    if (c === 'transparent' && !allowNone) continue;
    const b = h('button.color' + (c === 'transparent' ? '.none' : '') + (c === current ? '.on' : ''), { style: c === 'transparent' ? '' : `background:${c}`, 'aria-label': c === 'transparent' ? 'Sin color' : c });
    b.addEventListener('click', () => { grid.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); pick(c); });
    grid.append(b);
  }
  const custom = h('input.custom-color', { type: 'color', value: current && current.startsWith('#') && current.length === 7 ? current : '#3b5bfd', 'data-tip': 'Color personalizado', 'data-tip-pos': 'bottom' }) as HTMLInputElement;
  custom.addEventListener('input', () => pick(custom.value));
  grid.append(custom);
  return grid;
}

const FRAME_PRESETS: [string, string, [number, number] | null][] = [
  ['frame', 'Libre', null], ['file', 'A4', [794, 1123]], ['file-text', 'Carta', [816, 1056]],
  ['wide', '16:9', [1280, 720]], ['rect', '4:3', [1024, 768]], ['square', '1:1', [800, 800]],
  ['phone', 'Celular', [390, 844]], ['tablet', 'Tablet', [820, 1180]], ['monitor', 'Escritorio', [1440, 1024]],
];

function frameMenu(): HTMLElement {
  const wrap = h('div.frame-menu');
  const grid = h('div.frame-grid');
  for (const [ic, label, size] of FRAME_PRESETS) {
    const b = h('button.frame-preset', {}, icon(ic, 22), h('span', {}, label));
    b.addEventListener('click', () => {
      if (!size) { app.framePreset = null; app.setTool('frame'); closePopovers(); return; }
      // un preset se coloca al centro de la vista directamente
      const [cx, cy] = app.center();
      const n = app.board.all().filter((e) => e.type === 'frame').length + 1;
      const id = app.board.add({ type: 'frame', x: cx - size[0] / 2, y: cy - size[1] / 2, w: size[0], h: size[1], fill: '#ffffff', text: `${label} ${n}` });
      app.setTool('select');
      app.select([id]);
      app.fit(app.selectionBounds(), app.cam.zoom);
      closePopovers();
    });
    grid.append(b);
  }
  wrap.append(grid, h('hr'));
  for (const f of FORMATS.filter((x) => ['slides', 'diagram'].includes(x.id))) {
    const row = h('button.menu-item', {}, h('span.fmt-icon', { style: `color:${f.color}` }, icon(f.icon, 18)), h('span.label', {}, f.name));
    row.addEventListener('click', () => { closePopovers(); f.build(); });
    wrap.append(row);
  }
  return wrap;
}

/** Atajo de una herramienta que vive en un menú (P, Shift+P, E, R, O, L, N, F y números):
 *  si no está elegida, la elige y abre el menú; si ya lo está, pliega / despliega el menú. */
export function pickMenuTool(group: 'pen' | 'shapes' | 'sticky' | 'frame', id: string, choose: () => void) {
  const b = buttons.get(group);
  if (!b) return;
  const current = app.tool + (app.tool === 'shape' ? ':' + app.shapeKind : app.tool === 'line' ? ':' + app.lineKind : '');
  const build = () => group === 'pen' ? penMenu() : group === 'shapes' ? shapesMenu(false) : group === 'sticky' ? stickyMenu() : frameMenu();
  if (current !== id) { choose(); popover(b, build(), 'right'); }
  else togglePopover(b, build, 'right');
}

export function mountToolbar(root: HTMLElement) {
  root.append(bar);
  sync();
  syncUndo();
}

export { TEMPLATES };
