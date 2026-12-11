// Formatos y plantillas: se arman con elementos comunes (notas, formas, marcos),
// así se pueden editar libremente y el archivo sigue siendo simple.
import { app } from './app';
import { type El } from './model';
import { textHeight } from './render';
import { toast } from './ui/dom';

type Part = Omit<El, 'id' | 'z'> & { key?: string; fromKey?: string; toKey?: string };

function place(parts: Part[], name: string) {
  const [cx, cy] = app.center();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of parts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + p.w); y1 = Math.max(y1, p.y + p.h); }
  const dx = cx - (x0 + x1) / 2, dy = cy - (y0 + y1) / 2;
  const keys = new Map<string, string>();
  const ids: string[] = [];
  app.board.transact(() => {
    // primero marcos (quedan abajo), después lo demás
    for (const p of [...parts].sort((a, b) => (a.type === 'frame' ? 0 : 1) - (b.type === 'frame' ? 0 : 1))) {
      const { key, fromKey, toKey, ...rest } = p;
      const e: Omit<El, 'id' | 'z'> = { ...rest, x: p.x + dx, y: p.y + dy };
      if (e.type === 'text') e.h = textHeight({ ...(e as El), id: '', z: 0 });
      if (e.type === 'line') {
        e.from = fromKey ? keys.get(fromKey) : undefined;
        e.to = toKey ? keys.get(toKey) : undefined;
        e.pts = e.pts?.map((v, i) => v + (i % 2 ? dy : dx));
      }
      const id = app.board.add(e);
      if (key) keys.set(key, id);
      ids.push(id);
    }
  });
  app.setTool('select');
  app.select(ids);
  app.fit(app.selectionBounds(), app.cam.zoom > 1 ? app.cam.zoom : 1);
  toast(`${name} agregado`);
}

const frame = (x: number, y: number, w: number, h: number, text: string, fill = '#ffffff'): Part => ({ type: 'frame', x, y, w, h, text, fill });
const note = (x: number, y: number, text: string, fill = '#fff9b1', w = 180, h = 180): Part => ({ type: 'sticky', x, y, w, h, text, fill });
const title = (x: number, y: number, text: string, size = 28, w = 600): Part => ({ type: 'text', x, y, w, h: 40, text, fontSize: size, bold: true });
const text = (x: number, y: number, text: string, w = 400, size = 16): Part => ({ type: 'text', x, y, w, h: 30, text, fontSize: size });
const box = (x: number, y: number, w: number, h: number, t = '', fill = '#ffffff', shape: El['shape'] = 'rect', key?: string): Part => ({ type: 'shape', shape, x, y, w, h, text: t, fill, stroke: '#1a1a1a', strokeWidth: 2, key });
const arrow = (fromKey: string, toKey: string, route: El['route'] = 'straight'): Part => ({ type: 'line', x: 0, y: 0, w: 0, h: 0, pts: [0, 0, 0, 0], fromKey, toKey, route, endCap: 'arrow', stroke: '#1a1a1a', strokeWidth: 2 });

export interface Template { id: string; name: string; desc: string; icon: string; color: string; build: () => void }

