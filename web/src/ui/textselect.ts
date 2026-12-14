// Selección de texto del chat, llevada por Tiza.
//
// WebKitGTK puede borrar sola la selección del navegador mientras se arrastra (cuando otro programa toma el
// portapapeles primario). Por eso acá se guarda el rango propio, se pinta con CSS Highlight y Ctrl+C lo copia,
// sin depender de getSelection().
interface HighlightApi { highlights?: Map<string, unknown> }
type HighlightCtor = new (...r: Range[]) => unknown;
const api = (typeof CSS === 'undefined' ? {} : CSS) as HighlightApi;
const HL = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;

const BLOCK = 'P,LI,H3,H4,PRE,TR,BLOCKQUOTE,TABLE,UL,OL,DIV,HR';

/** Texto de un rango, con un salto de línea entre párrafos e ítems. */
export function rangeText(range: Range): string {
  let out = '';
  const walk = (n: Node) => {
    if (n.nodeType === 3) { out += n.nodeValue; return; }
    const el = n as HTMLElement;
    if (el.nodeName === 'BUTTON' || el.nodeName === 'svg') return;
    if (el.nodeName === 'BR') { out += '\n'; return; }
    const block = el.nodeType === 1 && el.matches(BLOCK);
    if (block && out && !out.endsWith('\n')) out += '\n';
    if (el.nodeName === 'TD' && el.previousElementSibling) out += '\t';
    n.childNodes.forEach(walk);
    if (block && out && !out.endsWith('\n')) out += '\n';
  };
  walk(range.cloneContents());
  return out.trim();
}

function caretAt(x: number, y: number): [Node, number] | null {
  const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
  const p = d.caretPositionFromPoint?.(x, y);
  if (p) return [p.offsetNode, p.offset];
  const r = d.caretRangeFromPoint?.(x, y);
  return r ? [r.startContainer, r.startOffset] : null;
}

export interface TextSelection { clear(): void; text(): string; active(): boolean }

/**
 * Permite seleccionar con el mouse el texto de los `.msg-body` dentro de `root`.
 * `onSelect` recibe el rango y su texto al soltar; `onClear`, cuando se quita.
 */
export function textSelection(root: HTMLElement, onSelect: (range: Range, text: string) => void, onClear: () => void): TextSelection {
  let anchor: [Node, number] | null = null;
  let range: Range | null = null;
  let dragging = false;

  const bodyOf = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest('.msg-body') ?? null;
  const paint = () => {
    if (!api.highlights || !HL) return;
    if (range && !range.collapsed) api.highlights.set('chat-sel', new HL(range));
    else api.highlights.delete('chat-sel');
  };
  const clear = () => {
    const had = !!range;
    range = null; anchor = null; dragging = false;
    paint();
    if (had) onClear();
  };
  const set = (a: [Node, number], b: [Node, number]) => {
    const r = document.createRange();
    r.setStart(...a); r.collapse(true);
    const order = r.comparePoint(...b);
    if (order < 0) r.setStart(...b); else r.setEnd(...b);
    range = r;
    paint();
  };
  const text = () => (range && range.startContainer.isConnected && !range.collapsed ? rangeText(range) : '');

  root.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    const t = ev.target as HTMLElement;
    if (t.closest('button, textarea, a')) return;
    clear();
    if (!t.closest('.msg')) return;
    const c = caretAt(ev.clientX, ev.clientY);
    if (c && bodyOf(c[0])) { anchor = c; dragging = true; }
  });
  document.addEventListener('pointermove', (ev) => {
    if (!dragging || !anchor) return;
    const box = root.getBoundingClientRect();
    if (ev.clientY < box.top + 12) root.scrollTop -= 14;
    if (ev.clientY > box.bottom - 12) root.scrollTop += 14;
    const c = caretAt(Math.min(box.right - 2, Math.max(box.left + 2, ev.clientX)), Math.min(box.bottom - 2, Math.max(box.top + 2, ev.clientY)));
    if (c && bodyOf(c[0]) && root.contains(c[0])) set(anchor, c);
  });
  document.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    const s = text();
    if (s) onSelect(range!, s); else clear();
  });
  // doble clic: la palabra; triple: el párrafo
  root.addEventListener('click', (ev) => {
    if (ev.detail < 2 || (ev.target as HTMLElement).closest('button, textarea, a')) return;
    const c = caretAt(ev.clientX, ev.clientY);
    if (!c || c[0].nodeType !== 3 || !bodyOf(c[0])) return;
    const s = c[0].nodeValue ?? '';
    let [i, j] = [c[1], c[1]];
    if (ev.detail > 2) {
      range = document.createRange();
      range.selectNodeContents((c[0].parentElement!.closest('p, li, h3, h4, pre, td, th') ?? bodyOf(c[0]))!);
      paint();
    } else {
      while (i > 0 && /[\p{L}\p{N}_]/u.test(s[i - 1])) i--;
      while (j < s.length && /[\p{L}\p{N}_]/u.test(s[j])) j++;
      if (i === j) return;
      set([c[0], i], [c[0], j]);
    }
    const out = text();
    if (out) onSelect(range!, out);
  });
  // clic fuera del chat: se quita (el botón flotante y el cuadro de texto no cuentan)
  document.addEventListener('pointerdown', (ev) => {
    const t = ev.target as HTMLElement;
    if (range && !root.contains(t) && !t.closest('.sel-bar, .assistant-box')) clear();
  }, true);
  document.addEventListener('keydown', (ev) => {
    if (!range) return;
    const s = text();
    if (!s) { clear(); return; }
    const field = (ev.target as HTMLElement).closest?.('input, textarea') as HTMLInputElement | null;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'c') {
      if (field && field.selectionStart !== field.selectionEnd) return; // copia lo marcado en el cuadro
      ev.preventDefault();
      ev.stopPropagation(); // que no copie el tablero
      navigator.clipboard.writeText(s);
    } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); clear(); }
  }, true);

  return { clear, text, active: () => dragging || !!text() };
}
