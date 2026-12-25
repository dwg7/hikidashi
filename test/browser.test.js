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
const ROWS = '甲町@37.400,136.930:通行止め/乙町@37.450,137.070:孤立約30人/丙町@37.500,137.180:通行止め/以上';
let chrome;
before(async () => { if (!skip) chrome = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); });
after(() => chrome?.close());

// book: 道の線を束ねた物。なければ、配信元が止まっている
// sheet, height: 配信元の振る舞い。(z, x, y, 何回目) から HTTP の番号を返す
async function open(hash, { sheet = () => 200, height = () => 200, size = [1200, 850], land = HEIGHT, book = null, phone = null, before = null, html = HTML } = {}) {
  const page = await chrome.newPage({ viewport: { width: size[0], height: size[1] }, ...(phone && { screen: phone, isMobile: true, hasTouch: true }) }), seen = {}; if (before) await page.addInitScript(before);
  await page.route('**/*', (route) => {
    const url = route.request().url(); if (url.endsWith('.pmtiles')) { seen[url] = (seen[url] ?? 0) + 1; const [, from, to] = /(\d+)-(\d+)/.exec(route.request().headers().range); return book ? route.fulfill({ status: 206, headers: { 'access-control-allow-origin': '*' }, body: book.subarray(Number(from), Number(to) + 1) }) : route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: '' }); }
    if (url.startsWith('https://hikidashi.test/')) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    const n = seen[url] = (seen[url] ?? 0) + 1, [z, x, y] = url.replace(/\.\w+$/, '').split('/').slice(-3).map(Number), high = url.includes('mapterhorn'), status = (high ? height : sheet)(z, x, y, n);
    route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'image/png', body: status === 200 ? (high ? land : MAP) : '' });
  });
  await page.goto('https://hikidashi.test/' + hash); await settled(page); return Object.assign(page, { seen });
}
const LINKS = require('./links.js');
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
  await p.waitForFunction(() => window.core?.frame.size.w > 1200 && document.querySelector('#map.ready') && !document.querySelector('#field.stale'), null, { timeout: 45000 });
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
  const p = await open(HEAD + ROWS.replace('/以上', '/追加/' + '長'.repeat(120) + '@37.460,137.100:通行止め/以上')); a.equal(await said(p), ''); a.match(await note(p), /ほか1件は文字を置けません/); await p.close();
});
test('広すぎる範囲は、理由を出して止める', opts, async () => {
  const p = await open(HEAD + '北@45.500,141.900:孤立/南@24.300,124.200:孤立', { size: [1200, 600] }); a.match(await said(p), /範囲が広すぎて/); await p.close();
  const q = await open(HEAD + '札幌@43.060,141.350:孤立/東京@35.680,139.760:孤立/鹿児島@31.600,130.560:孤立'); a.equal(await said(q), '');
  a.ok(await q.evaluate(() => core.want.items.flatMap((i) => i.points).map(core.frame.toScreen).every((s) => s.x > 0 && s.y > 0 && s.x < core.frame.size.w && s.y < core.frame.size.h))); await q.close();
});
test('終わりの印がないリンクは、開くが、写す範囲の外で知らせる', opts, async () => {
  const p = await open(HEAD + ROWS.replace('通行止め/以上', '通行止め2')), q = await open(HEAD + ROWS), tail = (v) => v.locator('#tail');
  a.match(await tail(p).textContent(), /最後の件「丙町 通行止め2」/); a.ok((await tail(p).boundingBox()).y >= (await p.locator('#source').boundingBox()).y + (await p.locator('#source').boundingBox()).height); a.doesNotMatch(await tail(q).textContent(), /以上/); a.match(await tail(q).textContent(), /確かめていません/); await p.close(); await q.close();
});
test('地形図も写真も、一枚も取れなければ止める', opts, async () => {
  const p = await open(HEAD + ROWS, { sheet: () => 404 }); a.match(await said(p), /一枚も取得できません/); await p.close();
});
test('重なる印を離して描き、図の下に書く', opts, async () => {
  const p = await open(HEAD + '甲町@37.4000,136.9300:通行止め/乙町@37.4001,136.9301:孤立8人/丙町@37.500,137.180:通行止め/以上');
  const at = await p.evaluate(() => [...document.querySelectorAll('#lead > g:nth-of-type(2) > g')].map((e) => { const m = e.getCTM(); return [m.e, m.f]; }));
  a.ok(Math.hypot(at[0][0] - at[1][0], at[0][1] - at[1][1]) > 12); a.ok(await drift(p) < 12); a.match(await note(p), /離して描いています。/); await p.close();
});
test('標高の高い土地でも、立体の印が地面の点に合う', opts, async () => {
  const p = await open(HEAD + ROWS, { land: png(512, [131, 132, 0]) }); await p.evaluate(() => core.raise(0.5)); await p.waitForTimeout(1500);
  a.equal(await p.evaluate(() => core.k), 1); a.ok(await drift(p) < 1.5, String(await drift(p))); await p.close();
});
test('立体の印の高さに、描く地面と同じ強調がかかる', opts, async () => {
  const p = await open(HEAD + ROWS); await p.evaluate(() => core.raise(0.2)); await p.waitForTimeout(1000);
  const [high, times] = await p.evaluate(() => { const q = core.want.items[0].points[0]; return [core.view.map.queryTerrainElevation([q.lon, q.lat]), core.view.times]; }); a.ok(times > 1); a.ok(Math.abs(high - 256 * times) < 1, `${high} と ${256 * times}`); await p.close();
});
test('WebGL2 が使えないブラウザでは、理由を出して止める', opts, async () => {
  const p = await open(HEAD + ROWS, { before: () => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...v) { return kind === 'webgl2' ? null : get.call(this, kind, ...v); }; } }); a.match(await said(p), /WebGL2）が使えません/); await p.close();
});
test('地図の部品を読めない古いブラウザでは、理由を出して止める', opts, async () => {
  const p = await open(HEAD + ROWS, { html: String(HTML).replace('<script type="module">', '<script type="module">@;') }); a.match(await said(p), /ブラウザは古く/); await p.close();
});
test('印刷とPDFでは、図全体が紙一枚に収まる', opts, async () => {
  const p = await open(HEAD + ROWS, { size: [1600, 900] });
  for (const paper of [{ width: 760, height: 1050 }, { width: 1050, height: 500 }]) {
    await p.emulateMedia({ media: 'print' }); await p.setViewportSize(paper); await p.waitForTimeout(600);
    const box = await p.evaluate(() => { const f = document.getElementById('figure').getBoundingClientRect(), s = document.getElementById('source').getBoundingClientRect(); return [f.left, f.right, f.top, Math.max(f.bottom, s.bottom), core.frame.size.w, document.getElementById('map').clientWidth]; });
    a.ok(box[0] >= 0 && box[1] <= paper.width + 1 && box[2] >= 0 && box[3] <= paper.height + 1, box.join()); a.equal(box[4], box[5]); a.ok(await drift(p) < 1.5 * 2); a.equal(await p.evaluate(() => getComputedStyle(document.getElementById('lead')).visibility), 'visible');
  }
  for (const landscape of [false, true]) { const pdf = (await p.pdf({ format: 'A4', landscape, margin: { top: '1cm', bottom: '1cm', left: '1cm', right: '1cm' } })).toString('latin1'); a.equal(pdf.match(/\/Type\s*\/Page\b/g).length, 1); a.match(pdf, /\/Subtype\s*\/Image/); if (process.env.SHOW) fs.writeFileSync(`/tmp/print-${landscape}.pdf`, pdf, 'latin1'); }
  await p.close();
});
test('密集して大きく動かした印には、本当の位置の点と線を付ける', opts, async () => {
  const p = await open(HEAD + Array.from({ length: 12 }, (_, i) => `町${i}@${(37.4 + 0.002 * (i % 4)).toFixed(3)},${(136.93 + 0.002 * (i >> 2)).toFixed(3)}:孤立`).join('/') + '/遠@43.060,141.350:通行止め/以上');
  const r = await p.evaluate(() => { const g = [...document.querySelectorAll('#lead > g')], c = [...g[2].children], boxes = core.plan.boxes.map((b, i) => ({ ...b })); return core.want.items.flatMap((it) => it.points).map((q, i) => { const m = core.frame.toScreen(q), at = g[1].children[i].getCTM(), o = g[1].getCTM(); return { moved: Math.hypot(at.e - o.e - m.x, at.f - o.f - m.y), shown: c[i].style.display !== 'none', off: Math.hypot(+c[i].getAttribute('cx') - m.x, +c[i].getAttribute('cy') - m.y), covered: boxes.some((b) => m.x > b.x && m.x < b.x + b.w && m.y > b.y && m.y < b.y + b.h) }; }); });
  a.ok(r.some((v) => v.moved > 15 && v.shown)); for (const v of r) { if (v.shown) { a.ok(v.off < 0.1); a.ok(!v.covered); } }
  a.match(await note(p), /小さな点が、本当の位置/); await p.close();
});
test('スマートフォンの横向きでは、題名から出典までが一画面に入り、縦向きでは図の余りを詰める', opts, async () => {
  const wide = await open(HEAD + ROWS, { size: [724, 331], phone: { width: 393, height: 852 } });
  const r = await wide.evaluate(() => { const of = (id) => document.getElementById(id).getBoundingClientRect(); return { h: innerHeight, page: document.documentElement.scrollHeight, bottoms: ['field', 'source', 'tail'].map((id) => of(id).bottom), left: of('title').left > of('field').right, ratio: core.frame.size.w / core.frame.size.h }; });
  a.ok(r.page <= r.h + 1); a.ok(r.bottoms.every((v) => v <= r.h)); a.ok(r.left); a.ok(r.ratio < 2.2); a.ok(await drift(wide) < 1.5); await wide.close();
  const tall = await open(HEAD + ROWS, { size: [393, 672], phone: { width: 393, height: 852 } });
  const f = await tall.evaluate(() => ({ ...core.frame.size, map: document.getElementById('map').clientHeight, missing: core.plan.missing.length })); a.ok(f.h <= 1.15 * f.w); a.equal(f.h, f.map); a.equal(f.missing, 0); a.ok(await drift(tall) < 1.5);
  // 縦で開いてから横へ回しても、全体が映る。その後も指で広げられる
  await tall.setViewportSize({ width: 724, height: 331 });
  await tall.waitForFunction(() => window.core?.frame.size.w > 700 && document.querySelector('#map.ready') && Math.abs(visualViewport.width - innerWidth) < 3, null, { timeout: 45000 });
  await tall.waitForTimeout(500); a.ok(await tall.evaluate(() => Math.abs(visualViewport.width - innerWidth) < 3 && !/maximum-scale=0/.test(document.querySelector('meta[name=viewport]').content))); await tall.close();
});
test('画面の描き直しが止まる裏の窓でも図ができ、待つ間は作っていると知らせる', opts, async () => {
  const p = await open(HEAD + ROWS, { before: () => {
    window.requestAnimationFrame = () => 0; const slow = window.setTimeout; window.setTimeout = (f, t, ...v) => slow(f, Math.max(1000, t ?? 0), ...v); // 裏の窓の決まりを真似る
    addEventListener('DOMContentLoaded', () => { window.told = getComputedStyle(document.getElementById('wait')).visibility + document.getElementById('wait').textContent; });
  } });
  a.equal(await p.evaluate(() => told), 'visible図を作っています'); a.equal(await p.evaluate(() => getComputedStyle(document.getElementById('wait')).visibility), 'hidden');
  a.ok(await p.evaluate(() => performance.now()) < 8000); a.ok(await drift(p) < 1.5); await p.close();
});

