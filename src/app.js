// つなぐ: 意図 → 縮尺 → 配置 → 資料に貼る図を出す。触れているあいだは立体で見せ、離すと図に戻る。
const $ = (id) => document.getElementById(id);
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), text == null ? {} : { textContent: text }, props);
const EXAMPLE = '#国道249号沿岸(輪島市から珠洲市)の通行止めと孤立集落/令和6年1月3日15時00分現在/石川県「令和6年能登半島地震による被害等の状況について(第9報)」。印は町の代表の位置/試験/国道249号稲舟町@37.3948,136.9237:通行止め:町名まで/国道249号大野町@37.3974,136.9368:通行止め:町名まで/国道249号白米町@37.4257,137.0002:通行止め:町名まで/国道249号名舟町@37.4321,137.0229:通行止め:町名まで/国道249号町野町大川@37.4495,137.0621:通行止め:町名まで/国道249号曽々木@37.4583,137.0757:通行止め:町名まで/曽々木地区@37.4590,137.0770:孤立人数確認中:町名まで/国道249号真浦町@37.4697,137.0887:通行止め2箇所:町名まで/真浦町@37.4710,137.0939:孤立残留8人救出中:町名まで/国道249号仁江町@37.4847,137.1089:通行止め:町名まで/国道249号大谷町@37.4900,137.1939:通行止め:町名まで/大谷町@37.5001,137.1739:孤立約300人:町名まで/国道249号大谷トンネル@37.4820,137.1994:通行止め/(主)大谷狼煙飯田線馬緤町@37.5076,137.2014:通行止め:町名まで/馬緤町@37.5056,137.2048:孤立約100人:町名まで/(一)上黒丸大谷線若山町上黒丸@37.4536,137.1670:通行止め:町名まで/(主)珠洲里線町野町寺山@37.4339,137.1235:通行止め:町名まで/町野地区@37.4244,137.0891:孤立人数確認中:町名まで/以上';
const ease = (t) => t * t * (3 - 2 * t);

function page(heading, ...lines) {
  const main = el('main'); main.append(el('h1', heading), ...lines.map((t) => el('p', t)), el('a', '例: 能登半島地震の第9報の文字から作った図（試験用。印は町の代表の位置）', { href: EXAMPLE }));
  $('page').replaceChildren(main); $('page').hidden = false; $('figure').hidden = true;
}

const ROADS = { '(国)': '一般国道', '(主)': '主要地方道', '(一)': '一般都道府県道', '(市)': '市道', '(町)': '町道', '(村)': '村道' };

// 画面に一度ゆずる。setTimeout は、裏にある窓では一回に1秒かかるので使わない
const breathe = () => new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); done(); }; c.port2.postMessage(0); });

// 件ごとの印と区間の、画面上の形。両端が十分に離れた区間は両矢印に、近い区間は真ん中の印一つにする。重なる印は離す
const centre = (it) => ({ lat: it.points.reduce((v, p) => v + p.lat, 0) / it.points.length, lon: it.points.reduce((v, p) => v + p.lon, 0) / it.points.length });
function stage(items, frame, { least, reach }, fixed, ink) {
  const ends = items.map((it) => { const q = it.points.map(frame.toScreen); return q.length > 1 && Span.long(q, frame.size) ? q : null; }), track = items.map((it, i) => (ends[i] && it.track ? it.track.map(frame.toScreen) : null));
  const { at, dots, lost } = Spread.apart(items.map((it, i) => ({ marks: ends[i] ? [] : [frame.toScreen(centre(it))], group: it.group, off: it.off })), least);
  const spans = Span.pick(items.map((it, i) => ({ ends: ends[i], track: track[i], marks: ends[i] ?? at[i], group: it.group, off: it.off })), frame.size, reach, { fixed, ink });
  return { spots: at.map((v, i) => (spans[i] ? [spans[i].mid] : v)), dots: dots.map((v, i) => (spans[i] ? [false] : v)), spans, lost };
}

// 区間を道に沿ってなぞれるなら、その線を件に付ける。一つに決まらない、線を取れない、待たせすぎるときは付けず、両矢印で描く
async function follow(items) {
  const late = new Promise((done) => setTimeout(done, 8000)), jobs = items.map(async (it) => {
    // 町名までの件は、端の位置が道の上の本当の端ではない
    const want = it.points.length > 1 && !it.coarse && Road.named(it.name); if (!want) return null;
    try { const { path, why } = await Road.trace(it.points, want, Base.roads); if (why) console.info(`${it.name}: 道をなぞらない（${why}）`); return path ?? null; } catch (e) { console.warn(e); return null; }
  });
  const got = await Promise.all(jobs.map((job) => Promise.race([job, late]))); return items.map((it, i) => (got[i] ? { ...it, track: got[i] } : it));
}

// 凡例に載せる種類。「その他」は、いつも文字で書くので載せない
const kindsOf = (items) => Object.keys(Lead.LOOK).filter((kind) => kind !== 'その他' && items.some((it) => it.states.some((s) => s.kind === kind)));

