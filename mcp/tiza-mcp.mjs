#!/usr/bin/env node
// tiza-mcp: puente MCP entre un agente (Claude, Codex, …) y la app Tiza abierta en esta computadora.
//
//   agente ──stdio (MCP / JSON-RPC)──▶ tiza-mcp ◀──HTTP local (long-poll)── Tiza
//
// Cada proceso es UN agente con nombre (--name Claude, --name Codex). Escucha en 127.0.0.1 en un puerto libre
// y se anota en <datos de Tiza>/agentes/<pid>.json con un token aleatorio. Tiza lee esa carpeta, se conecta,
// muestra el cursor del agente con su nombre y ejecuta las herramientas sobre el tablero abierto.
// Sin dependencias: solo Node 18+.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const NAME = arg('--name', process.env.TIZA_AGENT ?? 'Claude');
const COLOR = arg('--color', process.env.TIZA_AGENT_COLOR ?? '');

function dataDir() {
  if (process.env.TIZA_DIR) return process.env.TIZA_DIR;
  const id = 'ar.tiza.app';
  if (platform() === 'win32') return join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), id);
  if (platform() === 'darwin') return join(homedir(), 'Library', 'Application Support', id);
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), id);
}

const log = (...a) => process.stderr.write('[tiza-mcp] ' + a.join(' ') + '\n');

// ---------------------------------------------------------------------------------------------
// Herramientas (se ejecutan en Tiza; acá solo se describen y se reenvían)
// ---------------------------------------------------------------------------------------------
const rect = { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } }, required: ['x', 'y', 'w', 'h'] };
const elementSpec = {
  type: 'object',
  description:
    'Elemento a crear. Coordenadas del mundo (x,y = esquina superior izquierda; +y hacia abajo). ' +
    'type: sticky (nota 200×200, fill = color de la nota), text, shape (shape: rect|round|ellipse|diamond|star|triangle|bubble|arrow|parallelogram|hexagon|pentagon|octagon|cross|cylinder|cloud|trapezoid), ' +
    'line (conector: from/to = ids de elementos, o x1,y1,x2,y2; route straight|elbow|curve; endCap arrow|none|dot), ' +
    'stroke (dibujo a mano: points = [x,y,x,y,…] absolutos; highlighter true para resaltador), frame (marco con título en text), emoji (text = el emoji).',
  properties: {
    type: { type: 'string', enum: ['sticky', 'text', 'shape', 'line', 'stroke', 'frame', 'emoji'] },
    x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
    text: { type: 'string' },
    shape: { type: 'string' },
    fill: { type: 'string', description: 'color CSS (#rrggbb) o transparent' },
    stroke: { type: 'string' }, strokeWidth: { type: 'number' },
    color: { type: 'string', description: 'color del texto' },
    fontSize: { type: 'number' }, bold: { type: 'boolean' }, align: { type: 'string', enum: ['left', 'center', 'right'] },
    from: { type: 'string' }, to: { type: 'string' },
    x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' },
    route: { type: 'string', enum: ['straight', 'elbow', 'curve'] },
    endCap: { type: 'string', enum: ['arrow', 'none', 'dot'] }, startCap: { type: 'string', enum: ['arrow', 'none', 'dot'] },
    points: { type: 'array', items: { type: 'number' } },
    highlighter: { type: 'boolean' },
  },
  required: ['type'],
};

