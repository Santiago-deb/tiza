// Chat entre Tiza y esta sesión de Claude Code.
//
// Cuando la sesión usa una herramienta de Tiza (porque el usuario le pidió que se conecte), este mod se cuelga del
// puente MCP que esa misma sesión ya tiene abierto (tiza-mcp.mjs, en 127.0.0.1, con su token):
//   - GET /inbox: lo que el usuario escribe en Tiza entra acá como un mensaje suyo;
//   - POST /event: lo que pasa en la sesión (texto en vivo, herramientas, fin del turno) se ve en Tiza.
// Sin conexión no hace nada, y un fallo del puente nunca frena la sesión.
import type { EngineInterface, Register } from 'claude-code'

type Puente = { port: number; token: string }
type Evento =
  | { k: 'vos'; text: string } // lo escribió en la terminal
  | { k: 'start' }
  | { k: 'text'; text: string }
  | { k: 'tool'; name: string }
  | { k: 'wait' } // permiso o pregunta: se contesta en la terminal
  | { k: 'go' }
  | { k: 'end'; reason: string; text: string }
  | { k: 'info'; text: string }

// lo que escribe una persona (no avisos de tareas ni de otros procesos)
const ESCRITO = new Set(['composer', 'bridge', 'sdk'])
const PREGUNTA = new Set(['permission prompt', 'input needed', 'goal proposal', 'sandbox request'])

let puente: Puente | null = null
let isEscuchando = false
let turno: string | undefined
let isEsperando = false
let cola: Evento[] = []
let isEnviando = false

async function carpetas($: EngineInterface): Promise<string[]> {
  const propia = await $.env.get('TIZA_DIR')
  if (propia) return [propia]
  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE')) ?? ''
  const datos = (await $.env.get('XDG_DATA_HOME')) ?? `${home}/.local/share`
  const appdata = await $.env.get('APPDATA')

  return [...(appdata ? [appdata] : []), datos, `${home}/Library/Application Support`].map(d => `${d}/ar.tiza.app`)
}

/** El puente de ESTA sesión: el que tiene a este proceso de Claude como padre (o, si no, el de esta sesión). */
async function buscar($: EngineInterface): Promise<Puente | null> {
  const pid = Number((await $.process.hookEnv()).CLAUDE_PID)
  const sesion = await $.session.id()
  let deLaSesion: Puente | null = null
  for (const dir of await carpetas($)) {
    const archivos = await $.fs.list(`${dir}/agentes`).catch(() => [])
    for (const { name } of archivos) {
      if (!name.endsWith('.json')) continue
      try {
        const a = JSON.parse(await $.fs.read(`${dir}/agentes/${name}`))
        if (!a.linked || a.role === 'chat') continue
        if (pid && a.ppid === pid) return { port: a.port, token: a.token }
        if (a.session && sesion.startsWith(a.session)) deLaSesion = { port: a.port, token: a.token }
      } catch {
        // a medio escribir o recién borrado
      }
    }
  }

  return deLaSesion
}

const pedir = ($: EngineInterface, p: Puente, method: string, ruta: string, body?: string, timeoutMs = 5000) =>
  $.http.fetch(`http://127.0.0.1:${p.port}${ruta}`, {
    method,
    headers: { 'tiza-token': p.token, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body }),
    timeoutMs,
  })

/** Manda a Tiza, en orden y de a uno: lo que llega mientras tanto viaja junto en el pedido siguiente. */
function emitir($: EngineInterface, e: Evento) {
  if (!puente) return
  const ultimo = cola[cola.length - 1]
  if (e.k === 'text' && ultimo?.k === 'text') ultimo.text += e.text
  else cola.push(e)
  if (!isEnviando) void enviar($)
}

async function enviar($: EngineInterface) {
  isEnviando = true
  while (puente && cola.length) {
    const events = cola
    cola = []
    try {
      await pedir($, puente, 'POST', '/event', JSON.stringify({ events }))
    } catch {
      // Tiza o el puente se cerraron: la sesión sigue igual
    }
  }
  cola = []
  isEnviando = false
}

function entregar($: EngineInterface, text: string) {
  // con Claude trabajando entra en el paso siguiente, como lo que se escribe en la terminal a mitad de una respuesta
  const pedido = turno ? ({ text, asUser: true, wait: false } as const) : ({ text, asUser: true } as const)
  $.prompt
    .submit(pedido)
    .then(r => {
      if (r.drop !== undefined) emitir($, { k: 'info', text: `La sesión no aceptó el mensaje: ${r.drop}` })
    })
    .catch(err => emitir($, { k: 'info', text: `No pude entregar el mensaje: ${String(err)}` }))
}

/** Bucle de espera mientras la sesión esté vinculada. */
async function escuchar($: EngineInterface, intentos = 20) {
  if (isEscuchando) return
  isEscuchando = true
  try {
    let fallos = 0
    while (fallos < intentos) {
      if (!puente) {
        puente = await buscar($).catch(() => null)
        if (!puente) {
          fallos++
          if (fallos < intentos) await $.clock.sleep(500)
          continue
        }
        if (turno) emitir($, { k: 'start' }) // se conectó a mitad de una respuesta
      }
      try {
        const r = await pedir($, puente, 'GET', '/inbox', undefined, 30000)
        if (r.status === 410 || r.status === 403) break // desvinculada
        fallos = 0
        if (r.status !== 200) continue
        const { messages, stop } = JSON.parse(r.text) as { messages: { text: string }[]; stop: boolean }
        if (stop && turno) await $.turn.abort({ turnId: turno }).catch(() => undefined)
        for (const m of messages) entregar($, m.text)
      } catch {
        fallos++
        puente = null
        if (fallos < intentos) await $.clock.sleep(500)
      }
    }
  } finally {
    puente = null
    isEscuchando = false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    void escuchar($, 1) // al recargar los mods, retoma si ya estaba conectada

    return r
  })

  on('tool.call', { tool: /^mcp__tiza__/ }, ($, e, next) => {
    if (!e.agentId && !e.tool.endsWith('__disconnect')) void escuchar($)

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const r = await next(e)
    const esPersona = ESCRITO.has(e.origin.kind) || (e.origin.kind === 'plugin' && e.origin.asUser === true)
    if (puente && esPersona && !e.command && !e.isMeta && r.drop === undefined) emitir($, { k: 'vos', text: e.text })

    return r
  })

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) {
      turno = e.turnId
      emitir($, { k: 'start' })
    }

    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const pasos = next(e)
    if (e.agentId !== undefined) return yield* pasos
    while (true) {
      const { value, done } = await pasos.next()
      if (done) return value
      if (value.kind === 'text') emitir($, { k: 'text', text: value.text })
      else if (value.kind === 'tool') emitir($, { k: 'tool', name: value.name })
      yield value
    }
  })

  on('turn.complete', ($, e, next) => {
    if (e.agentId === undefined) {
      turno = undefined
      emitir($, { k: 'end', reason: e.reason, text: e.answer })
    }

    return next(e)
  })

  on('session.state', ($, e, next) => {
    const espera = e.status === 'waiting' && PREGUNTA.has(e.waitingFor ?? '')
    if (espera !== isEsperando) {
      isEsperando = espera
      emitir($, { k: espera ? 'wait' : 'go' })
    }

    return next(e)
  })
}
