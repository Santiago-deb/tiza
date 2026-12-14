import { expect, mock, test } from 'claude-code/testing'

const REG = { name: 'Claude Code', role: 'session', linked: true, port: 4321, token: 'tk', pid: 2, ppid: 77 }

test('lo escrito en Tiza entra en la sesión y la respuesta vuelve', async ($, on) => {
  const eventos: { k: string; text?: string }[] = []
  const enviados: string[] = []
  let entregado = false
  const reloj = mock.clock(on)
  mock.env(on, { TIZA_DIR: '/datos' })
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '77' } }))
  on('session.id', () => ({ value: 'abc' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('fs.list', () => ({ value: [{ name: '2.json', kind: 'file' }] }) as never)
  on('fs.read', () => ({ value: JSON.stringify(REG) }) as never)
  on('tool.call', () => ({ result: {} }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => {
    enviados.push(e.text)
    return { text: e.text }
  })
  on('http.fetch', (_, e) => {
    const listo = (status: number, text = '') => ({ value: { status, ok: status < 300, headers: {}, text } })
    expect(e.url.startsWith('http://127.0.0.1:4321/')).toBe(true)
    if (e.url.endsWith('/event')) {
      eventos.push(...JSON.parse(String(e.init?.body)).events)
      return listo(204)
    }
    if (entregado) return new Promise(() => {}) as never // queda esperando, como el puente
    entregado = true
    return listo(200, JSON.stringify({ messages: [{ text: 'listo, corregime' }], stop: false }))
  })

  await $.tool.call({ tool: 'mcp__tiza__board_overview' } as never)
  await reloj.advance(50)
  expect(enviados).toEqual(['listo, corregime'])

  await $.turn.start({ text: 'listo, corregime', turnId: 't1' } as never)
  await $.turn.complete({ turnId: 't1', answer: 'Está bien.', reason: 'answer', isAborted: false, durationMs: 1 } as never)
  await reloj.advance(50)
  expect(eventos.map(e => e.k)).toEqual(['start', 'end'])
  expect(eventos[1]?.text).toBe('Está bien.')
})
