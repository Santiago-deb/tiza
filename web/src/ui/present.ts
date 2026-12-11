// Modo presentación: recorre los marcos en orden (de arriba a abajo, de izquierda a derecha).
import { app } from '../app';
import { h, icon, toast } from './dom';

let active = false;

export function startPresentation() {
  const frames = app.board.all().filter((e) => e.type === 'frame').sort((a, b) => Math.abs(a.y - b.y) > 50 ? a.y - b.y : a.x - b.x);
  if (!frames.length) { toast('Agregá marcos (F) para presentar: cada marco es una diapositiva'); return; }
  if (active) return;
  active = true;
  const prevCam = { ...app.cam };
  const prevSel = [...app.sel];
  let i = 0;
  document.body.classList.add('presenting');
  app.select([]);
  const label = h('span');
  const prev = h('button.icon-btn', { 'aria-label': 'Anterior' }, icon('chevron-right', 18));
  prev.style.transform = 'rotate(180deg)';
  const next = h('button.icon-btn', { 'aria-label': 'Siguiente' }, icon('chevron-right', 18));
  const exit = h('button.icon-btn', { 'aria-label': 'Salir' }, icon('x', 18));
  const bar = h('div.panel.present-bar', {}, prev, label, next, exit);
  document.body.append(bar);
  const show = () => {
    const f = frames[i];
    label.textContent = `${i + 1} / ${frames.length} · ${f.text ?? ''}`;
    const pad = 0;
    app.fit({ x: f.x - pad, y: f.y - pad, w: f.w + pad * 2, h: f.h + pad * 2 }, 10);
  };
  const go = (d: number) => { i = Math.max(0, Math.min(frames.length - 1, i + d)); show(); };
  const key = (ev: KeyboardEvent) => {
    ev.stopPropagation();
    ev.preventDefault();
    if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(ev.key)) go(1);
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(ev.key)) go(-1);
    else if (ev.key === 'Escape') stop();
  };
  const stop = () => {
    active = false;
    document.removeEventListener('keydown', key, true);
    removeEventListener('resize', show);
    bar.remove();
    document.body.classList.remove('presenting');
    if (document.fullscreenElement) document.exitFullscreen();
    app.cam = prevCam;
    app.select(prevSel);
    app.emit('camera');
    app.redraw();
  };
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  exit.addEventListener('click', stop);
  document.addEventListener('keydown', key, true);
  addEventListener('resize', show);
  document.documentElement.requestFullscreen?.().catch(() => undefined);
  show();
  toast('Flechas para avanzar · Esc para salir');
}