// 区間が通る線。両端を結ぶ直線か、なぞった道
const links = (items, put) => items.flatMap((it) => (it.points.length > 1 ? Span.pairs((it.track ?? it.points).map(put)) : []));

// 縮尺を大きいほうから試し、図の中心も少しずらして、文字がすべて入る最も良い配置を選ぶ
async function compose(want, lead, size, stamps, { tight, close }) {
  const base = Range.base(want.items), all = Range.marks(want.items); let sizes, seals = stamps;
  const inside = (p) => p.x > 24 && p.y > 24 && p.x < size.w - 24 && p.y < size.h - 24;
  const under = (p) => seals.some((r) => p.x > r.x - 12 && p.y > r.y - 12 && p.x < r.x + r.w + 12 && p.y < r.y + r.h + 12);
  // 件ごとの印は、先に全部の件で離しておく。足す前の配置でも、足した後と同じ所に印がある
  function solve(frame, group, small, options) {
    const live = want.items.filter((it) => !it.off), at = small && Inset.corner(size, live.flatMap((it) => it.points.map(frame.toScreen)), links(live, frame.toScreen), seals), fixed = at ? [...seals, at] : seals;
    const { spots, dots, spans } = stage(want.items, frame, lead, fixed, options.ink), on = want.items.flatMap((it, i) => (it.group <= group ? [i] : []));
    // 大きく離した印の本当の位置も、枠で隠さない
    const avoid = on.flatMap((i) => { const q = frame.toScreen(centre(want.items[i])); return dots[i][0] ? [{ x: q.x - 2, y: q.y - 2, w: 4, h: 4 }] : []; });
    const plan = Layout.solve(on.map((i) => ({ marks: spots[i], posts: spans[i]?.posts, beam: spans[i]?.beam, ...sizes[i], group: want.items[i].group, off: want.items[i].off })), size, { fixed, tight, close, avoid, ...options });
    return { ...plan, ways: spans.map((s) => s?.way ?? null), fixed, corner: seals.at(-1)?.corner, inset: at && { at, ...small } };
  }
  let win = null; const heavy = want.items.length > 30; // 30件を超える図は一回の配置に1秒ほどかかるので、中心はずらさない
  // 位置図は、置くと文字が入りきらないなら付けない
  for (const [step, wide] of [[0, true], [0, false], [1, true], [1, false]]) {
    const start = Range.start(want.items, size, step);
    if (!start) throw Base.fault('地点の範囲が広すぎて、まともな縮尺の一枚に収まりません。地域を分けて、別々の図にしてください。');
    const mode = Range.style(start.scale), key = mode === 'line' && lead.plate(null, kindsOf(want.items.filter((it) => !it.off)), { points: Range.marks(want.items.filter((it) => !it.off)).map(start.toScreen) }); lead.dress(mode); sizes = lead.sizes; seals = key ? [...stamps, key] : stamps; // 1行の札では、凡例を枠の中に置く
    // 混みすぎて読めない縮尺は使わない
    const { lost } = stage(want.items, start, lead, seals); if (lost.length) { if (win) break; return { lost }; }
    const small = wide && Inset.wanted(start.scale) ? await Base.around(start.centre, Inset.box(size)) : null; if (wide && !small) continue;
    if (small) small.centre = start.centre;
    const ink = await Base.measure(start), tries = [];
    for (const [x, y] of [[0, 0], [0, -0.07], [0, 0.07], [-0.07, 0], [0.07, 0]].slice(0, heavy ? 1 : 5)) {
      const frame = start.moved(x, y), spots = base.map(frame.toScreen);
      if (!spots.every(inside)) continue;
      await breathe(); // 件数が多いと一回が長い。間に画面を動かす
      const plan = solve(frame, 0, small, { ink: ink(x, y), quick: true }); tries.push({ frame, ink: ink(x, y), plan, score: plan.score + (spots.some(under) ? 500 : 0) + (small && !plan.inset ? 300 : 0) });
    }
    // 縮尺を小さくしたら、見当の段階でかえって入らなくなった。詰め直しても見込みがない
    if (heavy && win && tries[0]?.plan.missing.length > win.guess) break;
    if (!tries.length) tries.push({ frame: start, ink: ink(0, 0), score: 0 });
    const best = tries.reduce((a, b) => (b.score < a.score - 1e-9 ? b : a)); let { frame, ink: seen } = best, plan = best.plan && !best.plan.missing.length ? best.plan : solve(frame, 0, small, { ink: seen }); // 見当の段階で全部置けていれば、詰め直しても同じ
    if (want.items.some((it) => it.group)) {
      // 足した件が図の外なら、縮尺はそのままで図をずらす。前からある枠も一緒にずらし、並びを保つ
      const q = all.map(frame.toScreen), slide = (key, len) => { const lo = Math.min(...q.map((p) => p[key])), hi = Math.max(...q.map((p) => p[key])); return Math.round(lo < Range.EDGE ? lo - Range.EDGE : hi > len - Range.EDGE ? hi - len + Range.EDGE : 0); };
      const dx = slide('x', size.w), dy = slide('y', size.h);
      if (dx || dy) { frame = frame.moved(dx / size.w, dy / size.h); seen = (await Base.measure(frame))(0, 0); }
      const boxes = want.items.flatMap((it) => (it.group ? [] : [plan.boxes.shift()])).map((b) => b && { ...b, x: b.x - dx, y: b.y - dy });
      plan = solve(frame, Infinity, small, { ink: seen, keep: want.items.map((it) => (it.group ? null : boxes.shift())) });
    }
    if (!win || plan.missing.length < win.plan.missing.length) win = { frame, plan, guess: best.plan?.missing.length ?? 0 };
    if (!plan.missing.length) break;
  }
  win.plan.missing = win.plan.missing.filter((i) => !want.items[i].off);
  return win;
}

