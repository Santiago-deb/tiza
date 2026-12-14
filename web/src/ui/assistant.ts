// Asistente (botón ✦ de la barra): tarjeta de chat abajo al centro, con la animación de apertura de Miro
// (el botón se pone amarillo y un brillo sube desde el cuadro). Hay un panel por cada quien que responde, todos iguales:
//  - ✦ "Claude · chat": lanza Claude Code (claude -p) con el puente MCP, para una respuesta por mensaje;
//  - una sesión vinculada (tu terminal de Claude Code, Codex…): su botón aparece solo mientras está vinculada. El mensaje
//    viaja a la sesión y la respuesta vuelve en vivo si tiene el mod «tiza» (claude-code/tiza); si no, por wait_message y say.
// Las charlas se guardan por tablero (historial) y las respuestas se muestran con Markdown.
import { app } from '../app';
import { agentColor, chatListeners, onAgents, pinPresence, sayListeners, sendToAgent, sessionModelListeners, sessions, startAgents, stopAgent, type AgentInfo, type ChatEvent } from '../agent';
import { isTauri } from '../storage';
import { h, icon, toast } from './dom';
import { renderMarkdown } from './markdown';
import { textSelection, type TextSelection } from './textselect';
import { closePopovers, menu, popover, type MenuItem } from './menu';

const TOOL_LABEL: Record<string, string> = {
  board_overview: 'Mirando el tablero', list_elements: 'Repasando los elementos', get_elements: 'Leyendo elementos',
  find: 'Buscando en el tablero', screenshot: 'Mirando de cerca', create: 'Dibujando', update: 'Editando',
  delete: 'Borrando', point_at: 'Señalando', select: 'Seleccionando', history: 'Revisando el historial',
  user_activity: 'Viendo lo que hiciste', say: 'Escribiendo', Skill: 'Usando una skill', Read: 'Leyendo una skill',
};

