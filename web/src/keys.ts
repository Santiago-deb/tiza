import { pickMenuTool } from './ui/toolbar';
// Atajos de teclado (los de las capturas) y lista de comandos para Ctrl+K.
import { app, type Tool } from './app';
import * as A from './actions';
import { createSticky, pointerWorld, setSpace } from './canvas';
import { copyAsPNG, exportBackup, exportMarkdown, exportPDF, exportPNG, importBackup } from './io';
import { newBoard } from './session';
import { isEditing } from './textedit';
import { popoverOpen, closePopovers } from './ui/menu';
import { openHistory, openPalette, openSearch, openShortcuts, openTimer, type Command } from './ui/panels';
import { toggleFullscreen, toggleSidebar } from './ui/topbar';
import { startPresentation } from './ui/present';

export function commands(): Command[] {
  const t = (tool: Tool, label: string, icon: string, shortcut?: string) => ({ label, icon, shortcut, run: () => app.setTool(tool) });
  return [
    t('select', 'Seleccionar', 'select', 'V'), t('sticky', 'Nota adhesiva', 'sticky', 'N'), t('text', 'Texto', 'text', 'T'),
    { label: 'Rectángulo', icon: 'rect', shortcut: 'R', run: () => { app.shapeKind = 'rect'; app.setTool('shape'); } },
    { label: 'Óvalo', icon: 'circle', shortcut: 'O', run: () => { app.shapeKind = 'ellipse'; app.setTool('shape'); } },
    { label: 'Flecha', icon: 'arrow', shortcut: 'L', run: () => { app.lineKind = 'arrow'; app.setTool('line'); } },
    t('pen', 'Lápiz', 'pen', 'P'), t('highlighter', 'Resaltador', 'highlighter', 'Shift+P'), t('smart', 'Dibujo inteligente', 'smart'),
    t('eraser', 'Borrador', 'eraser', 'E'), t('lasso', 'Lazo', 'lasso'), t('frame', 'Marco', 'frame', 'F'), t('comment', 'Comentario', 'comment', 'C'),
    t('laser', 'Puntero láser', 'laser'),
    { label: 'Tablero nuevo', icon: 'plus', run: () => newBoard() },
    { label: 'Tableros', icon: 'menu', run: toggleSidebar },
    { label: 'Buscar en el tablero', icon: 'search', shortcut: 'Ctrl+F', run: openSearch },
    { label: 'Exportar PDF', icon: 'file-down', run: exportPDF },
    { label: 'Exportar imagen PNG', icon: 'image', run: () => exportPNG(false) },
    { label: 'Exportar Markdown', icon: 'file-text', run: exportMarkdown },
    { label: 'Copia de seguridad (.tiza)', icon: 'download', run: exportBackup },
    { label: 'Abrir copia .tiza', icon: 'open', run: importBackup },
    { label: 'Copiar como imagen', icon: 'image', shortcut: 'Ctrl+Shift+C', run: copyAsPNG },
    { label: 'Historial de versiones', icon: 'history', run: openHistory },
    { label: 'Presentar', icon: 'play', run: startPresentation },
    { label: 'Temporizador', icon: 'timer', run: openTimer },
    { label: 'Ajustar a la pantalla', icon: 'fit', shortcut: 'Alt+1', run: () => app.fitAll() },
    { label: 'Zoom al 100 %', icon: 'search', shortcut: 'Ctrl+0', run: () => app.zoomTo(1) },
    { label: 'Mostrar/ocultar grilla', icon: 'grid', shortcut: 'G', run: toggleGrid },
    { label: 'Minimapa', icon: 'map', shortcut: 'M', run: () => app.setSetting('minimap', !app.settings.minimap) },
    { label: 'Tema oscuro', icon: 'moon', run: () => app.setSetting('dark', !app.settings.dark) },
    { label: 'Pantalla completa', icon: 'maximize', run: toggleFullscreen },
    { label: 'Seleccionar todo', icon: 'select', shortcut: 'Ctrl+A', run: A.selectAll },
    { label: 'Atajos de teclado', icon: 'keyboard', run: openShortcuts },
  ];
}

function toggleGrid() {
  app.setSetting('grid', app.settings.grid === 'none' ? 'lines' : 'none');
}

/** Herramientas con menú: la tecla elige la herramienta y abre su menú; repetida, lo pliega / despliega. */
const K = {
  pen: () => pickMenuTool('pen', 'pen', () => app.setTool('pen')),
  highlighter: () => pickMenuTool('pen', 'highlighter', () => app.setTool('highlighter')),
  eraser: () => pickMenuTool('pen', 'eraser', () => app.setTool('eraser')),
  rect: () => pickMenuTool('shapes', 'shape:rect', () => { app.shapeKind = 'rect'; app.setTool('shape'); }),
  ellipse: () => pickMenuTool('shapes', 'shape:ellipse', () => { app.shapeKind = 'ellipse'; app.setTool('shape'); }),
  arrow: () => pickMenuTool('shapes', 'line:arrow', () => { app.lineKind = 'arrow'; app.setTool('line'); }),
  sticky: () => pickMenuTool('sticky', 'sticky', () => app.setTool('sticky')),
  frame: () => pickMenuTool('frame', 'frame', () => { app.setTool('frame'); app.framePreset = null; }),
};

/** Herramientas de la barra en orden para las teclas 1–9. */
const NUMBERED: (() => void)[] = [
  () => app.toggleSelect(),
  () => K.sticky(),
  () => app.setTool('text'),
  () => K.rect(),
  () => K.arrow(),
  () => K.pen(),
  () => K.frame(),
  () => app.setTool('comment'),
  () => K.eraser(),
];

