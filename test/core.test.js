const test = require('node:test'), a = require('node:assert/strict');
const Intent = require('../src/intent.js'), Layout = require('../src/layout.js'), Frame = require('../src/frame.js'), Range = require('../src/range.js'), Spread = require('../src/spread.js');
const HEAD = '#沿岸の通行止め/令和6年1月3日15時現在/石川県第9報/';
const RAW = HEAD + '真浦町@37.468,137.098:通行止め2箇所:孤立8人:重要/里山海道@37.290,136.900~37.230,136.920:通行止め';

test('意図を読む', () => {
  const r = Intent.parse(RAW); a.equal(r.problem, undefined); a.equal(r.title, '沿岸の通行止め'); a.equal(r.items.length, 2);
  a.deepEqual(r.items[0].states.map((s) => [s.kind, s.text]), [['通行止め', '通行止め2箇所'], ['孤立', '孤立8人']]); a.equal(r.items[0].key, true); a.equal(r.items[1].points.length, 2);
});
test('エンコードの有無・二重・全角で同じ', () => {
  const want = Intent.parse(RAW);
  for (const v of [encodeURI(RAW), '#' + encodeURIComponent(RAW.slice(1)), '#' + encodeURI(encodeURI(RAW.slice(1))), RAW.replace(/@/g, '＠').replace(/:/g, '：').replace(/~/g, '〜')]) a.deepEqual(Intent.parse(v), want, v);
});
test('読めないものは理由を付けて止める', () => {
  const p = (s) => Intent.parse(s).problem;
  a.match(p('#題/甲@43.000,144.000:孤立'), /三つ/); a.match(p('#題/きのう/県/甲@43.000,144.000:孤立'), /日付/); a.match(p(HEAD), /一つも/);
  for (const v of ['訓練', '試験(仮)', '写真', '追加']) a.match(p(`#題/1月3日/${v}/甲@43.000,144.000:孤立`), /出どころ/);
  a.match(p(HEAD + '甲@144.000,43.000:孤立'), /範囲の外/); a.match(p(HEAD + '甲@43.000,144.000'), /状況/); a.match(p(HEAD + '甲@43:孤立'), /読み取れません/);
  a.match(p(HEAD + '甲@43.000,144.000:孤立/'.repeat(51)), /51 件/); a.equal(p(HEAD + '甲@43.000,144.000:孤立/'.repeat(50) + '乙@43.000,144.000:孤立:外す'), undefined); a.ok(Intent.parse('https://x/').empty);
});
test('図全体の頼みと、件に付ける言葉を読む', () => {
  const r = Intent.parse(HEAD + '訓練(くんれん)/写真/甲@43.000,144.000:通行止め:外す/乙@43.000,144.000:孤立:町名まで/追加/丙港@43.000,144.000:岸壁使用不可');
  a.equal(r.problem, undefined); a.deepEqual(r.stamps, ['訓練(くんれん)']); a.equal(r.photo, true); a.equal(r.items[0].off, true); a.equal(r.items[1].coarse, true); a.deepEqual(r.items.map((i) => i.group), [0, 0, 1]); a.equal(r.items[2].states[0].kind, 'その他');
  a.deepEqual(Intent.parse(HEAD + '試験(位置は仮の値)/甲@43.000,144.000:孤立/訓練').stamps, ['訓練', '試験(位置は仮の値)']);
  a.match(Intent.parse(HEAD + '洪水マップ/甲@43.000,144.000:孤立').problem, /洪水マップ/); a.match(Intent.parse(HEAD + '甲@43.000,144.000:孤立:外す').problem, /一つも/);
});
test('町名までの件があれば、狭い範囲でも小縮尺のまま', () => {
  const pts = [{ lat: 37.4718, lon: 137.0913 }, { lat: 37.4833, lon: 137.1072 }], size = { w: 1200, h: 700 };
  a.ok(Frame.fit(pts, size).scale < 200000); a.equal(Frame.fit(pts, size, 0, 200000).scale, 200000);
});
test('縮尺はきりのよい値で、印がすべて入る', () => {
  const pts = [{ lat: 37.3, lon: 136.7 }, { lat: 37.52, lon: 137.3 }], size = { w: 1200, h: 700 }, f = Frame.fit(pts, size);
  a.ok(Frame.SCALES.includes(f.scale));
  for (const p of pts) { const s = f.toScreen(p); a.ok(s.x > 0 && s.x < 1200 && s.y > 0 && s.y < 700); }
  const c = f.toScreen(f.centre); a.ok(Math.abs(c.x - 600) < 1e-6 && Math.abs(c.y - 350) < 1e-6);
});
// 印を決まった並びで散らし、決まりが守られるかを見る
const scatter = (n, w, h, seed) => { let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; const out = []; for (let k = 0; out.length < n && k < 5000; k++) { const m = { x: w * (0.2 + 0.6 * r()), y: h * (0.25 + 0.5 * r()) }; if (out.every((o) => Math.hypot(o.marks[0].x - m.x, o.marks[0].y - m.y) > 24)) out.push({ marks: [m], w: 130 + 40 * r(), h: 48 }); } return out; };
test('配置: 重ならない、交差しない、同じ入力なら同じ', () => {
  const size = { w: 1200, h: 700 }, fixed = [{ x: 0, y: 640, w: 220, h: 60 }];
  for (const seed of [3, 11, 29]) {
    const items = scatter(14, 1200, 700, seed), r = Layout.solve(items, size, { fixed });
    a.deepEqual(r.missing, []); a.deepEqual(Layout.solve(items, size, { fixed }), r);
    const lines = r.boxes.map((b, i) => [items[i].marks[0], Layout.near(items[i].marks[0], b)]);
    r.boxes.forEach((b, i) => { a.ok(!Layout.hit(b, fixed[0])); items.forEach((it) => a.ok(!Layout.hit(b, { ...it.marks[0], w: 0, h: 0 }))); for (let j = i + 1; j < 14; j++) { a.ok(!Layout.hit(b, r.boxes[j])); a.ok(!Layout.cross(...lines[i], ...lines[j])); } });
  }
});
test('入りきらない分は、黙って省かず知らせる', () => {
  const r = Layout.solve(scatter(40, 400, 300, 7), { w: 400, h: 300 }); a.ok(r.missing.length > 0); a.equal(r.missing.length, r.boxes.filter((b) => !b).length);
});
test('立体用は、枠が印の上に立つ', () => {
  const items = scatter(10, 1200, 700, 5), r = Layout.solve(items, { w: 1200, h: 700 }, { upright: true }); a.deepEqual(r.missing, []);
  a.ok(r.boxes.filter((b, i) => b.y + b.h < items[i].marks[0].y).length >= 8);
});
test('足した件は、前からある吹き出しを動かさない', () => {
  const size = { w: 1200, h: 700 }, items = scatter(14, 1200, 700, 11), before = Layout.solve(items, size).boxes;
  const spot = { marks: [{ x: 60, y: 60 }], w: 150, h: 48, group: 1 };
  a.deepEqual(Layout.solve([...items, spot], size).boxes.slice(0, 14), before);
});
test('40件でも、重ならず、交差しない', () => {
  const size = { w: 1172, h: 773 }, items = scatter(40, 1172, 773, 13).map((it) => ({ ...it, w: it.w * 0.85, h: 40 })), r = Layout.solve(items, size, { tight: true });
  const lines = r.boxes.map((b, i) => b && [items[i].marks[0], Layout.near(items[i].marks[0], b)]);
  a.ok(r.missing.length <= 1, `置けない: ${r.missing.length}`);
  r.boxes.forEach((b, i) => { for (let j = i + 1; j < 40; j++) if (b && r.boxes[j]) { a.ok(!Layout.hit(b, r.boxes[j])); a.ok(!Layout.cross(...lines[i], ...lines[j])); } });
});
test('文字だけの直し（元の行を外し、直した行を足す）では、ほかの枠が動かない', () => {
  const size = { w: 1172, h: 706 }, items = Array.from({ length: 18 }, (_, i) => ({ marks: [{ x: 90 + 57 * i, y: 520 - 21 * i + 70 * (i % 3) }], w: 120 + 11 * (i % 5), h: 47, group: 0 }));
  const before = Layout.solve(items, size).boxes;
  for (const k of [0, 7, 17]) {
    const after = Layout.solve([...items.map((it, i) => ({ ...it, off: i === k })), { ...items[k], group: 1 }], size);
    a.deepEqual(after.missing, [k]); a.deepEqual(after.boxes.slice(0, 18).filter((_, i) => i !== k), before.filter((_, i) => i !== k)); a.deepEqual(after.boxes[18], before[k]);
  }
});
test('足した件がどこにも置けなくても、止まらずに、置けない件として返す', () => {
  const size = { w: 900, h: 600 }, first = [{ marks: [{ x: 300, y: 300 }], w: 120, h: 48, group: 0 }, { marks: [{ x: 600, y: 300 }], w: 120, h: 48, group: 0 }];
  a.deepEqual(Layout.solve([...first, { marks: [{ x: 450, y: 400 }], w: 1500, h: 48, group: 1 }], size).missing, [2]);
  a.deepEqual(Layout.solve([...first, { marks: [{ x: 60, y: 40 }], w: 120, h: 48, group: 1 }], size, { fixed: [{ x: 10, y: 10, w: 280, h: 60 }] }).missing, [2]);
});
test('範囲が収まらなければ縮尺を返さない。日本の端から端までは、広い図なら収まる', () => {
  const far = [{ name: '北', points: [{ lat: 45.5, lon: 141.9 }], group: 0 }, { name: '南', points: [{ lat: 24.3, lon: 124.2 }], group: 0 }];
  a.equal(Range.start(far, { w: 1172, h: 460 }), null); a.ok(Range.start(far, { w: 1000, h: 1000 }));
});
test('外した件は場所だけ残す。残すと縮尺が変わる件だけ、残さない', () => {
  const size = { w: 1172, h: 706 }, at = (lat, lon, group = 0, off = false) => ({ points: [{ lat, lon }], group, off });
  const near = [at(37.40, 136.93), at(37.45, 137.0), at(37.42, 136.97)], one = Range.start(near, size).scale;
  const plain = [near[0], near[1], { ...near[2], off: true }]; a.deepEqual(Range.cast(plain, size), plain);
  const slip = [...near, at(39.4, 139.0, 0, true), at(37.41, 136.95, 1)], kept = Range.cast(slip, size);
  a.equal(kept.length, 4); a.ok(!kept.some((it) => it.off)); a.equal(Range.start(kept, size).scale, one); a.ok(Range.start(slip, size).scale > 10 * one);
});
test('印の意味が逆になる言葉は止める', () => {
  const p = (s) => Intent.parse(HEAD + '甲@43.000,144.000:' + s);
  for (const s of ['通行止め解除', '通行止めは解除', '通行止め(解除)', '通行止め:解除', '孤立解消', '孤立集落なし', '片側通行解除']) a.match(p(s).problem ?? '', /意味が逆/, s);
  for (const s of ['通行止め(う回路なし)', '通行止め(10時解除予定)', '孤立約30人(けが人なし)', '通行可能(制限なし)', '停電解消', '通行止め']) a.equal(p(s).problem, undefined, s);
  a.equal(Intent.parse(HEAD + '甲@43.000,144.000:通行止め解除:外す/乙@43.000,144.000:孤立').problem, undefined);
  a.equal(p('全面通行止め').items[0].states[0].kind, '通行止め');
});
test('終わりの印があるリンクは、どこで切れても、間違った図にならない', () => {
  const full = HEAD + '試験(仮)/甲町@37.400,136.930:孤立約300人/乙町@37.450,137.070:通行止め12箇所:町名まで', want = Intent.parse(full + '/以上');
  a.equal(want.problem, undefined); a.equal(want.whole, true); a.equal(want.items.length, 2);
  for (const link of [full + '/以上', '#' + encodeURIComponent((full + '/以上').slice(1)), encodeURI(full + '/以上2件')]) for (let n = 1; n < link.length; n++) {
    const r = Intent.parse(link.slice(0, n)); if (r.problem || r.empty) continue;
    if (r.whole) a.deepEqual(r.items, want.items, link.slice(0, n)); // 印の後ろの「2件」だけが切れたもの。中身はそろっている
  }
  a.match(Intent.parse(encodeURI(full).slice(0, -4)).problem, /切れているか壊れて/); a.match(Intent.parse(full + '/以').problem, /途中で切れて/);
});
test('終わりの印: 前の書き方も読む。件数の違いと、印の後の続きは止める', () => {
  const p = (s) => Intent.parse(HEAD + '甲@43.000,144.000:孤立/乙@43.000,145.000:孤立:外す' + s);
  a.equal(p('').whole, false); a.equal(p('').problem, undefined); a.equal(p('/以上1件').problem, undefined); a.match(p('/以上2件').problem, /1 件です/); a.match(p('/以上/追加/丙@43.000,144.000:孤立').problem, /後に続き/);
});
test('文の中の % で、全体の読み取りをやめない', () => {
  const r = Intent.parse(encodeURI(HEAD) + encodeURI('甲@43.000,144.000:断水') + '50%' + encodeURI('の世帯/以上')); a.equal(r.problem, undefined); a.equal(r.items[0].states[0].text, '断水50%の世帯');
});
test('打ち消しの言い方を、赤い×や青い丸にしない。予定と見込みは通す', () => {
  const p = (s) => Intent.parse(HEAD + `甲@43.000,144.000:${s}/以上`).problem;
  for (const v of ['通行止め解除', '孤立なし', '通行止め、解除済み', '通行止め(15時に解除)', '孤立(8人、解消済み)', '通行止め終了', '通行止め→通行可', '通行止め解除は完了']) a.match(p(v) ?? '', /逆になる/, v);
  for (const v of ['通行止め(う回路なし)', '通行止め(10時解除予定)', '通行止め(15時に解除見込み)', '通行止め(解除は未定)', '通行止め、解除されていない', '孤立(工事終了まで)', '孤立8人']) a.equal(p(v), undefined, v);
  a.equal(p('通行止め解除:外す/乙@43.000,144.000:孤立'), undefined);
});
test('時刻の「:」では分けない。数字だけの状況と時点、粗すぎる位置は止める', () => {
  const p = (s) => Intent.parse(HEAD + s), said = (s) => p(s).items[0].states.map((v) => v.text);
  a.deepEqual(said('甲@43.000,144.000:15:30に通行止め:孤立8人'), ['15:30に通行止め', '孤立8人']); a.deepEqual(said('甲@43.000,144.000:通行止め(8:05から17:30まで)'), ['通行止め(8:05から17:30まで)']);
  a.deepEqual(said('甲@43.000,144.123:30人孤立'), ['30人孤立']); a.match(p('甲@43.000,144.000:孤立:300').problem, /数字だけ/);
  a.match(Intent.parse('#題/1/3 15時/甲@43.000,144.000:孤立').problem, /1月3日/);
  for (const v of ['37,137', '37.4,137.1', '37.46,137.09', '37.468,137.098~37.5,137.1']) a.match(p(`甲@${v}:孤立`).problem, /粗すぎ/, v); a.equal(p('甲@37.5,137.176:孤立').problem, undefined);
});
test('重なる印は離す。前からある印は、足した件や外した件で動かない', () => {
  const at = (x, y, more) => ({ marks: [{ x, y }], group: 0, ...more }), far = (l) => l.flat().every((p, i, m) => m.every((q, j) => i === j || Math.hypot(p.x - q.x, p.y - q.y) > 15.5));
  const pair = [at(100, 100), at(104, 100), at(300, 300)], go = (v) => Spread.apart(v, 16), first = go(pair).at;
  a.ok(far(first)); a.deepEqual(first[2], [{ x: 300, y: 300 }]); a.ok(Math.abs(first[0][0].x + first[1][0].x - 204) < 1e-6);
  const more = go([...pair, at(100, 100, { group: 1 })]); a.deepEqual(more.at.slice(0, 3), first); a.ok(far(more.at)); a.deepEqual(more.lost, []);
  a.deepEqual(go([{ ...pair[0], off: true }, ...pair.slice(1)]).at, first);
  a.deepEqual(go([at(100, 100, { off: true }), at(100, 100, { group: 1 })]).at[1], [{ x: 100, y: 100 }]);
});
test('一か所に固まった印は輪に並べ、本当の位置の点を埋もれさせない。読めないほどなら知らせる', () => {
  const pile = (n, step = 0) => Array.from({ length: n }, (_, i) => ({ marks: [{ x: 300 + step * (i % 4), y: 300 + step * (i >> 2) }], group: 0 })), R = 16 / 1.8;
  for (const [n, step] of [[2, 0], [3, 0], [4, 0], [7, 0], [12, 0], [6, 2], [12, 2]]) {
    const items = pile(n, step), { at, dots, lost } = Spread.apart(items, 16); a.deepEqual(lost, [], `${n}/${step}`);
    at.forEach(([p], i) => { for (let j = i + 1; j < n; j++) a.ok(Math.hypot(p.x - at[j][0].x, p.y - at[j][0].y) > 15); if (dots[i][0]) at.forEach(([q], j) => a.ok(i === j || Math.hypot(q.x - items[i].marks[0].x, q.y - items[i].marks[0].y) > R)); });
  }
  a.ok(Spread.apart(pile(30), 16).lost.length > 0);
});
test('線は、ほかの枠の辺のすぐ横を通らない', () => {
  const size = { w: 860, h: 520 };
  for (const seed of [3, 5, 11, 17, 29]) {
    const items = scatter(18, size.w, size.h, seed), { boxes, missing } = Layout.solve(items, size); a.deepEqual(missing, []);
    boxes.forEach((b, i) => { const m = items[i].marks[0], e = Layout.near(m, b); for (let t = 0; t <= 1; t += 0.01) { const x = m.x + t * (e.x - m.x), y = m.y + t * (e.y - m.y); boxes.forEach((c, j) => a.ok(i === j || !(x > c.x - 4.9 && x < c.x + c.w + 4.9 && y > c.y - 4.9 && y < c.y + c.h + 4.9))); } });
  }
});

