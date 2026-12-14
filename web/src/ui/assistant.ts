// Asistente (botón ✦ de la barra): cuadro de chat abajo al centro, como el de Miro, con su animación de apertura
// (el botón se pone amarillo y un brillo sube desde el cuadro y se desvanece). Lo que se pregunta acá lo responde
// Claude Code, que se conecta al tablero por el puente MCP: su cursor aparece y dibuja o señala en el tablero.
import { app } from '../app';
import { agentColor, pinPresence, sayListeners, startAgents } from '../agent';
import { isTauri } from '../storage';
import { h, icon, toast } from './dom';

const TOOL_LABEL: Record<string, string> = {
  board_overview: 'Mirando el tablero', list_elements: 'Repasando los elementos', get_elements: 'Leyendo elementos',
  find: 'Buscando en el tablero', screenshot: 'Mirando de cerca', create: 'Dibujando', update: 'Editando',
  delete: 'Borrando', point_at: 'Señalando', select: 'Seleccionando', history: 'Revisando el historial',
  user_activity: 'Viendo lo que hiciste', say: 'Escribiendo',
};

let wrap: HTMLElement;
let log: HTMLElement;
let input: HTMLTextAreaElement;
let send: HTMLButtonElement;
let glow: HTMLElement;
let button: HTMLButtonElement | null = null;
let running = false;
let current: { el: HTMLElement; text: HTMLElement; raw: string } | null = null;
let status: HTMLElement | null = null;

const sessionKey = () => 'tiza.ai.session.' + app.boardId;

export function bindAssistantButton(b: HTMLButtonElement) {
  button = b;
  b.addEventListener('click', () => toggleAssistant());
}

export function toggleAssistant(open = !wrap.classList.contains('open')) {
  wrap.classList.toggle('open', open);
  button?.classList.toggle('on', open);
  pinPresence('Claude', open); // con el cuadro abierto, el cursor de Claude te acompaña
  if (open) {
    // reinicia la animación del brillo
    glow.classList.remove('play');
    void glow.offsetWidth;
    glow.classList.add('play');
    setTimeout(() => input.focus(), 120);
  }
}

function addMessage(who: 'user' | 'agent' | 'info', text: string, name = 'Claude') {
  const color = agentColor(name);
  const t = h('div.msg-text', {}, text);
  const el = h(`div.msg.${who}`, {},
    who === 'agent' ? h('div.msg-name', { style: `color:${color}` }, h('span.agent-dot', { style: `background:${color}` }), name) : '',
    t,
  );
  log.append(el);
  wrap.classList.add('has-log');
  log.scrollTop = log.scrollHeight;
  return { el, text: t };
}

function setStatus(s: string | null) {
  status?.remove();
  status = null;
  if (!s) return;
  status = h('div.msg-status', {}, h('span.spinner'), s + '…');
  log.append(status);
  log.scrollTop = log.scrollHeight;
}

function setRunning(v: boolean) {
  running = v;
  send.replaceChildren(icon(v ? 'square' : 'arrowUp', 16));
  send.dataset.tip = v ? 'Detener' : 'Enviar (Enter)';
  wrap.classList.toggle('running', v);
}

async function ask() {
  const prompt = input.value.trim();
  if (!prompt || running) return;
  if (!isTauri) { toast('El asistente funciona en la app de escritorio de Tiza'); return; }
  input.value = '';
  autoGrow();
  addMessage('user', prompt);
  current = null;
  setStatus('Pensando');
  setRunning(true);
  const { invoke } = await import('@tauri-apps/api/core');
  try {
    await invoke('agent_ask', { prompt, session: localStorage.getItem(sessionKey()) });
  } catch (e) {
    setStatus(null);
    setRunning(false);
    addMessage('info', String(e));
  }
}

