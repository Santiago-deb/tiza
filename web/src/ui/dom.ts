// Ayudas de DOM, íconos y tooltips.
import {
  createElement, AlignCenter, AlignLeft, AlignRight, ArrowBigRight, Baseline, Bold, ChevronDown, ChevronLeft, ChevronRight,
  ChevronUp, Circle, CircleDashed, CircleHelp, Clock, Cloud, Copy, Diamond, Download, Ellipsis, EllipsisVertical,
  Eraser, Eye, File, FileText, FilePlus2, Frame, Grid3x3, Hand, Hexagon, Highlighter, History, House, Italic,
  Keyboard, Lasso, Layers, LayoutTemplate, Link, List, ListChevronsUpDown, Lock, LockOpen, Map as MapIcon,
  Maximize, Menu, MessageCircleMore, MessageSquare, Minus, Monitor, Moon, MousePointer2, MoveUpRight, Octagon,
  PaintBucket, PenLine, Pentagon, Play, Plus, RectangleHorizontal, Redo2, Scan, Scissors, Search, Settings2,
  ArrowUp, RotateCcw, Shapes, Share2, Slash, Smartphone, Smile, Sparkles, Spline, Square, Star, StickyNote, Strikethrough, Tablet,
  Timer, Trash2, Triangle, Type, Underline, Undo2, Upload, Users, WandSparkles, X, Accessibility, SlidersHorizontal,
  Pencil, Zap, Check, Cylinder, Kanban, Table, GitCommitHorizontal, Presentation, Workflow, Columns3, Image,
  CornerDownRight, Sun, Bot, SquareTerminal, CloudUpload, FolderOpen, FileDown, Command, Group, Ungroup, ArrowUpToLine,
  ArrowDownToLine, Paintbrush, ClipboardPaste, Info, Pointer, Vote, NotebookPen, Star as StarIcon,
} from 'lucide';

const ICONS = {
  'align-center': AlignCenter, 'align-left': AlignLeft, 'align-right': AlignRight, 'arrow-big-right': ArrowBigRight,
  baseline: Baseline, bold: Bold, 'chevron-down': ChevronDown, 'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, 'chevron-up': ChevronUp,
  circle: Circle, 'circle-dashed': CircleDashed, help: CircleHelp, clock: Clock, cloud: Cloud, copy: Copy,
  diamond: Diamond, download: Download, ellipsis: Ellipsis, more: EllipsisVertical, eraser: Eraser, eye: Eye,
  file: File, 'file-text': FileText, formats: FilePlus2, frame: Frame, grid: Grid3x3, hand: Hand, hexagon: Hexagon,
  highlighter: Highlighter, history: History, home: House, italic: Italic, keyboard: Keyboard, lasso: Lasso,
  layers: Layers, templates: LayoutTemplate, link: Link, list: List, spacing: ListChevronsUpDown, lock: Lock,
  unlock: LockOpen, map: MapIcon, maximize: Maximize, menu: Menu, comment: MessageCircleMore, bubble: MessageSquare,
  minus: Minus, monitor: Monitor, moon: Moon, select: MousePointer2, arrow: MoveUpRight, octagon: Octagon,
  fill: PaintBucket, pen: PenLine, pentagon: Pentagon, play: Play, plus: Plus, wide: RectangleHorizontal,
  redo: Redo2, fit: Scan, scissors: Scissors, search: Search, settings: Settings2, shapes: Shapes, share: Share2,
  line: Slash, phone: Smartphone, smile: Smile, sparkles: Sparkles, arrowUp: ArrowUp, rotate: RotateCcw, curve: Spline, square: Square, star: Star,
  sticky: StickyNote, strike: Strikethrough, tablet: Tablet, timer: Timer, trash: Trash2, triangle: Triangle,
  text: Type, underline: Underline, undo: Undo2, upload: Upload, users: Users, smart: WandSparkles, x: X,
  a11y: Accessibility, prefs: SlidersHorizontal, edit: Pencil, zap: Zap, check: Check, cylinder: Cylinder,
  kanban: Kanban, table: Table, timeline: GitCommitHorizontal, slides: Presentation, diagram: Workflow,
  columns: Columns3, image: Image, elbow: CornerDownRight, sun: Sun, bot: Bot, terminal: SquareTerminal, 'cloud-upload': CloudUpload,
  open: FolderOpen, 'file-down': FileDown, command: Command, group: Group, ungroup: Ungroup,
  front: ArrowUpToLine, back: ArrowDownToLine, brush: Paintbrush, paste: ClipboardPaste, info: Info,
  laser: Pointer, vote: Vote, note: NotebookPen, starred: StarIcon,
} as const;