const Span = require('../src/span.js'), Inset = require('../src/inset.js');
test('区間: 図の上で8mm以上離れていれば両矢印。枠もほかの線も、矢印を隠さない', () => {
  const size = { w: 1200, h: 800 }, ends = [{ x: 200, y: 400 }, { x: 700, y: 300 }];
  a.equal(Span.long([{ x: 0, y: 0 }, { x: 65, y: 0 }], size), true); a.equal(Span.long([{ x: 0, y: 0 }, { x: 62, y: 0 }], size), false);
  const items = [{ ends, marks: ends, group: 0 }, ...[[300, 420], [450, 390], [600, 360], [460, 300]].map(([x, y]) => ({ ends: null, marks: [{ x, y }], group: 0 }))];
  const spans = Span.pick(items, size, 28), s = spans[0]; a.ok(s.way < 0 || s.way > 0); a.deepEqual(Span.shape(ends, s.way).beam, s.beam);
  const boxes = Layout.solve(items.map((it, i) => ({ marks: spans[i] ? [spans[i].mid] : it.marks, posts: spans[i]?.posts, beam: spans[i]?.beam, w: 130, h: 50, group: 0 })), size);
  a.equal(boxes.missing.length, 0);
  for (const [i, b] of boxes.boxes.entries()) for (const [p, q] of Span.lines(s)) { a.equal(Layout.through(p, q, b, 5), false); if (i) a.equal(Layout.cross(items[i].marks[0], Layout.near(items[i].marks[0], b), p, q), false); }
});
test('区間: 後から足した件で、前からある矢印は動かない', () => {
  const ends = [{ x: 200, y: 400 }, { x: 700, y: 400 }], one = { ends, marks: ends, group: 0 }, was = Span.pick([one], { w: 1200, h: 800 }, 28)[0];
  const add = [-1, 1].map((k) => ({ ends: null, marks: [{ x: 450, y: 400 + 28 * k }], group: 1 })); a.deepEqual(Span.pick([one, ...add], { w: 1200, h: 800 }, 28)[0], was);
});
test('位置図: 1/5万より小さい縮尺には付けない。印と区間を隠さない隅に置き、なければ置かない', () => {
  const size = { w: 1200, h: 800 }, { w, h } = Inset.box(size); a.equal(Inset.wanted(50000), true); a.equal(Inset.wanted(100000), false);
  a.deepEqual(Inset.corner(size, [], [], []), { x: 1200 - w - 10, y: 10, w, h }); a.equal(Inset.corner(size, [{ x: 1100, y: 60 }], [], []).x, 10);
  a.equal(Inset.corner(size, [], [[{ x: 0, y: 100 }, { x: 1200, y: 100 }], [{ x: 0, y: 700 }, { x: 1200, y: 700 }]], []), null);
});

