// Paneles y diálogos: IA, stickers, herramientas, plantillas, atajos, comentarios, historial…
import { app } from '../app';
import { type Comment, type El } from '../model';
import { openBoard } from '../session';
import { storage } from '../storage';
import { FORMATS, TEMPLATES } from '../templates';
import { addFiles, importBackup } from '../io';
import { h, icon, toast } from './dom';
import { closePopovers, popover, togglePopover } from './menu';

// --- diálogo genérico ---

export function dialog(title: string, body: HTMLElement, wide = false, onClose?: () => void): () => void {
  closePopovers();
  const close = () => { back.remove(); document.removeEventListener('keydown', esc, true); onClose?.(); };
  const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };
  const x = h('button.icon-btn', { 'aria-label': 'Cerrar' }, icon('x'));
  x.addEventListener('click', close);
  const box = h('div.dialog' + (wide ? '.wide' : ''), {}, h('div.dialog-head', {}, h('h2', {}, title), x), h('div.dialog-body', {}, body));
  const back = h('div.dialog-back', {}, box);
  back.addEventListener('pointerdown', (ev) => { if (ev.target === back) close(); });
  document.body.append(back);
  document.addEventListener('keydown', esc, true);
  return close;
}

// --- puente de IA ---

export async function openAIPanel(_anchor?: HTMLElement) {
  const { presences } = await import('../agent');
  const { isTauri } = await import('../storage');
  let info = { claude: false, codex: false, node: false, bridge: '' };
  if (isTauri) {
    const { invoke } = await import('@tauri-apps/api/core');
    try { info = await invoke('agent_available'); } catch { /* sin datos */ }
  }
  const bridge = info.bridge || '<carpeta de datos de Tiza>/tiza-mcp.mjs';
  const code = (text: string) => {
    const pre = h('pre.code', {}, text);
    const copy = h('button.btn', {}, icon('copy', 14), ' Copiar');
    copy.addEventListener('click', () => { navigator.clipboard.writeText(text); toast('Copiado'); });
    return h('div.code-row', {}, pre, copy);
  };
  const connected = [...presences.values()];
  const body = h('div.ai-panel', {},
    h('p', {}, 'Tiza no trae una IA adentro: se conecta a la que ya usás por el puente MCP. El asistente aparece como un cursor con su nombre, te sigue, mira lo que hacés y puede leer, dibujar, señalar y usar el historial del tablero. Todo lo que hace se deshace con Ctrl+Z.'),
    h('div.step', {}, h('b', {}, 'Conectados ahora: '), connected.length ? connected.map((p) => p.name).join(', ') : 'ninguno'),
    h('h4', {}, 'Desde el botón ✦ de la barra'),
    h('p', {}, info.claude ? 'Listo: lo que escribas en el cuadro de abajo lo responde Claude Code (usa tu cuenta).' : 'Instalá Claude Code (comando claude) para chatear desde Tiza.'),
    h('h4', {}, 'Claude Code en tu terminal'),
    code(`claude mcp add tiza -s user -- node "${bridge}" --name "Claude Code"`),
    h('p', {}, 'Para chatear con esa sesión desde Tiza, instalá también el mod (dentro de Claude Code) y pedile «conectate a Tiza»: aparece su botón debajo de ✦.'),
    code('/plugin install tiza --marketplace Santiago-deb/tiza'),
    h('h4', {}, 'Codex'),
    code(`codex mcp add tiza -- node "${bridge}" --name Codex`),
    h('p.muted', {}, 'Con Tiza abierta, pedile al asistente que mire el tablero. Cualquier otro cliente MCP sirve igual: el nombre después de --name es el que lleva su cursor.'),
    info.node || !isTauri ? '' : h('p.muted', {}, 'Falta Node.js: el puente lo necesita.'),
  );
  dialog('Conectar herramientas de IA', body);
}

// --- stickers y emojis ---