export type IconName = keyof typeof ICONS;

// Íconos propios para formas que lucide no tiene.
const CUSTOM: Record<string, string> = {
  round: '<rect x="3" y="5" width="18" height="14" rx="4"/>',
  rect: '<rect x="3" y="5" width="18" height="14"/>',
  parallelogram: '<path d="M7 5h14l-4 14H3z"/>',
  trapezoid: '<path d="M7 5h10l4 14H3z"/>',
  cross: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="9"/>',
};

export function icon(name: IconName | string, size = 20): SVGElement {
  if (name in CUSTOM) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', String(size));
    s.setAttribute('height', String(size));
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '1.75');
    s.setAttribute('stroke-linejoin', 'round');
    s.innerHTML = CUSTOM[name];
    return s;
  }
  const el = createElement(ICONS[name as IconName] ?? Square);
  el.setAttribute('width', String(size));
  el.setAttribute('height', String(size));
  el.setAttribute('stroke-width', '1.75');
  return el;
}

type Attrs = Record<string, string | number | boolean | ((ev: Event) => void) | undefined>;

type Child = Node | string | null | undefined | false;

/** Crea un elemento: h('button.tool', { onclick }, hijo, 'texto'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K | `${K}.${string}`, attrs?: Attrs, ...children: Child[]): HTMLElementTagNameMap[K];
export function h(tag: string, attrs?: Attrs, ...children: Child[]): HTMLButtonElement;
export function h(tag: string, attrs: Attrs = {}, ...children: Child[]): HTMLElement {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t);
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v as EventListener);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style') el.setAttribute('style', String(v));
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Botón con ícono y tooltip (con atajo opcional). */
export function iconButton(name: IconName | string, tip: string, onclick: (ev: MouseEvent) => void, key?: string, tipPos: 'right' | 'bottom' | 'top' = 'right') {
  const b = h('button.icon-btn', { 'data-tip': tip, 'data-key': key, 'data-tip-pos': tipPos, 'aria-label': tip }, icon(name));
  b.addEventListener('click', onclick);
  return b;
}

// --- tooltip global ---
const tip = h('div.tooltip');
document.body.appendChild(tip);
let tipTimer = 0;

document.addEventListener('pointerover', (ev) => {
  const t = (ev.target as HTMLElement).closest?.('[data-tip]') as HTMLElement | null;
  clearTimeout(tipTimer);
  if (!t || t.classList.contains('open')) { tip.classList.remove('show'); return; }
  tipTimer = window.setTimeout(() => {
    if (document.querySelector('.popover') && t.closest('.toolbar-left') && t.classList.contains('active')) return;
    tip.replaceChildren(t.dataset.tip!);
    if (t.dataset.key) tip.append(h('kbd', {}, t.dataset.key));
    const r = t.getBoundingClientRect();
    const pos = t.dataset.tipPos ?? 'bottom';
    tip.dataset.pos = pos;
    tip.classList.add('show');
    const tr = tip.getBoundingClientRect();
    if (pos === 'right') { tip.style.left = r.right + 10 + 'px'; tip.style.top = r.top + r.height / 2 - tr.height / 2 + 'px'; }
    else if (pos === 'top') { tip.style.left = Math.max(4, r.left + r.width / 2 - tr.width / 2) + 'px'; tip.style.top = r.top - tr.height - 8 + 'px'; }
    else { tip.style.left = Math.min(innerWidth - tr.width - 4, Math.max(4, r.left + r.width / 2 - tr.width / 2)) + 'px'; tip.style.top = r.bottom + 8 + 'px'; }
  }, 350);
});
document.addEventListener('pointerdown', () => { clearTimeout(tipTimer); tip.classList.remove('show'); }, true);

/** Aviso breve abajo al centro. */
export function toast(text: string, ms = 2600) {
  const t = h('div.toast', {}, text);
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}
