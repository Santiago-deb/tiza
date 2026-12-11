// Edición de texto en el lugar: un cuadro editable encima del elemento.
import { app } from './app';
import { linePoints, type El } from './model';
import { fontOf, textHeight, textSize, TEXT_PAD } from './render';

let box: HTMLDivElement | null = null;
let field: HTMLElement | null = null;
let editingId: string | null = null;

function plainSupported() {
  const d = document.createElement('div');
  d.contentEditable = 'plaintext-only';
  return d.contentEditable === 'plaintext-only';
}
const PLAIN = plainSupported();

function readText(): string {
  if (!field) return '';
  if (field instanceof HTMLInputElement) return field.value;
  return field.innerText.replace(/\n$/, '');
}

function place() {
  if (!box || !editingId) return;
  const e = app.board.get(editingId);
  if (!e) { stopEdit(); return; }
  const z = app.cam.zoom;
  if (e.type === 'frame') {
    const [sx, sy] = app.toScreen(e.x, e.y);
    Object.assign(box.style, { left: sx + 'px', top: sy - 26 + 'px', width: Math.max(160, e.w * z) + 'px', height: '22px', transform: '' });
    return;
  }
  if (e.type === 'line') {
    const p = linePoints(app.board, e);
    const [sx, sy] = app.toScreen((p[0] + p[2]) / 2, (p[1] + p[3]) / 2);
    Object.assign(box.style, { left: sx - 90 + 'px', top: sy - 14 + 'px', width: '180px', height: '28px', transform: '' });
    return;
  }
  // se edita en tamaño real y se escala con la cámara: el texto coincide con el dibujado
  const [sx, sy] = app.toScreen(e.x, e.y);
  Object.assign(box.style, { left: sx + 'px', top: sy + 'px', width: e.w + 'px', height: e.h + 'px', transform: `scale(${z})` });
  const size = textSize(e);
  const f = field!;
  f.style.font = fontOf(e, size);
  f.style.lineHeight = String(e.lineHeight ?? (e.type === 'text' ? 1.4 : 1.3));
  f.style.textAlign = e.align ?? (e.type === 'text' ? 'left' : 'center');
  f.style.color = e.color ?? (e.type === 'sticky' && e.fill === '#1f1f1f' ? '#fff' : '#1a1a1a');
  f.style.textDecoration = [e.underline && 'underline', e.strike && 'line-through'].filter(Boolean).join(' ');
  f.style.padding = (e.type === 'sticky' ? 12 : e.type === 'text' ? TEXT_PAD : 10) + 'px';
  box.style.alignItems = e.type === 'text' ? 'flex-start' : e.valign === 'top' ? 'flex-start' : e.valign === 'bottom' ? 'flex-end' : 'center';
}

export function startEdit(id: string, initial?: string) {
  stopEdit();
  const e = app.board.get(id);
  if (!e || e.locked) return;
  editingId = id;
  app.editing = id;
  app.board.undo.stopCapturing();
  box = document.createElement('div');
  box.className = 'text-edit ' + e.type;
  if (e.type === 'frame' || e.type === 'line') {
    const input = document.createElement('input');
    input.value = e.text ?? '';
    input.placeholder = e.type === 'frame' ? 'Nombre del marco' : 'Texto de la línea';
    field = input;
    input.addEventListener('input', () => app.board.update(id, { text: input.value }));
  } else {
    const div = document.createElement('div');
    div.contentEditable = PLAIN ? 'plaintext-only' : 'true';
    div.spellcheck = true;
    div.innerText = e.text ?? '';
    div.dataset.placeholder = e.type === 'text' ? 'Escribí algo' : '';
    field = div;
    div.addEventListener('input', () => {
      const text = readText();
      const cur = app.board.get(id);
      if (!cur) return;
      const patch: Partial<El> = { text };
      if (cur.type === 'text') patch.h = textHeight({ ...cur, text });
      app.board.update(id, patch);
      div.classList.toggle('empty', !text);
      place();
    });
    div.classList.toggle('empty', !e.text);
    div.addEventListener('paste', (ev) => {
      // se pega solo texto plano
      ev.preventDefault();
      ev.stopPropagation();
      const t = ev.clipboardData?.getData('text/plain') ?? '';
      document.execCommand('insertText', false, t);
    });
  }
  field.className = 'field';
  field.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Escape') { stopEdit(); return; }
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey || field instanceof HTMLInputElement)) {
      ev.preventDefault();
      const cur = app.board.get(id);
      stopEdit();
      // Ctrl+Enter en una nota con "Pila": nota nueva debajo
      if (cur?.type === 'sticky' && app.stickyStack && !(field instanceof HTMLInputElement)) app.emit('stack-next');
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ['b', 'i', 'u'].includes(ev.key.toLowerCase())) {
      ev.preventDefault();
      const cur = app.board.get(id)!;
      const k = ({ b: 'bold', i: 'italic', u: 'underline' } as const)[ev.key.toLowerCase() as 'b' | 'i' | 'u'];
      app.board.update(id, { [k]: !cur[k] });
      place();
    }
  });
  field.addEventListener('blur', () => setTimeout(() => { if (editingId === id && !box?.contains(document.activeElement)) stopEdit(); }, 0));
  box.appendChild(field);
  document.getElementById('editor-layer')!.appendChild(box);
  place();
  field.focus();
  if (initial !== undefined && !(field instanceof HTMLInputElement)) {
    field.innerText = '';
    document.execCommand('insertText', false, initial);
  } else selectAll();
  app.redraw();
  app.emit('editing');
}

function selectAll() {
  if (!field) return;
  if (field instanceof HTMLInputElement) { field.select(); return; }
  const r = document.createRange();
  r.selectNodeContents(field);
  r.collapse(false);
  const s = getSelection();
  s?.removeAllRanges();
  s?.addRange(r);
}

export function stopEdit() {
  if (!editingId) return;
  const id = editingId;
  editingId = null;
  app.editing = null;
  box?.remove();
  box = field = null;
  const e = app.board.get(id);
  // un texto que quedó vacío se borra (como en Miro)
  if (e && e.type === 'text' && !(e.text ?? '').trim()) app.board.remove([id]);
  app.board.undo.stopCapturing();
  app.redraw();
  app.emit('editing');
}

export function isEditing() {
  return editingId !== null;
}

app.on('camera', place);
app.on('render', () => { if (editingId) place(); });