test('区間は両矢印で描き、1/5万以上の図には位置図を付ける。立体から戻っても同じ図になる', opts, async () => {
  const near = '甲町@37.4235,136.9930~37.4275,137.0060:通行止め/乙町@37.4241,136.9999:孤立約30人/', p = await open(HEAD + near + '以上'), svg = (q) => q.evaluate(() => document.getElementById('lead').innerHTML), first = await svg(p);
  a.equal(await p.evaluate(() => document.querySelectorAll('#lead polygon').length), 4); a.equal(await p.evaluate(() => document.querySelectorAll('#inset image').length), 1); a.match(await note(p), /両矢印は区間の両端/); a.match(await p.textContent('#source'), /淡色地図/);
  await p.evaluate(async () => { await core.raise(0.1); await core.settle(0.1); }); a.equal(await svg(p), first);
  // 足しても、前からある枠と矢印は動かない
  const more = await open(HEAD + near + '追加/丙町@37.4265,136.9960:通行止め/以上'); a.deepEqual(await more.evaluate(() => [core.plan.boxes.slice(0, 2), core.plan.ways[0]]), await p.evaluate(() => [core.plan.boxes, core.plan.ways[0]]));
  const plain = await open(HEAD + near + '以上', { sheet: (z) => (z === 9 ? 503 : 200) }); a.equal(await said(plain), ''); a.equal(await plain.evaluate(() => document.querySelectorAll('#inset').length), 0);
  const wide = await open(HEAD + ROWS); a.equal(await wide.evaluate(() => document.querySelectorAll('#inset').length), 0); await Promise.all([p, more, plain, wide].map((v) => v.close()));
});

