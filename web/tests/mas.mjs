// Plantillas, texto, redimensionar, persistencia, exportar PDF y rendimiento.
const S = process.env.SHOTS ?? '/tmp';
export default async function (t) {
  // plantilla Kanban desde Formatos
  await t.click(36, 252);
  await t.shot(`${S}/20-formatos.png`);
  await t.eval(`[...document.querySelectorAll('.menu-item')].find(b => b.textContent.includes('Kanban')).click()`);
  await t.wait(200);
  await t.shot(`${S}/21-kanban.png`);
  // texto con T
  await t.key('Escape');
  await t.click(1300, 800);
  await t.key('t', { text: 't' });
  await t.click(1200, 150);
  await t.type('Un texto bastante largo para ver si se acomoda en varias líneas');
  await t.key('Escape');
  const txt = await t.eval(`(() => { const e = tiza.board.all().find(e => e.type==='text'); return e && [Math.round(e.w), Math.round(e.h)]; })()`);
  console.log('texto w,h', JSON.stringify(txt));
  // persistencia: esperar el guardado y recargar
  await t.wait(1200);
  const n1 = await t.eval('tiza.board.all().length');
  await t.send('Page.reload');
  await t.wait(1800);
  const n2 = await t.eval('tiza.board.all().length');
  console.log('elementos antes/después de recargar', n1, n2);
  if (n1 !== n2) throw new Error('no persistió');
  // exportar PDF: interceptar la descarga contando bytes
  const pdf = await t.eval(`(async () => {
    const { } = {};
    let size = 0;
    const orig = URL.createObjectURL;
    URL.createObjectURL = (b) => { size = b.size; return orig(b); };
    document.querySelector('[data-tip="Exportar"]').click();
    await new Promise(r => setTimeout(r, 100));
    [...document.querySelectorAll('.menu-item')].find(b => b.textContent.includes('PDF')).click();
    await new Promise(r => setTimeout(r, 1500));
    return size;
  })()`);
  console.log('PDF bytes', pdf);
  // rendimiento: 5000 notas
  const ms = await t.eval(`(() => {
    tiza.board.transact(() => { for (let i = 0; i < 5000; i++) tiza.board.add({ type: 'sticky', x: (i % 70) * 220, y: 2000 + Math.floor(i / 70) * 220, w: 200, h: 200, fill: '#fff9b1', text: 'Nota ' + i }); });
    tiza.fitAll();
    return 0;
  })()`);
  void ms;
  const fps = await t.eval(`new Promise(ok => {
    let frames = 0; const t0 = performance.now();
    const step = () => { tiza.pan(3, 2); frames++; if (performance.now() - t0 < 2000) requestAnimationFrame(step); else ok(Math.round(frames / ((performance.now() - t0) / 1000))); };
    requestAnimationFrame(step);
  })`);
  const mem = await t.eval(`performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1`);
  console.log('5000 notas: fps (todo a la vista)', fps, 'heap MB', mem);
  await t.eval(`tiza.zoomTo(1)`);
  const fps2 = await t.eval(`new Promise(ok => {
    let frames = 0; const t0 = performance.now();
    const step = () => { tiza.pan(3, 2); frames++; if (performance.now() - t0 < 2000) requestAnimationFrame(step); else ok(Math.round(frames / ((performance.now() - t0) / 1000))); };
    requestAnimationFrame(step);
  })`);
  console.log('5000 notas: fps al 100%', fps2);
  await t.shot(`${S}/22-5000.png`);
}
