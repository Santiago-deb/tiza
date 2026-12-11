// Pegar una imagen transparente enorme, una lista de texto y re-pegar elementos copiados.
const S = process.env.SHOTS ?? '/tmp';
export default async function (t) {
  await t.mouse('mouseMoved', 800, 450, { buttons: 0 });
  const r = await t.eval(`(async () => {
    const c = document.createElement('canvas'); c.width = 4000; c.height = 3000;
    const x = c.getContext('2d'); x.fillStyle = '#e0301e'; x.beginPath(); x.arc(2000, 1500, 1400, 0, 7); x.fill();
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'circulo.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
    await new Promise(r => setTimeout(r, 1500));
    const img = tiza.board.all().find(e => e.type === 'image');
    return { original: blob.size, guardado: tiza.board.assets.get(img.asset).length, w: Math.round(img.w) };
  })()`);
  console.log('imagen', JSON.stringify(r));
  const n = await t.eval(`(async () => {
    const dt = new DataTransfer(); dt.setData('text/plain', 'Leche\\nPan\\nTiza\\nCafé');
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
    await new Promise(r => setTimeout(r, 300));
    return tiza.board.all().filter(e => e.type === 'sticky').map(e => e.text);
  })()`);
  console.log('lista → notas', JSON.stringify(n));
  await t.key('Escape');
  await t.click(1500, 800);
  await t.shot(`${S}/30-pegar.png`);
}