const EMOJI: Record<string, string> = {
  'Caras': '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🤕 🤢 🥵 🥶 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬',
  'Gestos': '👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 👏 🙌 👐 🤲 🙏 ✍️ 💪 🧠 👀 👁️',
  'Símbolos': '✅ ❌ ❓ ❗ ⭐ 🌟 ✨ 💡 🔥 💯 ❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 ⚠️ 🚫 ⛔ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ ➡️ ⬅️ ⬆️ ⬇️ ↗️ 🔁 ➕ ➖ ✔️ ☑️ 📌 📍 🏁 🚩 🎯',
  'Trabajo': '📅 📆 🗓️ ⏰ ⏳ ⌛ 📝 ✏️ 📎 📁 📂 📊 📈 📉 📋 📚 📖 🔖 🏷️ 💼 💻 🖥️ ⌨️ 🖱️ 📱 ☎️ 📧 📨 🔒 🔓 🔑 🔍 🔧 🔨 ⚙️ 🧩 🧪 🎓 🏆 🥇 💰 💵 🛒 🚀 🎉 🎁',
  'Naturaleza': '🌱 🌿 🍀 🌳 🌲 🌵 🌸 🌻 🌼 🌞 🌙 ⭐ ☁️ 🌧️ ⛈️ ❄️ 🌈 🌊 🔥 🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦋 🐝 🐢 🐙',
  'Comida': '☕ 🍵 🧉 🍺 🍷 🍕 🍔 🍟 🌭 🥪 🌮 🥗 🍝 🍣 🍩 🍪 🎂 🍰 🍫 🍬 🍎 🍌 🍉 🍓 🥑 🥕 🌽',
};

export function openEmojiPanel(anchor: HTMLElement) {
  togglePopover(anchor, () => {
    const search = h('input.search', { placeholder: 'Buscar o pegar un emoji', type: 'search' }) as HTMLInputElement;
    const grid = h('div.emoji-scroll');
    const fill = (q: string) => {
      grid.replaceChildren();
      for (const [cat, list] of Object.entries(EMOJI)) {
        const items = list.split(' ').filter((e) => !q || cat.toLowerCase().includes(q.toLowerCase()) || e.includes(q));
        if (!items.length) continue;
        grid.append(h('div.emoji-cat', {}, cat));
        const g = h('div.emoji-grid');
        for (const e of items) {
          const b = h('button.emoji', {}, e);
          b.addEventListener('click', () => { app.emoji = e; app.setTool('emoji'); closePopovers(); toast('Hacé clic en el tablero para poner ' + e); });
          g.append(b);
        }
        grid.append(g);
      }
    };
    search.addEventListener('input', () => fill(search.value.trim()));
    fill('');
    return h('div.panel-content.emoji-panel', {},
      search,
      h('div.hint-card', {}, h('b', {}, 'Tus propios stickers'), h('span', {}, 'Copiá cualquier imagen (PNG transparente, foto o PDF) y pegala con Ctrl+V, o arrastrala al tablero.')),
      grid);
  }, 'right');
}

// --- herramientas (+) ---

export function openToolsPanel(anchor: HTMLElement) {
  togglePopover(anchor, () => {
    const search = h('input.search', { placeholder: 'Buscar herramientas…', type: 'search' }) as HTMLInputElement;
    const list = h('div.tools-list');
    const items: { name: string; desc: string; icon: string; color: string; run: () => void }[] = [
      ...FORMATS.map((f) => ({ name: f.name, desc: f.desc, icon: f.icon, color: f.color, run: f.build })),
      { name: 'Puntero láser', desc: 'Señalá algo mientras explicás', icon: 'laser', color: '#e11d48', run: () => app.setTool('laser') },
      { name: 'Temporizador', desc: 'Cuenta regresiva visible', icon: 'timer', color: '#0891b2', run: () => openTimer() },
      { name: 'Imagen o PDF', desc: 'Agregar desde un archivo', icon: 'image', color: '#475569', run: () => pickMedia() },
      { name: 'Abrir copia .tiza', desc: 'Importar un tablero guardado', icon: 'open', color: '#475569', run: () => importBackup() },
    ];
    const fill = (q: string) => {
      list.replaceChildren(h('div.section-title', {}, 'Formatos y herramientas'));
      for (const it of items.filter((i) => !q || (i.name + i.desc).toLowerCase().includes(q.toLowerCase()))) {
        const row = h('button.tool-row', {}, h('span.tool-ic', { style: `color:${it.color}` }, icon(it.icon, 20)), h('span.tool-text', {}, h('b', {}, it.name), h('small', {}, it.desc)));
        row.addEventListener('click', () => { closePopovers(); it.run(); });
        list.append(row);
      }
    };
    search.addEventListener('input', () => fill(search.value));
    fill('');
    setTimeout(() => search.focus(), 0);
    return h('div.panel-content.tools-panel', {}, search, list);
  }, 'right');
}

