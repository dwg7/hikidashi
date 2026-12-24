// 画面の試験: 壊れた配信元や、窓の大きさの変更で、間違った図や欠けた図を見せないこと。
// playwright-core と Chrome があるときだけ動く: npm i --no-save playwright-core && CHROME=/usr/bin/google-chrome node --test
const { test, before, after } = require('node:test'), a = require('node:assert/strict'), zlib = require('node:zlib'), fs = require('node:fs'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright-core')); } catch { /* なければ飛ばす */ }
const skip = !chromium || !process.env.CHROME ? 'playwright-core と CHROME がない' : false;

const png = (size, [r, g, b]) => {
  const part = (type, data) => { const d = Buffer.concat([Buffer.from(type), data]), o = Buffer.alloc(8 + d.length); o.writeUInt32BE(data.length); d.copy(o, 4); o.writeUInt32BE(zlib.crc32(d), 4 + d.length); return o; };
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(size).fill([r, g, b]).flat())]), head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', zlib.deflateSync(Buffer.concat(Array(size).fill(row)))), part('IEND', Buffer.alloc(0))]);
};
const MAP = png(256, [230, 235, 215]), HEIGHT = png(512, [129, 0, 0]); // 標高 256m の平地
const HTML = ['../dist/index.html', '../index.html'].map((p) => path.join(__dirname, p)).filter(fs.existsSync).map((p) => fs.readFileSync(p))[0]; // node build.js で作った物
const HEAD = '#試験の図/令和6年1月3日15時/架空の報告/試験(位置は仮の値)/';
const ROWS = '甲町@37.40,136.93:通行止め/乙町@37.45,137.07:孤立約30人/丙町@37.50,137.18:通行止め';
let chrome;
before(async () => { if (!skip) chrome = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); });
after(() => chrome?.close());

// sheet, height: 配信元の振る舞い。(z, x, y, 何回目) から HTTP の番号を返す
async function open(hash, { sheet = () => 200, height = () => 200, size = [1200, 850] } = {}) {
  const page = await chrome.newPage({ viewport: { width: size[0], height: size[1] } }), seen = {};
  await page.route('**/*', (route) => {
    const url = route.request().url(); if (url.startsWith('https://hikidashi.test/')) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: HTML });
    const n = seen[url] = (seen[url] ?? 0) + 1, [z, x, y] = url.replace(/\.\w+$/, '').split('/').slice(-3).map(Number), high = url.includes('mapterhorn'), status = (high ? height : sheet)(z, x, y, n);
    route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'image/png', body: status === 200 ? (high ? HEIGHT : MAP) : '' });
  });
  await page.goto('https://hikidashi.test/' + hash); await settled(page); return Object.assign(page, { seen });
}
const settled = (page) => page.waitForFunction(() => (window.core && document.querySelector('#map.ready')) || !document.getElementById('page').hidden, null, { timeout: 45000 });
const said = (page) => page.evaluate(() => (document.getElementById('page').hidden ? '' : document.getElementById('page').innerText));
const note = (page) => page.evaluate(() => document.getElementById('note').textContent);
// 印の絵と、地図の上の本当の位置との、いちばん大きなずれ
const drift = (page) => page.evaluate(() => { const box = document.getElementById('map').getBoundingClientRect(), g = [...document.querySelectorAll('#lead > g:nth-of-type(2) > g')]; return Math.max(...core.want.items.filter((i) => !i.off).flatMap((i) => i.points).map((p, n) => { const q = core.view.map.project([p.lon, p.lat]), m = g[n].getCTM(), o = document.getElementById('lead').getBoundingClientRect(); return Math.hypot(q.x + box.x - m.e - o.x, q.y + box.y - m.f - o.y); })); });
const opts = { skip, concurrency: false };