// --- preferencias: modelo y esfuerzo del chat ---------------------------------------------------
// Se eligen en el selector del cuadro. Si se vincula una sesión de Claude Code, el chat pasa a usar su mismo
// modelo y esfuerzo (y los sigue si los cambia con /model o /effort).
const MODELS: [string, string, string][] = [
  ['claude-sonnet-5-5', 'Sonnet 5.5', 'rápido y muy bueno (recomendado)'],
  ['claude-opus-5-5', 'Opus 5.5', 'el más capaz, más lento'],
  ['claude-fable-5-2', 'Fable 5.2', ''],
  ['claude-haiku-5-5', 'Haiku 5.5', 'el más liviano'],
];
const EFFORTS: [string, string][] = [['low', 'Bajo'], ['medium', 'Medio'], ['high', 'Alto'], ['xhigh', 'Muy alto'], ['max', 'Máximo']];
interface Prefs { model: string; effort: string; skills: boolean; syncedFrom?: string }
const ALIAS: Record<string, string> = { sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5', haiku: 'claude-haiku-5-5' };
const prefs: Prefs = { model: 'claude-sonnet-5-5', effort: 'low', skills: false, ...JSON.parse(localStorage.getItem('tiza.ai.prefs') ?? '{}') };
prefs.model = ALIAS[prefs.model] ?? prefs.model;
const savePrefs = () => localStorage.setItem('tiza.ai.prefs', JSON.stringify(prefs));

/** "claude-opus-5-5" → "Opus 5.5" */
export function modelLabel(id: string) {
  const known = MODELS.find(([m]) => m === id);
  if (known) return known[1];
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(id);
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] && m[3].length < 3 ? '.' + m[3] : ''}` : id;
}
const effortLabel = (e: string) => EFFORTS.find(([k]) => k === e)?.[1] ?? e;

// --- charlas guardadas por tablero -----------------------------------------------------------
interface Msg {
  who: 'user' | 'agent' | 'info'; text: string; name?: string;
  quote?: string;        // fragmento de una respuesta sobre el que se pregunta
  // dónde estaba la charla al enviarlo, para poder editarlo: sesión de Claude y última respuesta
  sess?: string; prev?: string;
  // versiones del mensaje (al editarlo) con lo que siguió en cada una; la que está a la vista es `bi`
  branches?: Branch[]; bi?: number;
}
interface Branch { msgs: Msg[]; session?: string; last?: string }
interface Chat { id: string; title: string; at: number; session?: string; last?: string; messages: Msg[]; pinned?: boolean; renamed?: boolean }
interface Panel {
  button: HTMLButtonElement;
  isOpen(): boolean;
  toggle(open?: boolean): void;
  chat(e: ChatEvent): void;
  say(text: string): void;
  update(a: AgentInfo): void;
  gone(): void;
}
const panels = new Set<Panel>();
const linked = new Map<string, { button: HTMLButtonElement; panel: Panel }>(); // pid de la sesión → su botón y su chat
const sessionId = (a: AgentInfo) => a.session ?? `pid${a.pid}`;
let aiButton: HTMLButtonElement | null = null;
export function bindAssistantButton(b: HTMLButtonElement) { aiButton = b; }

/** Un cuadro de chat con su botón. Sin `agent` es el de Claude (✦); con `agent`, el de esa sesión vinculada. */
function createPanel(root: HTMLElement, button: HTMLButtonElement, agent?: AgentInfo): Panel {
  const chatsKey = () => (agent ? 'tiza.ai.sesiones.' : 'tiza.ai.chats.') + app.boardId;
  function loadChats(): Chat[] { try { return JSON.parse(localStorage.getItem(chatsKey()) ?? '[]'); } catch { return []; } }
  /** Guarda la lista: las fijadas siempre; de las demás, las 60 más recientes. */
  function storeChats(all: Chat[]) {
    all.sort((a, b) => b.at - a.at);
    const keep = [...all.filter((c) => c.pinned), ...all.filter((c) => !c.pinned).slice(0, 60)];
    localStorage.setItem(chatsKey(), JSON.stringify(keep));
  }
  function saveChat(c: Chat) {
    if (!c.messages.length) return;
    const old = loadChats().find((x) => x.id === c.id);
    if (old) { c.pinned = old.pinned; if (old.renamed) { c.title = old.title; c.renamed = true; } }
    storeChats([c, ...loadChats().filter((x) => x.id !== c.id)]);
  }
  function patchChat(id: string, patch: Partial<Chat>) {
    const all = loadChats();
    const c = all.find((x) => x.id === id);
    if (!c) return;
    Object.assign(c, patch);
    if (chat.id === id) Object.assign(chat, patch);
    localStorage.setItem(chatsKey(), JSON.stringify(all)); // sin reordenar: fijar o renombrar no la sube
  }
  const quoted = (t: string) => '> ' + t.replace(/\n/g, '\n> ');
  function chatMarkdown(c: Chat) {
    const lines = [`# ${c.title || 'Charla'}`, '', `_${new Date(c.at).toLocaleString()} · tablero «${app.board.title}»_`, ''];
    for (const m of c.messages) {
      if (m.who === 'user') lines.push('**Vos:**', '', ...(m.quote ? [quoted(m.quote), ''] : []), m.text, '');
      else if (m.who === 'agent') lines.push(`**${m.name ?? 'Claude'}:**`, '', m.text, '');
      else lines.push(`> ${m.text.replace(/\n/g, '\n> ')}`, '');
    }
    return lines.join('\n');
  }
  /** La charla de una sesión lleva su id: al retomarla (claude --resume) sigue donde estaba. */
  const newChat = (): Chat => ({ id: agent ? sessionId(agent) : Math.random().toString(36).slice(2, 10), title: '', at: Date.now(), messages: [] });

  // --- estado ---------------------------------------------------------------------------------
  let wrap: HTMLElement;
  let card: HTMLElement;
  let log: HTMLElement;
  let input: HTMLTextAreaElement;
  let send: HTMLButtonElement;
  let glow: HTMLElement;
  let who: HTMLButtonElement;
  let modelPill: HTMLButtonElement;
  let running = false;
  let alive = true; // la sesión sigue vinculada
  let chat = newChat();
  let current: { el: HTMLElement; body: HTMLElement; raw: string; m: Msg } | null = null;
  let quote: string | null = null; // fragmento adjunto al próximo mensaje
  let quoteChip: HTMLElement;
  let selection: TextSelection;
  let selBar: HTMLElement;
  let turnLast: string | undefined; // última respuesta del turno en curso
  let status: HTMLElement | null = null;
  let waiting = false; // mensaje entregado a la sesión, todavía sin respuesta

  function toggle(open = !wrap.classList.contains('open')) {
    if (open) for (const p of panels) if (p.isOpen() && p.button !== button) p.toggle(false); // uno a la vez: van en el mismo lugar
    wrap.classList.toggle('open', open);
    document.body.classList.toggle('assistant-open', open);
    button.classList.toggle('on', open);
    if (!agent) pinPresence('Claude', open); // con el cuadro abierto, el cursor de Claude te acompaña
    if (open) {
      button.classList.remove('unread');
      glow.classList.remove('play');
      void glow.offsetWidth; // reinicia la animación
      glow.classList.add('play');
      scrollEnd();
      setTimeout(() => input.focus(), 120);
    } else { selection.clear(); closePopovers(); input.blur(); if (!alive) destroy(); }
  }

  function setCollapsed(v: boolean) {
    wrap.classList.toggle('collapsed', v);
  }

  function scrollEnd() { if (!selection?.active()) log.scrollTop = log.scrollHeight; } // sin moverle el texto que está marcando

  function msgEl(m: Msg) {
    const name = m.name ?? botName();
    const color = agentColor(name);
    const body = h('div.msg-body');
    if (m.who === 'agent') body.append(renderMarkdown(m.text));
    else body.textContent = m.text;
    const act = (ic: string, tip: string, fn: () => void) => {
      const b = h('button.msg-act', { 'data-tip': tip, 'aria-label': tip }, icon(ic, 14));
      b.addEventListener('click', fn);
      return b;
    };
    const acts = h('div.msg-acts');
    if (m.who === 'user' && (m.branches?.length ?? 0) > 1) {
      const n = m.branches!.length, i = m.bi ?? 0;
      const prev = act('chevron-left', 'Versión anterior', () => showBranch(m, i - 1));
      const next = act('chevron-right', 'Versión siguiente', () => showBranch(m, i + 1));
      (prev as HTMLButtonElement).disabled = i === 0;
      (next as HTMLButtonElement).disabled = i === n - 1;
      acts.append(prev, h('span.msg-branch', {}, `${i + 1}/${n}`), next);
    }
    if (m.who !== 'info') acts.append(act('copy', 'Copiar', () => { navigator.clipboard.writeText(m.text); toast('Mensaje copiado'); }));
    if (m.who === 'user') acts.append(act('edit', 'Editar', () => editMessage(m, el)));
    const el: HTMLElement = h(`div.msg.${m.who}`, {},
      m.who === 'agent' ? h('div.msg-name', {}, h('span.agent-avatar', { style: `background:${color}` }, name[0]), name) : '',
      m.quote ? h('div.msg-quote', {}, m.quote) : '',
      body,
      acts,
    );
    return { el, body };
  }

  function addMessage(m: Msg, store = true) {
    const { el, body } = msgEl(m);
    status?.remove();
    log.append(el);
    if (status) log.append(status);
    wrap.classList.add('has-log');
    setCollapsed(false);
    scrollEnd();
    if (m.who === 'agent' && !wrap.classList.contains('open')) button.classList.add('unread');
    if (store) {
      chat.messages.push(m);
      if (!chat.title && m.who === 'user') chat.title = m.text.slice(0, 60);
      chat.at = Date.now();
      saveChat(chat);
    }
    return { el, body };
  }

  function setStatus(s: string | null) {
    status?.remove();
    status = null;
    if (!s) return;
    status = h('div.msg-status', {}, h('span.dots', {}, h('i'), h('i'), h('i')), s);
    log.append(status);
    wrap.classList.add('has-log');
    scrollEnd();
  }

  /** El botón es «Detener» mientras responde; en una sesión, si ya hay algo escrito, sigue enviando (entra a mitad de la respuesta). */
  const isStop = () => running && !(agent && input.value.trim());
  function paintSend() {
    const stop = isStop();
    send.replaceChildren(icon(stop ? 'square' : 'arrowUp', 16));
    send.dataset.tip = stop ? 'Detener' : 'Enviar (Enter)';
  }
  function setRunning(v: boolean) {
    running = v;
    paintSend();
    wrap.classList.toggle('running', v);
  }

  const botName = () => agent?.name ?? 'Claude';

  function refreshModel() {
    if (agent) {
      modelPill.replaceChildren(h('span', {}, [agent.model && modelLabel(agent.model), agent.effort && effortLabel(agent.effort)].filter(Boolean).join(' · ')));
      modelPill.style.display = agent.model ? '' : 'none';
      return;
    }
    const sync = prefs.syncedFrom ? h('span.pill-sync', { 'data-tip': `Igual que tu sesión de ${prefs.syncedFrom}` }, icon('link', 12)) : '';
    modelPill.replaceChildren(sync, h('span', {}, `${modelLabel(prefs.model)} · ${effortLabel(prefs.effort)}`), icon('chevron-down', 13));
  }

  function openModelMenu() {
    const pick = (patch: Partial<Prefs>) => { Object.assign(prefs, patch, { syncedFrom: undefined }); savePrefs(); refreshModel(); refreshWho(); closePopovers(); };
    const items: MenuItem[] = [
      { label: 'Modelo', disabled: true },
      ...MODELS.map(([id, label, hint]) => ({ label, hint, radio: () => prefs.model === id, action: () => pick({ model: id }) })),
      ...(MODELS.some(([id]) => id === prefs.model) ? [] : [{ label: modelLabel(prefs.model), hint: 'de tu sesión', radio: () => true }]),
      { separator: true },
      { label: 'Cuánto piensa', disabled: true },
      ...EFFORTS.map(([e, label]) => ({ label, hint: e === 'low' ? 'responde en segundos' : e === 'max' ? 'puede tardar minutos' : undefined, radio: () => prefs.effort === e, action: () => pick({ effort: e }) })),
    ];
    if (prefs.syncedFrom) items.push({ separator: true }, { label: `Sincronizado con ${prefs.syncedFrom}`, icon: 'link', disabled: true });
    popover(modelPill, menu(items), 'top-end');
  }

  function refreshWho() {
    refreshModel();
    const name = botName();
    who.replaceChildren(
      h('span.agent-avatar', { style: `background:${agentColor(name)}` }, name[0]),
      h('span.who-name', {}, name),
      h('span.who-sub', {}, !agent ? 'chat' : !alive ? 'sesión desconectada' : agent.title ? `tu sesión · ${agent.title}` : 'tu sesión'),
      agent ? '' : icon('chevron-down', 14),
    );
    input.placeholder = agent ? `Escribile a tu sesión de ${name}…` : 'Preguntale a Claude o pedile que dibuje…';
    if (agent) button.dataset.tip = `Tu sesión de ${name}${agent.title ? ' · ' + agent.title : ''}`;
  }

  function openWhoMenu() {
    popover(who, menu([
      { label: 'Usar mis skills', toggle: () => prefs.skills, action: () => { prefs.skills = !prefs.skills; savePrefs(); }, keepOpen: true },
      { separator: true },
      { label: 'Vincular una sesión de Claude Code…', icon: 'bot', action: () => import('./panels').then((m) => m.openAIPanel()) },
    ]), 'top-start');
  }

  // --- historial: buscar, fijar, renombrar, exportar y borrar ------------------------------------
  const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function whenGroup(at: number) {
    const d = new Date(at), now = new Date();
    const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = (day(now) - day(d)) / 864e5;
    return diff < 1 ? 'Hoy' : diff < 2 ? 'Ayer' : diff < 7 ? 'Esta semana' : diff < 31 ? 'Este mes' : 'Antes';
  }

  function showHistory() {
    const search = h('input.chat-search', { type: 'search', placeholder: 'Buscar en las charlas', 'aria-label': 'Buscar en las charlas' }) as HTMLInputElement;
    const list = h('div.chat-list');
    const panel = h('div.chat-history', {}, search, list);
    const draw = () => {
      const q = norm(search.value.trim());
      const all = loadChats().filter((c) => !q || norm(c.title).includes(q) || c.messages.some((m) => norm(m.text).includes(q)));
      list.replaceChildren();
      if (!all.length) { list.append(h('p.chat-empty', {}, q ? 'Nada coincide.' : 'Todavía no hay charlas en este tablero.')); return; }
      let group = '';
      for (const c of [...all.filter((x) => x.pinned), ...all.filter((x) => !x.pinned)]) {
        const g = c.pinned ? 'Fijadas' : whenGroup(c.at);
        if (g !== group) { group = g; list.append(h('div.chat-group', {}, g)); }
        list.append(row(c, draw));
      }
    };
    search.addEventListener('input', draw);
    search.addEventListener('keydown', (ev) => ev.stopPropagation());
    draw();
    popover(card.querySelector<HTMLElement>('.assistant-history')!, panel, 'top-end');
    setTimeout(() => search.focus(), 30);
  }

  function row(c: Chat, redraw: () => void) {
    const title = h('span.chat-row-title', {}, c.pinned ? h('span.chat-pin', {}, '★ ') : '', c.title || '(sin título)');
    const meta = h('span.chat-row-date', {}, `${new Date(c.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} · ${c.messages.length} mensajes`);
    const open = h('button.chat-row-main', {}, title, meta);
    const more = h('button.icon-btn.chat-more', { 'data-tip': 'Opciones', 'aria-label': 'Opciones de la charla' }, icon('ellipsis', 16));
    const el = h('div.chat-row' + (c.id === chat.id ? '.current' : ''), {}, open, more);
    open.addEventListener('click', () => { openChat(c); closePopovers(); });
    const options = () => {
      const items: MenuItem[] = [
        { label: 'Abrir', icon: 'open', action: () => { openChat(c); closePopovers(); } },
        { label: c.pinned ? 'Quitar de fijadas' : 'Fijar arriba', icon: 'starred', keepOpen: true, action: () => { patchChat(c.id, { pinned: !c.pinned }); closePopovers(1); redraw(); } },
        { label: 'Renombrar', icon: 'edit', keepOpen: true, action: () => { closePopovers(1); rename(el, c, redraw); } },
        { label: 'Exportar a Markdown', icon: 'download', action: async () => {
          closePopovers();
          const { saveAs } = await import('../storage');
          const name = (c.title || 'charla').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 50) || 'charla';
          if (await saveAs(name + '.md', chatMarkdown(c), 'md', 'Markdown')) toast('Charla exportada');
        } },
        { label: 'Copiar como texto', icon: 'copy', action: () => { navigator.clipboard.writeText(chatMarkdown(c)); toast('Charla copiada'); closePopovers(); } },
        { separator: true },
        { label: 'Borrar', icon: 'trash', keepOpen: true, action: () => { closePopovers(1); remove(c, redraw); } },
      ];
      popover(more, menu(items, 1), 'right-start', 1);
    };
    more.addEventListener('click', (ev) => { ev.stopPropagation(); options(); });
    el.addEventListener('contextmenu', (ev) => { ev.preventDefault(); options(); });
    return el;
  }

  function rename(el: HTMLElement, c: Chat, redraw: () => void) {
    const field = h('input.chat-rename', { value: c.title || '', 'aria-label': 'Nombre de la charla' }) as HTMLInputElement;
    el.querySelector('.chat-row-main')!.replaceWith(field);
    field.focus();
    field.select();
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      const t = field.value.trim();
      if (ok && t) patchChat(c.id, { title: t.slice(0, 80), renamed: true });
      redraw();
    };
    field.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') { ev.preventDefault(); finish(false); } });
    field.addEventListener('blur', () => finish(true));
  }

  function remove(c: Chat, redraw: () => void) {
    const before = loadChats();
    localStorage.setItem(chatsKey(), JSON.stringify(before.filter((x) => x.id !== c.id)));
    const wasCurrent = chat.id === c.id;
    if (wasCurrent) resetChat();
    redraw();
    // aviso con "Deshacer" durante 6 s
    const t = h('div.toast.agent-toast', {}, h('span', {}, 'Charla borrada'));
    const undo = h('button.btn', {}, 'Deshacer');
    undo.addEventListener('click', () => {
      localStorage.setItem(chatsKey(), JSON.stringify(before));
      if (wasCurrent) openChat(c);
      t.remove();
      redraw();
    });
    t.append(undo);
    document.body.append(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 6000);
  }

  function openChat(c: Chat) {
    if (c.id !== chat.id) setQuote(null);
    selection?.clear();
    chat = c;
    current = null;
    log.replaceChildren();
    status = null;
    wrap.classList.toggle('has-log', c.messages.length > 0);
    for (const m of c.messages) addMessage(m, false);
  }

  function resetChat() {
    if (running) return;
    selection?.clear();
    setQuote(null);
    chat = newChat();
    current = null;
    status = null;
    log.replaceChildren();
    wrap.classList.remove('has-log');
    if (wrap.classList.contains('open')) input.focus(); // cerrado no: se comería los atajos del tablero
  }

  // --- enviar -----------------------------------------------------------------------------------
  async function ask() {
    const text = input.value.trim();
    if (!text || (running && !agent)) return;
    if (agent && !alive) { toast('La sesión se desconectó de Tiza'); return; }
    live();
    input.value = '';
    autoGrow();
    paintSend();
    const q = quote;
    setQuote(null);
    selection.clear();
    await submit({ who: 'user', text, quote: q ?? undefined });
  }

  /** Lo que recibe el agente: el fragmento citado (si hay) y la pregunta. */
  const promptOf = (m: Msg) => (m.quote ? `Te cito este fragmento de nuestra charla:\n${quoted(m.quote)}\n\nSobre eso: ${m.text}` : m.text);

  /**
   * Envía un mensaje. Si es la edición de uno anterior, `edited` es el original: Claude retoma desde la respuesta
   * que había antes de él, así que no ve lo que se reemplazó.
   */
  async function submit(m: Msg, edited?: Msg) {
    // chat guardado antes de que existiera la edición: no se sabe a qué punto volver, se le cuenta lo anterior
    const before = chat.messages.filter((x) => x.who !== 'info');
    const recap = !!edited && !edited.prev && before.length > 0;
    const session = edited ? (edited.prev ? edited.sess : undefined) : chat.session;
    const at = edited?.prev;
    if (edited) { chat.session = session; chat.last = at; }
    m.sess = session;
    m.prev = session ? chat.last : undefined;
    finish();
    addMessage(m);
    let prompt = promptOf(m);

    if (agent) {
      if (edited) prompt = `(Corrijo mi mensaje «${edited.text.slice(0, 300)}»; tomá este en su lugar.)\n\n${prompt}`;
      try {
        await sendToAgent(`${agent.pid}`, prompt);
        waiting = true;
        if (!running) setStatus(`Esperando a ${botName()}`);
      } catch (e) {
        addMessage({ who: 'info', text: String((e as Error).message ?? e) });
      }
      return;
    }
    if (!isTauri) { addMessage({ who: 'info', text: 'El chat con Claude funciona en la app de escritorio de Tiza.' }); return; }
    if (recap) prompt = `Lo que hablamos hasta ahora:\n\n${before.map((x) => `${x.who === 'user' ? 'Usuario' : 'Vos'}: ${x.text}`).join('\n\n').slice(-12000)}\n\nMensaje nuevo:\n${prompt}`;
    gotText = false;
    turnLast = undefined;
    setStatus('Pensando');
    setRunning(true);
    const { invoke } = await import('@tauri-apps/api/core');
    try {
      await invoke('agent_ask', { prompt, session: session ?? null, at: at ?? null, model: prefs.model, effort: prefs.effort, skills: prefs.skills });
    } catch (e) {
      setStatus(null);
      setRunning(false);
      addMessage({ who: 'info', text: String(e) });
    }
  }

  // --- editar un mensaje y moverse entre sus versiones ---------------------------------------------
  function editMessage(m: Msg, el: HTMLElement) {
    if (running) { toast('Esperá a que termine de responder'); return; }
    selection.clear();
    const area = h('textarea.msg-edit', { 'aria-label': 'Editar mensaje' }) as HTMLTextAreaElement;
    area.value = m.text;
    const cancel = h('button.btn', {}, 'Cancelar');
    const ok = h('button.btn.primary', {}, 'Enviar');
    const form = h('div.msg-editor', {}, area, h('div.msg-editor-row', {}, cancel, ok));
    const grow = () => { area.style.height = 'auto'; area.style.height = Math.min(220, area.scrollHeight) + 'px'; };
    const close = () => { form.remove(); el.classList.remove('editing'); };
    const save = () => {
      const text = area.value.trim();
      if (!text || running) return;
      if (text === m.text) { close(); return; }
      const i = chat.messages.indexOf(m);
      if (i < 0) return;
      const branches = keepBranch(m, i);
      branches.push({ msgs: [] });
      const fresh: Msg = { who: 'user', text, quote: m.quote, branches, bi: branches.length - 1 };
      const first = i === 0;
      chat.messages = chat.messages.slice(0, i);
      if (first && !chat.renamed) chat.title = '';
      openChat(chat);
      submit(fresh, m);
    };
    cancel.addEventListener('click', close);
    ok.addEventListener('click', save);
    area.addEventListener('input', grow);
    area.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); save(); }
      if (ev.key === 'Escape') { ev.preventDefault(); close(); }
    });
    el.classList.add('editing');
    el.append(form);
    grow();
    area.focus();
  }

  /** Guarda en `branches` la versión a la vista del mensaje `i` (él y todo lo que sigue) y devuelve la lista. */
  function keepBranch(m: Msg, i: number): Branch[] {
    const branches = m.branches ?? [{ msgs: [] }];
    const { branches: _b, bi: _i, ...own } = m;
    branches[m.bi ?? 0] = { msgs: [own, ...chat.messages.slice(i + 1)], session: chat.session, last: chat.last };
    return branches;
  }

  function showBranch(m: Msg, to: number) {
    if (running) { toast('Esperá a que termine de responder'); return; }
    const i = chat.messages.indexOf(m);
    const branches = keepBranch(m, i);
    const b = branches[to];
    if (!b?.msgs.length) return;
    chat.messages = [...chat.messages.slice(0, i), { ...b.msgs[0], branches, bi: to }, ...b.msgs.slice(1)];
    branches[to] = { msgs: [] }; // la que está a la vista vive en chat.messages: no se guarda dos veces
    chat.session = b.session;
    chat.last = b.last;
    openChat(chat);
    saveChat(chat);
  }

  // --- preguntar sobre un fragmento ------------------------------------------------------------------
  function setQuote(t: string | null) {
    quote = t;
    quoteChip.replaceChildren();
    quoteChip.classList.toggle('show', !!t);
    if (!t) return;
    const x = h('button.msg-act', { 'data-tip': 'Quitar', 'aria-label': 'Quitar el fragmento' }, icon('x', 14));
    x.addEventListener('click', () => { setQuote(null); input.focus(); });
    quoteChip.append(icon('elbow', 14), h('span.quote-text', {}, t), x);
  }

  function showSelBar(range: Range, text: string) {
    const ask = h('button', {}, icon('bubble', 14), 'Preguntar');
    const copy = h('button', {}, icon('copy', 14), 'Copiar');
    ask.addEventListener('click', () => { setQuote(text.slice(0, 4000)); selection.clear(); input.focus(); });
    copy.addEventListener('click', () => { navigator.clipboard.writeText(text); toast('Texto copiado'); selection.clear(); });
    selBar.replaceChildren(ask, copy);
    selBar.classList.add('show');
    const r = range.getBoundingClientRect(), box = log.getBoundingClientRect(), w = selBar.offsetWidth;
    const top = Math.max(box.top, r.top) - selBar.offsetHeight - 6;
    selBar.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    selBar.style.top = Math.max(8, top) + 'px';
  }

  let paint = 0;
  let gotText = false;
  function draw() {
    cancelAnimationFrame(paint);
    paint = 0;
    if (current) { current.body.replaceChildren(renderMarkdown(current.raw)); scrollEnd(); }
  }
  /** Cierra el mensaje en curso dibujando lo último que llegó (si no, se perdía el final de la respuesta). */
  function finish() { if (paint) draw(); current = null; }
  /** Suma texto que va llegando al mensaje en curso (si no hay, empieza uno). */
  function write(text: string) {
    if (!current) {
      const m: Msg = { who: 'agent', text: '', name: botName() };
      const { el, body } = msgEl(m);
      log.append(el);
      if (status) log.append(status);
      current = { el, body, raw: '', m };
      wrap.classList.add('has-log');
    }
    gotText = true;
    current.raw += text;
    current.m.text = current.raw.trim();
    if (!paint) paint = requestAnimationFrame(draw);
  }

  // --- lo que pasa en la sesión vinculada (lo cuenta el mod «tiza») ---------------------------------
  /** Cierra el mensaje en vivo de la sesión y lo guarda en la charla. */
  function keep() {
    const m = current?.m;
    finish();
    if (m?.text) { chat.messages.push(m); chat.at = Date.now(); saveChat(chat); }
  }
  /** Vuelve a la charla de la sesión, por si se estaba mirando una vieja del historial. */
  function live() {
    if (!agent || chat.id === sessionId(agent)) return;
    openChat(loadChats().find((c) => c.id === sessionId(agent!)) ?? newChat());
  }
  function onChat(e: ChatEvent) {
    if (e.k !== 'go') live();
    switch (e.k) {
      case 'vos': keep(); addMessage({ who: 'user', text: e.text }); break;
      case 'start': keep(); gotText = false; waiting = false; setRunning(true); setStatus('Pensando'); break;
      case 'text': if (!running) setRunning(true); if (status && e.text.trim()) setStatus(null); write(e.text); break;
      case 'tool': keep(); setStatus(TOOL_LABEL[e.name.replace(/^mcp__tiza__/, '')] ?? 'Trabajando'); break;
      case 'wait': keep(); setStatus('Te está preguntando algo en la terminal'); if (!wrap.classList.contains('open')) button.classList.add('unread'); break;
      case 'go': if (running) setStatus('Trabajando'); break;
      case 'end':
        keep();
        setStatus(null);
        setRunning(false);
        if (e.reason === 'aborted') addMessage({ who: 'info', text: 'Detenido.' });
        else if (e.reason === 'error') addMessage({ who: 'info', text: e.text || 'La sesión terminó con un error: mirá la terminal.' });
        else if (!gotText && e.text) addMessage({ who: 'agent', text: e.text, name: botName() });
        if (gotText && !wrap.classList.contains('open')) button.classList.add('unread');
        break;
      case 'info': setStatus(null); addMessage({ who: 'info', text: e.text }); break;
    }
  }

  function onLine(line: string) {
    let m: Record<string, unknown>;
    try { m = JSON.parse(line); } catch { return; }
    const type = m.type as string;
    if (type === 'system' && m.subtype === 'init' && m.session_id) { chat.session = m.session_id as string; saveChat(chat); }
    if (type === 'stream_event') {
      const ev = m.event as { type: string; delta?: { type: string; text?: string }; content_block?: { type: string; name?: string } };
      if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
        const name = (ev.content_block.name ?? '').replace(/^mcp__tiza__/, '');
        setStatus(TOOL_LABEL[name] ?? 'Trabajando');
        finish(); // el texto que siga va en un mensaje nuevo
      }
      if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
        write(ev.delta.text);
      }
    }
    if (type === 'assistant') {
      // texto completo de cada turno: se guarda en la charla
      if (m.uuid) turnLast = m.uuid as string;
      const msg = m.message as { content: { type: string; text?: string }[] };
      const text = msg.content.filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
      if (text) { chat.messages.push({ who: 'agent', text, name: 'Claude' }); chat.at = Date.now(); saveChat(chat); }
    }
    if (type === 'result') {
      setStatus(null);
      if (m.session_id) { chat.session = m.session_id as string; if (turnLast && !m.is_error) chat.last = turnLast; saveChat(chat); }
      const r = (m.result as string) ?? '';
      if (m.is_error) addMessage({ who: 'info', text: r || 'El asistente no pudo terminar.' });
      else if (!gotText && r) addMessage({ who: 'agent', text: r, name: 'Claude' }, false);
      finish();
    }
  }

  function autoGrow() {
    input.style.height = 'auto';
    input.style.height = Math.min(160, input.scrollHeight) + 'px';
  }

  // --- armado ---
  glow = h(`div.ai-glow${agent ? '.session' : ''}`, {}, h('i'), h('i'), h('i'));
  log = h('div.assistant-log');
  input = h('textarea.assistant-input', { rows: '1', 'aria-label': 'Mensaje para el asistente' }) as HTMLTextAreaElement;
  send = h('button.assistant-send', { 'data-tip': 'Enviar (Enter)', 'aria-label': 'Enviar' }, icon('arrowUp', 16));
  who = h('button.assistant-who', { ...(agent ? {} : { 'data-tip': 'Skills y sesiones' }) }) as HTMLButtonElement;
  const btn = (cls: string, ic: string, tip: string) => h(`button.icon-btn.${cls}`, { 'data-tip': tip, 'aria-label': tip }, icon(ic, 16));
  const histBtn = btn('assistant-history', 'history', 'Charlas anteriores');
  const newBtn = btn('assistant-new', 'edit', 'Charla nueva');
  const foldBtn = btn('assistant-fold', 'chevron-down', 'Contraer');
  const closeBtn = btn('assistant-close', 'x', 'Cerrar (Esc)');
  const head = h('div.assistant-head', {}, who, h('div.grow'), histBtn, agent ? '' : newBtn, foldBtn, closeBtn);
  modelPill = h('button.model-pill', agent ? { 'data-tip': 'El de tu sesión: se cambia en la terminal' } : { 'data-tip': 'Modelo y cuánto piensa' }) as HTMLButtonElement;
  const box = h('div.assistant-box', {}, input, modelPill, send);
  quoteChip = h('div.quote-chip');
  card = h('div.assistant-card', {}, head, log, quoteChip, box);
  wrap = h(`div.assistant${agent ? '.session' : ''}`, {}, card);
  if (agent) wrap.style.setProperty('--bot', agentColor(agent.name));
  selBar = h('div.sel-bar');
  root.append(glow, wrap, selBar);
  selection = textSelection(log, showSelBar, () => selBar.classList.remove('show'));
  log.addEventListener('scroll', () => selBar.classList.remove('show'));
  refreshWho();
  if (!agent) modelPill.addEventListener('click', openModelMenu);
  // sesión de Claude Code vinculada: el chat usa su mismo modelo y esfuerzo
  if (!agent) sessionModelListeners.add((a) => {
    const effort = EFFORTS.some(([e]) => e === a.effort) ? a.effort! : prefs.effort;
    if (prefs.model === a.model && prefs.effort === effort && prefs.syncedFrom === a.name) return;
    Object.assign(prefs, { model: a.model, effort, syncedFrom: a.name });
    savePrefs();
    refreshModel();
    toast(`Tiza usa ${modelLabel(a.model!)} · ${effortLabel(effort).toLowerCase()}, como tu sesión de ${a.name}`);
  });

  input.addEventListener('input', () => { autoGrow(); if (running) paintSend(); });
  input.addEventListener('focus', () => setCollapsed(false));
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation(); // que las letras no cambien de herramienta
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); ask(); }
    if (ev.key === 'Escape') toggle(false);
  });
  send.addEventListener('click', async () => {
    if (!isStop()) { ask(); return; }
    if (agent) { stopAgent(`${agent.pid}`); return; }
    const { invoke } = await import('@tauri-apps/api/core');
    invoke('agent_stop');
  });
  if (!agent) who.addEventListener('click', openWhoMenu);
  histBtn.addEventListener('click', showHistory);
  newBtn.addEventListener('click', resetChat);
  foldBtn.addEventListener('click', () => setCollapsed(!wrap.classList.contains('collapsed')));
  closeBtn.addEventListener('click', () => toggle(false));
  // enlaces del chat: en la app de escritorio se abren en el navegador
  log.addEventListener('click', async (ev) => {
    const a = (ev.target as HTMLElement).closest('a');
    if (!a) return;
    ev.preventDefault();
    if (isTauri) { const { invoke } = await import('@tauri-apps/api/core'); invoke('plugin:opener|open_url', { url: a.href }); }
    else window.open(a.href, '_blank', 'noopener');
  });

  if (isTauri && !agent) {
    import('@tauri-apps/api/event').then(({ listen }) => {
      listen<string>('agent-stream', (e) => onLine(e.payload));
      listen<{ code: number | null; stderr: string }>('agent-done', (e) => {
        setStatus(null);
        setRunning(false);
        if (e.payload.code && e.payload.code !== 0 && !current) addMessage({ who: 'info', text: 'Claude terminó con un error.\n' + e.payload.stderr.trim().slice(-600) });
        finish();
      });
    });
  }
  const reload = () => {
    const all = loadChats();
    const last = agent ? all.find((c) => c.id === sessionId(agent!)) : all[0];
    if (last && (agent || Date.now() - last.at < 6 * 3600e3)) openChat(last); else resetChat();
  };
  app.on('board', reload);
  if (agent) reload();

  function destroy() {
    panels.delete(panel);
    for (const el of [glow, wrap, selBar]) el.remove();
  }
  button.addEventListener('click', () => toggle());

  const panel: Panel = {
    button,
    isOpen: () => wrap.classList.contains('open'),
    toggle,
    chat: onChat,
    // Claude del chat dice cosas con say mientras responde; su respuesta final ya llega por la salida de Claude
    say(text) {
      if (!agent && running) return;
      if (waiting) { waiting = false; setStatus(null); }
      live();
      addMessage({ who: 'agent', text, name: botName() });
    },
    update(a) { agent = a; alive = true; refreshWho(); },
    gone() {
      alive = false;
      setStatus(null);
      setRunning(false);
      refreshWho();
      if (!wrap.classList.contains('open')) destroy();
    },
  };
  panels.add(panel);
  return panel;
}

