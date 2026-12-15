// Exportar (PNG, PDF, .tiza, Markdown, CSV) e importar/pegar (imágenes, PDF, texto, .tiza).
import { app } from './app';
import { pasteInternal, isOwnClipboard } from './actions';
import { pointerWorld } from './canvas';
import { bounds, unionRect, type El, type Rect } from './model';
import { drawBoard, setPaper } from './render';
import { openBoard } from './session';
import { openFile, saveAs } from './storage';
import { toast } from './ui/dom';

function slug(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'tablero';
}

/** Dibuja una zona del tablero en un canvas nuevo. */
export function renderRegion(r: Rect, scale: number, bg: string | null = app.paper, only?: Set<string>): HTMLCanvasElement {
  const max = 8192;
  scale = Math.min(scale, max / Math.max(r.w, 1), max / Math.max(r.h, 1));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(r.w * scale));
  c.height = Math.max(1, Math.round(r.h * scale));
  const ctx = c.getContext('2d')!;
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.setTransform(scale, 0, 0, scale, -r.x * scale, -r.y * scale);
  const prevSel = app.sel, prevEdit = app.editing;
  app.editing = null;
  drawBoard(ctx, app.board, null, scale, only ? app.board.all().filter((e) => only.has(e.id)) : undefined, bg ?? '#ffffff');
  setPaper(app.board, app.bg);
  app.sel = prevSel;
  app.editing = prevEdit;
  return c;
}

function contentBounds(ids?: Set<string>): Rect | null {
  const els = app.board.all().filter((e) => !ids || ids.has(e.id));
  const r = unionRect(els.map((e) => bounds(app.board, e)));
  if (!r) return null;
  const pad = 40;
  return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
}

function toBlob(c: HTMLCanvasElement, type = 'image/png', q?: number): Promise<Blob> {
  return new Promise((ok, err) => c.toBlob((b) => (b ? ok(b) : err(new Error('no se pudo generar la imagen'))), type, q));
}

export async function exportPNG(selectionOnly = false) {
  const ids = selectionOnly && app.sel.size ? new Set(app.sel) : undefined;
  const r = contentBounds(ids);
  if (!r) { toast('El tablero está vacío'); return; }
  const c = renderRegion(r, 2, ids ? null : app.paper, ids);
  const bytes = new Uint8Array(await (await toBlob(c)).arrayBuffer());
  if (await saveAs(slug(app.board.title) + '.png', bytes, 'png', 'Imagen PNG')) toast('Imagen exportada');
}

export async function copyAsPNG() {
  const ids = app.sel.size ? new Set(app.sel) : undefined;
  const r = contentBounds(ids);
  if (!r) return;
  try {
    const blob = await toBlob(renderRegion(r, 2, null, ids));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast('Copiado como imagen');
  } catch {
    toast('Este sistema no permite copiar imágenes: usá Exportar como imagen');
  }
}

// --- PDF mínimo (sin dependencias): una página JPEG por marco -----------

function pdfFromJpegs(pages: { jpeg: Uint8Array; w: number; h: number }[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let pos = 0;
  const push = (b: Uint8Array | string) => { const u = typeof b === 'string' ? enc.encode(b) : b; chunks.push(u); pos += u.length; };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length;
  // 1 catálogo, 2 páginas, después por página: página, imagen, contenido
  const obj = (id: number, body: () => void) => { offsets[id] = pos; push(`${id} 0 obj\n`); body(); push('\nendobj\n'); };
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`));
  pages.forEach((p, i) => {
    const base = 3 + i * 3;
    const W = (p.w * 0.75).toFixed(2), H = (p.h * 0.75).toFixed(2);
    obj(base, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${base + 1} 0 R >> >> /Contents ${base + 2} 0 R >>`));
    obj(base + 1, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push('\nendstream');
    });
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(base + 2, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  });
  const xref = pos;
  const total = 3 + n * 3;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let i = 1; i < total; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  const out = new Uint8Array(pos);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

export async function exportPDF() {
  const frames = app.board.all().filter((e) => e.type === 'frame').sort((a, b) => a.y - b.y || a.x - b.x);
  const regions: Rect[] = frames.length ? frames : [contentBounds()].filter((r): r is Rect => !!r);
  if (!regions.length) { toast('El tablero está vacío'); return; }
  const pages = [];
  for (const r of regions) {
    const c = renderRegion(r, Math.min(2, 2400 / Math.max(r.w, r.h)), '#ffffff');
    pages.push({ jpeg: new Uint8Array(await (await toBlob(c, 'image/jpeg', 0.92)).arrayBuffer()), w: c.width, h: c.height });
  }
  if (await saveAs(slug(app.board.title) + '.pdf', pdfFromJpegs(pages), 'pdf', 'Documento PDF')) toast(`PDF exportado (${pages.length} página${pages.length > 1 ? 's' : ''})`);
}

export async function exportBackup() {
  if (await saveAs(slug(app.board.title) + '.tiza', app.board.encode(), 'tiza', 'Tablero de Tiza')) toast('Copia de seguridad guardada');
}

export function boardMarkdown(): string {
  let out = `# ${app.board.title}\n\n`;
  for (const e of app.board.all()) {
    const t = (e.text ?? '').trim();
    if (!t) continue;
    if (e.type === 'frame') out += `\n## ${t}\n\n`;
    else out += t.split('\n').map((l, i) => (i ? '  ' : '- ') + l).join('\n') + '\n';
  }
  return out;
}

export async function exportMarkdown() {
  if (await saveAs(slug(app.board.title) + '.md', boardMarkdown(), 'md', 'Markdown')) toast('Markdown exportado');
}