test('窓を広げている間は図を隠し、組み直した後は印と地図が合う', opts, async () => {
  const p = await open(HEAD + ROWS); a.ok(await drift(p) < 1.5);
  await p.setViewportSize({ width: 1600, height: 900 });
  await p.waitForFunction(() => document.querySelector('#field.stale') && getComputedStyle(document.getElementById('lead')).visibility === 'hidden', null, { polling: 5, timeout: 3000 });
  await p.waitForFunction(() => window.core?.frame.size.w > 1500 && document.querySelector('#map.ready') && !document.querySelector('#field.stale'), null, { timeout: 45000 });
  a.ok(await drift(p) < 1.5); a.equal(await p.evaluate(() => core.frame.size.w), await p.evaluate(() => document.getElementById('map').clientWidth)); await p.close();
});
test('地形図が一時的に欠けたら取り直し、取れないままなら図を出さない', opts, async () => {
  const good = await open(HEAD + ROWS), bent = await open(HEAD + ROWS, { sheet: (z, x, y, n) => (n === 1 && (x + y) % 3 === 0 ? 503 : 200) });
  a.equal(await said(bent), ''); a.deepEqual(await bent.evaluate(() => core.plan.boxes), await good.evaluate(() => core.plan.boxes)); a.doesNotMatch(await note(good), /白い所/);
  const lost = await open(HEAD + ROWS, { sheet: (z, x, y) => ((x + y) % 3 ? 200 : 503) }); a.match(await said(lost), /一部を、配信元から取得できません/); a.equal(await lost.isVisible('#figure'), false);
  await Promise.all([good, bent, lost].map((p) => p.close()));
});
test('もともと画像のない範囲があれば、図の下に書く', opts, async () => {
  const p = await open(HEAD + ROWS, { sheet: (z, x, y) => ((x + y) % 3 ? 200 : 404) }); a.equal(await said(p), ''); a.match(await note(p), /白い所は、配信元に画像がない/); await p.close();
});
test('写真が取れないままなら、図を出さない', opts, async () => {
  const p = await open(HEAD + '写真/' + ROWS, { sheet: (z) => (z >= 14 ? 503 : 200) }); a.match(await said(p), /取得できません/); await p.close();
});
test('標高が止まっていても図は出る。立体は、理由を出して開かない', opts, async () => {
  const p = await open(HEAD + ROWS, { height: () => 503 }); a.equal(await said(p), ''); a.equal(Object.keys(p.seen).some((u) => u.includes('mapterhorn')), false, '平らな図では標高を読まない');
  a.equal(await p.evaluate(() => core.raise()), false); a.equal(await p.evaluate(() => core.k), 0); a.match(await p.textContent('#solid'), /標高を取得できず/); a.ok(await drift(p) < 1.5); await p.close();
});
test('立体にして戻ると、同じ図になる', opts, async () => {
  const p = await open(HEAD + ROWS, { size: [800, 600] }), look = () => p.evaluate(() => [document.querySelector('#map canvas').toDataURL(), document.getElementById('lead').innerHTML]), before = await look();
  a.equal(await p.evaluate(() => core.raise(0.2)), true); a.equal(await p.evaluate(() => core.k), 1); await p.evaluate(() => core.settle(0.2));
  await p.waitForTimeout(1500); a.ok(await drift(p) < 1.5); const again = await look(); a.ok(before[0] === again[0], '地図の絵'); a.equal(again[1], before[1]); await p.close();
});
test('置けない件を足しても、図は残り、置けない件の名前が出る', opts, async () => {
  const p = await open(HEAD + ROWS + '/追加/' + '長'.repeat(120) + '@37.46,137.10:通行止め'); a.equal(await said(p), ''); a.match(await note(p), /ほか1件は文字を置けません/); await p.close();
});
test('広すぎる範囲は、理由を出して止める', opts, async () => {
  const p = await open(HEAD + '北@45.5,141.9:孤立/南@24.3,124.2:孤立', { size: [1200, 600] }); a.match(await said(p), /範囲が広すぎて/); await p.close();
  const q = await open(HEAD + '札幌@43.06,141.35:孤立/東京@35.68,139.76:孤立/鹿児島@31.60,130.56:孤立'); a.equal(await said(q), '');
  a.ok(await q.evaluate(() => core.want.items.flatMap((i) => i.points).map(core.frame.toScreen).every((s) => s.x > 0 && s.y > 0 && s.x < core.frame.size.w && s.y < core.frame.size.h))); await q.close();
});
