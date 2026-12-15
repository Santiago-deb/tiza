// Escena con todos los tipos de elemento, para comparar dibujos. Se ejecuta dentro de la página.
export const escena = `(async () => {
  const b = tiza.board, add = (e) => b.add(e);
  add({ type: 'frame', id: 'm1', x: 0, y: 0, w: 900, h: 600, fill: '#ffffff', text: 'Marco con un título bastante largo para recortar' });
  add({ type: 'frame', id: 'm2', x: 1000, y: 50, w: 240, h: 500, fill: '#2e2e2e', text: 'Oscuro' });
  add({ type: 'sticky', id: 'n1', x: 60, y: 60, w: 200, h: 200, fill: '#fff9b1', text: 'Comprar tiza y borrador' });
  add({ type: 'sticky', id: 'n2', x: 1050, y: 120, w: 160, h: 160, fill: '#1f1f1f', text: 'Nota negra' });
  const kinds = ['rect','round','ellipse','diamond','star','triangle','bubble','arrow','parallelogram','hexagon','pentagon','octagon','cross','cylinder','cloud','trapezoid'];
  kinds.forEach((shape, i) => add({ type: 'shape', id: 's' + i, shape, x: -700 + (i % 4) * 160, y: -100 + Math.floor(i / 4) * 150, w: 130, h: 110, fill: i % 3 ? 'transparent' : '#c6dcff', stroke: i % 2 ? '#1a1a1a' : '#e0301e', strokeWidth: 1 + (i % 5), strokeStyle: ['solid','dashed','dotted'][i % 3], text: i % 4 ? shape : '' }));
  add({ type: 'line', id: 'l1', x: 0, y: 0, w: 0, h: 0, from: 'n1', to: 's2', stroke: '#1a1a1a', strokeWidth: 3, endCap: 'arrow', text: 'conecta' });
  add({ type: 'line', id: 'l2', x: 0, y: 0, w: 0, h: 0, from: 'n1', to: 'n2', route: 'elbow', stroke: '#1a1a1a', strokeWidth: 8, endCap: 'arrow', startCap: 'dot' });
  add({ type: 'line', id: 'l3', x: 0, y: 0, w: 0, h: 0, pts: [-200, 620, 700, 820], route: 'curve', stroke: '#2d5db0', strokeWidth: 2, endCap: 'arrow', strokeStyle: 'dashed', text: 'una etiqueta más larga que la línea' });
  add({ type: 'text', id: 't1', x: 300, y: 80, w: 220, h: 60, text: 'Texto con varias palabras que ocupa más de un renglón', fontSize: 16 });
  add({ type: 'text', id: 't2', x: 300, y: 650, w: 260, h: 60, text: 'Subrayado y resaltado', fontSize: 24, underline: true, highlight: '#ffd94d', bold: true });
  add({ type: 'text', id: 't3', x: 20, y: 700, w: 200, h: 20, text: 'Más alto que su caja: tres renglones de texto seguidos, seguro', fontSize: 20, italic: true });
  add({ type: 'text', id: 't4', x: 620, y: 660, w: 160, h: 50, text: 'Con relleno', fill: '#adf0c7', stroke: '#0b7a32', strokeWidth: 2, align: 'center' });
  add({ type: 'emoji', id: 'e1', x: 560, y: 60, w: 64, h: 64, text: '👍' });
  add({ type: 'comment', id: 'c1', x: 820, y: 100, w: 1, h: 1, thread: JSON.stringify([{ author: 'Yo', text: 'hola', at: 1 }]) });
  let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 160; i++) { const pts = []; const n = 1 + Math.floor(rnd() * 25); for (let k = 0; k < n; k++) pts.push(Math.round(k * 5 + rnd() * 6), Math.round(20 + 20 * Math.sin(k * .7 + i)));
    add({ type: 'stroke', id: 'p' + i, x: -600 + rnd() * 1900, y: -200 + rnd() * 1100, ...((W, H) => ({ w: i % 5 ? W : W * 1.3, h: H, w0: W, h0: H }))(Math.max(1, ...pts.filter((_, k) => k % 2 === 0)), Math.max(1, ...pts.filter((_, k) => k % 2))), pts, stroke: ['#1a1a1a', '#e0301e', '#1a1a1a'][i % 3], strokeWidth: 1 + (i % 4) * 2, highlighter: i % 9 === 0 || undefined }); }
  const c = new OffscreenCanvas(80, 60), x = c.getContext('2d'); x.fillStyle = '#2ec56b'; x.fillRect(0, 0, 80, 60); x.fillStyle = '#fff'; x.fillRect(20, 15, 20, 30);
  const asset = b.addAsset(new Uint8Array(await (await c.convertToBlob()).arrayBuffer()));
  add({ type: 'image', id: 'i1', x: 400, y: 300, w: 160, h: 120, asset });
  tiza.select([]);
  b.undo.clear();
  return b.all().length;
})()`;