function pickMedia() {
  const i = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true }) as HTMLInputElement;
  i.onchange = () => i.files && addFiles([...i.files], app.center());
  i.click();
}

export function openTemplatesPanel(anchor: HTMLElement) {
  togglePopover(anchor, () => {
    const grid = h('div.template-grid');
    for (const t of TEMPLATES) {
      const card = h('button.template-card', {}, h('span.tpl-ic', { style: `color:${t.color};background:${t.color}18` }, icon(t.icon, 22)), h('b', {}, t.name), h('small', {}, t.desc));
      card.addEventListener('click', () => { closePopovers(); t.build(); });
      grid.append(card);
    }
    return h('div.panel-content.templates-panel', {}, h('h3', {}, 'Plantillas'), grid);
  }, 'right');
}

// --- temporizador ---

let timerEl: HTMLElement | null = null;
export function openTimer() {
  if (timerEl) { timerEl.remove(); timerEl = null; return; }
  let left = 5 * 60, running = false, iv = 0;
  const label = h('span.timer-label', {}, '05:00');
  const fmt = () => { label.textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`; };
  const play = h('button.icon-btn', { 'data-tip': 'Iniciar / pausar' }, icon('play', 18));
  const tick = () => {
    left = Math.max(0, left - 1);
    fmt();
    if (!left) { clearInterval(iv); running = false; timerEl?.classList.add('done'); beep(); }
  };
  play.addEventListener('click', () => {
    running = !running;
    timerEl!.classList.remove('done');
    if (running) iv = window.setInterval(tick, 1000); else clearInterval(iv);
  });
  const adj = (d: number) => { left = Math.max(0, left + d); fmt(); };
  const minus = h('button.icon-btn', { 'data-tip': '−1 minuto' }, icon('minus', 18));
  minus.addEventListener('click', () => adj(-60));
  const plus = h('button.icon-btn', { 'data-tip': '+1 minuto' }, icon('plus', 18));
  plus.addEventListener('click', () => adj(60));
  const x = h('button.icon-btn', { 'data-tip': 'Cerrar' }, icon('x', 18));
  x.addEventListener('click', () => { clearInterval(iv); timerEl?.remove(); timerEl = null; });
  timerEl = h('div.panel.timer', {}, icon('timer', 18), label, minus, play, plus, x);
  document.body.append(timerEl);
}

function beep() {
  try {
    const ac = new AudioContext();
    const o = ac.createOscillator();
    o.frequency.value = 880;
    o.connect(ac.destination);
    o.start();
    o.stop(ac.currentTime + 0.4);
  } catch { /* sin audio */ }
}

// --- reacciones (emojis que suben) ---

export function react(emoji: string) {
  const born = performance.now();
  const x = innerWidth / 2 + (Math.random() - 0.5) * 200;
  app.overlays.push({
    draw: (ctx) => {
      const t = (performance.now() - born) / 1800;
      if (t >= 1) return false;
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.font = `${48 + t * 16}px "Noto Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(emoji, x + Math.sin(t * 8) * 20, innerHeight - 120 - t * 400);
      ctx.restore();
      return true;
    },
  });
  app.redraw();
}

// --- comentarios ---

