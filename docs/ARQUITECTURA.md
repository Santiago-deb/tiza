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

## Pruebas

- `cargo test --workspace`: núcleo (fusión, archivo, reconocimiento) y almacenamiento.
- `web/tests/drive.mjs`: maneja un Chromium sin ventana por CDP (sin dependencias) y corre escenarios
  (`basico.mjs`, `menus.mjs`) que hacen clics reales y sacan capturas. Requiere `npm --prefix web run build && npx --prefix web vite preview --port 5199`.
