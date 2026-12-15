// Barra contextual: aparece arriba de lo seleccionado con las opciones que le corresponden.
import { app } from '../app';
import * as A from '../actions';
import { copyAsPNG, exportCSV } from '../io';
import { type El, type ShapeKind } from '../model';
import { textHeight } from '../render';
import { h, icon, toast } from './dom';
import { closePopovers, menu, popover, togglePopover } from './menu';
import { openCommentFor } from './panels';
import { colorGrid } from './toolbar';

const bar = h('div.panel.context-bar');
let hidden = true;

const FONTS = ['Noto Sans', 'Inter', 'Roboto', 'Open Sans', 'Lato', 'Georgia', 'Times New Roman', 'Courier New', 'Comic Sans MS', 'Caveat', 'Arial'];

function sep() { return h('span.sep'); }

function btn(ic: string, tip: string, onclick: (b: HTMLButtonElement) => void, active = false, key?: string) {
  const b = h('button.icon-btn' + (active ? '.active' : ''), { 'data-tip': tip, 'data-key': key, 'data-tip-pos': 'top' }, icon(ic, 18));
  b.addEventListener('click', () => onclick(b));
  return b;
}

const SHAPE_CHOICES: [El['type'], ShapeKind | null, string, string][] = [
  ['text', null, 'text', 'Texto'], ['sticky', null, 'sticky', 'Nota'], ['shape', 'rect', 'rect', 'Rectángulo'], ['shape', 'round', 'round', 'Redondeado'],
  ['shape', 'ellipse', 'circle', 'Óvalo'], ['shape', 'triangle', 'triangle', 'Triángulo'], ['shape', 'diamond', 'diamond', 'Rombo'], ['shape', 'bubble', 'bubble', 'Globo'],
  ['shape', 'parallelogram', 'parallelogram', 'Paralelogramo'], ['shape', 'star', 'star', 'Estrella'], ['shape', 'hexagon', 'hexagon', 'Hexágono'], ['shape', 'cylinder', 'cylinder', 'Cilindro'],
];

/** Convierte entre texto, nota y formas manteniendo el contenido. */
function convert(type: El['type'], shape: ShapeKind | null) {
  app.board.transact(() => {
    for (const e of app.selected()) {
      if (!['text', 'sticky', 'shape'].includes(e.type)) continue;
      const patch: Partial<El> = { type, shape: shape ?? undefined };
      if (type === 'sticky') Object.assign(patch, { fill: e.type === 'sticky' ? e.fill : app.stickyColor, w: Math.max(e.w, 160), h: Math.max(e.w, 160), stroke: undefined, fontSize: undefined });
      if (type === 'shape') Object.assign(patch, { fill: e.type === 'shape' ? e.fill : '#ffffff', stroke: e.stroke ?? '#1a1a1a', strokeWidth: e.strokeWidth ?? 2, h: Math.max(e.h, 60) });
      if (type === 'text') Object.assign(patch, { fill: undefined, stroke: undefined, fontSize: e.fontSize || 16 });
      app.board.update(e.id, patch);
      if (type === 'text') { const cur = app.board.get(e.id)!; app.board.update(e.id, { h: textHeight(cur) }); }
    }
  });
}

