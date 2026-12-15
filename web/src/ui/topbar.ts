// Barras de arriba: tablero (izquierda) y colaboración (derecha), menú del tablero y panel lateral.
import { app, BG_COLORS } from '../app';
import * as A from '../actions';
import { exportBackup, exportCSV, exportMarkdown, exportPDF, exportPNG, importBackup } from '../io';
import { deleteCurrent, newBoard, openBoard, saveNow, saveState } from '../session';
import { storage, type BoardSummary } from '../storage';
import { h, icon, iconButton, toast } from './dom';
import { closePopovers, menu, popover, togglePopover, type MenuItem } from './menu';
import { dialog, openAIPanel, openCommentsList, openHistory, openPalette, openProfile, openSearch, openShare, openShortcuts, openTimer, react } from './panels';
import { commands } from '../keys';
import { startPresentation } from './present';

const left = h('div.panel.topbar-left');
const right = h('div.panel.topbar-right');

// --- izquierda ---
const burger = iconButton('menu', 'Tableros', () => toggleSidebar(), undefined, 'bottom');
const logo = h('img.logo', { src: '/logo.svg', alt: 'Tiza' });
const brand = h('span.brand', {}, 'tiza');
const starBtn = h('button.icon-btn.star', { 'data-tip': 'Destacar tablero', 'data-tip-pos': 'bottom' }, icon('star', 18));
const title = h('button.board-title', { 'data-tip': 'Renombrar', 'data-tip-pos': 'bottom' });
const more = iconButton('more', 'Menú del tablero', () => togglePopover(more, () => menu(boardMenu()), 'bottom'), undefined, 'bottom');
const exportBtn = iconButton('upload', 'Exportar', () => togglePopover(exportBtn, () => menu(exportItems()), 'bottom'), undefined, 'bottom');
const saved = h('span.save-state', { 'data-tip-pos': 'bottom' });
left.append(burger, logo, brand, starBtn, title, more, exportBtn, saved);

function starred(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem('tiza.starred') ?? '[]')); } catch { return new Set(); }
}
function setStarred(s: Set<string>) { localStorage.setItem('tiza.starred', JSON.stringify([...s])); }

starBtn.addEventListener('click', () => {
  const s = starred();
  if (s.has(app.boardId)) s.delete(app.boardId); else s.add(app.boardId);
  setStarred(s);
  syncTitle();
});

function syncTitle() {
  title.textContent = app.board.title;
  document.title = `${app.board.title} · Tiza`;
  starBtn.classList.toggle('on', starred().has(app.boardId));
}
app.on('board', syncTitle);

title.addEventListener('click', () => {
  const input = h('input.title-input', { value: app.board.title }) as HTMLInputElement;
  title.replaceWith(input);
  input.focus();
  input.select();
  const done = () => {
    const v = input.value.trim();
    if (v && v !== app.board.title) app.board.title = v;
    input.replaceWith(title);
    syncTitle();
  };
  input.addEventListener('blur', done);
  input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') input.blur(); if (ev.key === 'Escape') { input.value = app.board.title; input.blur(); } });
});

function syncSave() {
  const map = { saved: ['Guardado en este equipo', 'check'], pending: ['Cambios sin guardar…', 'clock'], saving: ['Guardando…', 'clock'], error: ['Error al guardar', 'x'] } as const;
  const [tip, ic] = map[saveState];
  saved.dataset.tip = tip;
  saved.className = 'save-state ' + saveState;
  saved.replaceChildren(icon(ic, 14));
}
app.on('save-state', syncSave);

// --- menú del tablero (como las capturas: Tablero / Editar / Ver / Preferencias / Accesibilidad) ---

function exportItems(): MenuItem[] {
  return [
    { label: 'Guardar como PDF', icon: 'file-down', hint: 'una página por marco', action: exportPDF },
    { label: 'Exportar como imagen', icon: 'image', action: () => exportPNG(false) },
    { label: 'Copia de seguridad (.tiza)', icon: 'download', action: exportBackup },
    { label: 'Markdown (para IA o notas)', icon: 'file-text', action: exportMarkdown },
    { label: 'Hoja de cálculo (CSV)', icon: 'table', action: exportCSV },
    { separator: true },
    { label: 'Guardar en Google Drive', icon: 'cloud-upload', hint: 'fase 3', disabled: true },
  ];
}