function onLine(line: string) {
  let m: Record<string, unknown>;
  try { m = JSON.parse(line); } catch { return; }
  const type = m.type as string;
  if (type === 'system' && m.subtype === 'init' && m.session_id) localStorage.setItem(sessionKey(), m.session_id as string);
  if (type === 'stream_event') {
    const ev = m.event as { type: string; delta?: { type: string; text?: string }; content_block?: { type: string; name?: string } };
    if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
      const name = (ev.content_block.name ?? '').replace(/^mcp__tiza__/, '');
      setStatus(TOOL_LABEL[name] ?? 'Trabajando');
    }
    if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
      setStatus(null);
      if (!current) { const { el, text } = addMessage('agent', ''); current = { el, text, raw: '' }; }
      else if (current.raw && !current.raw.endsWith('\n') && current.el !== log.lastElementChild) current.raw += '\n\n';
      current.raw += ev.delta.text;
      current.text.textContent = current.raw;
      log.scrollTop = log.scrollHeight;
    }
  }
  if (type === 'result') {
    setStatus(null);
    if (m.session_id) localStorage.setItem(sessionKey(), m.session_id as string);
    const r = (m.result as string) ?? '';
    if (m.is_error) addMessage('info', r || 'El asistente no pudo terminar.');
    else if (!current && r) addMessage('agent', r);
    else if (current && r) { current.raw = r; current.text.textContent = r; }
  }
}

function autoGrow() {
  input.style.height = 'auto';
  input.style.height = Math.min(160, input.scrollHeight) + 'px';
}

export function mountAssistant(root: HTMLElement) {
  glow = h('div.ai-glow', {}, h('i'), h('i'), h('i'));
  log = h('div.assistant-log');
  input = h('textarea.assistant-input', { rows: '1', placeholder: 'Preguntale a Claude o pedile que dibuje…', 'aria-label': 'Mensaje para el asistente' }) as HTMLTextAreaElement;
  send = h('button.assistant-send', { 'data-tip': 'Enviar (Enter)', 'aria-label': 'Enviar' }, icon('arrowUp', 16));
  const reset = h('button.icon-btn.assistant-reset', { 'data-tip': 'Conversación nueva', 'aria-label': 'Conversación nueva' }, icon('rotate', 16));
  const chip = h('div.assistant-chip', {}, h('span.agent-dot', { style: `background:${agentColor('Claude')}` }), 'Claude');
  const close = h('button.icon-btn.assistant-close', { 'data-tip': 'Cerrar (Esc)', 'aria-label': 'Cerrar' }, icon('x', 16));
  const box = h('div.assistant-box', {}, chip, input, reset, send);
  wrap = h('div.assistant', {}, h('div.assistant-head', {}, close), log, box);
  root.append(glow, wrap);

  input.addEventListener('input', autoGrow);
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation(); // que las letras no cambien de herramienta
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); ask(); }
    if (ev.key === 'Escape') toggleAssistant(false);
  });
  send.addEventListener('click', async () => {
    if (!running) { ask(); return; }
    const { invoke } = await import('@tauri-apps/api/core');
    invoke('agent_stop');
  });
  reset.addEventListener('click', () => {
    localStorage.removeItem(sessionKey());
    log.replaceChildren();
    wrap.classList.remove('has-log');
    current = null;
    toast('Conversación nueva');
  });
  close.addEventListener('click', () => toggleAssistant(false));

  sayListeners.add((name, _color, text) => {
    if (!wrap.classList.contains('open')) return;
    setStatus(null);
    addMessage('agent', text, name);
    current = null;
  });

  if (isTauri) {
    import('@tauri-apps/api/event').then(({ listen }) => {
      listen<string>('agent-stream', (e) => onLine(e.payload));
      listen<{ code: number | null; stderr: string }>('agent-done', (e) => {
        setStatus(null);
        setRunning(false);
        if (e.payload.code && e.payload.code !== 0 && !current) addMessage('info', 'Claude terminó con un error.\n' + e.payload.stderr.trim().slice(-600));
        current = null;
      });
    });
  }
  app.on('board', () => { log.replaceChildren(); wrap.classList.remove('has-log'); current = null; });
  startAgents();
}