export function openCommentFor(e: El) {
  const [sx, sy] = app.toScreen(e.x, e.y);
  let thread: Comment[] = [];
  try { thread = JSON.parse(e.thread ?? '[]'); } catch { /* hilo vacío */ }
  const list = h('div.comment-list');
  for (const c of thread) list.append(h('div.comment', {}, h('b', {}, c.author), h('small', {}, new Date(c.at).toLocaleString()), h('p', {}, c.text)));
  const input = h('input.comment-input', { placeholder: 'Comentá o @mencioná' }) as HTMLInputElement;
  const send = h('button.send', { 'aria-label': 'Enviar' }, icon('chevron-up', 18));
  const submit = () => {
    const t = input.value.trim();
    if (!t) return;
    thread.push({ author: app.settings.name, text: t, at: Date.now() });
    app.board.update(e.id, { thread: JSON.stringify(thread) });
    closePopovers();
  };
  send.addEventListener('click', submit);
  input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') submit(); });
  const resolve = h('button.link-btn', {}, e.resolved ? 'Reabrir' : 'Resolver');
  resolve.addEventListener('click', () => { app.board.update(e.id, { resolved: !e.resolved || undefined }); closePopovers(); });
  const del = h('button.link-btn.danger', {}, 'Borrar');
  del.addEventListener('click', () => { app.board.remove([e.id]); app.select([]); closePopovers(); });
  const box = h('div.comment-box', {}, thread.length ? list : '', h('div.comment-row', {}, input, send), thread.length ? h('div.comment-actions', {}, resolve, del) : '');
  popover(new DOMRect(sx + 30, sy - 30, 0, 0), box, 'right', 0, () => {
    // un comentario sin texto no queda en el tablero
    const cur = app.board.get(e.id);
    if (cur && cur.thread === '[]') app.board.remove([e.id]);
  });
  setTimeout(() => input.focus(), 0);
}

app.on('open-comment', () => {
  const e = app.selected()[0];
  if (e?.type === 'comment') openCommentFor(e);
});

export function openCommentsList(anchor: HTMLElement) {
  togglePopover(anchor, () => {
    const items = app.board.all().filter((e) => e.type === 'comment');
    const list = h('div.panel-content.comments-panel', {}, h('h3', {}, 'Comentarios'));
    if (!items.length) list.append(h('p.muted', {}, 'No hay comentarios. Usá la herramienta Comentario (C) para dejar uno.'));
    for (const e of items) {
      let thread: Comment[] = [];
      try { thread = JSON.parse(e.thread ?? '[]'); } catch { /* vacío */ }
      const row = h('button.tool-row', {}, h('span.tool-ic', {}, icon('comment', 18)), h('span.tool-text', {}, h('b', {}, thread[0]?.author ?? '—'), h('small', {}, (thread[0]?.text ?? '') + (thread.length > 1 ? ` (+${thread.length - 1})` : '') + (e.resolved ? ' · resuelto' : ''))));
      row.addEventListener('click', () => { closePopovers(); app.fit({ x: e.x - 200, y: e.y - 200, w: 400, h: 400 }, app.cam.zoom); app.select([e.id]); openCommentFor(e); });
      list.append(row);
    }
    const toggle = h('button.wide-btn', {}, app.settings.comments ? 'Ocultar comentarios en el tablero' : 'Mostrar comentarios en el tablero');
    toggle.addEventListener('click', () => { app.setSetting('comments', !app.settings.comments); closePopovers(); });
    list.append(toggle);
    return list;
  }, 'bottom-end');
}

// --- atajos ---