function boardMenu(): MenuItem[] {
  const s = app.settings;
  return [
    {
      label: 'Tablero', icon: 'slides', submenu: () => [
        { label: 'Nuevo tablero', icon: 'plus', action: () => newBoard() },
        { label: 'Duplicar', icon: 'copy', action: duplicateBoard },
        { label: 'Exportar', icon: 'upload', submenu: exportItems },
        { label: 'Abrir copia .tiza', icon: 'open', action: importBackup },
        { separator: true },
        { label: starred().has(app.boardId) ? 'Quitar de destacados' : 'Destacar este tablero', icon: 'star', action: () => starBtn.click() },
        { label: 'Color de fondo', icon: 'fill', submenu: () => [['Automático (según el tema)', ''] as [string, string], ...BG_COLORS].map(([n, c]) => ({ label: n, swatch: c || (s.dark ? '#2e2e2e' : '#f2f2f2'), radio: () => app.ownBg === c, action: () => { app.board.transact(() => (c ? app.board.meta.set('bg', c) : app.board.meta.delete('bg'))); app.redraw(); } })) },
        { label: 'Vista de inicio', icon: 'home', hint: 'guardar la vista actual', action: () => { app.board.transact(() => app.board.meta.set('startView', JSON.stringify(app.cam))); toast('Vista de inicio guardada'); } },
        { label: 'Historial de versiones', icon: 'history', action: openHistory },
        { label: 'Detalles', icon: 'info', action: details },
        { separator: true },
        { label: 'Borrar tablero', icon: 'trash', action: deleteBoard },
      ],
    },
    {
      label: 'Editar', icon: 'edit', submenu: () => [
        { label: 'Deshacer', icon: 'undo', shortcut: 'Ctrl Z', action: A.undo, disabled: !app.board.undo.canUndo() },
        { label: 'Rehacer', icon: 'redo', shortcut: 'Ctrl Y', action: A.redo, disabled: !app.board.undo.canRedo() },
        { separator: true },
        { label: 'Comandos', icon: 'command', shortcut: 'Ctrl K', action: () => openPalette(commands()) },
        { label: 'Buscar', icon: 'search', shortcut: 'Ctrl F', action: openSearch },
      ],
    },
    {
      label: 'Ver', icon: 'eye', submenu: () => [
        { label: 'Grilla', icon: 'grid', submenu: gridItems },
        { label: 'Comentarios en el tablero', icon: 'comment', toggle: () => s.comments, action: () => app.setSetting('comments', !s.comments) },
        { label: 'Barras de desplazamiento', icon: 'columns', toggle: () => s.scrollbars, action: () => app.setSetting('scrollbars', !s.scrollbars) },
        { label: 'Dimensiones de los objetos', icon: 'maximize', toggle: () => s.dims, action: () => app.setSetting('dims', !s.dims) },
        { label: 'Botones deshacer/rehacer', icon: 'undo', toggle: () => s.undoControls, action: () => app.setSetting('undoControls', !s.undoControls) },
        { label: 'Minimapa', icon: 'map', shortcut: 'M', toggle: () => s.minimap, action: () => app.setSetting('minimap', !s.minimap) },
        { label: 'Tema oscuro', icon: 'moon', toggle: () => s.dark, action: () => app.setSetting('dark', !s.dark) },
        { separator: true },
        { label: 'Pantalla completa', icon: 'maximize', action: toggleFullscreen },
      ],
    },
    {
      label: 'Preferencias', icon: 'prefs', submenu: () => [
        { label: 'Mouse o trackpad', icon: 'select', submenu: () => [
          { label: 'Detectar solo', radio: () => s.input === 'auto', action: () => app.setSetting('input', 'auto') },
          { label: 'Mouse (la rueda hace zoom)', radio: () => s.input === 'mouse', action: () => app.setSetting('input', 'mouse') },
          { label: 'Trackpad (dos dedos mueven)', radio: () => s.input === 'trackpad', action: () => app.setSetting('input', 'trackpad') },
        ] },
        { label: 'Alinear objetos', icon: 'align-center', toggle: () => s.align, action: () => app.setSetting('align', !s.align) },
        { label: 'Perfil', icon: 'users', action: openProfile },
      ],
    },
    {
      label: 'Accesibilidad', icon: 'a11y', submenu: () => [
        { label: 'Reducir movimiento', toggle: () => s.reduceMotion, action: () => app.setSetting('reduceMotion', !s.reduceMotion) },
        { label: 'Atajos de una sola tecla', toggle: () => s.singleKey, action: () => app.setSetting('singleKey', !s.singleKey) },
        { label: 'Puntero láser más duradero', toggle: () => s.laserLonger, action: () => app.setSetting('laserLonger', !s.laserLonger) },
      ],
    },
    { separator: true },
    { label: 'Atajos de teclado', icon: 'keyboard', action: openShortcuts },
  ];
}

