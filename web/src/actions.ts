// Acciones del tablero: las usan los menús, los atajos y la paleta de comandos.
import { app } from './app';
import { duplicate } from './canvas';
import { bounds, linePoints, uid, unionRect, type El } from './model';
import { textHeight } from './render';
import { startEdit } from './textedit';
import { toast } from './ui/dom';

const CLIP_PREFIX = 'tiza/v1:';
let internalClip: { els: El[]; assets: Record<string, number[]> } | null = null;

export function undo() { app.settle(); app.board.undo.undo(); app.redraw(); }
export function redo() { app.settle(); app.board.undo.redo(); app.redraw(); }

export function deleteSelection() {
  app.settle();
  const ids = app.selected().filter((e) => !e.locked).map((e) => e.id);
  if (!ids.length) return;
  app.board.remove(ids);
  app.select([]);
}

export function selectAll() { app.select(app.board.all().map((e) => e.id)); }

export function duplicateSelection() {
  app.settle();
  const ids = [...app.sel];
  if (ids.length) app.select(duplicate(ids, 20));
}

function serializeSelection() {
  const els = app.selected().map((e) => (e.type === 'line' ? { ...e, pts: linePoints(app.board, e) } : e));
  const assets: Record<string, number[]> = {};
  for (const e of els) if (e.asset) { const b = app.board.assets.get(e.asset); if (b) assets[e.asset] = Array.from(b); }
  return { els, assets };
}

export async function copySelection() {
  if (!app.sel.size) return;
  app.settle();
  internalClip = serializeSelection();
  const plain = internalClip.els.map((e) => e.text).filter(Boolean).join('\n');
  try {
    // el texto plano sirve para pegar en otras apps; la marca, para pegar en Tiza
    await navigator.clipboard.writeText(plain || CLIP_PREFIX + internalClip.els.length);
  } catch { /* sin permiso de portapapeles: queda la copia interna */ }
  lastCopiedText = plain || CLIP_PREFIX + internalClip.els.length;
}
let lastCopiedText = '';

export async function cutSelection() {
  await copySelection();
  deleteSelection();
}

/** Pega elementos copiados en Tiza, centrados donde está el puntero. */
export function pasteInternal(at: [number, number]): boolean {
  if (!internalClip?.els.length) return false;
  const box = unionRect(internalClip.els.map((e) => bounds(app.board, e)))!;
  const dx = at[0] - (box.x + box.w / 2), dy = at[1] - (box.y + box.h / 2);
  const map = new Map<string, string>();
  for (const e of internalClip.els) map.set(e.id, uid());
  const ids: string[] = [];
  app.board.transact(() => {
    const assetMap = new Map<string, string>();
    for (const [k, v] of Object.entries(internalClip!.assets)) {
      if (app.board.assets.has(k)) assetMap.set(k, k);
      else assetMap.set(k, app.board.addAsset(new Uint8Array(v)));
    }
    for (const e of internalClip!.els) {
      const c: El = { ...e, id: map.get(e.id)!, x: e.x + dx, y: e.y + dy };
      if (e.asset) c.asset = assetMap.get(e.asset);
      if (e.type === 'line' && e.pts) {
        c.pts = [e.pts[0] + dx, e.pts[1] + dy, e.pts[2] + dx, e.pts[3] + dy];
        c.from = e.from ? map.get(e.from) : undefined;
        c.to = e.to ? map.get(e.to) : undefined;
      }
      ids.push(app.board.add({ ...c, z: undefined }));
    }
  });
  app.select(ids);
  return true;
}

export function isOwnClipboard(text: string) {
  return text === lastCopiedText && !!internalClip;
}

// --- orden y bloqueo ---

export function bringToFront() {
  let z = app.board.maxZ();
  app.board.transact(() => app.selected().sort((a, b) => a.z - b.z).forEach((e) => app.board.update(e.id, { z: ++z })));
}

export function sendToBack() {
  let z = app.board.minZ() - app.sel.size - 1;
  app.board.transact(() => app.selected().sort((a, b) => a.z - b.z).forEach((e) => app.board.update(e.id, { z: ++z })));
}

export function toggleLock() {
  const sel = app.selected();
  const lock = !sel.every((e) => e.locked);
  app.board.transact(() => sel.forEach((e) => app.board.update(e.id, { locked: lock || undefined })));
  app.emit('selection');
  toast(lock ? 'Bloqueado' : 'Desbloqueado');
}

export function group() {
  const sel = app.selected();
  if (sel.length < 2) return;
  const g = uid();
  app.board.transact(() => sel.forEach((e) => app.board.update(e.id, { group: g })));
  toast('Agrupado');
}

export function ungroup() {
  app.board.transact(() => app.selected().forEach((e) => app.board.update(e.id, { group: undefined })));
  toast('Desagrupado');
}