for (const [where, how] of [['パソコン', {}], ['スマートフォンの縦', { size: [393, 672], phone: { width: 393, height: 852 } }]]) test(`試し用のリンク集が、${where}で書いたとおりになる`, opts, async () => {
  const same = {}; let last = null;
  for (const { name, hash, want } of LINKS.flatMap((g) => g.links)) {
    const p = await open(hash, how), stop = await said(p);
    if (want.stop) { a.match(stop, want.stop, name); await p.close(); continue; }
    a.equal(stop, '', name); a.match(await p.textContent('#tail'), /図ができるまで [\d.]+秒/); if (want.note) a.match(await note(p), want.note, name);
    const got = await p.evaluate(() => ({ scale: core.frame.scale, spans: core.plan.ways.filter(Boolean).length, inset: Boolean(core.plan.inset), lost: core.plan.missing.length, wide: core.frame.size.w, count: core.want.items.filter((i) => !i.off).length, off: core.want.items.map((i) => Boolean(i.off)), boxes: core.plan.boxes }));
    if (!want.lost) a.equal(got.lost, 0, name); if (want.count) a.equal(got.count, want.count, name); a.equal(got.spans, want.spans ?? 0, name);
    if ('inset' in want) a.equal(got.inset, want.inset, name); if (want.max) a.ok(got.scale <= want.max, name); if (want.min) a.ok(got.scale >= want.min, name);
    if (want.line) { a.match(await p.textContent('#plate'), /凡例.*通行止め/); a.ok(got.boxes.every((b) => !b || b.h < 0.04 * got.wide), name); }
    if (want.same) { same[want.same] ??= got.boxes; a.deepEqual(got.boxes, same[want.same], name); }
    if (want.keep) { const moved = last.boxes.flatMap((b, i) => (!got.off[i] && JSON.stringify(got.boxes[i]) !== JSON.stringify(b) ? [i + 1] : [])); a.ok(moved.length <= (how.phone ? 2 : 0), `${name}: 動いた枠の行 ${moved}`); }
    last = got; await p.close();
  }
});