export function gridItems(): MenuItem[] {
  const s = app.settings;
  return [
    { label: 'Ninguna', radio: () => s.grid === 'none', action: () => app.setSetting('grid', 'none') },
    { label: 'Líneas', radio: () => s.grid === 'lines', action: () => app.setSetting('grid', 'lines') },
    { label: 'Puntos', radio: () => s.grid === 'dots', action: () => app.setSetting('grid', 'dots') },
    { separator: true },
    { label: 'Ajustar a la grilla', toggle: () => s.snap, action: () => app.setSetting('snap', !s.snap) },
  ];
}

export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => toast('Pantalla completa no disponible'));
}

async function duplicateBoard() {
  await saveNow();
  const { uid } = await import('../model');
  const t = app.board.title;
  if (!(await openBoard(uid(), app.board.encode()))) return;
  app.board.title = t + ' (copia)';
  toast('Tablero duplicado');
}

async function deleteBoard() {
  const t = app.board.title;
  const yes = h('button.btn.danger', {}, 'Borrar');
  const no = h('button.btn', {}, 'Cancelar');
  const close = dialog('¿Borrar el tablero?', h('div.form', {}, h('p', {}, `"${t}" va a desaparecer de la lista. Queda una copia en el historial por si te arrepentís.`), h('div.row', {}, no, yes)));
  no.addEventListener('click', close);
  yes.addEventListener('click', async () => {
    close();
    if (await deleteCurrent()) toast('Tablero borrado');
  });
}

function details() {
  const els = app.board.all();
  const count = (t: string) => els.filter((e) => e.type === t).length;
  const created = app.board.meta.get('created') as number | undefined;
  dialog('Detalles', h('div.form', {},
    h('p', {}, h('b', {}, app.board.title)),
    h('p', {}, `${els.length} elementos: ${count('sticky')} notas, ${count('text')} textos, ${count('shape')} formas, ${count('line')} líneas, ${count('stroke')} trazos, ${count('frame')} marcos, ${count('image')} imágenes.`),
    h('p', {}, `Tamaño en disco: ${(app.board.encode().length / 1024).toFixed(1)} KB`),
    created ? h('p', {}, 'Creado: ' + new Date(created).toLocaleString()) : '',
  ));
}

// --- derecha ---
const reactBtn = iconButton('zap', 'Reacciones y herramientas', () => togglePopover(reactBtn, reactions, 'bottom-end'), undefined, 'bottom');
const commentsBtn = iconButton('bubble', 'Comentarios', () => openCommentsList(commentsBtn), 'Shift+C', 'bottom');
const avatar = h('button.avatar-btn', { 'data-tip': 'Perfil', 'data-tip-pos': 'bottom' });
const presentBtn = h('button.icon-btn.present', { 'data-tip': 'Presentar (marcos en orden)', 'data-tip-pos': 'bottom' }, icon('play', 16));
presentBtn.addEventListener('click', startPresentation);
const share = h('button.share-btn', {}, icon('users', 16), 'Compartir');
share.addEventListener('click', openShare);
right.append(reactBtn, commentsBtn, avatar, presentBtn, share);

function syncAvatar() {
  avatar.replaceChildren(h('span.avatar', { style: `background:${app.settings.color}` }, (app.settings.name || '?').slice(0, 1).toUpperCase()), icon('chevron-down', 14));
}
app.on('profile', syncAvatar);
avatar.addEventListener('click', () => togglePopover(avatar, () => h('div.profile-menu', {},
  h('div.profile-head', {}, h('span.avatar.big', { style: `background:${app.settings.color}` }, (app.settings.name || '?').slice(0, 1).toUpperCase()), h('div', {}, h('b', {}, app.settings.name), h('small', {}, 'Editor'))),
  menu([
    { label: 'Perfil', icon: 'users', action: openProfile },
    { label: 'Conectar herramientas de IA', icon: 'bot', action: () => openAIPanel(avatar) },
    { label: 'Mostrar cursores', icon: 'select', toggle: () => app.settings.cursors, action: () => app.setSetting('cursors', !app.settings.cursors) },
  ]),
  h('div.hint-card', {}, h('span', {}, 'Compartí el tablero para colaborar (llega con las salas).')),
), 'bottom-end'));