export async function exportCSV() {
  const els = app.sel.size ? app.selected() : app.board.all();
  const rows = [['tipo', 'texto', 'x', 'y', 'ancho', 'alto', 'color']];
  for (const e of els) if (e.text) rows.push([e.type, e.text, String(Math.round(e.x)), String(Math.round(e.y)), String(Math.round(e.w)), String(Math.round(e.h)), e.fill ?? '']);
  const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')).join('\n');
  if (await saveAs(slug(app.board.title) + '.csv', '﻿' + csv, 'csv', 'CSV (Excel)')) toast('CSV exportado');
}

export async function importBackup() {
  const f = await openFile(['tiza'], 'Tablero de Tiza');
  if (!f) return;
  const { uid } = await import('./model');
  if (await openBoard(uid(), f.bytes)) toast('Tablero importado');
}

// --- pegar y soltar archivos --------------------------------------------

async function imageSize(bytes: Uint8Array): Promise<[number, number]> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
  const s: [number, number] = [bmp.width, bmp.height];
  bmp.close();
  return s;
}

const MAX_SIDE = 2400;

/** Imágenes enormes se achican al pegarlas (conservan la transparencia): el tablero sigue liviano. */
async function shrink(bytes: Uint8Array): Promise<Uint8Array> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
  const k = MAX_SIDE / Math.max(bmp.width, bmp.height);
  if (k >= 1 && bytes.length < 3_000_000) { bmp.close(); return bytes; }
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * Math.min(1, k));
  c.height = Math.round(bmp.height * Math.min(1, k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const out = new Uint8Array(await (await toBlob(c, 'image/webp', 0.9)).arrayBuffer());
  return out.length < bytes.length ? out : bytes;
}

export async function addImage(original: Uint8Array, at: [number, number], maxW = 600): Promise<string> {
  const bytes = await shrink(original);
  const [w, h] = await imageSize(bytes);
  const k = Math.min(1, maxW / w, (innerHeight * 0.7) / app.cam.zoom / h);
  const asset = app.board.addAsset(bytes);
  return app.board.add({ type: 'image', asset, x: at[0] - (w * k) / 2, y: at[1] - (h * k) / 2, w: w * k, h: h * k });
}

/** PDF → una imagen por página, en columna (pdf.js se carga solo cuando hace falta). */
export async function addPDF(bytes: Uint8Array, at: [number, number]) {
  toast('Abriendo PDF…');
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const ids: string[] = [];
  let y = at[1];
  const pages = Math.min(doc.numPages, 60);
  for (let i = 1; i <= pages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 2 });
    const c = document.createElement('canvas');
    c.width = vp.width;
    c.height = vp.height;
    await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp }).promise;
    const png = new Uint8Array(await (await toBlob(c, 'image/jpeg', 0.9)).arrayBuffer());
    const asset = app.board.addAsset(png);
    const w = vp.width / 2, h = vp.height / 2;
    ids.push(app.board.add({ type: 'image', asset, x: at[0] - w / 2, y, w, h }));
    y += h + 24;
  }
  app.select(ids);
  toast(doc.numPages > pages ? `Se pegaron ${pages} de ${doc.numPages} páginas` : `PDF pegado (${pages} página${pages > 1 ? 's' : ''})`);
}

export async function addFiles(files: File[], at: [number, number]) {
  const ids: string[] = [];
  let x = at[0];
  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) await addPDF(bytes, [x, at[1]]);
    else if (f.name.toLowerCase().endsWith('.tiza')) { const { uid } = await import('./model'); await openBoard(uid(), bytes); return; }
    else if (f.type.startsWith('image/')) {
      const id = await addImage(bytes, [x, at[1]]);
      ids.push(id);
      x += (app.board.get(id)?.w ?? 300) + 30;
    }
  }
  if (ids.length) app.select(ids);
}

function isURL(s: string) {
  return /^https?:\/\/\S+$/.test(s.trim());
}

document.addEventListener('paste', async (ev) => {
  if (app.editing || (ev.target as HTMLElement).closest?.('input, textarea, [contenteditable]')) return;
  ev.preventDefault();
  const at = pointerWorld();
  const dt = ev.clipboardData;
  if (!dt) return;
  const files = [...dt.files];
  if (files.length) { await addFiles(files, at); return; }
  const text = dt.getData('text/plain');
  if (isOwnClipboard(text) || (!text && pasteInternal(at))) { pasteInternal(at); return; }
  if (text.trim()) {
    // varias líneas → una nota por línea (útil para pasar listas); una sola → texto
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length > 1 && lines.length <= 50 && lines.every((l) => l.length < 200)) {
      const ids: string[] = [];
      const cols = Math.ceil(Math.sqrt(lines.length));
      lines.forEach((l, i) => ids.push(app.board.add({ type: 'sticky', x: at[0] + (i % cols) * 220 - (cols * 220) / 2, y: at[1] + Math.floor(i / cols) * 220, w: 200, h: 200, fill: app.stickyColor, text: l })));
      app.select(ids);
    } else {
      const { textHeight } = await import('./render');
      const base: El = { id: '', type: 'text', x: at[0], y: at[1], w: 360, h: 40, z: 0, text: text.trim(), fontSize: 16, link: isURL(text) ? text.trim() : undefined, color: isURL(text) ? '#2d5db0' : undefined, underline: isURL(text) || undefined };
      const id = app.board.add({ ...base, id: undefined, z: undefined, h: textHeight(base) } as unknown as El);
      app.select([id]);
    }
  }
});

document.addEventListener('dragover', (ev) => ev.preventDefault());
document.addEventListener('drop', (ev) => {
  ev.preventDefault();
  const files = [...(ev.dataTransfer?.files ?? [])];
  if (files.length) addFiles(files, app.toWorld(ev.clientX, ev.clientY));
});