// 配置は、開いたときの窓の大きさで決めている。窓が変わったら、合わない図を見せずに組み直す
function watch() {
  const now = () => [innerWidth, matchMedia('(pointer: fine)').matches ? innerHeight : 0, innerWidth > innerHeight].join(); // 指で使う画面の高さは、住所の欄の出入りでも変わるので見ない
  const first = now(); let quiet;
  addEventListener('resize', () => {
    if (matchMedia('print').matches) return;
    clearTimeout(quiet); const same = now() === first; $('field').classList.toggle('stale', !same);
    if (!same) quiet = setTimeout(() => location.reload(), 400);
  });
}

// 端末を回して読み直すと、前の拡大率が残り、図の一部しか映らないことがある。一度だけ全体が入る大きさに戻し、後は指で広げられるようにする
function whole() {
  const meta = document.querySelector('meta[name=viewport]'), wide = /^width=(\d+)$/.exec(meta.content)?.[1], eye = visualViewport; if (!wide || !eye) return;
  let turns = 0;
  const look = () => {
    if (eye.width >= wide - 2) { meta.content = `width=${wide}, minimum-scale=0.1, maximum-scale=10`; return; }
    const fit = (eye.scale * eye.width / wide).toFixed(4); meta.content = `width=${wide}, initial-scale=${fit}, minimum-scale=${fit}, maximum-scale=${fit}`;
    if (turns++ < 10) setTimeout(look, 100); else meta.content = `width=${wide}, minimum-scale=0.1, maximum-scale=10`;
  };
  setTimeout(look, 100);
}

