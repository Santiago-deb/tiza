// Prueba del chat del asistente: editar un mensaje, moverse entre versiones y preguntar sobre un fragmento.
// Simula la parte nativa de Tauri en el navegador; las respuestas las da Claude de verdad (Haiku, centavos).
import { spawn } from 'node:child_process';
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('CLAUDE')));
export default async function (t) {
  await t.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.ASKS = []; window.HANDLERS = {}; const cbs = []; 
    window.__TAURI_INTERNALS__ = {
      transformCallback: (f) => cbs.push(f) - 1,
      invoke: async (cmd, a) => {
        if (cmd === 'plugin:event|listen') { HANDLERS[a.event] = cbs[a.handler]; return 1; }
        if (cmd === 'agent_ask') { ASKS.push(a); return null; }
        if (cmd === 'list_agents' || cmd === 'list_boards') return [];
        return null;
      } };
    window.EMIT = (event, payload) => HANDLERS[event]({ event, payload });` });
  await t.send('Page.reload');
  await t.wait(1800);
  let done = 0;
  const asks = [];
  const serve = async () => {
    const n = await t.eval('ASKS.length');
    if (n <= done) throw new Error('no se envió nada');
    const a = await t.eval(`ASKS[${done++}]`);
    asks.push(a);
    const args = ['-p', a.prompt, '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--model', 'haiku', '--effort', 'low', '--tools', '', '--strict-mcp-config', '--system-prompt', 'Respondé en menos de 12 palabras.'];
    if (a.session) args.push('--resume', a.session, ...(a.at ? ['--resume-session-at', a.at, '--fork-session'] : []));
    const ch = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = ''; ch.stdout.on('data', (d) => { out += d; });
    const code = await new Promise((r) => ch.on('close', r));
    for (const l of out.trim().split('\n')) await t.eval(`EMIT('agent-stream', ${JSON.stringify(l)})`);
    await t.eval(`EMIT('agent-done', { code: ${code}, stderr: '' })`);
    await t.wait(150);
  };
  const say = async (txt) => { await t.eval(`document.querySelector('.assistant-input').focus()`); await t.type(txt); await t.key('Enter', { code: 'Enter' }); await t.wait(200); await serve(); };
  const msgs = () => t.eval(`[...document.querySelectorAll('.msg')].map((m) => (m.classList.contains('user') ? 'YO: ' : 'CLAUDE: ') + m.querySelector('.msg-body').innerText.replace(/\\n+/g, ' ') + (m.querySelector('.msg-branch') ? ' [' + m.querySelector('.msg-branch').innerText + ']' : '')).join('\\n   ')`);
  const act = (i, tip) => t.eval(`document.querySelectorAll('.msg.user')[${i}].querySelector('[aria-label="${tip}"]').click()`);
  await t.eval(`document.querySelector('.ai-btn').click()`);
  await t.wait(300);
  await say('Mi color favorito es el verde. Decí ok.');
  await say('Mi animal favorito es el pulpo. Decí ok.');
  await say('¿Cuál es mi animal favorito?');
  console.log('1) charla\n  ', await msgs());

  await act(1, 'Editar');
  await t.eval(`document.querySelector('.msg-edit').select()`);
  await t.shot((process.env.SHOTS ?? '/tmp') + '/chat-editar.png');
  await t.type('Mi animal favorito es el zorro. Decí ok.');
  await t.key('Enter', { code: 'Enter' }); await t.wait(200); await serve();
  await say('¿Cuál es mi color y cuál mi animal?');
  console.log('2) editado a zorro\n  ', await msgs());
  await t.shot((process.env.SHOTS ?? '/tmp') + '/chat-editado.png');

  await act(1, 'Versión anterior'); await t.wait(200);
  console.log('3) versión anterior\n  ', await msgs());
  await say('¿Y cuál era mi animal? Una palabra.');
  await act(1, 'Versión siguiente'); await t.wait(200);
  await say('¿Y cuál era mi animal? Una palabra.');
  console.log('4) versión nueva otra vez\n  ', await msgs());

  await act(0, 'Editar');
  await t.eval(`document.querySelector('.msg-edit').select()`);
  await t.type('Hola, ¿sabés mi color o mi animal favorito?');
  await t.key('Enter', { code: 'Enter' }); await t.wait(200); await serve();
  console.log('5) editar el primero (charla desde cero)\n  ', await msgs());

  await t.eval(`(() => { const p = document.querySelector('.msg.agent .msg-body p').getBoundingClientRect(); window.P = [p.left, p.top + p.height / 2]; return 1; })()`);
  const [x, y] = await t.eval('P');
  await t.drag([[x + 2, y], [x + 40, y], [x + 90, y]]);
  await t.eval(`document.querySelector('.sel-bar button').click()`);
  await say('¿qué quisiste decir?');
  console.log('6) cita enviada:', JSON.stringify(asks.at(-1).prompt), '\n  ', await msgs());
  await t.shot((process.env.SHOTS ?? '/tmp') + '/chat-cita.png');
  console.log('recarga:', await t.eval(`JSON.stringify(JSON.parse(localStorage.getItem('tiza.ai.chats.' + tiza.boardId)).map((c) => [c.title, c.messages.length]))`));
}