function textControls(first: El): HTMLElement[] {
  const out: HTMLElement[] = [];
  const fontBtn = h('button.text-btn', { 'data-tip': 'Fuente', 'data-tip-pos': 'top' }, first.font ?? 'Noto Sans');
  fontBtn.addEventListener('click', () => togglePopover(fontBtn, () => menu(FONTS.map((f) => ({ label: f, radio: () => (first.font ?? 'Noto Sans') === f, action: () => A.styleSelection({ font: f }) }))), 'bottom'));
  const size = first.fontSize || (first.type === 'sticky' ? 0 : 14);
  const sizeInput = h('input.size-input', { value: size ? String(Math.round(size)) : 'Auto', 'data-tip': 'Tamaño', 'data-tip-pos': 'top' }) as HTMLInputElement;
  sizeInput.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') sizeInput.blur(); });
  sizeInput.addEventListener('change', () => {
    const v = parseFloat(sizeInput.value);
    A.styleSelection({ fontSize: isFinite(v) && v > 0 ? Math.min(400, v) : undefined });
  });
  const steps = h('span.steps');
  const up = h('button', { 'aria-label': 'Más grande' }, icon('chevron-up', 12));
  const down = h('button', { 'aria-label': 'Más chico' }, icon('chevron-down', 12));
  const bump = (d: number) => A.styleSelection({ fontSize: Math.max(4, Math.round((app.selected()[0].fontSize || 14) + d)) });
  up.addEventListener('click', () => bump(first.fontSize && first.fontSize >= 24 ? 4 : 2));
  down.addEventListener('click', () => bump(first.fontSize && first.fontSize > 24 ? -4 : -2));
  steps.append(up, down);
  out.push(fontBtn, sep(), sizeInput, steps, sep());
  out.push(btn('bold', 'Negrita', () => A.styleSelection({ bold: !first.bold || undefined }), !!first.bold, 'Ctrl+B'));
  const alignIc = first.align === 'right' ? 'align-right' : first.align === 'center' || (!first.align && first.type !== 'text') ? 'align-center' : 'align-left';
  out.push(btn(alignIc, 'Alineación y estilo', (b) => togglePopover(b, () => h('div.mini-row', {},
    ...(['left', 'center', 'right'] as const).map((a) => btn('align-' + a, { left: 'Izquierda', center: 'Centro', right: 'Derecha' }[a], () => A.styleSelection({ align: a }), (first.align ?? (first.type === 'text' ? 'left' : 'center')) === a)),
    h('span.sep'),
    btn('italic', 'Cursiva', () => A.styleSelection({ italic: !first.italic || undefined }), !!first.italic, 'Ctrl+I'),
    btn('underline', 'Subrayado', () => A.styleSelection({ underline: !first.underline || undefined }), !!first.underline, 'Ctrl+U'),
    btn('strike', 'Tachado', () => A.styleSelection({ strike: !first.strike || undefined }), !!first.strike),
  ), 'bottom')));
  out.push(btn('list', 'Lista con viñetas', () => A.styleSelection({ list: !first.list || undefined }), !!first.list));
  out.push(btn('spacing', 'Interlineado', (b) => togglePopover(b, () => menu([1, 1.15, 1.3, 1.5, 2].map((v) => ({ label: String(v), radio: () => (first.lineHeight ?? 1.4) === v, action: () => A.styleSelection({ lineHeight: v }) }))), 'bottom')));
  out.push(btn('link', first.link ? 'Enlace: ' + first.link : 'Enlace', () => editLink(first), !!first.link, 'Ctrl+Alt+K'));
  // color del texto: el ícono muestra el color actual debajo
  const tc = btn('baseline', 'Color del texto', (b) => togglePopover(b, () => colorPanel(first.color, (c) => A.styleSelection({ color: c === 'transparent' ? undefined : c }), false), 'bottom'));
  tc.style.setProperty('--swatch', first.color ?? '#1a1a1a');
  tc.classList.add('with-swatch');
  out.push(tc);
  out.push(btn('highlighter', 'Resaltar', (b) => togglePopover(b, () => colorPanel(first.highlight, (c) => A.styleSelection({ highlight: c === 'transparent' ? undefined : c })), 'bottom')));
  return out;
}

function colorPanel(current: string | undefined, pick: (c: string) => void, allowNone = true, opacity?: { value: number; set: (v: number) => void }) {
  const wrap = h('div.color-panel', {}, h('div.opt-title', {}, 'Colores'), colorGrid(current, pick, allowNone));
  if (opacity) {
    const val = h('span.val', {}, Math.round(opacity.value * 100) + '%');
    const r = h('input', { type: 'range', min: 0, max: 100, value: Math.round(opacity.value * 100) }) as HTMLInputElement;
    r.addEventListener('input', () => { val.textContent = r.value + '%'; opacity.set(Number(r.value) / 100); });
    wrap.append(h('div.opt-title', {}, 'Opacidad'), h('div.range-row', {}, val, r));
  }
  return wrap;
}

function borderPanel(first: El) {
  const wrap = colorPanel(first.stroke, (c) => A.styleSelection({ stroke: c }), true, { value: first.strokeOpacity ?? 1, set: (v) => A.styleSelection({ strokeOpacity: v }) });
  const styles = h('div.mini-row');
  for (const [s, label] of [['solid', '———'], ['dashed', '– – –'], ['dotted', '·······']] as const) {
    const b = h('button.style-btn' + ((first.strokeStyle ?? 'solid') === s ? '.active' : ''), {}, label);
    b.addEventListener('click', () => { styles.querySelectorAll('.active').forEach((x) => x.classList.remove('active')); b.classList.add('active'); A.styleSelection({ strokeStyle: s }); });
    styles.append(b);
  }
  const val = h('span.val', {}, String(first.strokeWidth ?? (first.type === 'text' ? 0 : 2)));
  const r = h('input', { type: 'range', min: 0, max: 24, value: first.strokeWidth ?? (first.type === 'text' ? 0 : 2) }) as HTMLInputElement;
  r.addEventListener('input', () => { val.textContent = r.value; A.styleSelection({ strokeWidth: Number(r.value) }); });
  wrap.append(h('div.opt-title', {}, 'Estilo'), styles, h('div.opt-title', {}, 'Grosor'), h('div.range-row', {}, val, r));
  return wrap;
}

