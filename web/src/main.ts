// Arranque de Tiza.
import './style.css';
import { app } from './app';
import { canvas } from './canvas';
import './io';
import './keys';
import { checkPhoto, stats } from './photo';
import { startup } from './session';
import { mountContextBar } from './ui/contextbar';
import { mountToolbar } from './ui/toolbar';
import { mountTopbar } from './ui/topbar';
import { mountZoombar } from './ui/zoombar';
import { mountAssistant } from './ui/assistant';

const root = document.getElementById('app')!;
const editorLayer = document.createElement('div');
editorLayer.id = 'editor-layer';
root.append(canvas, editorLayer);
mountTopbar(root);
mountToolbar(root);
mountContextBar(root);
mountZoombar(root);
mountAssistant(root);

function applyTheme() {
  document.body.classList.toggle('dark', app.settings.dark);
  document.body.classList.toggle('reduce-motion', app.settings.reduceMotion);
}
app.on('settings', applyTheme);
applyTheme();

startup().catch((e) => {
  console.error(e);
  document.body.append(Object.assign(document.createElement('pre'), { className: 'fatal', textContent: 'Tiza no pudo arrancar: ' + e }));
});

// para pruebas desde la consola
Object.assign(window, { tiza: app, tizaTest: { checkPhoto, stats } });