export const FORMATS: Template[] = [
  {
    id: 'diagram', name: 'Diagrama', desc: 'Diagrama de flujo con formas conectadas', icon: 'diagram', color: '#e36b19',
    build: () => place([
      box(0, 0, 180, 80, 'Inicio', '#c6dcff', 'round', 'a'),
      box(0, 160, 180, 80, 'Paso', '#ffffff', 'rect', 'b'),
      box(10, 320, 160, 120, '¿Decisión?', '#fff6b6', 'diamond', 'c'),
      box(-260, 500, 180, 80, 'Sí', '#adf0c7', 'round', 'd'),
      box(260, 500, 180, 80, 'No', '#ffc6c6', 'round', 'e'),
      arrow('a', 'b'), arrow('b', 'c'), arrow('c', 'd', 'elbow'), arrow('c', 'e', 'elbow'),
    ], 'Diagrama'),
  },
  {
    id: 'table', name: 'Tabla', desc: 'Grilla editable de celdas', icon: 'table', color: '#16a34a',
    build: () => {
      const parts: Part[] = [];
      const cols = 4, rows = 5, w = 180, h = 56;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        parts.push({ ...box(c * w, r * h, w, h, r === 0 ? `Columna ${c + 1}` : '', r === 0 ? '#e6e6e6' : '#ffffff'), strokeWidth: 1, stroke: '#b3b3b3', bold: r === 0 });
      }
      place(parts, 'Tabla');
    },
  },
  {
    id: 'timeline', name: 'Línea de tiempo', desc: 'Planificá tu trabajo en el tiempo', icon: 'timeline', color: '#16a34a',
    build: () => {
      const parts: Part[] = [{ type: 'line', x: 0, y: 0, w: 0, h: 0, pts: [0, 200, 1200, 200], stroke: '#1a1a1a', strokeWidth: 3, endCap: 'arrow', route: 'straight' }];
      ['Semana 1', 'Semana 2', 'Semana 3', 'Semana 4'].forEach((t, i) => {
        parts.push({ type: 'shape', shape: 'ellipse', x: 100 + i * 300 - 10, y: 190, w: 20, h: 20, fill: '#3b5bfd', stroke: '#3b5bfd', strokeWidth: 1 });
        parts.push({ ...text(40 + i * 300, 225, t, 140), align: 'center', bold: true });
        parts.push(note(30 + i * 300, i % 2 ? 300 : 0, '', ['#a6ccf5', '#d1f19b', '#ffd94d', '#ffcce6'][i], 160, 160));
      });
      place(parts, 'Línea de tiempo');
    },
  },
  {
    id: 'kanban', name: 'Kanban', desc: 'Pendiente, en curso y hecho', icon: 'kanban', color: '#16a34a',
    build: () => {
      const cols: [string, string][] = [['Pendiente', '#f2f3f5'], ['En curso', '#fef8e2'], ['Hecho', '#eaf7e4']];
      const parts: Part[] = [];
      cols.forEach(([t, bg], i) => {
        parts.push(frame(i * 320, 0, 300, 760, t, bg));
        parts.push(note(i * 320 + 30, 40, i === 0 ? 'Tarea nueva' : '', ['#fff9b1', '#ffd94d', '#6cd68a'][i], 240, 120));
      });
      place(parts, 'Kanban');
    },
  },
  {
    id: 'doc', name: 'Documento', desc: 'Ordená tus ideas en un texto largo', icon: 'file-text', color: '#2563eb',
    build: () => place([
      frame(0, 0, 794, 1123, 'Documento'),
      title(60, 60, 'Título', 32, 674),
      text(60, 130, 'Escribí acá. Doble clic para editar; Ctrl+B negrita, Ctrl+I cursiva.\n\nCada párrafo se puede separar en otro texto y moverlo por el tablero.', 674),
    ], 'Documento'),
  },
  {
    id: 'slides', name: 'Diapositivas', desc: 'Marcos 16:9 para presentar con ▶', icon: 'slides', color: '#dc2626',
    build: () => {
      const parts: Part[] = [];
      for (let i = 0; i < 3; i++) {
        parts.push(frame(i * 1040, 0, 960, 540, `Diapositiva ${i + 1}`));
        parts.push(title(i * 1040 + 60, 60, i ? `Tema ${i}` : 'Título de la presentación', 40, 840));
      }
      place(parts, 'Diapositivas');
    },
  },
];