const TOOLS = [
  {
    name: 'board_overview',
    description: 'Resumen del tablero abierto: título, cantidad de elementos por tipo, límites, la vista actual del usuario (rectángulo del mundo), dónde está su puntero y qué tiene seleccionado, y una lista breve de elementos. Empezá por acá.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_elements',
    description: 'Lista elementos (id, tipo, texto corto, x, y, w, h). Filtros opcionales: type, text (busca sin importar tildes ni mayúsculas), region (rectángulo del mundo), in_view (solo lo que el usuario ve).',
    inputSchema: { type: 'object', properties: { type: { type: 'string' }, text: { type: 'string' }, region: rect, in_view: { type: 'boolean' }, limit: { type: 'number' } } },
  },
  {
    name: 'get_elements',
    description: 'Todas las propiedades de los elementos pedidos por id.',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] },
  },
  {
    name: 'find',
    description: 'Busca un tema o dibujo en el tablero por texto (notas, textos, formas, títulos de marcos, comentarios). Devuelve coincidencias ordenadas por relevancia con su posición. Para dibujos sin texto usá screenshot.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'screenshot',
    description: 'Imagen PNG de una parte del tablero para VER lo que hay (dibujos a mano, diagramas). Sin argumentos: lo que el usuario ve ahora. Con ids: el área de esos elementos. Con region: ese rectángulo del mundo.',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, region: rect } },
  },
  {
    name: 'create',
    description: 'Crea uno o más elementos en el tablero (tu cursor va dibujándolos). Devuelve los ids en el mismo orden. Ubicá lo nuevo cerca de la vista del usuario y sin tapar lo que ya hay (mirá board_overview). Para conectar elementos creados en la misma llamada usá from/to con "#0", "#1"… (índice en la lista).',
    inputSchema: { type: 'object', properties: { elements: { type: 'array', items: elementSpec } }, required: ['elements'] },
  },
  {
    name: 'update',
    description: 'Cambia propiedades de elementos existentes (texto, posición, tamaño, colores…). Cada cambio: { id, ...propiedades }.',
    inputSchema: { type: 'object', properties: { changes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } } }, required: ['changes'] },
  },
  {
    name: 'delete',
    description: 'Borra elementos por id (el usuario puede deshacerlo con Ctrl+Z).',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] },
  },
  {
    name: 'point_at',
    description: 'Señala algo al usuario: tu cursor va hasta ahí, lo resalta y muestra un mensaje con un botón "Ir". Con go=true lleva la vista del usuario directamente. Usalo cuando pregunte dónde está algo.',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, region: rect, message: { type: 'string' }, go: { type: 'boolean' } } },
  },
  {
    name: 'select',
    description: 'Selecciona elementos en la pantalla del usuario (vacío = quitar selección).',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] },
  },
  {
    name: 'history',
    description: 'Historial del tablero. action: undo / redo (deshace o rehace el último cambio), list (versiones guardadas cada 10 min, con su fecha `at`), restore (vuelve el tablero a la versión `at`; se puede deshacer).',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['undo', 'redo', 'list', 'restore'] }, at: { type: 'number' } }, required: ['action'] },
  },
  {
    name: 'user_activity',
    description: 'Lo que hizo el usuario desde la última consulta: elementos que creó, editó o borró, herramienta y selección. Sirve para seguirle el ritmo y comentar.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'say',
    description: 'Muestra un mensaje tuyo en el chat del asistente de Tiza y en un globo junto a tu cursor. Respuestas cortas: lo largo va como texto o notas en el tablero.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
];

// ---------------------------------------------------------------------------------------------
// Servidor local para Tiza: cola de pedidos (long-poll) y respuestas
// ---------------------------------------------------------------------------------------------
const TOKEN = randomBytes(24).toString('hex');
const queue = [];          // pedidos esperando que Tiza los tome
const waiting = new Map(); // id → { resolve, timer }
let pollers = [];          // respuestas HTTP abiertas de Tiza esperando un pedido
let lastSeen = 0;          // última vez que Tiza preguntó
let seq = 0;

const ALLOWED_ORIGINS = /^(tauri:\/\/localhost|https?:\/\/tauri\.localhost|http:\/\/(localhost|127\.0\.0\.1):\d+)$/;

function cors(req, res) {
  const o = req.headers.origin;
  if (o && ALLOWED_ORIGINS.test(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'content-type, tiza-token');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
}

function deliver() {
  while (queue.length && pollers.length) {
    const res = pollers.shift();
    const job = queue.shift();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(job));
  }
}

