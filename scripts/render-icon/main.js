// one-off: render the icon SVG at each Windows icon size and pack build/icon.ico (+ icon.png)
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const [svgPath, outDir] = process.argv.slice(-2);
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const svgText = fs.readFileSync(svgPath, 'utf8');

function render(size) {
  return new Promise((resolve) => {
    const win = new BrowserWindow({ width: size, height: size, show: false, frame: false, transparent: true,
      useContentSize: true, webPreferences: { offscreen: true, zoomFactor: 1 } });
    win.webContents.on('paint', (e, dirty, image) => {
      if (image.isEmpty()) return;
      const png = image.resize({ width: size, height: size, quality: 'best' }).toPNG();
      win.destroy();
      resolve(png);
    });
    const svg = svgText.replace('<svg ', `<svg width="${size}" height="${size}" `);
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      `<html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`));
  });
}

function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, png }, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, o); head.writeUInt8(size >= 256 ? 0 : size, o + 1);
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(png.length, o + 8); head.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.png)]);
}

app.on("window-all-closed", () => {}); // keep running between renders
process.on("unhandledRejection", (e) => { console.error("ERR", e); app.exit(1); });
app.whenReady().then(async () => { console.log("ready");
  const pngs = [];
  // draw once at full size and scale down: tiny windows get clamped by Windows and leave empty margins
  const full = nativeImage.createFromBuffer(await render(512));
  for (const size of SIZES) pngs.push({ size, png: full.resize({ width: size, height: size, quality: "best" }).toPNG() });
  fs.writeFileSync(outDir + '/icon.ico', ico(pngs));
  fs.writeFileSync(outDir + '/icon.png', await render(512));
  for (const s of [16, 32, 256]) fs.writeFileSync(outDir + `/../.icon-check-${s}.png`, pngs.find((p) => p.size === s).png);
  app.quit();
});