export function copyStyle() {
  const e = app.selected()[0];
  if (!e) return;
  const keys: (keyof El)[] = ['fill', 'fillOpacity', 'stroke', 'strokeWidth', 'strokeStyle', 'strokeOpacity', 'color', 'font', 'fontSize', 'bold', 'italic', 'underline', 'strike', 'align', 'highlight'];
  app.styleClipboard = Object.fromEntries(keys.filter((k) => e[k] !== undefined).map((k) => [k, e[k]]));
  toast('Estilo copiado');
}

export function pasteStyle() {
  if (!app.styleClipboard) return;
  app.board.transact(() => app.selected().forEach((e) => {
    const patch = { ...app.styleClipboard };
    if (e.type === 'sticky') delete patch.fontSize;
    app.board.update(e.id, patch);
  }));
}

/** Cambia el estilo de todo lo seleccionado (los textos recalculan su alto). */
export function styleSelection(patch: Partial<El>) {
  app.board.transact(() => {
    for (const e of app.selected()) {
      if (e.locked) continue;
      app.board.update(e.id, patch);
      if (e.type === 'text') { const cur = app.board.get(e.id)!; app.board.update(e.id, { h: textHeight(cur) }); }
    }
  });
  app.emit('selection');
}

export function createFrameAroundSelection() {
  const box = app.selectionBounds();
  if (!box) return;
  const pad = 40;
  const n = app.board.all().filter((e) => e.type === 'frame').length + 1;
  const id = app.board.add({ type: 'frame', x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2, fill: '#ffffff', text: `Marco ${n}`, z: app.board.minZ() - 1 });
  app.select([id]);
}

/** Mover la selección con flechas, o la cámara si no hay nada. */
export function nudge(dx: number, dy: number) {
  app.settle();
  const sel = app.selected().filter((e) => !e.locked);
  if (!sel.length) { app.pan(-dx * 4, -dy * 4); return; }
  const step = 1 / app.cam.zoom;
  app.board.transact(() => sel.forEach((e) => {
    if (e.type === 'line') {
      const p = e.pts ?? [0, 0, 0, 0];
      app.board.update(e.id, { pts: [p[0] + (e.from ? 0 : dx * step), p[1] + (e.from ? 0 : dy * step), p[2] + (e.to ? 0 : dx * step), p[3] + (e.to ? 0 : dy * step)] });
    } else app.board.update(e.id, { x: e.x + dx * step, y: e.y + dy * step });
  }));
}

/** Selecciona el elemento más cercano en una dirección (Ctrl + flechas). */
export function selectNearest(dx: number, dy: number) {
  const cur = app.selectionBounds();
  if (!cur) { const first = app.board.all()[0]; if (first) app.select([first.id]); return; }
  const cx = cur.x + cur.w / 2, cy = cur.y + cur.h / 2;
  let best: El | null = null, bd = Infinity;
  for (const e of app.board.all()) {
    if (app.sel.has(e.id)) continue;
    const b = bounds(app.board, e);
    const ex = b.x + b.w / 2 - cx, ey = b.y + b.h / 2 - cy;
    const along = ex * dx + ey * dy;
    if (along <= 0) continue;
    const d = along + Math.abs(ex * dy - ey * dx) * 2;
    if (d < bd) { bd = d; best = e; }
  }
  if (best) {
    app.select([best.id]);
    const b = bounds(app.board, best);
    const v = app.viewport();
    if (b.x < v.x || b.y < v.y || b.x + b.w > v.x + v.w || b.y + b.h > v.y + v.h) app.fit(b, app.cam.zoom);
  }
}

export function zoomToSelection() {
  const b = app.selectionBounds();
  if (b) app.fit(b, 4);
}

export function focusNext(back = false) {
  const all = app.board.all().filter((e) => e.type !== 'stroke');
  if (!all.length) return;
  const cur = app.selected()[0];
  let i = cur ? all.findIndex((e) => e.id === cur.id) : -1;
  i = (i + (back ? -1 : 1) + all.length) % all.length;
  app.select([all[i].id]);
  zoomToSelection();
}

export function editSelection(initial?: string) {
  const s = app.selected();
  if (s.length === 1 && ['sticky', 'text', 'shape', 'frame', 'line'].includes(s[0].type)) {
    startEdit(s[0].id, initial);
    return true;
  }
  return false;
}

export function changeSize(factor: number) {
  app.settle();
  app.board.transact(() => app.selected().forEach((e) => {
    if (e.locked || e.type === 'line') return;
    const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
    const w = e.w * factor, h = e.h * factor;
    app.board.update(e.id, { x: cx - w / 2, y: cy - h / 2, w, h, fontSize: e.fontSize ? e.fontSize * factor : undefined });
  }));
}
