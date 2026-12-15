<p align="center">
  <img src="web/public/logo.svg" alt="" width="88">
</p>
<h1 align="center">Tiza</h1>
<p align="center">
  Pizarra infinita <b>liviana, sin conexión y libre</b>.<br>
  Notas, diagramas y dibujos, con Claude Code trabajando al lado tuyo en el mismo tablero.
</p>
<p align="center">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-1a1a1a?logo=rust&logoColor=white">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri_2-24c8db?logo=tauri&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white">
  <img alt="Licencia MIT" src="https://img.shields.io/badge/licencia-MIT-2ec56b">
</p>

![Un tablero de Tiza con notas, un diagrama de flujo, tareas por columna y trazos a mano](docs/capturas/tablero.png)

- **Sin cuenta y sin internet.** Los tableros se guardan en tu computadora.
- **Liviana.** El programa pesa 5,6 MB.
- **Tuya.** Código abierto, y cada tablero se exporta a un archivo `.tiza`.

[Claude Code en el tablero](#claude-code-en-el-tablero) · [Qué trae](#qué-trae) · [Atajos](#atajos) · [Instalar](#instalar) · [Desarrollo](#desarrollo)

## Claude Code en el tablero

Le pedís algo y lo dibuja delante tuyo, con su propio cursor:

![Claude Code lee las notas de un viaje, dibuja un plan de cuatro pasos y señala por dónde empezar](docs/capturas/claude-code.gif)

<sub>Grabación real: Claude Code con Sonnet 5.5, 18 segundos de punta a punta.</sub>

Hay dos formas de usarlo. Las dos necesitan [Claude Code](https://claude.com/claude-code) y Node 18 o más nuevo.

### El chat de Tiza

El botón ✦ abre un cuadro de chat abajo al centro. No hay que configurar nada: usa el Claude Code que ya tenés instalado.

![El chat de Tiza con la respuesta de Claude y su cursor señalando una nota](docs/capturas/asistente.png)

- Contesta con texto, dibujando, o señalando dónde está algo.
- Elegís el modelo (Sonnet, Opus, Fable o Haiku) y cuánto piensa.
- Marcás un fragmento de una respuesta y preguntás sobre eso, o editás un mensaje tuyo y la charla sigue desde ahí.
- Cada tablero guarda sus charlas: se pueden buscar, fijar, renombrar, exportar y borrar.

### Tu sesión de la terminal, sin salir del tablero

Conectás una sesión de Claude Code que ya tiene el contexto de tu proyecto (o de lo que estás estudiando) y le hablás desde
Tiza. Debajo de ✦ aparece un botón marrón con su propio chat: lo que escribís viaja a la terminal y la respuesta vuelve en vivo.

![Desde Tiza se le pide a la sesión que corrija una derivada: subraya el error en el tablero y lo explica en el chat](docs/capturas/sesion.png)

<sub>Captura real: Claude Code con Sonnet 5.5 corrigiendo un ejercicio.</sub>

1. Abrí Tiza una vez, para que copie el puente a su carpeta, y registralo:

   ```sh
   claude mcp add tiza -s user -- node ~/.local/share/ar.tiza.app/tiza-mcp.mjs --name "Claude Code"
   ```

2. Dentro de Claude Code, instalá el mod que lleva y trae los mensajes:

   ```
   /plugin install tiza --marketplace Santiago-deb/tiza
   ```

3. Abrí una sesión nueva y decile: *"conectate a Tiza"*.

- Lo que escribís en la terminal también se ve en Tiza, y podés detener una respuesta o sumar algo a la mitad.
- Los permisos y las preguntas con opciones se contestan en la terminal; el chat te avisa.
- El botón aparece solo si se lo pedís a la sesión, y se va cuando le decís que se desconecte o la cerrás.
- Todo lo que dibuja se deshace con <kbd>Ctrl</kbd>+<kbd>Z</kbd>.

<details>
<summary><b>Otros agentes y cómo funciona</b></summary>

El puente es un servidor [MCP](https://modelcontextprotocol.io) de un solo archivo y sin dependencias
([`mcp/tiza-mcp.mjs`](mcp/tiza-mcp.mjs)). Sirve para cualquier agente que hable MCP; con Codex:

```sh
codex mcp add tiza -- node ~/.local/share/ar.tiza.app/tiza-mcp.mjs --name Codex
```

Lo que va después de `--name` es el nombre que lleva su cursor. En **Vincular una sesión de Claude Code…**, dentro del chat,
están los comandos con la ruta exacta de tu equipo.

| Para | Herramientas |
|---|---|
| Ver | `board_overview` `list_elements` `get_elements` `find` `screenshot` |
| Dibujar | `create` `update` `delete` `history` |
| Mostrarte algo | `point_at` `select` `say` |
| Seguirte | `user_activity` `wait_message` `disconnect` |

El puente solo escucha en `127.0.0.1` y pide un token aleatorio. Lo que el agente lee del tablero sí viaja a su proveedor
(Anthropic, OpenAI…), como cualquier otra charla con él. Más detalle en
[docs/ARQUITECTURA.md](docs/ARQUITECTURA.md#asistentes-y-puente-mcp).

</details>

## Qué trae

<table>
  <tr>
    <td width="50%"><img src="docs/capturas/dibujo.png" alt="Un paisaje dibujado a mano con el menú del lápiz abierto"></td>
    <td width="50%"><img src="docs/capturas/plantillas.png" alt="El panel de plantillas junto a un mapa mental"></td>
  </tr>
  <tr>
    <td><b>Dibujo.</b> Lápiz, resaltador, lazo y dos borradores. El dibujo inteligente convierte el trazo en una recta, un círculo, un rectángulo, un rombo o un triángulo.</td>
    <td><b>12 plantillas.</b> Mapa mental, kanban, lluvia de ideas, apuntes Cornell, FODA, línea de tiempo, retrospectiva y más.</td>
  </tr>
  <tr>
    <td><img src="docs/capturas/oscuro.png" alt="El mismo tablero en tema oscuro"></td>
    <td><img src="docs/capturas/modelo.png" alt="El chat con el menú para elegir modelo y cuánto piensa"></td>
  </tr>
  <tr>
    <td><b>Tema oscuro.</b> El tablero también se oscurece, y los textos y líneas negros pasan a verse claros. Al exportar, todo sale en claro.</td>
    <td><b>Asistente a tu medida.</b> Elegís el modelo y cuánto piensa: rápido para dibujar, a fondo para pensar.</td>
  </tr>
</table>

- **Notas y diagramas:** notas de 16 colores, 16 formas, y conectores rectos, en codo o curvos que siguen a las formas cuando las movés.
- **Pegar y arrastrar:** imágenes, PDF (una imagen por página), texto y listas (una nota por línea).
- **Presentar:** marcos con tamaños A4, 16:9, celular y otros, puntero láser y temporizador.
- **Exportar:** PDF, PNG, Markdown, CSV y `.tiza`.
- **No perder nada:** guardado automático, deshacer sin límite e historial de versiones cada 10 minutos.
- **Ubicarte:** minimapa, búsqueda, comentarios y zoom hasta 2000 %.

### Rápido con tableros grandes

Medido en una notebook modesta (Intel i3 de 2 núcleos, gráficos integrados HD 520), sobre un tablero de apuntes de 967 elementos:

| milisegundos entre cuadros (16 = 60 por segundo) | antes | ahora |
|---|---|---|
| Lápiz, en el aire o dibujando | 29 a 49 | 16 a 17 |
| Desplazar | 30 a 50 | 17 |
| Arrastrar 1 elemento / 50 | 54 / 49 | 17 / 20 |
| Arrastrar 300 | 57 | 29 |
| Zoom | 76 a 125 | 33 a 44 |

Desplazar y dibujar no repintan el tablero: solo lo que cambió. El detalle está en [Arquitectura](docs/ARQUITECTURA.md#rendimiento).

## Atajos

| Tecla | Hace | Tecla | Hace |
|---|---|---|---|
| <kbd>V</kbd> | Seleccionar; otra vez, mano | <kbd>Ctrl</kbd>+<kbd>K</kbd> | Paleta de comandos |
| <kbd>N</kbd> | Nota adhesiva | <kbd>Ctrl</kbd>+<kbd>F</kbd> | Buscar en el tablero |
| <kbd>T</kbd> | Texto | <kbd>Ctrl</kbd>+<kbd>D</kbd> | Duplicar |
| <kbd>R</kbd> <kbd>O</kbd> <kbd>L</kbd> | Rectángulo, óvalo, flecha | <kbd>Ctrl</kbd>+<kbd>G</kbd> | Agrupar |
| <kbd>P</kbd> | Lápiz; otra vez, su menú | <kbd>Alt</kbd>+<kbd>1</kbd> | Ver todo el tablero |
| <kbd>Shift</kbd>+<kbd>P</kbd> | Resaltador | <kbd>M</kbd> | Minimapa |
| <kbd>E</kbd> | Borrador | <kbd>G</kbd> | Grilla |
| <kbd>F</kbd> | Marco | <kbd>Shift</kbd> al dibujar | Líneas rectas |

La lista completa está en el botón **?** de la app.

## Instalar

Todavía no hay instaladores para descargar: se compila desde el código. Hace falta
[Rust](https://rustup.rs), Node 20 o más nuevo y las
[dependencias de Tauri](https://v2.tauri.app/start/prerequisites/) de tu sistema.

```sh
git clone https://github.com/Santiago-deb/tiza && cd tiza
rustup target add wasm32-unknown-unknown
npm install && npm --prefix web install
npx tauri build --no-bundle
```

En Linux, `scripts/instalar-linux.sh` la deja en el menú de aplicaciones, sin sudo. Se desarrolla y se usa en Linux;
el código está preparado para Windows, pero todavía no se probó ahí.

## Desarrollo

```sh
npm run dev              # app de escritorio en modo desarrollo
npm run web              # solo la interfaz, en el navegador
npm run build            # instaladores de tu sistema
cargo test --workspace   # pruebas del núcleo
```

| Carpeta | Qué hay |
|---|---|
| [`crates/`](crates) | Núcleo en Rust: modelo del tablero, formato `.tiza` y reconocimiento de trazos (también compilado a WebAssembly) |
| [`src-tauri/`](src-tauri) | App de escritorio: archivos, historial y conexión con los agentes |
| [`web/`](web) | Interfaz en TypeScript sobre Canvas 2D, sin framework |
| [`mcp/`](mcp) | Puente MCP |
| [`claude-code/tiza/`](claude-code/tiza) | Mod de Claude Code: chat entre tu sesión y Tiza |
| [`docs/`](docs) | [Arquitectura](docs/ARQUITECTURA.md), [registro de avances](docs/PROGRESO.md) e [investigación](docs/INVESTIGACION.md) |

El tablero es un documento [Yjs](https://yjs.dev) (CRDT), así que dos copias editadas por separado se pueden unir sin pisarse.
Las capturas de esta página se regeneran con `web/tests/capturas.mjs` y `web/tests/capturas-agente.mjs`.

**Lo que sigue:** copia en Google Drive, versión web y salas para dibujar con amigos.

## Licencia

[MIT](LICENSE)