function editLink(e: El) {
  const input = h('input.text-input', { value: e.link ?? '', placeholder: 'https://…' }) as HTMLInputElement;
  const open = h('button.btn', {}, 'Abrir');
  const save = h('button.btn.primary', {}, 'Guardar');
  input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') save.click(); });
  save.addEventListener('click', () => { A.styleSelection({ link: input.value.trim() || undefined }); closePopovers(); });
  open.addEventListener('click', () => openLink(input.value.trim()));
  popover(bar, h('div.form.link-form', {}, input, h('div.row', {}, open, save)), 'bottom');
  setTimeout(() => input.focus(), 0);
}

export async function openLink(url: string) {
  if (!/^https?:\/\//.test(url)) { toast('Solo enlaces http(s)'); return; }
  if ('__TAURI_INTERNALS__' in window) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('plugin:opener|open_url', { url });
  } else window.open(url, '_blank', 'noopener');
}

function moreMenu() {
  const locked = app.selected().every((e) => e.locked);
  return menu([
    { label: 'Copiar', icon: 'copy', shortcut: 'Ctrl C', action: A.copySelection },
    { label: 'Copiar como imagen (PNG)', icon: 'image', shortcut: 'Ctrl Shift C', action: copyAsPNG },
    { label: 'Duplicar', icon: 'copy', shortcut: 'Ctrl D', action: A.duplicateSelection },
    { label: 'Borrar', icon: 'trash', shortcut: 'Supr', action: A.deleteSelection },
    { separator: true },
    { label: 'Agregar comentario', icon: 'comment', action: commentOnSelection },
    { label: 'Copiar estilo', icon: 'brush', shortcut: 'Ctrl Alt C', action: A.copyStyle },
    { label: 'Pegar estilo', icon: 'paste', shortcut: 'Ctrl Alt V', action: A.pasteStyle, disabled: !app.styleClipboard },
    { label: 'Ordenar', icon: 'layers', submenu: () => [
      { label: 'Traer al frente', icon: 'front', shortcut: 'RePág', action: A.bringToFront },
      { label: 'Enviar al fondo', icon: 'back', shortcut: 'AvPág', action: A.sendToBack },
      { label: 'Agrupar', icon: 'group', shortcut: 'Ctrl G', action: A.group },
      { label: 'Desagrupar', icon: 'ungroup', shortcut: 'Ctrl Shift G', action: A.ungroup },
    ] },
    { separator: true },
    { label: 'Enlazar a…', icon: 'link', shortcut: 'Ctrl Alt K', action: () => editLink(app.selected()[0]) },
    { label: locked ? 'Desbloquear' : 'Bloquear', icon: locked ? 'unlock' : 'lock', shortcut: 'Ctrl Shift L', action: A.toggleLock },
    { label: 'Crear marco', icon: 'frame', action: A.createFrameAroundSelection },
    { separator: true },
    { label: 'Exportar a CSV (Excel)', icon: 'table', action: exportCSV },
  ]);
}

function commentOnSelection() {
  const b = app.selectionBounds();
  if (!b) return;
  const id = app.board.add({ type: 'comment', x: b.x + b.w, y: b.y, w: 1, h: 1, thread: '[]' });
  app.select([id]);
  openCommentFor(app.board.get(id)!);
}

