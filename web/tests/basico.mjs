// Escenario básico: interfaz vacía, nota, forma, conector, texto, deshacer.
const S = process.env.SHOTS ?? '/tmp';
export default async function (t) {
  await t.shot(`${S}/01-vacio.png`);
  // doble clic en el vacío → nota en edición
  await t.dblclick(700, 400);
  await t.type('Comprar tiza y borrador');
  await t.key('Escape');
  await t.click(1100, 600); // deseleccionar
  let n = await t.eval('tiza.board.all().length');
  if (n !== 1) throw new Error('se esperaba 1 nota, hay ' + n);
  // rectángulo con R y arrastre
  await t.key('r', { text: 'r' });
  await t.drag([[1000, 300], [1100, 350], [1200, 420]]);
  // texto dentro de la forma: escribir con la forma seleccionada
  await t.key('h', { text: 'h' });
  await t.type('ola');
  await t.key('Escape');
  // conectar: seleccionar nota y arrastrar el punto azul derecho hasta la forma
  await t.click(700, 400);
  const dot = await t.eval(`(() => { const e = tiza.board.all().find(e => e.type==='sticky'); const [x1,y1] = tiza.toScreen(e.x+e.w, e.y+e.h/2); return [x1+16, y1]; })()`);
  await t.drag([dot, [900, 380], [1100, 360]]);
  const lines = await t.eval(`tiza.board.all().filter(e => e.type==='line').map(e => [!!e.from, !!e.to])`);
  if (JSON.stringify(lines) !== '[[true,true]]') throw new Error('conector mal: ' + JSON.stringify(lines));
  await t.click(1300, 700);
  await t.shot(`${S}/02-nota-forma-conector.png`);
  // mover la nota: la línea la sigue
  await t.drag([[700, 400], [650, 550], [600, 600]]);
  await t.click(1300, 750);
  await t.shot(`${S}/03-movido.png`);
  // deshacer el movimiento en un solo paso
  const before = await t.eval(`tiza.board.all().find(e => e.type==='sticky').y`);
  await t.key('z', { modifiers: 2 });
  const after = await t.eval(`tiza.board.all().find(e => e.type==='sticky').y`);
  console.log('y antes de deshacer', before, 'después', after);
  const texts = await t.eval(`tiza.board.all().map(e => e.type + ':' + (e.text ?? ''))`);
  console.log(JSON.stringify(texts));
}