const Road = require('../src/road.js'), Mvt = require('../src/mvt.js'), Archive = require('../src/archive.js'), Tiles = require('./tiles.js');
// 架空の道。緯度 42.90 から 42.94、経度 143.10 から 143.16 のあたり。折れ曲がり、いくつものタイルをまたぐ
const BEND = [[42.900, 143.100], [42.900, 143.130], [42.920, 143.130], [42.920, 143.160]], ENDS = [{ lat: 42.900, lon: 143.105 }, { lat: 42.920, lon: 143.155 }];
const go = (roads, { ends = ENDS, name = '国道900号甲~乙', signs = [] } = {}) => Road.trace(ends, Road.named(name), Tiles.load(Tiles.cut(roads.map((r) => ({ kind: '国道', ...r })), signs)));
const metres = (path) => path.slice(1).reduce((v, q, i) => v + Math.hypot((q.lat - path[i].lat) * 111320, (q.lon - path[i].lon) * 111320 * Math.cos(42.91 * Math.PI / 180)), 0);
test('道: 名前に書かれた種類の道だけを使う。種類がないか、二つ以上あれば、たどらない', () => {
  a.deepEqual(Road.named('国道249号甲~乙'), { kind: '国道', number: '249' }); a.deepEqual(Road.named('(国)249号甲'), { kind: '国道', number: '249' }); a.equal(Road.named('(主)甲乙線').kind, '都道府県道'); a.equal(Road.named('道道1号甲').kind, '都道府県道');
  a.equal(Road.named('(国)249号甲').number, '249'); a.equal(Road.named('甲町道道1号').kind, '都道府県道');
  for (const v of ['旧国道249号', '国道沿いの市道', '国道249号に並行する町道', '甲町~乙町', '市道甲線', '国道249号と道道1号', '国道249号・国道8号', '道東自動車道 甲~乙', '高速自動車国道']) a.equal(Road.named(v), null, v);
});
test('道: 折れ曲がった道を、タイルをまたいで、端から端までたどる。脇道と別の種類の道には入らない', async () => {
  const spur = { line: [[42.910, 143.130], [42.910, 143.150]] }, short = { kind: '都道府県道', line: [[42.900, 143.105], [42.920, 143.155]] };
  const { path } = await go([{ line: BEND }, spur, short]); a.ok(Math.abs(metres(path) - (0.05 * 111320 * Math.cos(42.91 * Math.PI / 180) + 0.02 * 111320)) < 30);
  for (const p of path) a.ok(Math.abs(p.lat - 42.9) < 1e-5 || Math.abs(p.lat - 42.92) < 1e-5 || Math.abs(p.lon - 143.13) < 1e-5); a.ok(Math.abs(path[0].lon - 143.105) < 1e-5); a.ok(Math.abs(path.at(-1).lon - 143.155) < 1e-5);
});
test('道: どの道か決められないときは、たどらない', async () => {
  const why = async (...v) => (await go(...v)).why;
  a.equal(await why([{ line: BEND }, { line: [[42.900, 143.110], [42.920, 143.110], [42.920, 143.130]] }]), '別の道がある'); // 四角い街区の、反対側の二辺
  a.equal(await why([{ line: BEND.slice(0, 2) }, { line: BEND.slice(2) }]), 'つながらない');
  a.equal(await why([{ line: BEND.slice(0, 2) }, { line: BEND.slice(1, 3), code: 2721 }, { line: BEND.slice(2) }].map((r) => (r.code ? { ...r, kind: '市区町村道等' } : r))), 'つながらない');
  a.equal(await why([{ line: BEND }], { ends: [{ lat: 42.901, lon: 143.105 }, ENDS[1]] }), '端が道から遠い');
  a.equal(await why([{ line: BEND }], { signs: [{ text: '901', at: [42.910, 143.130] }] }), '路線の番号が違う');
  a.equal(await why([{ line: BEND }], { signs: [{ text: '901', at: [42.910, 143.130] }, { text: '900', at: [42.911, 143.130] }] }), undefined, '重なった路線は、番号が並ぶ');
  a.equal(await why([{ line: [[42.900, 143.100], [42.900, 143.500]] }], { ends: [{ lat: 42.900, lon: 143.105 }, { lat: 42.900, lon: 143.495 }] }), undefined);
  a.equal(await why([{ line: [[42.900, 143.100], [42.900, 145.500]] }], { ends: [{ lat: 42.900, lon: 143.105 }, { lat: 42.900, lon: 145.495 }] }), '広すぎる');
});
test('道: 本来の道が途中で切れているか、端の近くに二本あれば、もう一本のほうをなぞらない', async () => {
  const cutoff = [{ line: [[42.900, 143.100], [42.900, 143.110], [42.900, 143.129]] }, { line: [[42.900, 143.1291], [42.900, 143.150], [42.900, 143.160]] }], round = { line: [[42.900, 143.110], [42.9065, 143.110], [42.9065, 143.150], [42.900, 143.150]] }, ends = [{ lat: 42.900, lon: 143.105 }, { lat: 42.900, lon: 143.155 }];
  a.equal((await go([...cutoff, round], { ends })).why, '別の道がある');
  const wide = [{ line: [[42.900, 143.100], [42.900, 143.110], [42.900, 143.127]] }, { line: [[42.900, 143.133], [42.900, 143.150], [42.900, 143.160]] }]; a.equal((await go([...wide, round], { ends, signs: [{ text: '900', at: [42.900, 143.125] }] })).why, '路線の番号が違う');
  // 端から 25m と 35m に、つながらない二本
  const near = { line: [[42.90022, 143.100], [42.90022, 143.160]] }, bow = { line: [[42.89969, 143.100], [42.89969, 143.108], [42.889, 143.115], [42.889, 143.145], [42.89969, 143.152], [42.89969, 143.160]] }; a.match((await go([near, bow], { ends })).why, /別の道がある/);
  a.match((await go([near, { line: [[42.89969, 143.100], [42.89969, 143.106], [42.880, 143.106]] }], { ends })).why, /端の近くに/);
});
test('道: 上下線に分かれた道は、一本とみなしてたどる', async () => {
  const up = [[42.900, 143.110], [42.9003, 143.112], [42.9003, 143.120], [42.900, 143.122]]; a.ok((await go([{ line: BEND }, { line: up }])).path);
});
test('道: 束ねたタイルから、道の線と番号の印を読む。目次が二段でも読め、ない所は null', async () => {
  const tiles = Tiles.cut([{ kind: '国道', line: BEND }], [{ text: '900', at: [42.910, 143.130] }]);
  for (const deep of [false, true]) {
    const body = Tiles.bundle(tiles, deep), book = Archive.create(async (at, size) => new Uint8Array(body.subarray(at, at + size))); let roads = 0, signs = 0;
    for (const [k, t] of tiles) { const got = await book.tile(14, ...k.split(',').map(Number)), r = Mvt.read(got, 'RdCL'), s = Mvt.read(got, 'Anno'); a.deepEqual(r.map((f) => f.parts), t.roads.map((f) => f.parts)); a.ok(r.every((f) => f.at.vt_rdctg === '国道' && f.at.vt_code === 2701)); roads += r.length; signs += s.filter((f) => f.at.vt_text === '900').length; }
    a.ok(roads > 3); a.equal(signs, 1); a.equal(await book.tile(14, 1, 1), null);
  }
  await a.rejects(Archive.create(async () => new Uint8Array(200)).tile(14, 1, 1));
});
test('区間: 道の線を渡すと矢印の代わりになぞり、枠で隠さない。枠の外へ出た所で切れたことがわかる', () => {
  const size = { w: 1200, h: 800 }, track = [{ x: 200, y: 200 }, { x: 200, y: 500 }, { x: 201, y: 500.2 }, { x: 800, y: 500 }], ends = [track[0], track.at(-1)];
  const items = [{ ends, track, marks: ends, group: 0 }, { ends: null, marks: [{ x: 350, y: 500 }], group: 0 }], [s] = Span.pick(items, size, 28);
  a.equal(s.traced, true); a.equal(s.beam.length, 3, '見た目の変わらない点は省く'); a.ok(Math.hypot(s.mid.x - 350, s.mid.y - 500) > 20, 'ほかの印から離して札を付ける'); a.deepEqual({ ...Span.shape(ends, s.way, track), way: s.way }, s);
  const { boxes, missing } = Layout.solve(items.map((it, i) => ({ marks: i ? it.marks : [s.mid], posts: i ? undefined : s.posts, beam: i ? undefined : s.beam, w: 130, h: 50, group: 0 })), size); a.equal(missing.length, 0); for (const b of boxes) for (const [p, q] of Span.lines(s)) a.equal(Layout.through(p, q, b, 5), false);
  a.deepEqual(Span.cuts(s, size), []); const small = { w: 600, h: 800 }; a.deepEqual(Span.cuts(s, small).map((p) => Math.round(p.x)), [600]); a.ok(Span.middle(s, small).x <= 600); a.equal(Span.middle(s, { w: 100, h: 100 }), null); a.deepEqual(Span.cuts({ beam: [{ x: -50, y: 900 }, { x: 300, y: 900 }, { x: 300, y: -40 }, { x: 900, y: -40 }], traced: true }, { w: 600, h: 800 }).map((p) => [Math.round(p.x), Math.round(p.y)]), [[300, 800], [300, 0]], '折れ点が枠の中になくても');
});
