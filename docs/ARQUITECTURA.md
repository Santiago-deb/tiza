# Arquitectura

```
crates/tiza-core   Rust. Documento del tablero sobre yrs (CRDT compatible con Yjs), formato .tiza,
                   fusión de copias editadas sin conexión, Markdown, reconocimiento de trazos.
crates/tiza-wasm   Rust → WebAssembly sin dependencias (21 KB): reconocimiento de trazos para la interfaz.
src-tauri          Shell de escritorio (Tauri 2). Guarda tableros e historial en disco (storage.rs),
                   escribe/lee archivos exportados. Próximo: Drive y socket para el puente MCP.
web/               Interfaz en TypeScript sin framework + Vite. Dibuja en Canvas2D.
```

## Datos

Un tablero es un documento Yjs con tres mapas raíz:

| mapa | contenido |
|---|---|
| `meta` | `title`, `bg`, `created`, `startView` |
| `elements` | id → mapa con `type`, `x`, `y`, `w`, `h`, `z` y estilo (`fill`, `stroke`, `text`, `fontSize`…) |
| `assets` | id → bytes de imágenes y páginas de PDF |

Tipos: `sticky`, `text`, `shape` (con `shape`: rect, round, ellipse, diamond, star…), `line` (`pts` absolutos y
`from`/`to` + `fromAt`/`toAt` para conectores), `stroke` (`pts` relativos a x,y con escala `w/w0`), `frame`,
`image`, `comment` (`thread` en JSON), `emoji`.

Archivo `.tiza` = `TIZA\x01` + actualización v1 de Yjs. Como es un CRDT, dos copias editadas por separado
se fusionan sin conflictos (`tiza_core::board::merge`): es la base de la copia en Drive y de las salas.

## Dónde se guarda

- Linux: `~/.local/share/ar.tiza.app/tableros/<id>.tiza`, historial en `historial/<id>/<ms>.tiza`.
- Windows: `%APPDATA%\ar.tiza.app\...`
- Navegador: IndexedDB `tiza` (mismo formato).

## Interfaz

- `app.ts` estado central (cámara, selección, herramienta, preferencias en localStorage).
- `canvas.ts` dibujo de la pantalla e interacción con el puntero (mover, redimensionar, conectores, guías de alineación).
- `render.ts` dibujo de elementos (se reusa para exportar y para el minimapa).
- `textedit.ts` edición en el lugar (contenteditable escalado con la cámara).
- `ui/` barras y paneles; `keys.ts` atajos; `io.ts` exportar/pegar; `templates.ts` formatos.

## Asistentes y puente MCP

```
Claude Code / Codex ──stdio (MCP)──▶ tiza-mcp.mjs ◀──HTTP 127.0.0.1 (long-poll)── Tiza (interfaz)
                                        │
                                        └─ agentes/<pid>.json  {name, port, token}
```

- `mcp/tiza-mcp.mjs`: un proceso por agente (`--name` = nombre del cursor). Habla MCP por stdio y abre un servidor HTTP en
  127.0.0.1 en un puerto libre, con un token aleatorio. Se anota en `<datos>/agentes/<pid>.json` (permisos 600) y lo borra al salir.
  Una sesión se anota recién con su primera herramienta (tenerla abierta no alcanza) y se va con `disconnect`, tras 10 min
  sin uso o al cerrarse; Tiza ignora las anotadas sin `linked: true` (puentes viejos).
  El servidor solo acepta pedidos con ese token y responde CORS solo a los orígenes de Tauri y del modo desarrollo.
- La app copia el puente a la carpeta de datos al arrancar (`include_str!` en `src-tauri/src/agent.rs`), así no depende del repo.
- `list_agents` (Rust) lista la carpeta y borra los registros de procesos muertos; la interfaz (`web/src/agent.ts`) revisa cada 2 s,
  se conecta a cada agente nuevo y ejecuta sus pedidos sobre el tablero abierto.
- Cada llamada del agente es UNA entrada de deshacer, y no cuenta como actividad del usuario.
- El cursor del agente sigue al puntero del usuario cuando no trabaja; cuando crea o edita, viaja hasta el lugar antes de hacerlo
  (los trazos los recorre). Un cursor por nombre: si se reconecta, es el mismo.