function build() {
  const sel = app.selected();
  if (app.dragging()) { hide(); return; } // se arma una sola vez, al soltar
  shown = sel;
  bar.replaceChildren();
  if (!sel.length || app.editing || document.body.classList.contains('presenting')) { hide(); return; }
  const first = sel[0];
  const types = new Set(sel.map((e) => e.type));
  const textish = [...types].every((t) => ['text', 'sticky', 'shape'].includes(t));
  const items: HTMLElement[] = [];

  if (first.locked) {
    items.push(btn('lock', 'Desbloquear', A.toggleLock, true, 'Ctrl+Shift+L'));
  } else {
    if (textish) {
      const sb = btn(first.type === 'sticky' ? 'sticky' : first.type === 'text' ? 'text' : (first.shape === 'ellipse' ? 'circle' : first.shape ?? 'rect'), 'Cambiar tipo de forma', (b) => togglePopover(b, () => {
        const grid = h('div.icon-grid.three');
        for (const [t, k, ic, tip] of SHAPE_CHOICES) {
          const x = h('button.icon-btn', { 'data-tip': tip, 'data-tip-pos': 'bottom' }, icon(ic, 18));
          x.addEventListener('click', () => { convert(t, k); closePopovers(); });
          grid.append(x);
        }
        return grid;
      }, 'bottom'));
      items.push(sb, sep(), ...textControls(first), sep());
    }
    if (types.has('sticky') && types.size === 1) {
      const fill = h('button.icon-btn', { 'data-tip': 'Color de la nota', 'data-tip-pos': 'top' }, h('span.dot', { style: `background:${first.fill}` }));
      fill.addEventListener('click', () => togglePopover(fill, () => {
        const grid = h('div.sticky-grid.small');
        for (const c of ['#fff9b1', '#ffd94d', '#ffb27a', '#ff9d9d', '#ffcce6', '#f59ee6', '#a6ccf5', '#b4a7f5', '#8fdcf5', '#7ab4ff', '#7fe0cf', '#6cd68a', '#d1f19b', '#b8e05f', '#f2f3f5', '#1f1f1f']) {
          const s = h('button.sticky-swatch', { style: `background:${c}` });
          s.addEventListener('click', () => { A.styleSelection({ fill: c }); app.stickyColor = c; closePopovers(); });
          grid.append(s);
        }
        return grid;
      }, 'bottom'));
      items.push(fill);
    }
    if ([...types].some((t) => t === 'shape' || t === 'text' || t === 'frame')) {
      const border = btn('circle-dashed', 'Borde: estilo, opacidad y color', (b) => togglePopover(b, () => borderPanel(first), 'bottom'));
      border.classList.add('with-swatch');
      border.style.setProperty('--swatch', first.stroke && first.stroke !== 'transparent' ? first.stroke : 'transparent');
      const fillB = h('button.icon-btn.fill-btn', { 'data-tip': 'Relleno y opacidad', 'data-tip-pos': 'top' }, h('span.dot' + (!first.fill || first.fill === 'transparent' ? '.none' : ''), { style: first.fill && first.fill !== 'transparent' ? `background:${first.fill}` : '' }));
      fillB.addEventListener('click', () => togglePopover(fillB, () => colorPanel(first.fill, (c) => A.styleSelection({ fill: c }), true, { value: first.fillOpacity ?? 1, set: (v) => A.styleSelection({ fillOpacity: v }) }), 'bottom'));
      if (!types.has('frame')) items.push(border);
      items.push(fillB, sep());
    }
    if (types.has('line') && types.size === 1) items.push(...lineControls(first), sep());
    if (types.has('stroke') && types.size === 1) {
      const c = h('button.icon-btn', { 'data-tip': 'Color y grosor del trazo', 'data-tip-pos': 'top' }, h('span.dot', { style: `background:${first.stroke}` }));
      c.addEventListener('click', () => togglePopover(c, () => {
        const w = colorPanel(first.stroke, (col) => A.styleSelection({ stroke: col }), false);
        const val = h('span.val', {}, String(first.strokeWidth ?? 2));
        const r = h('input', { type: 'range', min: 1, max: 40, value: first.strokeWidth ?? 2 }) as HTMLInputElement;
        r.addEventListener('input', () => { val.textContent = r.value; A.styleSelection({ strokeWidth: Number(r.value) }); });
        w.append(h('div.opt-title', {}, 'Grosor'), h('div.range-row', {}, val, r));
        return w;
      }, 'bottom'));
      items.push(c, sep());
    }
    if (first.type === 'frame' && sel.length === 1) {
      const fit = btn('fit', 'Ajustar el marco al contenido', () => fitFrame(first));
      items.push(fit, sep());
    }
    if (first.link && sel.length === 1) items.push(btn('link', 'Abrir ' + first.link, () => openLink(first.link!)));
    items.push(btn('comment', 'Comentar', commentOnSelection));
    items.push(btn('unlock', 'Bloquear', A.toggleLock, false, 'Ctrl+Shift+L'));
  }
  const m = btn('more', 'Más', (b) => togglePopover(b, moreMenu, 'bottom-end'));
  items.push(m);
  bar.append(...items);
  hidden = false;
  bar.style.display = '';
  size = bar.getBoundingClientRect(); // se mide una vez: hacerlo en cada cuadro obliga a recalcular la página
  place();
}