// --- paneles: ✦ y uno por sesión vinculada ----------------------------------------------------------
export function mountAssistant(root: HTMLElement) {
  if (!aiButton) return;
  const claude = createPanel(root, aiButton);
  sayListeners.add((a, text) => (a.role === 'chat' ? claude : linked.get(`${a.pid}`)?.panel)?.say(text));
  chatListeners.add((a, e) => linked.get(`${a.pid}`)?.panel.chat(e));
  const sync = () => {
    for (const [pid, l] of linked) if (!sessions.has(pid)) {
      linked.delete(pid);
      l.button.classList.remove('show');
      setTimeout(() => l.button.remove(), 250);
      l.panel.gone();
    }
    for (const [pid, a] of sessions) {
      const l = linked.get(pid);
      if (l) { l.panel.update(a); continue; }
      const b = h('button.ai-btn.session', { 'data-tip-pos': 'right', 'aria-label': `Chat con tu sesión de ${a.name}`, style: `--bot:${agentColor(a.name, a.color)}` }, icon('terminal', 22)) as HTMLButtonElement;
      (([...linked.values()].pop()?.button) ?? aiButton!).after(b);
      linked.set(pid, { button: b, panel: createPanel(root, b, a) });
      requestAnimationFrame(() => b.classList.add('show'));
    }
  };
  onAgents(sync);
  startAgents();
}
