# Tiza

Pizarra infinita **liviana, sin conexión y libre** para tomar notas, hacer diagramas y pensar en grande.
Escritorio (Linux y Windows) con núcleo en Rust; la misma interfaz va a funcionar en la web.

<img src="web/public/logo.svg" alt="Logo de Tiza" width="96">

## Qué hace hoy (v0.2)

- Lienzo infinito con grilla (líneas o puntos), zoom con rueda o trackpad, minimapa.
- Notas adhesivas (16 colores, modo *Pila*), textos, 16 formas, líneas, flechas y conectores (rectos, en codo, curvos) que siguen a las formas.
- Lápiz, resaltador, **dibujo inteligente** (convierte el trazo en línea recta, círculo, rectángulo, rombo o triángulo — algoritmo en Rust compilado a WebAssembly de 21 KB), borrador, borrador de precisión y lazo.
- Marcos (A4, Carta, 16:9, 4:3, 1:1, celular, tablet, escritorio) y modo presentación.
- Comentarios, emojis, reacciones, puntero láser, temporizador.
- Ctrl+V pega imágenes (también PNG transparentes), **PDF** (una imagen por página), texto o listas (una nota por línea). También arrastrar y soltar.
- Plantillas: diagrama, tabla, línea de tiempo, kanban, documento, diapositivas, lluvia de ideas, retro, mapa mental, apuntes Cornell, semana, FODA.
- Exporta PDF (una página por marco, sin librerías), PNG, Markdown, CSV y copia `.tiza`.
- Guardado automático en el equipo, **historial de versiones** (cada 10 min, hasta 60), deshacer/rehacer ilimitado.
- Todos los atajos de teclado habituales (Ctrl+K paleta de comandos, Ctrl+F buscar…). Tema oscuro.
- **Asistente con IA** (botón ✦): un cuadro de chat abajo al centro; le preguntás a Claude y responde dibujando en el tablero,
  señalando dónde está algo o con texto. Su cursor (con su nombre y color) te acompaña y mira lo que hacés.
- **Puente MCP** (`mcp/tiza-mcp.mjs`, sin dependencias): cualquier agente — Claude Code, Codex, otros — se conecta al tablero
  abierto con su propio cursor y 13 herramientas: ver, buscar, capturar, crear, editar, borrar, señalar, seleccionar,
  historial (deshacer, rehacer, restaurar versiones) y lo que hizo el usuario.

## Conectar un agente

Con Tiza abierta (la app copia el puente a su carpeta de datos, en Linux `~/.local/share/ar.tiza.app/`):

```sh
claude mcp add tiza -s user -- node ~/.local/share/ar.tiza.app/tiza-mcp.mjs --name Claude
codex mcp add tiza -- node ~/.local/share/ar.tiza.app/tiza-mcp.mjs --name Codex
```

El nombre después de `--name` es el que lleva su cursor. Para charlar con esa sesión desde Tiza, pedile
"conectate a Tiza y esperá mis mensajes" y elegila en el selector del cuadro de chat: Tiza toma su mismo modelo y esfuerzo. Detalle en [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md#asistentes-y-puente-mcp).

## Próximo

Copia en Google Drive (fase 3) · salas en vivo y versión web en Firebase (fase 5) · formatos avanzados (fase 6).
El detalle está en [docs/PROGRESO.md](docs/PROGRESO.md).

## Compilar

Requisitos: Rust estable (`rustup target add wasm32-unknown-unknown`), Node 20+, y en Linux las dependencias de Tauri (`webkit2gtk-4.1`).

```sh
npm install && npm --prefix web install
npm run dev          # app de escritorio en modo desarrollo
npm run build        # instaladores (deb, AppImage; en Windows msi/exe)
npm run web          # solo la interfaz en el navegador (guarda en IndexedDB)
cargo test --workspace
```

En Linux, `scripts/instalar-linux.sh` instala la app compilada en tu usuario (logo y acceso en el lanzador, sin sudo).
Los instaladores de Windows se generan en GitHub Actions.

## Licencia

MIT.