const SHORTCUTS: [string, [string, string][]][] = [
  ['Herramientas', [
    ['V / H', 'Seleccionar / Mano'], ['T', 'Texto'], ['N', 'Nota adhesiva'], ['S', 'Formas'], ['R', 'Rectángulo'], ['O', 'Óvalo'],
    ['L', 'Línea con flecha'], ['P', 'Lápiz'], ['Shift + P', 'Resaltador'], ['Shift al dibujar', 'Línea recta (lápiz y resaltador)'], ['E', 'Borrador'], ['C', 'Comentario'], ['F', 'Marcos'],
    ['M', 'Minimapa'], ['1 – 9', 'Herramientas de la barra en orden'], ['Ctrl + Z', 'Deshacer'], ['Ctrl + Shift + Z / Ctrl + Y', 'Rehacer'],
  ]],
  ['General', [
    ['Ctrl + C / Ctrl + V', 'Copiar / Pegar (también imágenes y PDF)'], ['Ctrl + X', 'Cortar'], ['Ctrl + D', 'Duplicar'], ['Alt + arrastrar', 'Duplicar'],
    ['Shift + arrastrar', 'Selección múltiple'], ['Ctrl + clic', 'Agregar/quitar de la selección'], ['Ctrl + A', 'Seleccionar todo'], ['Enter', 'Editar el seleccionado'],
    ['Esc', 'Deseleccionar, salir de edición, volver al cursor'], ['Supr / Retroceso', 'Borrar'], ['Ctrl + G', 'Agrupar'], ['Ctrl + Shift + G', 'Desagrupar'],
    ['Ctrl + Shift + L', 'Bloquear / desbloquear'], ['RePág / AvPág', 'Traer al frente / Enviar al fondo'], ['Ctrl + Alt + Shift + + / −', 'Agrandar / achicar'],
    ['Ctrl + Alt + C / V', 'Copiar / pegar estilo'], ['Ctrl + K', 'Paleta de comandos'], ['Ctrl + Shift + C', 'Copiar como imagen'], ['Doble clic en el vacío', 'Nota nueva'],
  ]],
  ['Navegación', [
    ['Flechas', 'Mover objetos / el lienzo'], ['Shift + flechas', 'Mover de a 10'], ['Ctrl + flechas', 'Seleccionar el objeto más cercano en esa dirección'],
    ['Ctrl + + / Ctrl + −', 'Acercar / alejar'], ['Ctrl + 0', 'Zoom al 100 %'], ['Alt + 1', 'Ajustar todo a la pantalla'], ['Alt + 2', 'Zoom al seleccionado'],
    ['Espacio + arrastrar / clic medio', 'Mover el lienzo'], ['G', 'Mostrar / ocultar grilla'], ['Ctrl + F', 'Buscar'], ['Tab / Shift + Tab', 'Objeto siguiente / anterior'],
  ]],
  ['Texto', [['Ctrl + B', 'Negrita'], ['Ctrl + I', 'Cursiva'], ['Ctrl + U', 'Subrayado'], ['Ctrl + Enter', 'Terminar de editar (con Pila: nota siguiente)']]],
];

export function openShortcuts() {
  const body = h('div.shortcuts');
  for (const [title, rows] of SHORTCUTS) {
    body.append(h('h3', {}, title));
    const t = h('table');
    for (const [k, d] of rows) t.append(h('tr', {}, h('td.keys', {}, k), h('td', {}, d)));
    body.append(t);
  }
  dialog('Atajos de teclado', body);
}

// --- historial de versiones ---

export async function openHistory() {
  const body = h('div.history');
  const list = await storage.history(app.boardId);
  if (!list.length) body.append(h('p.muted', {}, 'Todavía no hay versiones anteriores. Tiza guarda una copia cada 10 minutos de edición (hasta 60).'));
  let close = () => {};
  for (const s of list) {
    const row = h('div.history-row', {}, h('span', {}, new Date(s.at).toLocaleString()), h('button.btn', {}, 'Abrir como tablero nuevo'));
    row.querySelector('button')!.addEventListener('click', async () => {
      const bytes = await storage.snapshot(app.boardId, s.at);
      const { uid } = await import('../model');
      const title = app.board.title;
      if (!(await openBoard(uid(), bytes))) return;
      app.board.title = `${title} (versión ${new Date(s.at).toLocaleString()})`;
      close();
      toast('Versión restaurada como tablero aparte');
    });
    body.append(row);
  }
  close = dialog('Historial de versiones', body);
}

// --- compartir ---

export function openShare() {
  dialog('Compartir', h('div.share', {},
    h('div.share-tabs', {}, h('span.on', {}, 'Invitar'), h('span', {}, 'Salas')),
    h('div.share-box', {}, icon('users', 20), h('span', {}, 'Las salas para editar con amigos en vivo (escritorio y web) son la fase 5. El tablero ya está guardado en un formato que se fusiona solo, así que va a funcionar sin perder nada.')),
    h('p', {}, 'Por ahora podés pasar el tablero como archivo: ', h('b', {}, 'Tablero → Exportar → Copia de seguridad (.tiza)'), '. Quien lo abra en Tiza lo ve igual y lo puede seguir editando.'),
  ));
}