function reactions(): HTMLElement {
  const row = h('div.react-row');
  for (const e of ['👍', '💖', '🔥', '🤯', '🎉', '👋']) {
    const b = h('button.emoji', {}, e);
    b.addEventListener('click', () => react(e));
    row.append(b);
  }
  return h('div.react-menu', {}, row, h('hr'), menu([
    { label: 'Puntero láser', icon: 'laser', action: () => app.setTool('laser') },
    { label: 'Temporizador', icon: 'timer', action: openTimer },
    { label: 'Nota privada', icon: 'note', hint: 'solo en este equipo', action: privateNote },
  ]));
}

function privateNote() {
  const area = h('textarea.text-input.tall', {}) as HTMLTextAreaElement;
  area.value = localStorage.getItem('tiza.note.' + app.boardId) ?? '';
  area.addEventListener('input', () => localStorage.setItem('tiza.note.' + app.boardId, area.value));
  area.addEventListener('keydown', (ev) => ev.stopPropagation());
  dialog('Nota privada', h('div.form', {}, h('p.muted', {}, 'No se guarda en el tablero ni se comparte.'), area));
}

// --- panel lateral de tableros ---

const sidebar = h('aside.sidebar');
let sidebarOpen = false;
let filter: 'all' | 'starred' = 'all';

let boardsList: BoardSummary[] = [];
/** `reload` en false: solo cambió el filtro o la búsqueda, alcanza con la lista que ya se tiene. */
export async function renderSidebar(reload = true) {
  if (reload) boardsList = await storage.list();
  const list = boardsList;
  const st = starred();
  const q = (sidebar.querySelector('input') as HTMLInputElement | null)?.value?.toLowerCase() ?? '';
  const close = iconButton('menu', 'Cerrar', toggleSidebar, undefined, 'bottom');
  const plus = iconButton('plus', 'Tablero nuevo', async () => { await newBoard(); renderSidebar(); }, undefined, 'bottom');
  const nav = (key: typeof filter, ic: string, label: string) => {
    const b = h('button.nav' + (filter === key ? '.on' : ''), {}, icon(ic, 18), label);
    b.addEventListener('click', () => { filter = key; renderSidebar(false); });
    return b;
  };
  const search = h('input.search', { placeholder: 'Buscar tableros', type: 'search', value: q }) as HTMLInputElement;
  search.addEventListener('input', () => renderSidebar(false).then(() => { const i = sidebar.querySelector('input') as HTMLInputElement; i.focus(); i.setSelectionRange(i.value.length, i.value.length); }));
  search.addEventListener('keydown', (ev) => ev.stopPropagation());
  const items = list.filter((b: BoardSummary) => (filter === 'all' || st.has(b.id)) && (!q || b.title.toLowerCase().includes(q)));
  const boards = h('div.board-list', {}, ...items.map((b) => {
    const row = h('button.board-row' + (b.id === app.boardId ? '.on' : ''), {},
      h('span.board-thumb', {}, st.has(b.id) ? '★' : b.title.slice(0, 1).toUpperCase()),
      h('span.board-info', {}, h('b', {}, b.title), h('small', {}, `${b.elements} elementos · ${new Date(b.modified).toLocaleDateString()}`)));
    row.addEventListener('click', async () => { await openBoard(b.id); renderSidebar(); });
    return row;
  }));
  if (!items.length) boards.append(h('p.muted', {}, filter === 'starred' ? 'Destacá un tablero con la estrella.' : 'No hay tableros.'));
  sidebar.replaceChildren(
    h('div.sidebar-head', {}, close, h('img.logo', { src: '/logo.svg' }), h('span.brand', {}, 'tiza'), h('span.grow'), plus),
    h('nav', {}, nav('all', 'home', 'Inicio'), nav('starred', 'starred', 'Destacados')),
    search,
    h('div.section-title', {}, filter === 'all' ? 'Todos los tableros' : 'Destacados'),
    boards,
    h('div.sidebar-foot', {}, h('span.avatar', { style: `background:${app.settings.color}` }, app.settings.name.slice(0, 1).toUpperCase()), h('span', {}, app.settings.name), h('span.grow'), h('small.muted', {}, 'sin conexión: todo queda en este equipo')),
  );
}

export function toggleSidebar() {
  sidebarOpen = !sidebarOpen;
  document.body.classList.toggle('sidebar-open', sidebarOpen);
  closePopovers();
  if (sidebarOpen) renderSidebar();
}

app.on('board', () => sidebarOpen && renderSidebar());

export function mountTopbar(root: HTMLElement) {
  root.append(sidebar, left, right);
  syncTitle();
  syncSave();
  syncAvatar();
}

export { popover };