function typing(ev: KeyboardEvent) {
  const t = ev.target as HTMLElement;
  return isEditing() || t.matches?.('input, textarea, select, [contenteditable], [contenteditable] *');
}

document.addEventListener('keydown', (ev) => {
  if (typing(ev)) return;
  const k = ev.key;
  const ctrl = ev.ctrlKey || ev.metaKey;
  const lower = k.toLowerCase();

  if (k === ' ' && !ev.repeat) { setSpace(true); ev.preventDefault(); return; }

  if (ctrl && ev.altKey && ev.shiftKey && (k === '+' || k === '=' || k === '_' || k === '-')) { A.changeSize(k === '-' || k === '_' ? 0.9 : 1.1); ev.preventDefault(); return; }
  if (ctrl && ev.altKey) {
    if (lower === 'c') { A.copyStyle(); ev.preventDefault(); return; }
    if (lower === 'v') { A.pasteStyle(); ev.preventDefault(); return; }
    if (lower === 'k') { A.editSelection(); ev.preventDefault(); return; }
  }
  if (ctrl) {
    const handled = (() => {
      switch (lower) {
        case 'z': if (ev.shiftKey) A.redo(); else A.undo(); return true;
        case 'y': A.redo(); return true;
        case 'c': if (ev.shiftKey) copyAsPNG(); else A.copySelection(); return true;
        case 'x': A.cutSelection(); return true;
        case 'd': A.duplicateSelection(); return true;
        case 'a': A.selectAll(); return true;
        case 'g': if (ev.shiftKey) A.ungroup(); else A.group(); return true;
        case 'l': if (ev.shiftKey) { A.toggleLock(); return true; } return false;
        case 'k': openPalette(commands()); return true;
        case 'f': openSearch(); return true;
        case '0': app.zoomTo(1); return true;
        case '+': case '=': app.zoomTo(app.cam.zoom * 1.25); return true;
        case '-': app.zoomTo(app.cam.zoom / 1.25); return true;
        case 's': import('./session').then((s) => s.saveNow()); return true;
        case 'n': newBoard(); return true;
        case 'arrowleft': A.selectNearest(-1, 0); return true;
        case 'arrowright': A.selectNearest(1, 0); return true;
        case 'arrowup': A.selectNearest(0, -1); return true;
        case 'arrowdown': A.selectNearest(0, 1); return true;
      }
      return false;
    })();
    if (handled) ev.preventDefault();
    return;
  }
  if (ev.altKey) {
    if (k === '1') { app.fitAll(); ev.preventDefault(); }
    if (k === '2') { A.zoomToSelection(); ev.preventDefault(); }
    if (k === '3') { app.zoomTo(20); ev.preventDefault(); }
    return;
  }

  switch (k) {
    case 'Escape':
      if (popoverOpen()) { closePopovers(); return; }
      app.select([]);
      app.setTool('select');
      return;
    case 'Delete': case 'Backspace': A.deleteSelection(); ev.preventDefault(); return;
    case 'Enter': if (A.editSelection()) ev.preventDefault(); return;
    case 'PageUp': A.bringToFront(); ev.preventDefault(); return;
    case 'PageDown': A.sendToBack(); ev.preventDefault(); return;
    case 'Tab': A.focusNext(ev.shiftKey); ev.preventDefault(); return;
    case 'ArrowLeft': A.nudge(ev.shiftKey ? -10 : -1, 0); ev.preventDefault(); return;
    case 'ArrowRight': A.nudge(ev.shiftKey ? 10 : 1, 0); ev.preventDefault(); return;
    case 'ArrowUp': A.nudge(0, ev.shiftKey ? -10 : -1); ev.preventDefault(); return;
    case 'ArrowDown': A.nudge(0, ev.shiftKey ? 10 : 1); ev.preventDefault(); return;
  }

  // escribir con algo seleccionado empieza a editarlo (como Miro)
  if (k.length === 1 && app.sel.size === 1 && !ev.altKey) {
    const e = app.selected()[0];
    if (['sticky', 'shape'].includes(e.type) && !e.locked) { A.editSelection(k); ev.preventDefault(); return; }
  }

  if (!app.settings.singleKey) return;
  if (/^[1-9]$/.test(k)) { NUMBERED[Number(k) - 1]?.(); return; }
  switch (lower) {
    case 'v': app.toggleSelect(); break;
    case 'h': app.setTool('hand'); break;
    case 't': app.setTool('text'); break;
    case 'n': K.sticky(); break;
    case 's': document.querySelector<HTMLButtonElement>('.toolbar-left [data-tip="Formas y líneas"]')?.click(); break;
    case 'r': K.rect(); break;
    case 'o': K.ellipse(); break;
    case 'l': K.arrow(); break;
    case 'p': if (ev.shiftKey) K.highlighter(); else K.pen(); break;
    case 'e': K.eraser(); break;
    case 'c': if (ev.shiftKey) app.setSetting('comments', !app.settings.comments); else app.setTool('comment'); break;
    case 'f': K.frame(); break;
    case 'm': app.setSetting('minimap', !app.settings.minimap); break;
    case 'g': toggleGrid(); break;
    case '/': openPalette(commands()); ev.preventDefault(); break;
  }
});

document.addEventListener('keyup', (ev) => {
  if (ev.key === ' ') setSpace(false);
});

// Pila de notas: Ctrl+Enter al editar crea la siguiente debajo
app.on('stack-next', () => {
  const prev = app.selected()[0];
  if (!prev) return;
  const id = createSticky(prev.x + prev.w / 2, prev.y + prev.h * 1.5 + 20, true);
  void id;
  void pointerWorld;
});
