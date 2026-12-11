// Menús, barra contextual y dibujo inteligente.
const S = process.env.SHOTS ?? '/tmp';
export default async function (t) {
  // nota seleccionada → barra contextual
  await t.dblclick(600, 450);
  await t.type('Idea');
  await t.key('Escape');
  await t.shot(`${S}/10-contextbar.png`);
  // paleta de notas
  await t.click(36, 340);
  await t.shot(`${S}/11-notas.png`);
  await t.key('Escape');
  // formas
  await t.click(36, 428);
  await t.shot(`${S}/12-formas.png`);
  await t.key('Escape');
  // lápiz y dibujo inteligente: un círculo a mano
  await t.click(36, 472);
  await t.shot(`${S}/13-lapiz.png`);
  await t.eval(`tiza.setTool('smart')`);
  const pts = [];
  for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI * 2.05; pts.push([1050 + Math.cos(a) * (110 + Math.sin(i) * 4), 450 + Math.sin(a) * (100 + Math.cos(i * 1.3) * 4)]); }
  await t.drag(pts);
  // una línea temblorosa
  const line = [];
  for (let i = 0; i <= 40; i++) line.push([900 + i * 8, 700 + Math.sin(i) * 2.5]);
  await t.drag(line);
  // un garabato que queda libre
  const sc = [];
  for (let i = 0; i <= 50; i++) sc.push([1250 + i * 4, 250 + Math.sin(i / 3) * 40 + (i % 7) * 3]);
  await t.drag(sc);
  await t.wait(300);
  const kinds = await t.eval(`tiza.board.all().map(e => e.type + (e.shape ? ':' + e.shape : ''))`);
  console.log('elementos', JSON.stringify(kinds));
  await t.eval(`tiza.setTool('select')`);
  await t.shot(`${S}/14-inteligente.png`);
  // menú del tablero → Ver
  await t.click(342, 36);
  await t.mouse('mouseMoved', 420, 162);
  await t.wait(200);
  await t.shot(`${S}/15-menu-ver.png`);
  await t.key('Escape');
  // zoom ▾
  await t.click(1521, 864);
  await t.shot(`${S}/16-zoom.png`);
  await t.key('Escape');
  // atajos
  await t.eval(`document.querySelector('[data-tip="Ayuda"]').click()`);
  await t.wait(100);
  await t.eval(`[...document.querySelectorAll('.menu-item')].find(b => b.textContent.includes('Atajos')).click()`);
  await t.shot(`${S}/17-atajos.png`);
}