async function start() {
  const want = Intent.parse(location.href); $('boot').remove();
  if (want.empty) return page('届いた文字を、引き出し線の図にします', '生成AIが書いたリンクを開くだけで、地形図の上に図ができます。操作は要りません。');
  if (want.problem) return page('この図は出せません', want.problem, '間違った図を見せないように止めています。この文を生成AIに伝えて、リンクを作り直してください。', `届いた内容: ${want.text}`);
  $('figure').hidden = false; document.title = want.title;
  $('title').textContent = want.title; $('asof').textContent = want.asof;
  const shown = want.items.filter((it) => !it.off);
  const short = Object.entries(ROADS).filter(([k]) => want.items.some((it) => it.name.includes(k))).map((v) => v.join(' '));
  const PHOTO = '写真の撮影時期は場所により異なり、被害を写したものではありません。';
  // 図の下の文。at: いま見せている図の様子。{ lost: 置けない件の名前, seen: 図に入っている件数, nudged, tied, spans, brief, cut, careful, torn }
  const words = (at, photo, credit) => {
    const all = shown.length, seen = at.seen ?? all;
    $('note').textContent = [seen < all ? `全${all}件のうち、この範囲の${seen}件。` : `${all}件${at.lost.length ? 'のうち' : '。'}`, at.lost.length ? `${seen < all ? '' : '、'}ほか${at.lost.length}件は文字を置けません: ${at.lost.join('、')}。` : '', '図にない場所は、情報がないことを示します。', at.bare ? '地図の白い所は、配信元に画像がない範囲です。' : '', at.torn ? '地図の一部を、配信元から取得できていません。' : '', at.nudged ? `重なる印は、離して描いています${at.tied ? '（線の先の小さな点が、本当の位置）' : ''}。` : '', at.careful ? '破線の輪の印は、町の中の代表の位置で、起きた場所そのものではありません。' : '', at.traced ? '道に沿った太い線は、報告にある両端の間を、国土地理院の道路の線でたどった区間です。' : '', at.spans > (at.traced ?? 0) ? '両矢印は区間の両端を示し、道の形は示しません。' : '', at.cut ? '「続く」と書いた所では、区間が図の外へ続いています。' : '', at.brief ? '短い区間は、印一つで示します。' : '', photo ? PHOTO : want.photo ? 'この縮尺で使える写真がないため、背景は地形図です。' : ''].join(''); $('note').append(...short.map((t) => el('span', t)));
    const [head, tail] = credit.split('地理院タイル'); $('source').replaceChildren(`情報: ${want.source}　地図: ${head}`, el('a', '地理院タイル', { href: Base.LIST, target: '_blank', rel: 'noopener noreferrer' }), `${tail}${at.traced ? `と${Base.ROAD_CREDIT}` : ''}に追記${at.solid ? `　${Base.DEM_CREDIT}` : ''}`);
  };
  // 資料に写す範囲（題名から出典まで）の外に、画面を見ている人への断りを出す
  $('tail').textContent = 'リンクに書かれた文字を、そのまま図にしたものです。内容と位置の正しさは、このサイトでは確かめていません。';
  // 前の書き方のリンクは、途中で切れていても見分けられない
  if (!want.whole) { const last = want.items.at(-1); $('tail').classList.add('warn'); $('tail').textContent += `このリンクには、終わりの印「/以上」がありません。途中で切れていないか、件数と、最後の件「${last.name} ${last.states.map((s) => s.text).join('、')}」を確かめてください。`; }
  watch(); whole();
  want.items = await follow(want.items);
  // 図を幅 15cm で貼ったときの 1 ポイント。題名から出典までの文字の大きさは、これで決める
  // 横に長すぎる図は、幅 15cm で貼ると低く潰れて縮尺も小さくなる。窓が横に長いときは、図の幅を詰める
  const FLAT = 1.8, point = () => $('figure').style.setProperty('--pt', `${$('map').clientWidth / 425.2}px`), slim = () => { point(); if (document.documentElement.classList.contains('small')) return; for (let n = 0; n < 12; n++) { const over = $('map').clientWidth - FLAT * $('map').clientHeight; if (over < 4) break; $('figure').style.maxWidth = `${Math.round($('figure').offsetWidth - over * 0.6)}px`; point(); } }; slim();
  // 注記を入れてから図の高さを決めて固定する。背景を写真に替えても並びが変わらないよう、いつも長いほうの文で測る
  words({ lost: [], spans: 2 * shown.filter((it) => it.points.length > 1).length, traced: want.items.filter((it) => it.track).length }, true, '国土地理院 地理院タイル（全国最新写真）'); $('scale').textContent = '北が上　1/20,000,000（幅15cmのとき）'; slim(); $('scale').textContent = '図を組んでいます';
  const tall = (h) => { $('field').style.flex = `0 0 ${h}px`; $('field').style.height = `${h}px`; };
  tall($('field').offsetHeight);
  let size = { w: $('map').clientWidth, h: $('map').clientHeight }; const full = size.h;
  const many = want.items.filter((it) => it.group === 0).length > 20; let tight, lead, fixed, frame, plan;
  want.items = Range.cast(want.items, size);
  // 縦長の画面に横長の範囲を描くと、下半分が余る。縮尺が変わらない範囲で、図の高さを詰める
  const trim = (h) => { tall($('field').offsetHeight - size.h + h); size = { w: size.w, h }; };
  if (size.h > size.w && !many) {
    const at = Range.start(want.items, size), ys = at ? Range.marks(want.items).map((p) => at.toScreen(p).y) : [0], h = Math.round(Math.max(...ys) - Math.min(...ys) + 0.6 * size.w);
    if (at && h < full && Range.start(want.items, { w: size.w, h })?.scale === at.scale) trim(h);
  }
  // 文字の大きさは初めの組の件数で決める。直しを重ねて行が増えても、変わらない
  // 幅 15cm で貼ると7 ポイント。件数が多い図と、そのままでは入りきらない図は 6 ポイント
  // それでも入りきらなければ、線が枠の辺のすぐ横を通ることを許し、置けない件が減るときだけそれを使う
  let close = false;
  for ([tight, close] of [[false, false], [true, false], [true, true]].slice(want.items.length > 30 ? 2 : many ? 1 : 0)) { // 30件を超える図は、待たせないよう初めから許す
    lead = Lead.create($('lead'), want.items, Math.max(tight ? 10 : 12, size.w * (tight ? 6 : 7) / 425.2));
    fixed = want.stamps.map((text, i) => lead.stamp(text, i));
    await new Promise((r) => setTimeout(r, 30));
    const next = await compose(want, lead, size, fixed, { tight, close }), crowd = next.lost;
    if (!close || !plan || next.plan?.missing.length < plan.missing.length) ({ frame, plan } = next);
    if (crowd && tight) { const names = crowd.map((i) => want.items[i].name); throw Base.fault(`地点が混み合って、印を見分けられません。混んでいる所: ${names.slice(0, 5).join('、')}${names.length > 5 ? `など${names.length}件` : ''}。この辺りだけの図と、残りの図に分けてください。`); }
    if (plan && !plan.missing.length) break;
    if (size.h !== full) trim(full); // 詰めた高さで入りきらなければ、元の高さでやり直す
  }
  const sheet = document.documentElement.style; sheet.setProperty('--wide', `${$('figure').offsetWidth}px`); sheet.setProperty('--tall', `${$('figure').offsetHeight}px`); // 印刷では、この大きさの図を紙に合わせて縮める
  lead.dress(Range.style(frame.scale)); const legendOf = (mode, live) => (mode === 'line' ? kindsOf(live) : []); lead.plate(null, legendOf(Range.style(frame.scale), shown), { corner: plan.corner });
  const photo = want.photo, stamps = fixed; // stamps: 四角書き
  if (!globalThis.maplibregl) throw Object.assign(new Error('maplibregl'), { say: 'このブラウザは古く、地図の部品が動きません。ブラウザを新しくするか、別のブラウザで開いてください。' });
  Base.serve(maplibregl); let view;
  try { view = View.create('map', frame, photo, Base); } catch (e) { throw Object.assign(e, { say: 'このブラウザでは、地図の表示（WebGL2）が使えません。別のブラウザか、別の端末で開いてください。' }); }

  // いま見せている図。put: 地点を画面の位置に直す関数  ways: 区間の矢印を引く側と離す長さ
  const items = want.items, rods = (put, ways) => items.map((it, i) => (ways[i] == null ? null : Span.shape(it.points.map(put), ways[i], it.track?.map(put))));
  const usual = (i) => (items[i].track ? 0.5 : lead.reach);
  const truth = (put) => items.map((it) => [put(centre(it))]);
  // 印と区間の位置を求める。ways がなければ、前に選んだ側のまま(初めて両矢印になる区間は、決まった側)
  function place(at, ways) {
    const s = stage(items, at, lead, [], null), side = s.spans.map((v, i) => (v && !s.lost.includes(i) ? ways[i] ?? usual(i) : null)), still = rods(at.toScreen, side);
    const mids = still.map((v) => v && Span.middle(v, at.size)), spots = s.spots.map((v, i) => (still[i] ? [mids[i] ?? still[i].mid] : v)), real = truth(at.toScreen);
    const inside = (p) => p.x > 0 && p.y > 0 && p.x < size.w && p.y < size.h;
    return { frame: at, ways: side, still, spots, real, dots: s.dots, crowd: s.lost.filter((i) => !items[i].off).length > 0, cuts: still.map((v) => (v ? Span.cuts(v, at.size) : [])), seen: items.map((it, i) => !it.off && (still[i] ? Boolean(mids[i]) || it.points.map(at.toScreen).some(inside) : inside(spots[i][0]))) };
  }
  // 図の下の文に書くことを、いまの図から拾う
  function facts(at, lost) {
    const live = items.flatMap((it, i) => (at.seen[i] ? [i] : [])), spans = live.filter((i) => at.still[i]).length, traced = live.filter((i) => at.still[i]?.traced).length;
    return { lost: lost.map((i) => items[i].name), seen: live.length, nudged: live.some((i) => !at.still[i] && Math.hypot(at.spots[i][0].x - at.real[i][0].x, at.spots[i][0].y - at.real[i][0].y) > 1), tied: live.some((i) => at.dots[i][0]), spans, traced, brief: live.filter((i) => items[i].points.length > 1).length - spans, cut: live.some((i) => at.cuts[i].length), careful: at.mode === 'town' && live.some((i) => items[i].coarse), ...ground, solid: view.k > 0 };
  }
  // 下敷きの様子。torn: 取れない画像がある  bare: もともと画像のない所がある
  let ground = { torn: false, bare: Base.bare };
  const report = (at) => words(facts(at, at.lost), Base.real(view.worn, photo), Base.credit(view.worn, photo, at.inset));
  // 動かした図の枠の中に、件数と縮尺を書く。枠だけを写しても、続きがあるとわかる
  // where: 添え書きを置く隅の選び方。立体では場所により縮尺が違うので、縮尺は書かない
  const caption = (at, lost, where) => { const n = at.seen.filter(Boolean).length, all = shown.length; return lead.plate(at === first ? null : [`${n < all ? `全${all}件のうち${n}件` : `全${all}件`}${lost ? `(${lost}件は文字なし)` : ''}`, view.k > 0 ? '立体表示' : `${Frame.name(at.frame.scale)}(幅15cmのとき)`], legendOf(at.mode, items.filter((_, i) => at.seen[i])), where); };
  // 添え書きが避ける点。印と、区間の矢印か線の途中
  const clear = (at) => items.flatMap((_, i) => { if (!at.seen[i]) return []; const s = at.still[i]; return s ? s.posts.map((v) => v[0]).concat(Array.from({ length: 25 }, (_, n) => Span.along(s.beam, n / 24))) : at.spots[i]; });
  function corner(inset, at) { if (!inset) return lead.inset(null); const q = at.toScreen(inset.centre), r = at.metres / inset.metres; lead.inset(inset.at, inset, at, { x: (size.w / 2 - q.x) * r, y: (size.h / 2 - q.y) * r }); }
  // 開いたときの図
  const first = { ...place(frame, plan.ways), boxes: plan.boxes, lost: plan.missing, inset: plan.inset, fixed: plan.fixed, mode: Range.style(frame.scale), corner: plan.corner };
  let now = first; corner(first.inset, frame); report(first);

  // 立体でも、図と同じ向きに離す
  const spotsAt = (put) => { const still = rods(put, now.ways); return Spread.loosen(items.map((it, i) => { const q = put(centre(it)); return { marks: still[i] ? [] : [{ x: q.x + now.spots[i][0].x - now.real[i][0].x, y: q.y + now.spots[i][0].y - now.real[i][0].y }], group: it.group, off: it.off }; }), lead.least).map((v, i) => (still[i] ? [still[i].mid] : v)); };
  const rodsNow = () => (view.k === 0 ? now.still : rods(view.spot, now.ways)), spotsNow = () => (view.k === 0 ? now.spots : spotsAt(view.spot));
  const offsets = (boxes, spots, none) => boxes.map((b, i) => (b ? { x: b.x - spots[i][0].x, y: b.y - spots[i][0].y } : none[i]));
  const above = () => lead.sizes.map(({ w, h }) => ({ x: -w / 2, y: -24 - h }));
  // 枠は、印からのずれで持つ。立体の置き場所は止まる向きで一度だけ計算し、動く間はそこへ寄せる。だから文字は跳ばない
  let aim = above(), held = null, dim = null;
  function prepare(at) {
    const was = k; view.pose(1, at); const spots = spotsNow(), still = rodsNow(), sizes = lead.sizes, on = items.flatMap((it, i) => (it.off || !now.seen[i] ? [] : [i]));
    const boxes = Layout.solve(on.map((i) => ({ marks: spots[i], posts: still[i]?.posts, beam: still[i]?.beam, ...sizes[i] })), size, { upright: true, tight, fixed: now.fixed, quick: true }).boxes, all = items.map(() => null); on.forEach((i, n) => { all[i] = boxes[n]; });
    aim = offsets(all, spots, above()); dim = items.map((it) => [it.points.every(view.hidden)]); held ??= aim; view.pose(was, turn);
  }
  function draw(dt) {
    const k = view.k, spots = spotsNow();
    if (k === 0) { held = null; dim = null; return lead.draw(spots, now.boxes.map((b, i) => (now.seen[i] ? b : null)), now.real, now.dots, now.still, undefined, now.seen, now.cuts); }
    const pull = 1 - Math.exp(-dt / 0.3), mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }), flat = offsets(now.boxes, now.spots, now.boxes);
    held = (held ?? aim).map((h, i) => mix(h, aim[i], pull));
    lead.draw(spots, held.map((h, i) => { const o = flat[i] ? mix(flat[i], h, k) : k > 0.5 && now.seen[i] && h; return o && { x: spots[i][0].x + o.x, y: spots[i][0].y + o.y }; }), truth(view.spot), now.dots, rodsNow(), (i, j) => k > 0.9 && dim?.[i][j], now.seen);
  }
  let deep = false;
  function legend() {
    const solid = view.k > 0; if (solid !== deep) { deep = solid; report(now); caption(now, now.lost.length, { corner: now.corner }); } const bar = Frame.bar(now.frame.metres, size.w * 0.2); $('field').classList.toggle('deep', solid);
    $('bar').style.width = `${bar.px}px`; $('bar').textContent = bar.label; $('bar').hidden = solid;
    $('scale').textContent = solid ? `立体表示（縮尺は場所により異なる${view.times > 1 ? `。高さは${view.times}倍に強調` : ''}）` : `北が上　${Frame.name(now.frame.scale)}（幅15cmのとき）`;
  }

  // 担当者が図を動かす。動いている間は枠を印に付けたまま運び、止まったら、その範囲だけで置き直す
  let rest = 0, trip = 0, loose = false; // loose: 動かした後、まだ置き直していない
  const busy = (text = '') => { $('busy').hidden = !text; $('busy').textContent = text; }, WAIT = '図を組んでいます', HOLED = '地図の一部を取得できません。この図は使わないでください', CROWD = '印が混み合って見分けられません。拡大してください', OVER = '印が左上の四角書きに重なっています。図を少し動かしてください', BARE = '文字を置けない件が多くあります。拡大するか、図を動かしてください';
  // 組み終わった図に残す断り。なければ空
  const verdict = () => { if (ground.torn) return HOLED; if (now === first) return ''; const n = now.seen.filter(Boolean).length; return now.crowd || now.clash ? CROWD : clear(now).some((p) => stamps.some((r) => p.x > r.x - 10 && p.x < r.x + r.w + 10 && p.y > r.y - 10 && p.y < r.y + r.h + 10)) ? OVER : now.lost.length > 2 && now.lost.length > 0.2 * n ? BARE : ''; };
  // 下敷きが揃い、描き終わったのを確かめてから、途中だという断りを消す。取れなければ、断りを出したままにする
  async function verify(me) {
    busy(WAIT); const got = await Base.sound(now.frame, photo); if (me !== trip) return;
    if (!got.torn) { if (view.holed) view.resheet(true); const done = await view.drawn(30000); if (me !== trip) return; got.torn = !done || view.holed; }
    ground = got; report(now); busy(verdict());
  }
  // 立体のあいだも、下敷きが欠けたら断る
  async function overlook(me) { busy(WAIT); const got = await Base.sound(now.frame, photo); if (me !== trip) return; got.torn ||= view.holed; ground = got; report(now); busy(verdict()); }
  view.map.on('error', (e) => { if (e.sourceId === 'sheet' && view.k > 0) { ground = { ...ground, torn: true }; report(now); busy(HOLED); } });
  const same = () => $('home').hidden = now === first;
  function roam() {
    trip++; loose = true; clearTimeout(rest); busy(WAIT);
    const c = view.map.getCenter(), at = place(Frame.seen({ lat: c.lat, lon: c.lng }, view.map.getZoom(), size), now.ways), was = now;
    const mode = Range.style(at.frame.scale); lead.dress(mode);
    now = { ...at, mode, lost: was.lost, corner: was.corner ?? 0, inset: null, fixed: stamps, boxes: offsets(was.boxes, was.spots, was.boxes).map((o, i) => o && { x: at.spots[i][0].x + o.x, y: at.spots[i][0].y + o.y }) };
    view.look(now.frame); caption(now, 0, { corner: now.corner }); if (was.inset) corner(null); same(); draw(0); legend(); report(now); rest = setTimeout(arrange, 250);
  }
  async function arrange() {
    const me = ++trip, at = now.frame, sizes = lead.sizes; view.resheet(); report(now);
    const [small, ink] = await Promise.all([Inset.wanted(at.scale * 0.999) ? Base.around(at.centre, Inset.box(size)) : null, Base.measure(at).then((f) => f(0, 0), () => null)]);
    if (me !== trip || view.k > 0) return;
    const live = items.filter((_, i) => now.seen[i]), plate = caption(now, now.seen.filter(Boolean).length, { points: clear(now) }), seals = plate ? [...stamps, plate] : stamps, spot = small && Inset.corner(size, live.flatMap((it) => it.points.map(at.toScreen)), links(live, at.toScreen), seals), inset = spot && { at: spot, ...small, centre: at.centre }, fixed = spot ? [...seals, spot] : seals;
    // 初めて両矢印になった区間だけ、引く側を選ぶ
    const fresh = stage(items, at, lead, fixed, ink).spans, next = place(at, now.ways.map((w, i) => (w != null && w !== usual(i) ? w : fresh[i]?.way ?? w)));
    const on = items.flatMap((_, i) => (next.seen[i] ? [i] : [])), avoid = on.flatMap((i) => (next.dots[i][0] ? [{ x: next.real[i][0].x - 2, y: next.real[i][0].y - 2, w: 4, h: 4 }] : []));
    const done = Layout.solve(on.map((i) => ({ marks: next.spots[i], posts: next.still[i]?.posts, beam: next.still[i]?.beam, ...sizes[i] })), size, { fixed, avoid, ink, tight, close: on.length > 20, quick: on.length > 30, keep: on.map((i) => now.boxes[i]) });
    const boxes = items.map(() => null); on.forEach((i, n) => { boxes[i] = done.boxes[n]; });
    const from = now.boxes; now = { ...next, mode: now.mode, inset, fixed, boxes, lost: done.missing.map((n) => on[n]), corner: plate.corner, clash: plate.clash }; loose = false; caption(now, now.lost.length, now); corner(inset, at); report(now); verify(me);
    // 枠を、新しい所へ滑らせる
    let t = 0, last = null; const goal = now, slide = (time) => { if (me !== trip) return; t = Math.min(1, t + (last == null ? 0 : (time - last) / 250)); last = time; now = t < 1 ? { ...goal, boxes: boxes.map((b, i) => b && (from[i] ? { x: from[i].x + (b.x - from[i].x) * ease(t), y: from[i].y + (b.y - from[i].y) * ease(t) } : b)) } : goal; draw(0); if (t < 1) requestAnimationFrame(slide); }; slide(performance.now());
  }
  // 開いたときの図に、そっくり戻す
  function home() {
    const me = ++trip; loose = false; run++; clearTimeout(rest); clearTimeout(idle); view.map.stop(); k = 0; turn = 0; lead.dress(first.mode); now = first; caption(first, 0, first); view.look(frame); view.rest(); view.pose(0); view.free(!near()); view.resheet(); corner(first.inset, frame); same(); draw(0); legend(); report(now); verify(me);
  }
  // 動きは一本の時計で進める。run が変われば、前の動きは止まる
  let run = 0, k = 0, turn = 0, idle = 0;
  function animate(seconds, step) {
    const me = ++run;
    return new Promise((done) => { let t = 0, last = null; const f = (time) => { if (me !== run) return done(false); const dt = last == null ? 0 : Math.min(0.25, (time - last) / 1000); last = time; t = Math.min(seconds, t + dt); step(seconds ? t / seconds : 1); view.pose(k, turn); draw(dt); legend(); if (t >= seconds) return done(true); requestAnimationFrame(f); }; requestAnimationFrame(f); });
  }
  const settle = (seconds = 2.2) => { const from = k; return animate(seconds * from, (t) => { k = from * (1 - ease(t)); if (t === 1) k = 0; }).then((done) => { if (done) { view.rest(); view.pose(0); view.free(!near()); if (loose) arrange(); else verify(++trip); } return done; }); };
  // 標高は、立体を初めて開くときに読む
  const LABEL = $('solid').textContent;
  async function solid() {
    $('solid').textContent = '立体を準備しています'; const ok = await view.raise(15000);
    $('solid').textContent = ok ? LABEL : '標高を取得できず、立体を出せません'; if (!ok) setTimeout(() => { $('solid').textContent = LABEL; }, 5000);
    return ok;
  }
  // 図を動かした直後なら、置き直しが済んだことにしてから立体にする
  const raise = async (seconds = 1.6) => { if (!(await solid())) return false; view.map.stop(); clearTimeout(rest); overlook(++trip); view.free(false); const from = k; prepare(turn); return animate(seconds * (1 - from), (t) => { k = from + (1 - from) * ease(t); }); };
  const swing = (seconds) => { const from = turn, to = from <= 0 ? 20 : -20; prepare(to); return animate(seconds, (t) => { turn = from + (to - from) * ease(t); }); };
  const tour = async () => { turn = -20; if (await raise() && await swing(5)) await settle(); };
  // 指でページを広げているあいだは、なぞるとページの中を動く
  const near = () => (visualViewport?.scale ?? 1) > (document.querySelector('meta[name=viewport]').content.startsWith('width=device') ? 1.05 : 1.05 * screen.width / innerWidth);

  draw(0); legend(); view.follow(() => draw(0));
  if (!(await view.ready(30000))) throw Base.fault('地形図の表示に時間がかかりすぎています。時間をおいて開き直してください。');
  Base.check(); ground = { torn: false, bare: Base.bare }; report(now); // 画像のない範囲があれば、ここで書き足す
  $('map').classList.add('ready');
  if (want.stamps.some((v) => v.startsWith('試験'))) $('tail').textContent += `開いてから図ができるまで ${(performance.now() / 1000).toFixed(1)}秒。`;

  const COARSE = shown.some((it) => it.coarse), top = COARSE ? Frame.at(frame.centre, Range.NEAR, size).zoom + 0.02 : 18, LIMIT = '町名までの件があるため、拡大はここまでです'; view.map.setMaxZoom(Math.max(frame.zoom, top));
  const reach = () => { const end = view.map.getZoom() > view.map.getMaxZoom() - 0.2; $('more').disabled = end; $('more').title = !end ? '拡大。キリのよい縮尺へ' : COARSE ? LIMIT : 'これより大きい地図はありません'; $('limit').hidden = !(end && COARSE); $('limit').textContent = LIMIT; }; view.map.on('moveend', reach); reach();
  const rule = Rule.create(view.map, size.w, Frame.PAPER); $('less').after(rule.box); view.roam(roam);
  $('less').addEventListener('click', () => rule.step(-1)); $('more').addEventListener('click', () => rule.step(1)); $('home').addEventListener('click', home);
  // 立体のあいだは、なぞると向きが変わる
  let hold = null;
  const linger = () => { clearTimeout(idle); prepare(turn); animate(1.2, () => {}); idle = setTimeout(() => settle(), 3000); };
  $('field').addEventListener('pointerdown', (e) => { if (k === 0 || near() || $('tools').contains(e.target)) return; hold = e.clientX; clearTimeout(idle); $('field').setPointerCapture(e.pointerId); run++; });
  $('field').addEventListener('pointermove', (e) => { if (hold == null) return; const d = e.clientX - hold; hold = e.clientX; turn = Math.max(-180, Math.min(180, turn + d * 0.3)); if (k === 1) animate(0, () => {}); });
  const release = () => { if (hold == null) return; hold = null; if (k > 0) linger(); };
  $('field').addEventListener('pointerup', release); $('field').addEventListener('pointercancel', release);
  visualViewport?.addEventListener('resize', () => { $('field').classList.toggle('near', near()); if (k === 0) view.free(!near()); });
  $('solid').addEventListener('click', () => { clearTimeout(idle); tour(); });
  let quiet; const wake = () => { $('tools').classList.add('on'); clearTimeout(quiet); quiet = setTimeout(() => $('tools').classList.remove('on'), 3000); }; addEventListener('pointermove', wake); addEventListener('pointerdown', wake);
  window.core = { want, frame, plan, view, lead, rule, raise, settle, swing, tour, home, get now() { return now; }, get k() { return k; } };
}
addEventListener('hashchange', () => location.reload());
start().catch((e) => { console.error(e); page('図を表示できませんでした', e?.say ?? 'このサイトの中で問題が起きて、図を組めませんでした。リンクと下の文を、作った人に伝えてください。', ...(e?.say ? [] : [String(e?.message ?? e)])); });