- Chat (botón ✦, `web/src/ui/assistant.ts`): `agent_ask` lanza `claude -p` con el puente como único servidor MCP
  (`--strict-mcp-config --tools "" --allowedTools mcp__tiza`): solo puede tocar el tablero. La salida `stream-json` llega como
  eventos `agent-stream`; la sesión se guarda por tablero y se retoma con `--resume`. Usa la cuenta de Claude Code del usuario.

- Chat: modelo y esfuerzo propios, elegidos en el selector del cuadro (por defecto Sonnet 5.5 · bajo: responde en ~10 s).
  Usa un prompt de sistema propio (`--system-prompt`, más corto que el de Claude Code) y no carga herramientas de la
  computadora; "Usar mis skills" agrega solo `Skill` y `Read`.
- Sesiones vinculadas: cada Claude Code de la terminal (o Codex) que se conectó tiene su botón debajo de ✦ y su propio cuadro
  (`createPanel(root, button, agent)`: el mismo componente que el de ✦; uno abierto a la vez). Sus charlas van aparte, en
  `tiza.ai.sesiones.<tablero>`, con el id de la sesión: al retomarla con `--resume` sigue la misma charla.
- Mod «tiza» (`claude-code/tiza/hooks/register.ts`): corre dentro de la sesión y la une con el chat.
  `Tiza → POST /message → puente → GET /inbox (espera larga) → $.prompt.submit` y
  `turn.step / turn.complete → POST /event → puente → cola /poll (chat_event) → Tiza`. Encuentra su puente por `ppid` en
  `agentes/*.json` (el id de sesión cambia con /clear). `POST /stop` corta el turno. Con el mod, `wait_message` contesta enseguida que no hace falta,
  `say` queda solo como globo y la sesión no se desvincula a los 10 min (el cursor quieto sí se esconde).
  Los mensajes entran como de un plugin (`asUser`): Claude los lee como del usuario, pero no valen como su permiso para acciones delicadas.
  Al cambiar el mod hay que subir `version` en su `plugin.json`: Claude Code usa una copia instalada.
- Sin el mod (Codex), lo que el usuario escribe llega por `wait_message` (y adjunto a cualquier otra respuesta); contesta con `say`.
  El puente detecta el modelo de esa sesión (registro `~/.claude/projects/*/<CLAUDE_CODE_SESSION_ID>.jsonl`) y su
  esfuerzo (`CLAUDE_EFFORT`), lo anota en `agentes/<pid>.json` cada 10 s, y el chat de Tiza pasa a usar los mismos.
- Seleccionar texto (`ui/textselect.ts`): WebKitGTK puede borrar sola la selección del navegador mientras se arrastra (visto en
  una pantalla virtual X11, hasta en una página vacía). El chat guarda su propio rango y lo pinta con CSS Highlight.
- Editar un mensaje: cada mensaje recuerda la sesión y la última respuesta que había al enviarlo; al editarlo, Claude retoma ahí
  con `--resume-session-at <uuid> --fork-session` (la charla original queda intacta). `--resume-session-at` no figura en
  `claude --help`: si una versión futura lo saca, editar deja de andar. Lo que ya dibujó en el tablero no se deshace.
- Dónde quedan las charlas: en Tiza, por tablero (`localStorage` `tiza.ai.chats.<tablero>`, últimas 40, botón de historial);
  la sesión completa de Claude, en `~/.claude/projects/-home-<usuario>--local-share-ar-tiza-app-asistente/` (se retoma con `--resume`).

Herramientas: `board_overview`, `list_elements`, `get_elements`, `find`, `screenshot` (PNG para que el agente vea dibujos),
`create` (notas, textos, formas, conectores con `#índice`, trazos, marcos, emojis), `update`, `delete`, `point_at` (resalta y
ofrece "Ir"), `select`, `history` (undo, redo, list, restore), `user_activity`, `wait_message`, `disconnect`, `say`.

Cursores: "Claude" (chat) naranja, "Claude Code" (sesión) marrón oscuro. Los que observan siguen al usuario en fila hacia
abajo (`placeFollowers`), sin taparse entre sí ni a los que están dibujando.

## Pruebas

- `cargo test --workspace`: núcleo (fusión, archivo, reconocimiento) y almacenamiento.
- `web/tests/drive.mjs`: maneja un Chromium sin ventana por CDP (sin dependencias) y corre escenarios
  (`basico.mjs`, `menus.mjs`, `mcp.mjs`, `sesion.mjs`: chat con una sesión vinculada, sin Claude) que hacen clics reales y sacan capturas. Requiere `npm --prefix web run build && npx --prefix web vite preview --port 5199`.
