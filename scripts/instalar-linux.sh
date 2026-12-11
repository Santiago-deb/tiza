#!/usr/bin/env bash
# Instala Tiza en el usuario (sin sudo): binario, logo en todos los tamaños y acceso en el lanzador.
# Uso: scripts/instalar-linux.sh   (después de `npm run build` o `npx tauri build --no-bundle`)
set -euo pipefail
cd "$(dirname "$0")/.."
BIN=target/release/tiza
[ -x "$BIN" ] || { echo "Falta $BIN: compilá primero con 'npx tauri build --no-bundle'"; exit 1; }
install -Dm755 "$BIN" "$HOME/.local/bin/tiza"
ICONS="$HOME/.local/share/icons/hicolor"
install -Dm644 web/public/logo.svg "$ICONS/scalable/apps/tiza.svg"
for s in 16 24 32 48 64 96 128 192 256 512; do
  mkdir -p "$ICONS/${s}x${s}/apps"
  if command -v rsvg-convert >/dev/null; then rsvg-convert -w $s -h $s web/public/logo.svg -o "$ICONS/${s}x${s}/apps/tiza.png"; fi
done
# Ruta completa del ícono: algunos lanzadores (Quickshell, iNiR) no lo buscan por nombre.
mkdir -p "$HOME/.local/share/applications"
cat > "$HOME/.local/share/applications/tiza.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Tiza
Comment=Pizarra infinita para notas y diagramas
Exec=$HOME/.local/bin/tiza
Icon=$ICONS/scalable/apps/tiza.svg
Terminal=false
Categories=Office;Graphics;
Keywords=pizarra;notas;whiteboard;diagrama;
StartupWMClass=tiza
DESK
gtk-update-icon-cache -q -f "$ICONS" 2>/dev/null || true
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
echo "Tiza instalada: buscala en el lanzador."
