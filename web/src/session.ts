// Tablero abierto: cargar, autoguardar y cambiar de tablero.
import { app } from './app';
import { Board, uid } from './model';
import { storage } from './storage';
import { stopEdit } from './textedit';
import { toast } from './ui/dom';

let saveTimer = 0;
let dirty = false;
let saving: Promise<void> = Promise.resolve();

export type SaveState = 'saved' | 'pending' | 'saving' | 'error';
export let saveState: SaveState = 'saved';

function setState(s: SaveState) {
  saveState = s;
  app.emit('save-state');
}

export function saveNow(): Promise<void> {
  clearTimeout(saveTimer);
  if (!dirty || !app.boardId) return saving;
  dirty = false;
  const id = app.boardId, board = app.board;
  setState('saving');
  saving = saving
    .then(() => storage.save(id, board.encode(), board.title, board.elements.size))
    .then(() => setState(dirty ? 'pending' : 'saved'))
    .catch((e) => {
      dirty = true;
      setState('error');
      toast('No se pudo guardar: ' + e);
    });
  return saving;
}

function watch(board: Board) {
  board.doc.on('update', (_u: Uint8Array, origin: unknown) => {
    if (origin === 'load') return;
    dirty = true;
    setState('pending');
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveNow, 700);
    app.redraw();
  });
}

export async function openBoard(id: string, bytes?: Uint8Array) {
  stopEdit();
  await saveNow();
  const board = new Board();
  try {
    board.load(bytes ?? (await storage.load(id)));
  } catch (e) {
    toast('El tablero está dañado: ' + e);
  }
  watch(board);
  app.board = board;
  app.boardId = id;
  app.sel.clear();
  localStorage.setItem('tiza.last', id);
  const cam = JSON.parse(localStorage.getItem('tiza.cam.' + id) ?? 'null');
  if (cam) { app.cam = cam; app.emit('camera'); } else app.fitAll();
  document.title = `${board.title} · Tiza`;
  app.emit('board');
  app.emit('selection');
  app.redraw();
  if (bytes) { dirty = true; saveNow(); }
}

export async function newBoard(title = 'Tablero sin título') {
  const id = uid();
  const b = new Board();
  b.meta.set('title', title);
  b.meta.set('created', Date.now());
  await storage.save(id, b.encode(), title, 0);
  await openBoard(id);
  return id;
}

export async function startup() {
  const last = localStorage.getItem('tiza.last');
  const list = await storage.list().catch(() => []);
  const id = list.find((b) => b.id === last)?.id ?? list[0]?.id;
  if (id) await openBoard(id);
  else await newBoard('Mi primer tablero');
}

// recordar dónde estaba la cámara en cada tablero
let camTimer = 0;
app.on('camera', () => {
  clearTimeout(camTimer);
  camTimer = window.setTimeout(() => app.boardId && localStorage.setItem('tiza.cam.' + app.boardId, JSON.stringify(app.cam)), 400);
});

addEventListener('beforeunload', () => { saveNow(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