function lineControls(first: El): HTMLElement[] {
  const color = h('button.icon-btn', { 'data-tip': 'Color y grosor', 'data-tip-pos': 'top' }, h('span.dot', { style: `background:${first.stroke ?? '#1a1a1a'}` }));
  color.addEventListener('click', () => togglePopover(color, () => borderPanel(first), 'bottom'));
  const route = btn(first.route === 'elbow' ? 'elbow' : first.route === 'curve' ? 'curve' : 'line', 'Tipo de conector', (b) => togglePopover(b, () => menu([
    { label: 'Recta', icon: 'line', radio: () => (first.route ?? 'straight') === 'straight', action: () => A.styleSelection({ route: 'straight' }) },
    { label: 'En codo', icon: 'elbow', radio: () => first.route === 'elbow', action: () => A.styleSelection({ route: 'elbow' }) },
    { label: 'Curva', icon: 'curve', radio: () => first.route === 'curve', action: () => A.styleSelection({ route: 'curve' }) },
  ]), 'bottom'));
  const caps = (end: 'startCap' | 'endCap', label: string) => btn(end === 'endCap' ? 'arrow' : 'line', label, (b) => togglePopover(b, () => menu([
    { label: 'Nada', radio: () => (first[end] ?? 'none') === 'none', action: () => A.styleSelection({ [end]: 'none' }) },
    { label: 'Flecha', radio: () => first[end] === 'arrow', action: () => A.styleSelection({ [end]: 'arrow' }) },
    { label: 'Punto', radio: () => first[end] === 'dot', action: () => A.styleSelection({ [end]: 'dot' }) },
  ]), 'bottom'));
  const swap = btn('redo', 'Invertir dirección', () => {
    const e = app.board.get(first.id)!;
    const p = e.pts ?? [0, 0, 0, 0];
    app.board.update(e.id, { from: e.to, fromAt: e.toAt, to: e.from, toAt: e.fromAt, pts: [p[2], p[3], p[0], p[1]], startCap: e.endCap, endCap: e.startCap });
  });
  const label = btn('text', 'Texto en la línea', () => A.editSelection());
  return [color, route, caps('startCap', 'Inicio de la línea'), caps('endCap', 'Fin de la línea'), swap, label];
}

function fitFrame(old: El) {
  const f = app.board.get(old.id);
  if (!f) return;
  const inside = app.board.all().filter((e) => e.id !== f.id && e.type !== 'frame' && e.x < f.x + f.w && e.x + e.w > f.x && e.y < f.y + f.h && e.y + e.h > f.y);
  if (!inside.length) { toast('El marco está vacío'); return; }
  const pad = 40;
  const x0 = Math.min(...inside.map((e) => e.x)), y0 = Math.min(...inside.map((e) => e.y));
  const x1 = Math.max(...inside.map((e) => e.x + e.w)), y1 = Math.max(...inside.map((e) => e.y + e.h));
  app.board.update(f.id, { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 });
}

function hide() {
  hidden = true;
  bar.style.display = 'none';
}

let size = { width: 0, height: 0 };
let shown: El[] = []; // lo seleccionado cuando se armó la barra

function place() {
  if (hidden || app.dragging()) return;
  const b = app.selectionBounds();
  if (!b) return;
  const [x0, y0] = app.toScreen(b.x, b.y);
  const [x1] = app.toScreen(b.x + b.w, b.y);
  const r = size;
  let top = y0 - r.height - 28;
  if (app.selected()[0]?.type === 'frame') top -= 22;
  if (top < 70) {
    const [, y1] = app.toScreen(b.x, b.y + b.h);
    top = Math.min(innerHeight - r.height - 80, y1 + 28);
  }
  bar.style.left = Math.max(70, Math.min(innerWidth - r.width - 10, (x0 + x1) / 2 - r.width / 2)) + 'px';
  bar.style.top = Math.max(70, top) + 'px';
}

let pending = 0;
function schedule() {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(build);
}

app.on('selection', schedule);
app.on('editing', schedule);
app.on('gesture-end', schedule);
// cambios del documento (deshacer, edición) también refrescan los botones. Board.get entrega un objeto nuevo solo si el
// elemento cambió, así que alcanza con comparar referencias; si solo se movió, la barra lo sigue sin rearmarse
const GEO = new Set(['x', 'y', 'w', 'h', 'pts']);
function sameStyle(a: El, b: El) {
  if (a === b) return true;
  const x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!GEO.has(k) && x[k] !== y[k]) return false;
  return true;
}
app.on('render', () => {
  if (app.dragging()) return;
  const sel = app.selected();
  if ((sel.length !== shown.length || sel.some((e, i) => !sameStyle(e, shown[i]))) && !document.querySelector('.popover')) schedule();
  place();
});
app.on('pointerdown', () => { if (!hidden) bar.classList.add('dragging'); });
document.addEventListener('pointerup', () => bar.classList.remove('dragging'));

export function mountContextBar(root: HTMLElement) {
  root.append(bar);
  hide();
}