// --- búsqueda (Ctrl+F) ---

export function openSearch() {
  const input = h('input.search', { placeholder: 'Buscar en el tablero…', type: 'search' }) as HTMLInputElement;
  const results = h('div.search-results');
  const run = () => {
    results.replaceChildren();
    const q = input.value.trim().toLowerCase();
    if (!q) return;
    const hits = app.board.all().filter((e) => (e.text ?? '').toLowerCase().includes(q)).slice(0, 50);
    if (!hits.length) results.append(h('p.muted', {}, 'Sin resultados'));
    for (const e of hits) {
      const row = h('button.tool-row', {}, h('span.tool-ic', {}, icon(e.type === 'sticky' ? 'sticky' : e.type === 'frame' ? 'frame' : e.type === 'shape' ? 'shapes' : 'text', 18)), h('span.tool-text', {}, h('small', {}, (e.text ?? '').slice(0, 120))));
      row.addEventListener('click', () => { app.select([e.id]); app.fit(app.selectionBounds(), Math.max(1, app.cam.zoom)); });
      results.append(row);
    }
  };
  input.addEventListener('input', run);
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter') (results.querySelector('button') as HTMLButtonElement | null)?.click();
    if (ev.key === 'Escape') closePopovers();
  });
  popover(new DOMRect(innerWidth / 2 - 200, 70, 400, 0), h('div.panel-content.search-panel', {}, input, results), 'bottom');
  setTimeout(() => input.focus(), 0);
}

// --- paleta de comandos (Ctrl+K) ---

export interface Command { label: string; icon?: string; shortcut?: string; run: () => void }

export function openPalette(commands: Command[]) {
  const input = h('input.search', { placeholder: 'Escribí un comando…', type: 'search' }) as HTMLInputElement;
  const list = h('div.palette-list');
  let idx = 0;
  let shown: Command[] = [];
  const fill = () => {
    const q = input.value.trim().toLowerCase();
    shown = commands.filter((c) => !q || c.label.toLowerCase().includes(q)).slice(0, 12);
    idx = Math.min(idx, Math.max(0, shown.length - 1));
    list.replaceChildren(...shown.map((c, i) => {
      const row = h('button.menu-item' + (i === idx ? '.hl' : ''), {}, c.icon ? icon(c.icon, 18) : h('span'), h('span.label', {}, c.label), c.shortcut ? h('span.shortcut', {}, c.shortcut) : '');
      row.addEventListener('click', () => { closePopovers(); c.run(); });
      return row;
    }));
  };
  input.addEventListener('input', () => { idx = 0; fill(); });
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'ArrowDown') { idx = Math.min(shown.length - 1, idx + 1); fill(); ev.preventDefault(); }
    if (ev.key === 'ArrowUp') { idx = Math.max(0, idx - 1); fill(); ev.preventDefault(); }
    if (ev.key === 'Enter' && shown[idx]) { closePopovers(); shown[idx].run(); }
    if (ev.key === 'Escape') closePopovers();
  });
  fill();
  popover(new DOMRect(innerWidth / 2 - 240, 70, 480, 0), h('div.panel-content.palette', {}, input, list), 'bottom');
  setTimeout(() => input.focus(), 0);
}

// --- perfil ---

export function openProfile() {
  const name = h('input.text-input', { value: app.settings.name }) as HTMLInputElement;
  const color = h('input', { type: 'color', value: app.settings.color }) as HTMLInputElement;
  const save = h('button.btn.primary', {}, 'Guardar');
  const body = h('div.form', {}, h('label', {}, 'Tu nombre (aparece en comentarios y, más adelante, en las salas)'), name, h('label', {}, 'Tu color'), color, save);
  const close = dialog('Perfil', body);
  save.addEventListener('click', () => { app.setSetting('name', name.value.trim() || 'Yo'); app.setSetting('color', color.value); app.emit('profile'); close(); });
}
