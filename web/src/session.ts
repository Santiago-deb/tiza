// Tablero abierto: cargar, autoguardar y cambiar de tablero.
import { app } from './app';
import { Board, uid } from './model';
import { isTauri, storage, type BoardSummary } from './storage';
import { stopEdit } from './textedit';
import { h, toast } from './ui/dom';

let saveTimer = 0;
let dirty = false;
let saving: Promise<void> = Promise.resolve();
let firstDirty = 0; // desde cuándo hay algo sin guardar
let keepFor = '';   // tablero compactado al abrir: hasta que se guarde bien una vez, respaldar el original
let request = 0;    // pedidos de abrir un tablero: solo vale el último

const MAX_WAIT = 5000;   // editando sin pausas se guarda igual, en el primer hueco
const HARD_LIMIT = 15000; // y si el gesto no termina nunca, también

export type SaveState = 'saved' | 'pending' | 'saving' | 'error';
export let saveState: SaveState = 'saved';

function setState(s: SaveState) {
  if (s === saveState) return;
  saveState = s;
  app.emit('save-state');
}

/** `settle`: un arrastre a medias se escribe donde está y termina ahí. El autoguardado no lo corta. */
export function saveNow(settle = true): Promise<void> {
  clearTimeout(saveTimer);
  if (settle) app.settle();
  if (!dirty || !app.boardId) return saving;
  clearTimeout(saveTimer);
  dirty = false;
  const id = app.boardId, board = app.board, failed = saveState === 'error';
  setState('saving');
  saving = saving
    .then(async () => {
      const backup = keepFor === id;
      await storage.save(id, board.encode(), board.title, board.elements.size, backup);
      if (backup && keepFor === id) keepFor = '';
    })
    .then(() => setState(dirty ? 'pending' : 'saved'))
    .catch((e) => {
      if (id !== app.boardId) return;
      dirty = true;
      setState('error');
      if (!failed) toast('No se pudo guardar: ' + e);
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(saveWhenIdle, 5000); // se reintenta solo
    });
  return saving;
}

/** Guarda todo, también lo que se edite mientras tanto. false = no se pudo. */
async function flush(): Promise<boolean> {
  do {
    stopEdit();
    await saveNow();
    if (saveState === 'error') return false;
    stopEdit();
    app.settle();
  } while (dirty && app.boardId);
  return true;
}

/** Guardar cuesta unos milisegundos: nunca en medio de un trazo, un arrastre o la rueda. */
function saveWhenIdle() {
  if (app.busy() && Date.now() - firstDirty < HARD_LIMIT) saveTimer = window.setTimeout(saveWhenIdle, 250);
  else saveNow(false);
}

function watch(board: Board) {
  board.doc.on('update', (_u: Uint8Array, origin: unknown) => {
    if (origin === 'load') return;
    const now = Date.now();
    if (!dirty) firstDirty = now;
    dirty = true;
    setState('pending');
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveWhenIdle, now - firstDirty > MAX_WAIT ? 60 : 700);
    app.redraw();
  });
}

const COMPACT_FROM = 200_000; // bytes

/** Abre un tablero. false = sigue abierto el que estaba (no se pudo leer o guardar, o se pidió otro después). */
export async function openBoard(id: string, bytes?: Uint8Array): Promise<boolean> {
  const n = ++request;
  if (id === app.boardId && !bytes) return true;
  let board = new Board(), small: Board | null = null;
  try {
    const file = bytes ?? (await storage.load(id));
    board.load(file);
    if (file.length > COMPACT_FROM) small = board.compacted();
  } catch (e) {
    toast('No se pudo abrir el tablero: ' + e);
    return false;
  }
  // se guarda al final: mientras carga se puede seguir editando el de antes
  const ok = await flush();
  if (n !== request) return false;
  if (!ok) { toast('No se cambió de tablero: hay cambios que no se pudieron guardar'); return false; }
  clearTimeout(saveTimer);
  dirty = false;
  keepFor = small ? id : ''; // no se escribe al abrir: recién con el próximo cambio, y respaldando el original
  if (small) board = small;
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
  return true;
}

export async function newBoard(title = 'Tablero sin título') {
  const id = uid();
  const b = new Board();
  b.meta.set('title', title);
  b.meta.set('created', Date.now());
  await storage.save(id, b.encode(), title, 0);
  return (await openBoard(id)) ? id : '';
}

export async function startup() {
  const last = localStorage.getItem('tiza.last');
  const list = await storage.list().catch(() => []);
  const first = list.find((b) => b.id === last);
  await openFirst(first ? [first, ...list] : list, 'Mi primer tablero');
}

/** Abre el primero que se pueda leer; si no hay ninguno, uno nuevo. */
async function openFirst(list: BoardSummary[], title?: string) {
  for (const b of list) if (await openBoard(b.id)) return;
  await newBoard(title);
}

/** Borra el tablero abierto (queda en el historial) y pasa a otro. */
export async function deleteCurrent(): Promise<boolean> {
  await flush(); // lo último también queda en el historial
  const id = app.boardId;
  request++;
  clearTimeout(saveTimer);
  app.boardId = ''; // desde acá no se guarda más: si no, reaparecería
  try {
    await storage.remove(id);
  } catch (e) {
    app.boardId = id;
    toast('No se pudo borrar: ' + e);
    return false;
  }
  setState('saved');
  await openFirst(await storage.list());
  return true;
}

// recordar dónde estaba la cámara en cada tablero
let camTimer = 0;
app.on('camera', () => {
  clearTimeout(camTimer);
  camTimer = window.setTimeout(() => app.boardId && localStorage.setItem('tiza.cam.' + app.boardId, JSON.stringify(app.cam)), 400);
});

// En escritorio, la ventana avisa antes de cerrarse y espera a que se guarde lo último (src-tauri/src/lib.rs).
if (isTauri) Promise.all([import('@tauri-apps/api/event'), import('@tauri-apps/api/core')]).then(([{ listen }, { invoke }]) => {
  let asking = false;
  listen('tiza-cerrar', async () => {
    await invoke('close_wait');
    if (asking) return;
    if (await flush()) { await invoke('close_ready'); return; }
    asking = true;
    const { dialog } = await import('./ui/panels');
    const yes = h('button.btn.danger', {}, 'Cerrar igual'), no = h('button.btn', {}, 'Seguir en Tiza');
    const close = dialog('No se pudo guardar', h('div.form', {}, h('p', {}, 'Si cerrás ahora se pierden los últimos cambios. Puede faltar espacio en el disco o permiso para escribir.'), h('div.row', {}, no, yes)), false, () => { asking = false; });
    no.addEventListener('click', close);
    yes.addEventListener('click', () => invoke('close_ready'));
  });
});
addEventListener('beforeunload', () => { saveNow(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
