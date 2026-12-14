// Capturas del README con un Claude Code DE VERDAD vinculado al tablero (usa tu cuenta: ~US$ 0,10).
//   FRAMES=<carpeta> node tests/drive.mjs tests/capturas-agente.mjs
// Deja asistente.png en docs/capturas, y los cuadros de la grabación en FRAMES (para armar el GIF con ffmpeg).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setup } from './capturas.mjs';
const OUT = process.env.OUT ?? new URL('../../docs/capturas', import.meta.url).pathname;
const FRAMES = process.env.FRAMES ?? mkdtempSync(join(tmpdir(), 'tiza-gif-'));
const PEDIDO = process.env.PEDIDO ?? '¿Me armás un plan de 4 pasos con estas ideas? Dibujalo a la derecha y decime por dónde empiezo';

export default async function (t) {
  mkdirSync(OUT, { recursive: true }); rmSync(FRAMES, { recursive: true, force: true }); mkdirSync(FRAMES, { recursive: true });
  const DIR = mkdtempSync(join(tmpdir(), 'tiza-agente-'));
  await setup(t, 1);
  await t.eval(`(() => {
    B.clear(); B.title('Viaje a la montaña');
    B.text(0, -80, 'Ideas para el viaje', 36, { bold: true, w: 480 });
    B.ink((t) => [4 + t * 340, -26 + Math.sin(t * 9) * 4], '#ffd94d', 13, true);
    B.note(0, 10, 'Reservar cabaña'); B.note(165, 10, 'Ver el pronóstico', '#a6ccf5'); B.note(330, 10, 'Lista de mochila', '#ffcce6');
    B.note(0, 175, 'Elegir sendero', '#d1f19b'); B.note(165, 175, 'Comprar comida', '#ffd94d'); B.note(330, 175, 'Revisar el auto', '#b4a7f5');
    B.emoji(400, -88, '⛰️', 60);
    B.view(-110, -195, 1);
    return 1;
  })()`);
  await t.mouse('mouseMoved', 640, 250);

  const bridge = new URL('../../mcp/tiza-mcp.mjs', import.meta.url).pathname;
  const mcp = JSON.stringify({ mcpServers: { tiza: { command: 'node', args: [bridge, '--name', 'Claude Code'], env: { TIZA_DIR: DIR } } } });
  const prompt = 'Conectate a Tiza y esperá mi mensaje con wait_message. Cuando llegue: mirá el tablero una vez, hacé lo que pido con elementos grandes y prolijos ' +
    '(las formas en columna o fila alineadas, conectadas con flechas rectas, colores suaves, sin tapar nada y dentro de user_view; la franja de abajo de la pantalla, unos 330 px, la tapa el chat), ' +
    'creando de a uno o dos elementos por llamada para que se vea el dibujo, después point_at a la nota por la que empiezo y por último say con una respuesta corta en Markdown (máximo 45 palabras). Después llamá wait_message con timeout_s 15 y terminá.';
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('CLAUDE')));
  const ch = spawn('claude', ['-p', prompt, '--mcp-config', mcp, '--strict-mcp-config', '--tools', '', '--allowedTools', 'mcp__tiza', '--model', 'claude-sonnet-5-5', '--effort', 'low',
    '--output-format', 'stream-json', '--verbose', '--no-session-persistence'], { env, stdio: ['ignore', 'pipe', 'inherit'], cwd: DIR });
  let out = ''; ch.stdout.on('data', (d) => { out += d; });
  const done = new Promise((r) => ch.on('close', r));

  let reg;
  for (let i = 0; i < 200 && !reg; i++) {
    try { reg = JSON.parse(readFileSync(join(DIR, 'agentes', readdirSync(join(DIR, 'agentes'))[0]))); } catch { await t.wait(200); }
  }
  if (!reg) throw new Error('Claude Code no se conectó');

  // grabación: un cuadro cada ~120 ms
  let rec = true, n = 0; const stamps = [];
  const film = (async () => {
    while (rec) {
      const r = await t.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
      stamps.push(Date.now());
      writeFileSync(`${FRAMES}/${String(n++).padStart(5, '0')}.jpg`, Buffer.from(r.data, 'base64'));
      await t.wait(20);
    }
  })();
  await t.wait(600);
  await t.eval(`tizaAgents.connect(${JSON.stringify(reg)})`);
  await t.wait(1200);
  await t.eval(`document.querySelector('.ai-btn').click()`);
  await t.wait(1300);
  await t.eval(`document.querySelector('.assistant-who, .assistant-head button').click()`);
  await t.wait(700);
  await t.eval(`[...document.querySelectorAll('.popover .menu-item')].find((b) => b.textContent.includes('sesión vinculada')).click()`);
  await t.wait(500);
  await t.eval(`document.querySelector('.assistant-box textarea, .assistant-box input').focus()`);
  for (const w of PEDIDO.match(/.{1,4}/gsu)) await t.type(w);
  await t.wait(500);
  await t.key('Enter', { code: 'Enter' });
  await t.mouse('mouseMoved', 560, 420);
  for (let i = 0; i < 400; i++) { if (await t.eval(`document.querySelectorAll('.msg.agent').length`)) break; await t.wait(250); }
  await t.mouse('mouseMoved', 430, 400);
  await t.wait(2000);
  rec = false; await film;
  // la foto, al doble de resolución y con la sesión todavía vinculada
  await t.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 860, deviceScaleFactor: 2, mobile: false });
  await t.eval(`dispatchEvent(new Event('resize'))`);
  await t.wait(400);
  await t.shot(`${OUT}/asistente.png`);
  await done;
  const res = out.trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.type === 'result').pop();
  console.log('costo US$', res?.total_cost_usd?.toFixed(3), '| cuadros', n, '| segundos', Math.round((stamps.at(-1) - stamps[0]) / 1000), '|', FRAMES);
  writeFileSync(`${FRAMES}/lista.txt`, stamps.map((s, i) => `file '${String(i).padStart(5, '0')}.jpg'\nduration ${(((stamps[i + 1] ?? s + 2500) - s) / 1000).toFixed(3)}`).join('\n') + '\n');
  rmSync(DIR, { recursive: true, force: true });
}