function readBody(req) {
  return new Promise((ok, fail) => {
    const parts = [];
    let n = 0;
    req.on('data', (c) => { n += c.length; if (n > 30e6) { fail(new Error('muy grande')); req.destroy(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts).toString('utf8')));
    req.on('error', fail);
  });
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (req.headers['tiza-token'] !== TOKEN) { res.writeHead(403); res.end(); return; }
  const url = new URL(req.url, 'http://x');
  lastSeen = Date.now();
  if (req.method === 'GET' && url.pathname === '/poll') {
    pollers.push(res);
    const t = setTimeout(() => { pollers = pollers.filter((p) => p !== res); res.writeHead(204); res.end(); }, 20000);
    res.on('close', () => { clearTimeout(t); pollers = pollers.filter((p) => p !== res); });
    deliver();
    return;
  }
  if (req.method === 'POST' && url.pathname === '/result') {
    try {
      const { id, result, error } = JSON.parse(await readBody(req));
      const w = waiting.get(id);
      if (w) { clearTimeout(w.timer); waiting.delete(id); w.resolve({ result, error }); }
      res.writeHead(204); res.end();
    } catch { res.writeHead(400); res.end(); }
    return;
  }
  res.writeHead(404); res.end();
});

function callTiza(tool, input) {
  return new Promise((resolve) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      waiting.delete(id);
      const i = queue.findIndex((j) => j.id === id);
      if (i >= 0) queue.splice(i, 1);
      resolve({ error: Date.now() - lastSeen > 25000 ? 'Tiza no está abierta (o todavía no se conectó a este agente). Pedile al usuario que abra Tiza.' : 'Tiza tardó demasiado en responder.' });
    }, 60000);
    waiting.set(id, { resolve, timer });
    queue.push({ id, tool, input });
    deliver();
  });
}

// ---------------------------------------------------------------------------------------------
// MCP por stdio (JSON-RPC 2.0, un mensaje por línea)
// ---------------------------------------------------------------------------------------------
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    send({ jsonrpc: '2.0', id, result: {
      protocolVersion: params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'tiza', version: '0.2.0' },
      instructions:
        `Estás conectado a Tiza, la pizarra infinita del usuario, como "${NAME}". El usuario ve tu cursor con tu nombre. ` +
        'Empezá con board_overview. Respondé dibujando en el tablero (notas, formas, conectores, trazos) o con texto corto (say). ' +
        'No tapes lo que ya hay: ubicá lo nuevo en un hueco cerca de la vista del usuario. Para ubicar algo usá find y point_at. ' +
        'Para ver dibujos a mano usá screenshot. Todo lo que hacés se puede deshacer con Ctrl+Z.',
    } });
    return;
  }
  if (method === 'ping') { send({ jsonrpc: '2.0', id, result: {} }); return; }
  if (method === 'tools/list') { send({ jsonrpc: '2.0', id, result: { tools: TOOLS } }); return; }
  if (method === 'tools/call') {
    const name = params?.name;
    if (!TOOLS.some((t) => t.name === name)) { send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'herramienta desconocida: ' + name } }); return; }
    const { result, error } = await callTiza(name, params?.arguments ?? {});
    if (error) { send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(error) }], isError: true } }); return; }
    const content = [];
    if (result?.image) content.push({ type: 'image', data: result.image, mimeType: 'image/png' });
    const rest = result?.image ? { ...result, image: undefined } : result;
    content.push({ type: 'text', text: typeof rest === 'string' ? rest : JSON.stringify(rest) });
    send({ jsonrpc: '2.0', id, result: { content } });
    return;
  }
  if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'método no soportado: ' + method } });
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    handle(msg).catch((e) => log('error', e.message));
  }
});

// ---------------------------------------------------------------------------------------------
// Arranque y registro
// ---------------------------------------------------------------------------------------------
const dir = join(dataDir(), 'agentes');
const file = join(dir, `${process.pid}.json`);

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify({ name: NAME, color: COLOR || undefined, port, token: TOKEN, pid: process.pid, since: Date.now() }), { mode: 0o600 });
  log(`${NAME} escuchando en 127.0.0.1:${port}`);
});

function bye() { try { rmSync(file, { force: true }); } catch { /* ya no está */ } process.exit(0); }
process.stdin.on('end', bye);
process.on('SIGINT', bye);
process.on('SIGTERM', bye);
