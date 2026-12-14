// Popovers y menús con submenús (estilo de las capturas: blancos, redondeados, con sombra).
import { h, icon, type IconName } from './dom';

export interface MenuItem {
  label?: string;
  icon?: IconName | string;
  shortcut?: string;
  hint?: string;
  action?: () => void;
  submenu?: () => MenuItem[];
  toggle?: () => boolean;
  radio?: () => boolean;
  disabled?: boolean;
  swatch?: string;
  separator?: boolean;
  keepOpen?: boolean;
}

type Placement = 'right' | 'bottom' | 'bottom-end' | 'top-end' | 'top' | 'top-start' | 'right-start';

const stack: { el: HTMLElement; anchor?: HTMLElement; onClose?: () => void }[] = [];

export function closePopovers(level = 0) {
  while (stack.length > level) {
    const p = stack.pop()!;
    p.el.remove();
    p.anchor?.classList.remove('open');
    p.onClose?.();
  }
}

export function popoverOpen() {
  return stack.length > 0;
}

function position(el: HTMLElement, anchor: DOMRect, placement: Placement) {
  const r = el.getBoundingClientRect();
  let x = 0, y = 0;
  switch (placement) {
    case 'right': x = anchor.right + 10; y = anchor.top + anchor.height / 2 - r.height / 2; break;
    case 'right-start': x = anchor.right + 6; y = anchor.top - 6; break;
    case 'bottom': x = anchor.left; y = anchor.bottom + 8; break;
    case 'bottom-end': x = anchor.right - r.width; y = anchor.bottom + 8; break;
    case 'top-end': x = anchor.right - r.width; y = anchor.top - r.height - 8; break;
    case 'top-start': x = anchor.left; y = anchor.top - r.height - 8; break;
    case 'top': x = anchor.left + anchor.width / 2 - r.width / 2; y = anchor.top - r.height - 8; break;
  }
  x = Math.max(8, Math.min(innerWidth - r.width - 8, x));
  y = Math.max(8, Math.min(innerHeight - r.height - 8, y));
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}

/** Abre un popover junto a `anchor`. `level` > 0 para submenús (no cierra al padre). */
export function popover(anchor: HTMLElement | DOMRect, content: HTMLElement, placement: Placement = 'right', level = 0, onClose?: () => void) {
  closePopovers(level);
  const el = h('div.popover', {}, content);
  document.body.appendChild(el);
  const rect = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : anchor;
  position(el, rect, placement);
  if (anchor instanceof HTMLElement) anchor.classList.add('open');
  stack.push({ el, anchor: anchor instanceof HTMLElement ? anchor : undefined, onClose });
  return el;
}

/** Abre/cierra un popover al tocar el mismo botón. */
export function togglePopover(anchor: HTMLElement, build: () => HTMLElement, placement: Placement = 'right', onClose?: () => void) {
  if (anchor.classList.contains('open')) { closePopovers(); return null; }
  return popover(anchor, build(), placement, 0, onClose);
}

export function menu(items: MenuItem[], level = 0): HTMLElement {
  const list = h('div.menu');
  const refreshers: (() => void)[] = [];
  for (const it of items) {
    if (it.separator) { list.append(h('hr')); continue; }
    const row = h('button.menu-item', { disabled: it.disabled });
    if (it.swatch) row.append(h('span.swatch', { style: `background:${it.swatch}` }));
    else if (it.icon) row.append(icon(it.icon, 18));
    const label = h('span.label', {}, it.label ?? '');
    if (it.hint) label.append(h('small', {}, it.hint));
    row.append(label);
    if (it.shortcut) row.append(h('span.shortcut', {}, it.shortcut));
    const state = it.toggle ?? it.radio;
    if (state) {
      const mark = h(it.toggle ? 'span.switch' : 'span.radio');
      const refresh = () => mark.classList.toggle('on', state());
      refresh();
      refreshers.push(refresh);
      row.append(mark);
    }
    if (it.submenu) row.append(icon('chevron-right', 16));
    if (it.submenu) {
      const open = () => {
        if (row.classList.contains('open')) return;
        list.querySelectorAll('.menu-item.open').forEach((x) => x.classList.remove('open'));
        popover(row, menu(it.submenu!(), level + 1), 'right-start', level + 1);
      };
      row.addEventListener('pointerenter', open);
      row.addEventListener('click', open);
    } else {
      row.addEventListener('pointerenter', () => closePopovers(level + 1));
      row.addEventListener('click', () => {
        if (it.disabled) return;
        it.action?.();
        if (it.toggle || it.radio || it.keepOpen) {
          // refrescar interruptores sin cerrar
          refreshers.forEach((f) => f());
          return;
        }
        closePopovers();
      });
    }
    list.append(row);
  }
  return list;
}

document.addEventListener('pointerdown', (ev) => {
  if (!stack.length) return;
  const t = ev.target as HTMLElement;
  if (stack.some((p) => p.el.contains(t) || p.anchor?.contains(t))) return;
  closePopovers();
}, true);

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && stack.length) { closePopovers(); ev.stopPropagation(); }
}, true);
