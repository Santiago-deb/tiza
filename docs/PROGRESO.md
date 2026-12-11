# Progreso de Tiza

Registro vivo para retomar. Plan completo: fases 0 a 6.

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
- Fase 4: `tiza-mcp`.
- Fase 5: salas + web.app.
- Fase 6: formatos avanzados.
