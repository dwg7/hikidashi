// 依存なしで、1 ファイルの dist/index.html を作る: node build.js
const fs = require('node:fs');
const read = (p) => fs.readFileSync(`${__dirname}/${p}`, 'utf8');
const PARTS = ['pulse', 'intent', 'frame', 'range', 'spread', 'layout', 'span', 'inset', 'mvt', 'archive', 'road', 'base', 'view', 'lead', 'rule', 'app'];
let html = read('src/index.html');
// MapLibre は ES モジュールだけで配られる。中身は変えず、書き出しの一覧を読んで、部品が使う maplibregl という名前につなぐ
function bridge(text) {
  const list = text.match(/export\{([^}]*)\};\s*(?:\/\/# sourceMappingURL=.*\s*)?$/);
  if (!list) throw new Error('maplibre-gl.mjs の書き出しの一覧が読めません');
  return `${text}\n;globalThis.maplibregl = {${list[1].split(',').map((p) => { const [from, to] = p.trim().split(' as '); return `${to ?? from}: ${from}`; }).join(', ')}};`;
}
// ワーカーは、ただのスクリプトとして動かす（理由は src/base.js の serve）。その形では export を書けないので、最後の一つだけ外す
function plain(text) {
  const out = text.replace(/export\{\w+ as default\};/, '');
  if (out === text || /\bimport\.meta\b/.test(out)) throw new Error('maplibre-gl-worker.mjs の形が変わりました');
  return `"use strict";\n${out}`;
}
for (const [mark, text] of [['VENDOR_CSS', read('vendor/maplibre-gl.css')], ['CSS', read('src/style.css')], ['VENDOR_WORKER', plain(read('vendor/maplibre-gl-worker.mjs'))], ['VENDOR_MAP', bridge(read('vendor/maplibre-gl.mjs'))], ['VENDOR_JS', ['maplibre-gl-scale-hash', 'maplibre-gl-scale-denominator-control'].map((p) => read(`vendor/${p}.js`)).join('\n;')], ['PARTS', PARTS.map((p) => read(`src/${p}.js`)).join('\n')]]) {
  if (/<\/(script|style)|<!--/i.test(text)) throw new Error(`${mark} に閉じタグがあります`);
  html = html.replace(`/*${mark}*/`, () => text.replace(/^\/\/# sourceMappingURL=.*$/gm, ''));
}
fs.mkdirSync(`${__dirname}/dist`, { recursive: true });
fs.writeFileSync(`${__dirname}/dist/index.html`, html);

// 試し用のリンク集。元は test/links.js
const safe = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const rows = require('./test/links.js').map((g) => `<h2>${safe(g.group)}</h2>\n<p>${safe(g.lead)}</p>\n<ul>\n${g.links.map((l) => `<li><a href="../${safe(encodeURI(l.hash))}">${safe(l.name)}</a><p><b>見る所</b>${safe(l.look)}</p><p><b>合格</b>${safe(l.pass)}</p></li>`).join('\n')}\n</ul>`).join('\n');
fs.mkdirSync(`${__dirname}/dist/test-links`, { recursive: true });
fs.writeFileSync(`${__dirname}/dist/test-links/index.html`, `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>hikidashi を試すリンク集</title>
<style>
body { margin: 0 auto; max-width: 44em; padding: 20px 16px 60px; font: 16px/1.6 "Hiragino Sans", "BIZ UDPGothic", "Noto Sans JP", "Yu Gothic UI", Meiryo, sans-serif; color: #111; background: #fff; }
h1 { font-size: 24px; line-height: 1.35; } h2 { font-size: 19px; margin: 36px 0 4px; } p { margin: 6px 0; }
ul { list-style: none; margin: 10px 0; padding: 0; } li { border-top: 1px solid #bbb; padding: 4px 0 12px; }
a { color: #1d3f8f; } li a { display: block; padding: 10px 0 6px; font-size: 18px; font-weight: 700; } li p { margin: 2px 0; font-size: 15px; padding-left: 4.5em; text-indent: -4.5em; } li b { display: inline-block; width: 4.5em; text-indent: 0; color: #555; }
</style>
</head>
<body>
<h1>hikidashi を試すリンク集</h1>
<p>リンクを押すと図が開きます。速さと、混み合っても正しく読めるかを確かめるためのものです。どれも試験用で、<b>資料には使えません</b>。能登の図は石川県の第9報の文字を元にし、そのほかの地点と内容は架空です。</p>
<p>図の並びは、画面の大きさで変わります。パソコンとスマートフォンの両方で開いてください。</p>
${rows}
<p><a href="../">hikidashi の最初のページ</a></p>
</body>
</html>
`);
