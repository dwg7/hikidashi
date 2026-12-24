// 依存なしで、1 ファイルの dist/index.html を作る: node build.js
const fs = require('node:fs');
const read = (p) => fs.readFileSync(`${__dirname}/${p}`, 'utf8');
const PARTS = ['pulse', 'intent', 'frame', 'range', 'spread', 'layout', 'span', 'inset', 'base', 'view', 'lead', 'app'];
let html = read('src/index.html');
for (const [mark, text] of [['VENDOR_CSS', read('vendor/maplibre-gl.css')], ['CSS', read('src/style.css')], ['VENDOR_JS', read('vendor/maplibre-gl.js')], ['PARTS', PARTS.map((p) => read(`src/${p}.js`)).join('\n')]]) {
  if (/<\/(script|style)/i.test(text)) throw new Error(`${mark} に閉じタグがあります`);
  html = html.replace(`/*${mark}*/`, () => text.replace(/^\/\/# sourceMappingURL=.*$/m, ''));
}
fs.mkdirSync(`${__dirname}/dist`, { recursive: true });
fs.writeFileSync(`${__dirname}/dist/index.html`, html);