export const TEMPLATES: Template[] = [
  {
    id: 'brainstorm', name: 'Lluvia de ideas', desc: 'Tema central y notas alrededor', icon: 'sparkles', color: '#f59e0b',
    build: () => {
      const parts: Part[] = [box(0, 0, 260, 140, 'Tema', '#ffd94d', 'ellipse', 'c')];
      const colors = ['#fff9b1', '#a6ccf5', '#ffcce6', '#d1f19b', '#8fdcf5', '#ffb27a'];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        parts.push({ ...note(130 + Math.cos(a) * 380 - 90, 70 + Math.sin(a) * 300 - 90, '', colors[i]), key: 'n' + i });
        parts.push(arrow('c', 'n' + i));
      }
      place(parts, 'Lluvia de ideas');
    },
  },
  {
    id: 'retro', name: 'Retrospectiva', desc: 'Qué salió bien, qué mejorar, acciones', icon: 'columns', color: '#8b5cf6',
    build: () => place([
      title(0, -70, 'Retrospectiva', 32),
      frame(0, 0, 360, 600, '😀 Salió bien', '#eaf7e4'), frame(390, 0, 360, 600, '🤔 A mejorar', '#fde9ef'), frame(780, 0, 360, 600, '🚀 Acciones', '#eaf5fd'),
      note(30, 40, '', '#6cd68a'), note(420, 40, '', '#ff9d9d'), note(810, 40, '', '#7ab4ff'),
    ], 'Retrospectiva'),
  },
  {
    id: 'mindmap', name: 'Mapa mental', desc: 'Ramas desde una idea central', icon: 'diagram', color: '#0ea5e9',
    build: () => {
      const parts: Part[] = [box(0, 0, 220, 80, 'Idea central', '#c6dcff', 'round', 'c')];
      ['Rama 1', 'Rama 2', 'Rama 3', 'Rama 4'].forEach((t, i) => {
        const left = i >= 2;
        parts.push(box(left ? -380 : 400, -150 + (i % 2) * 230, 180, 60, t, '#ffffff', 'round', 'r' + i));
        parts.push({ ...arrow('c', 'r' + i, 'curve'), endCap: 'none' });
      });
      place(parts, 'Mapa mental');
    },
  },
  {
    id: 'cornell', name: 'Apuntes Cornell', desc: 'Notas de clase: claves, apuntes y resumen', icon: 'note', color: '#2563eb',
    build: () => place([
      frame(0, 0, 900, 1100, 'Apuntes'),
      title(40, 30, 'Materia — Tema — Fecha', 24, 820),
      { ...box(40, 100, 240, 760, 'Preguntas / palabras clave', '#f2f3f5'), valign: 'top', align: 'left', strokeWidth: 1 },
      { ...box(300, 100, 560, 760, 'Apuntes de la clase', '#ffffff'), valign: 'top', align: 'left', strokeWidth: 1 },
      { ...box(40, 880, 820, 180, 'Resumen en 3 líneas', '#fef8e2'), valign: 'top', align: 'left', strokeWidth: 1 },
    ], 'Apuntes Cornell'),
  },
  {
    id: 'week', name: 'Semana', desc: 'Plan de lunes a domingo', icon: 'timeline', color: '#16a34a',
    build: () => {
      const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
      place(days.flatMap((d, i) => [frame(i * 250, 0, 230, 700, d, i > 4 ? '#eaf5fd' : '#ffffff'), note(i * 250 + 25, 30, '', '#fff9b1', 180, 120)]), 'Semana');
    },
  },
  {
    id: 'swot', name: 'FODA', desc: 'Fortalezas, oportunidades, debilidades, amenazas', icon: 'table', color: '#e36b19',
    build: () => place([
      frame(0, 0, 500, 400, 'Fortalezas', '#eaf7e4'), frame(530, 0, 500, 400, 'Oportunidades', '#eaf5fd'),
      frame(0, 430, 500, 400, 'Debilidades', '#fde9ef'), frame(530, 430, 500, 400, 'Amenazas', '#fef8e2'),
    ], 'FODA'),
  },
  ...FORMATS,
];
