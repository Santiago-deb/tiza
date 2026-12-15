# Progreso de Tiza

Registro vivo para retomar. Plan completo: fases 0 a 6.

## 2026-12-15 — Rendimiento

Medido en WebKitGTK a 1920×1080 con un tablero real de 967 elementos en tema oscuro (mediana, zoom de 100 % a 40 %):

| milisegundos entre cuadros (16 = 60 por segundo) | antes | ahora |
|---|---|---|
| Lápiz, en el aire o dibujando | 29 a 49 | 16 a 17 |
| Desplazar | 30 a 50 | 17 |
| Arrastrar 1 elemento / 50 | 54 / 49 | 17 / 20 |
| Arrastrar 300 | 57 | 29 |
| Zoom | 76 a 125 | 33 a 44 |

- Cómo: ver «Rendimiento» en `ARQUITECTURA.md`. Se ve igual: 62 imágenes contra la versión anterior (claro y oscuro, 6 zooms, 3
  escalas) sin un píxel distinto, y 1.150 acciones al azar con `igualdad.mjs`.
- Arrastrar 300 elementos escribía 1,1 MB en el archivo; ahora 11 KB. Los archivos ya inflados se limpian solos al abrirlos
  (1,8 MB → 0,33 MB, mismo contenido) y el original queda en el historial.
- Datos: ya no se pierde lo editado mientras carga otro tablero; si no se puede guardar, avisa, reintenta, y no cambia de tablero
  ni se cierra sin preguntar; un tablero borrado con cambios pendientes ya no reaparece; uno que no se pudo leer ya no se abre vacío.
- Único cambio visible: la barra de la selección se esconde mientras se arrastra.
- Flojo todavía: zoom (33 a 44 ms; con 300 notas de texto, igual que antes, 43 a 49) y arrastrar cientos de notas juntas (59 ms).
- Probado y descartado: sacar el hinting (cambia la letra), imagen escalada durante el zoom (borrosa), WebGL.
- Detectado, sin corregir: duplicar o pegar da el mismo `z` a todo lo pegado.

## 2026-12-14 — Cursores de agentes

- El cursor de una sesión de Claude Code aparece solo cuando se le pide algo en Tiza (antes: con tener la sesión abierta).
  Herramienta nueva `disconnect`; también se va tras 10 min sin uso.