test('図を拡大、縮小、移動しても、印は地図に合い、縮尺と件数が見ている範囲に合う。一押しで元の図に戻る', opts, async () => {
  const p = await open(HEAD + '甲町@37.400,136.930:通行止め:町名まで/乙町@37.450,137.070:孤立約30人/丙町@37.500,137.180:通行止め/以上'), calm = () => p.waitForTimeout(900);
  const all = () => p.evaluate(() => (document.getElementById('lead').innerHTML + document.getElementById('figure').innerText).replaceAll(' style=""', '')), text = (q) => p.textContent(q), first = await all(), url = p.url();
  const fits = async () => a.ok(await p.evaluate(() => Math.max(...core.want.items.map((it, i) => { const q = core.view.map.project([it.points[0].lon, it.points[0].lat]), r = core.now.real[i][0]; return Math.hypot(q.x - r.x, q.y - r.y); }))) < 0.5);
  await p.mouse.move(600, 400); await p.mouse.wheel(0, -200); await calm(); await fits(); a.match(await text('#scale'), /約1\//); a.ok(await p.getAttribute('.maplibregl-ctrl-scale-denominator', 'data-to'));
  await p.click('.maplibregl-ctrl-scale-denominator'); await calm(); const round = (await text('.maplibregl-ctrl-scale-denominator')).replace('1:', '1/'); a.match(round, /^1\/(1|2|25|5)0*(,0+)*$/); a.ok((await text('#scale')).includes(` ${round}（`) || (await text('#scale')).includes(`　${round}（`));
  await p.mouse.move(600, 400); await p.mouse.down(); await p.mouse.move(900, 300, { steps: 4 }); await p.mouse.up(); await calm(); await fits();
  await p.click('#more'); await p.click('#more'); await calm(); await fits(); a.match(await note(p), /全3件のうち、この範囲の\d件/); a.equal(p.url(), url, '住所の中身を書き換えない');
  await p.click('#home'); await calm(); a.equal(await all(), first); await fits();
  // 町名までの件は、20万分の1より拡大すると、代表の位置だと出る
  await p.evaluate(() => core.view.map.jumpTo({ center: [136.930, 37.400], zoom: core.frame.zoom + 1.5 })); await calm(); a.match(await text('#lead'), /町の代表の位置/); a.match(await note(p), /起きた場所そのものではありません/); await p.close();
});

test('縮小すると、札は1行と凡例に、下敷きと出典は淡色地図に変わり、戻すと元に戻る', opts, async () => {
  const p = await open(HEAD + ROWS), kinds = () => p.evaluate(() => document.getElementById('plate')?.textContent ?? ''), first = await p.textContent('#lead');
  a.equal(await kinds(), ''); for (let i = 0; i < 4; i++) await p.evaluate(() => core.rule.step(-1)); await p.waitForTimeout(900);
  a.match(await kinds(), /^全3件約?1\/[\d,]+\(幅15cmのとき\)凡例通行止め孤立$/); a.match(await p.textContent('#source'), /淡色地図。Shoreline data is derived from/); a.equal(await p.getAttribute('#source a', 'href'), 'https://maps.gsi.go.jp/development/ichiran.html'); a.ok(Object.keys(p.seen).some((u) => u.includes('/pale/'))); a.match(await p.textContent('#lead'), /孤立約30人/); a.equal((await p.textContent('#lead')).match(/通行止め/g).length, 1, '凡例にだけある');
  await p.evaluate(() => core.home()); a.equal(await p.textContent('#lead'), first); a.match(await p.textContent('#source'), /標準地図/); a.equal(await kinds(), ''); await p.close();
});
test('1行の札でも、二つ目からの状況は文字で残る', opts, async () => {
  const p = await open(HEAD + '甲町@37.000,136.000:孤立8人:通行止め/乙町@38.500,139.500:通行止め:孤立/以上'), text = await p.textContent('#lead'); a.match(await p.textContent('#plate'), /凡例通行止め孤立/); a.match(text, /孤立8人、通行止め/); a.match(text, /乙町孤立/); await p.close();
});
test('動かした後に下敷きが取れなければ、枠の中で断る。最初の図に戻すと消える', opts, async () => {
  const p = await open(HEAD + ROWS, { sheet: (z) => (z >= 9 ? 200 : 503) }), band = () => p.evaluate(() => document.getElementById('busy').hidden ? '' : document.getElementById('busy').textContent), z = await p.evaluate(() => core.view.map.getZoom());
  a.equal(await band(), ''); await p.evaluate(() => core.view.map.jumpTo({ zoom: 6 })); a.equal(await band(), '図を組んでいます');
  await p.waitForFunction(() => /使わないで/.test(document.getElementById('busy').textContent), null, { timeout: 20000 }); a.match(await note(p), /取得できていません/);
  await p.evaluate(() => core.home()); await p.waitForFunction(() => document.getElementById('busy').hidden, null, { timeout: 10000 }); a.doesNotMatch(await note(p), /取得できていません|白い所/); a.ok(Math.abs(await p.evaluate(() => core.view.map.getZoom()) - z) < 1e-6); await p.close();
});
test('下敷きが届くまで、枠の中に、組んでいる途中だと出す', opts, async () => {
  const p = await open(HEAD + ROWS); await p.route('**/std/**', async (r) => { await new Promise((d) => setTimeout(d, 1500)); r.fallback(); });
  await p.evaluate(() => core.rule.step(1)); await p.waitForTimeout(1000); a.equal(await p.isVisible('#busy'), true); await p.waitForFunction(() => document.getElementById('busy').hidden, null, { timeout: 15000 });
  a.equal(await p.evaluate(() => core.view.map.areTilesLoaded()), true); await p.close();
});
test('町名までの件がある図は、1/5万より大きくならず、理由が出る', opts, async () => {
  const p = await open(HEAD + ROWS.replace('通行止め/', '通行止め:町名まで/')); for (let i = 0; i < 8; i++) await p.evaluate(() => core.rule.step(1)); a.match(await p.textContent('#scale'), /1\/50,000/); a.equal(await p.isDisabled('#more'), true); a.match(await p.textContent('#limit'), /町名までの件があるため/); await p.close();
  const q = await open(HEAD + ROWS); for (let i = 0; i < 8; i++) await q.evaluate(() => core.rule.step(1)); a.ok(await q.evaluate(() => core.now.frame.scale) < 20000); await q.close();
});
test('動かした図の枠の中に、件数と縮尺が残る。区間が枠で切れたら「続く」と書く', opts, async () => {
  const p = await open(HEAD + '道@42.9000,143.1000~42.9400,143.2000:通行止め/甲町@42.9600,143.1200:孤立/以上'); a.equal(await p.evaluate(() => document.querySelectorAll('#plate').length), 0); a.doesNotMatch(await p.textContent('#lead'), /続く/);
  await p.evaluate(() => core.view.map.jumpTo({ center: [143.15, 42.92], zoom: core.view.map.getZoom() + 3 })); await p.waitForFunction(() => document.getElementById('busy').hidden, null, { timeout: 15000 });
  a.match(await p.textContent('#plate'), /全2件のうち1件約1\//); a.equal((await p.textContent('#lead')).match(/続く/g).length, 2); a.match(await note(p), /「続く」と書いた所/);
  await p.evaluate(() => core.home()); a.equal(await p.evaluate(() => document.querySelectorAll('#plate').length), 0); await p.close();
});
test('縮小して印が混み合ったら、枠の中で断る', opts, async () => {
  const p = await open(HEAD + Array.from({ length: 25 }, (_, i) => `町${i}@${(42.9 + 0.01 * (i % 5)).toFixed(3)},${(143.1 + 0.01 * Math.floor(i / 5)).toFixed(3)}:通行止め`).join('/') + '/以上'); await p.evaluate(() => core.view.map.jumpTo({ zoom: 6 }));
  await p.waitForFunction(() => /混み合って/.test(document.getElementById('busy').textContent), null, { timeout: 15000 }); await p.close();
});
test('写真のない縮尺で開いても、拡大すれば写真になり、断りも変わる', opts, async () => {
  const p = await open(HEAD + '写真/' + ROWS.replace('37.500,137.180', '43.500,142.180')); a.match(await note(p), /使える写真がない/); await p.evaluate(() => core.view.map.jumpTo({ center: [136.93, 37.4], zoom: 12 })); await p.waitForFunction(() => document.getElementById('busy').hidden, null, { timeout: 15000 });
  a.match(await note(p), /撮影時期/); a.ok(Object.keys(p.seen).some((u) => u.includes('seamlessphoto'))); await p.close();
});
test('添え書きは印のない隅へ移り、文字のない件が多ければ枠の中で断る', opts, async () => {
  const p = await open(LINKS.flatMap((g) => g.links).find((l) => l.name.startsWith('18件')).hash, { size: [1366, 768] }), go = async (lat, lon, scale) => { await p.evaluate(([lat, lon, scale]) => core.view.map.jumpTo({ center: [lon, lat], zoom: core.view.map.getZoom() - Math.log2(scale / core.now.frame.scale) }), [lat, lon, scale]); await p.waitForFunction(() => document.getElementById('busy').textContent !== '図を組んでいます', null, { timeout: 20000 }); };
  const seen = () => p.evaluate(() => { const o = document.getElementById('lead').getBoundingClientRect(), r = document.querySelector('#plate').getBoundingClientRect(), g = { x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height }, z = core.lead.sizes, S = core.now.spots.filter((_, i) => core.now.seen[i]).map((s) => s[0]); return { marks: S.filter((s) => s.x > g.x - 8 && s.x < g.x + g.w + 8 && s.y > g.y - 8 && s.y < g.y + g.h + 8).length, boxes: core.now.boxes.filter((b, i) => b && b.x < g.x + g.w && b.x + z[i].w > g.x && b.y < g.y + g.h && b.y + z[i].h > g.y).length, n: S.length, lost: core.now.lost.length, band: document.getElementById('busy').textContent }; });
  for (const at of [[37.3, 137.4, 500000], [37.43, 137.15, 100000], [37.38, 137.0, 200000], [37.5, 136.9, 200000], [37.45, 137.1, 300000]]) { await go(...at); const s = await seen(); a.equal(s.boxes, 0, at.join()); if (!s.band) { a.equal(s.marks, 0, at.join()); a.ok(s.lost <= Math.max(2, 0.2 * s.n), at.join()); } }
  await p.close();
});
test('動かした図を立体にすると、枠の中の縮尺を消し、範囲の外の印を出さず、欠けの断りを残す', opts, async () => {
  let bad = false; const p = await open(HEAD + ROWS, { sheet: (z, x, y) => (bad && (x + y) % 2 ? 503 : 200) }); await p.evaluate(() => core.view.map.jumpTo({ center: [136.95, 37.41], zoom: core.view.map.getZoom() + 1.5 })); await p.waitForFunction(() => document.getElementById('busy').hidden, null, { timeout: 15000 });
  a.match(await p.textContent('#plate'), /全3件のうち1件/); await p.evaluate(() => core.raise(0.1)); a.doesNotMatch(await p.textContent('#plate'), /1\//); a.match(await p.textContent('#plate'), /全3件のうち1件立体表示/);
  a.equal(await p.evaluate(() => [...document.querySelectorAll('#lead > g:nth-of-type(2) > g')].filter((g) => g.style.display !== 'none').length), 1);
  await p.evaluate(() => core.settle(0.1)); await p.waitForFunction(() => document.getElementById('busy').hidden, null, { timeout: 15000 }); a.match(await p.textContent('#plate'), /1\//);
  bad = true; await p.evaluate(() => { core.view.map.jumpTo({ zoom: 11.7, center: [137.1, 37.46] }); return core.raise(0.1); }); await p.waitForFunction(() => /使わないで/.test(document.getElementById('busy').textContent), null, { timeout: 30000 }); a.equal(await p.isVisible('#busy'), true); a.equal(await p.evaluate(() => core.k), 1); await p.close();
});
test('動かして印が四角書きに重なったら、枠の中で断る', opts, async () => {
  const p = await open(HEAD + ROWS), z = await p.evaluate(() => { const m = core.view.map, s = core.now.spots[1][0]; m.panBy([s.x - 60, s.y - 30], { animate: false }); return 1; }); a.equal(z, 1);
  await p.waitForFunction(() => /四角書きに重なって/.test(document.getElementById('busy').textContent), null, { timeout: 15000 }); await p.evaluate(() => core.home()); await p.waitForFunction(() => document.getElementById('busy').hidden, null, { timeout: 15000 }); await p.close();
});

const Tiles = require('./tiles.js'), BEND = [[42.900, 143.090], [42.900, 143.130], [42.930, 143.130], [42.930, 143.170]], SECTION = '国道900号甲~乙@42.9000,143.1000~42.9300,143.1600:通行止め/丙町@42.9150,143.1600:孤立約30人/以上';
test('区間: 道が一つに決まれば、折れ曲がった道に沿ってなぞる。動かしても立体でも地図に合い、戻すと元の図になる', opts, async () => {
  const p = await open(HEAD + SECTION, { book: Tiles.bundle(Tiles.cut([{ kind: '国道', line: BEND }])) }), all = () => p.evaluate(() => (document.getElementById('lead').innerHTML + document.getElementById('figure').innerText).replaceAll(' style=""', '')), first = await all();
  a.equal(await p.evaluate(() => document.querySelectorAll('#lead polygon').length), 0); a.match(await note(p), /道に沿った太い線は/); a.doesNotMatch(await note(p), /両矢印/); a.match(await p.textContent('#source'), /最適化ベクトルタイル/); a.equal(await p.evaluate(() => core.plan.missing.length), 0);
  const fits = () => p.evaluate((bend) => { const q = bend.map(([lat, lon]) => core.view.map.project([lon, lat])), beam = core.now.still[0].beam; return Math.max(...q.slice(1, 3).map((v) => Math.min(...beam.map((b) => Math.hypot(b.x - v.x, b.y - v.y))))); }, BEND);
  const calm = async () => { await p.waitForTimeout(900); await p.waitForFunction(() => document.getElementById('busy').hidden, null, { timeout: 15000 }); };
  a.ok(await fits() < 2, '曲がり角が、地図の道の角に合う');
  await p.evaluate(async () => { await core.raise(0.1); }); a.equal(await p.evaluate(() => document.querySelectorAll('#lead polygon').length), 0); await p.evaluate(() => core.settle(0.1)); await calm(); a.equal(await all(), first);
  await p.evaluate(() => core.view.map.jumpTo({ center: [143.130, 42.915], zoom: core.view.map.getZoom() + 1.5 })); await calm(); a.ok(await fits() < 2); a.equal((await p.textContent('#lead')).match(/続く/g).length, 2);
  await p.evaluate(() => core.home()); await calm(); a.equal(await all(), first); await p.close();
});
test('区間: 道が決まらない、道の線を取れない、町名までしかわからないときは、両矢印のまま図を出す', opts, async () => {
  const two = Tiles.bundle(Tiles.cut([{ kind: '国道', line: BEND }, { kind: '国道', line: [[42.900, 143.105], [42.930, 143.105], [42.930, 143.130]] }])), one = Tiles.bundle(Tiles.cut([{ kind: '国道', line: BEND }]));
  for (const [hash, book] of [[SECTION, two], [SECTION, null], [SECTION.replace('通行止め/', '通行止め:町名まで/'), one], [SECTION.replace('国道900号', '市道'), one]]) { const p = await open(HEAD + hash, { book }); a.equal(await said(p), ''); a.ok(await p.evaluate(() => document.querySelectorAll('#lead polygon').length) > 0); a.match(await note(p), /道の形は示しません/); a.doesNotMatch(await p.textContent('#source'), /最適化/); await p.close(); }
});