- "Claude Code" en marrón oscuro (#7f3419) para distinguirlo de "Claude" (#d97757); los cursores ya no se superponen.

- README nuevo con capturas y un GIF de Claude Code real dibujando (`docs/capturas`, se regeneran con `web/tests/capturas*.mjs`).
- Notas: una palabra que no entraba por menos de 1 px se cortaba ("Fábrica/s"); corregido. El globo del cursor ya no muestra
  los `**` y no se repite si el chat está abierto.
- Chat: seleccionar texto (con botones «Preguntar» y «Copiar»), editar mensajes propios con versiones ‹ 1/2 › y copiar mensajes.
  Ctrl+C con texto del chat marcado copiaba el tablero; corregido. También se podía perder el final de una respuesta.
  Pruebas: `web/tests/chat.mjs` (con Claude real).
- Tema oscuro: el tablero también se oscurece (fondo «Automático (según el tema)», salvo que se haya elegido uno). Textos, líneas
  y trazos negros se dibujan claros solo en pantalla (`inkOn` en `render.ts`); sobre notas, marcos y formas claras siguen negros.
  PDF, PNG y lo que ve el agente salen en claro. La captura del README ya no está retocada.
- Corregido: al abrir Tiza el foco quedaba en el chat cerrado y los atajos no andaban hasta el primer clic.
- Chat con la sesión de Claude Code que se conectó: botón marrón debajo de ✦, cuadro propio, ida y vuelta en vivo con la
  terminal (mod nuevo `claude-code/tiza`, puente 0.4.0). Probado con Claude real en una terminal virtual: ida y vuelta, texto en
  vivo, Detener, mensaje a mitad de respuesta, lo escrito en la terminal, preguntas con opciones, /clear y desconexión.
  Limitación: permisos y preguntas con opciones se contestan en la terminal.
- Títulos de marcos: se recortan al ancho del marco y el minimapa no los muestra (se encimaban).
- Detectado, sin corregir: los conectores en codo unidos a un rombo u óvalo pueden arrancar separados de la forma.

## 2026-12-13 — Fase 4: asistente y puente MCP

**Hecho**
- Ajustes pedidos: mano con V/1 repetido, P/E/R/O/L/N/F eligen y pliegan su menú, Shift al dibujar = rectas encadenables,
  ícono relleno en la herramienta activa, minimapa que sigue al zoom, notas que no cortan palabras.
- Cursores de trazo: lápiz y resaltador muestran un círculo/cuadrado del tamaño real del trazo y su color; la goma, su círculo
  y una estela gris que se desvanece mientras se aprieta.
- Botón ✦ de vuelta: blanco; al apretarlo se pone amarillo, un brillo sube desde el cuadro de chat y se desvanece (copiado del
  video de Miro, ~1,5 s) y aparece el cuadro abajo al centro.
- Puente MCP `mcp/tiza-mcp.mjs` + `agent.ts` + `agent.rs` (ver ARQUITECTURA). Probado: 13 herramientas por JSON-RPC
  (`web/tests/mcp.mjs`) y Claude Code real dibujando un diagrama de 3 pasos y señalando un marco fuera de vista (US$ 0,09).
- Registrado en Claude Code del usuario: `claude mcp add tiza -s user …`.

**Después (mismo día)**
- Chat rehecho: una tarjeta con encabezado (quién responde, historial, charla nueva, contraer, cerrar), respuestas con
  Markdown (títulos, listas, negrita, código, citas, tablas, enlaces), charlas guardadas por tablero.
- Velocidad: la primera prueba usaba Opus 5.5 con esfuerzo "high" (config general) → lento. Ahora Sonnet 5.5 · bajo por
  defecto + prompt propio: 11 s para dibujar un diagrama y señalar un marco. Selector de modelo (Sonnet, Opus, Fable, Haiku)
  y esfuerzo (bajo → máximo) en el cuadro.
- Sesiones vinculadas: `wait_message` + `say`; el chat copia modelo y esfuerzo de la sesión de Claude Code conectada.
- Historial de charlas: buscador (título y contenido), grupos por fecha (Hoy, Ayer, Esta semana…), ★ fijar, renombrar,
  exportar a Markdown, copiar como texto y borrar con «Deshacer» 6 s (menú ⋮ o clic derecho en cada charla).
- MCP del usuario renombrado a `--name "Claude Code"` (el del chat se llama "Claude").

**Pendiente**
- Video de Miro con las herramientas de trazo: no se encontró en disco (solo el del botón). Los cursores se hicieron según la
  descripción; ajustar cuando esté el video.
- Codex: el puente ya lo soporta (`--name Codex`); falta el selector en el cuadro de chat cuando `codex` esté instalado.
- Online: hoy el puente es local; para la web hará falta un relé (fase 5).

## 2026-12-11 — Fases 0, 1 y 2 (primera tanda)

**Hecho**
- CI: el flujo está en `ci/github-ci.yml`; falta moverlo a `.github/workflows/` cuando el token de gh tenga permiso `workflow`.
- Fase 0: Rust instalado con rustup (en el usuario), workspace con `tiza-core`, `tiza-wasm`, `src-tauri`; interfaz Vite+TS; logo propio; CI de GitHub (pruebas + instaladores Linux/Windows).
- Fase 1: lienzo, cámara, selección (clic, Shift/Ctrl, rectángulo, lazo), mover con guías de alineación, redimensionar, notas, textos, formas, líneas y conectores, deshacer/rehacer agrupado por gesto, grupos, bloqueo, atajos, autoguardado + historial.
- Fase 2: lápiz, resaltador, dibujo inteligente (Rust→WASM), borradores, marcos y presentación, comentarios, emojis, reacciones, láser, temporizador, pegar/soltar imágenes y PDF, plantillas y formatos, exportar PDF/PNG/MD/CSV/.tiza, menús completos, minimapa, tema oscuro, paleta de comandos, búsqueda.
- Pruebas: 15 en Rust; escenarios de navegador `basico.mjs` y `menus.mjs` (clics reales + capturas).

- Mediciones: 5000 notas a la vista 42 fps / al 100 % 60 fps (Chromium sin GPU), tras agregar nivel de detalle (antes 3 fps). App real: `.deb` 2,7 MB, binario 5,6 MB, ~150 MB de RAM (WebKitGTK). Imágenes > 2400 px se achican al pegar (4000×3000: 316 KB → 36 KB).
- Pruebas de navegador: `basico.mjs`, `menus.mjs`, `mas.mjs` (plantillas, recarga, PDF, rendimiento), `pegar.mjs` (imagen, lista → notas).

**Notas**
- `web/tests/drive.mjs` usa un puerto de depuración elegido por Chromium (`--remote-debugging-port=0`): con un puerto fijo se colgó una vez del navegador de otra sesión.
- Compilar con `CARGO_BUILD_JOBS=2` y `systemd-run --user --scope -p MemoryMax=4G` para no colgar la PC.

**Falta / próximo**
- Fase 3: Google Drive (crear cliente OAuth de escritorio en Google Cloud — se hace con Santi por el navegador).
- Fase 5: salas + web.app.
- Fase 6: formatos avanzados.
