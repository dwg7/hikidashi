// 引き出し線: 画面上の印と文字枠の大きさから、枠の置き場所を決める。地図も意味も知らない。
// 決まり（必ず守る）: 枠どうしは重ねない。枠と線で、ほかの印を隠さない。線は交差させず、ほかの枠を横切らず、辺のすぐ横も通らない。備品（凡例など）に重ねない。
// 良さ（小さいほど良い）: 下敷きの大事な所を隠さない。線は短い。
// 乱数も時刻も使わないので、同じ入力なら同じ配置になる。
const Layout = (() => {
  const LOOSE = { GAP: 6, STEP: 12, CLEAR: 13, THIN: 9, HUG: 5 }, TIGHT = { GAP: 4, STEP: 8, CLEAR: 10, THIN: 7, HUG: 3.5 }, ON = 6;
  const hit = (a, b, g = 0) => a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;
  const near = (p, r) => ({ x: Math.max(r.x, Math.min(r.x + r.w, p.x)), y: Math.max(r.y, Math.min(r.y + r.h, p.y)) });
  const side = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const same = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 0.5;
  // 同じ印から出る線どうしは、交差とみなさない
  const cross = (a, b, c, d) => !same(a, c) && side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
  const toLine = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
  // g: 辺のすぐ横を通る線も、横切ったとみなす幅
  const through = (a, b, r, g = 0) => { let t0 = 0, t1 = 1; for (const [p, d, lo, hi] of [[a.x, b.x - a.x, r.x - g, r.x + r.w + g], [a.y, b.y - a.y, r.y - g, r.y + r.h + g]]) { if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue; } const u = (lo - p) / d, v = (hi - p) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); } return t0 <= t1; };

  // ink: { step, cols, rows, sum } 下敷きの大事さの積算表。sum[(行)*(cols+1)+(列)]
  const inkOf = (ink, r) => { if (!ink) return 0; const c = (v, n) => Math.max(0, Math.min(n, Math.round(v / ink.step))), w = ink.cols + 1; const x0 = c(r.x, ink.cols), x1 = c(r.x + r.w, ink.cols), y0 = c(r.y, ink.rows), y1 = c(r.y + r.h, ink.rows); return ink.sum[y1 * w + x1] - ink.sum[y0 * w + x1] - ink.sum[y1 * w + x0] + ink.sum[y0 * w + x0]; };

  // items: [{ marks: [{x,y}], w, h, group, posts, beam }] posts と beam は区間の件だけ: 両端の線と、両矢印か道をなぞった折れ線。枠でもほかの線でも隠さない
  //  frame: { w, h }  fixed: [{x,y,w,h}]  upright: 立体用。枠を印の真上に立てる
  // avoid: [{x,y,w,h}] 枠では隠さないが、線は通ってよい小さな物
  // tight: 件数が多く文字を小さくした図。間を詰める  quick: 混んでいても詰め直さない（縮尺や中心の見当を付けるとき）
  // close: 線が枠の辺のすぐ横を通ってもよい。そうしないと入りきらないとき
  // keep: 前の図の枠。置ける限り、そのままの所に置く
  // group: 0 から始まる追加の回。後の回の枠は、前の回の枠をなるべく動かさずに置く
  function solve(items, frame, { fixed = [], avoid = [], ink = null, upright = false, tight = false, quick = false, keep = null, close = false } = {}) {
    const { GAP, STEP, CLEAR, THIN } = tight ? TIGHT : LOOSE, HUG = close ? 0 : (tight ? TIGHT : LOOSE).HUG;
    const diag = Math.hypot(frame.w, frame.h), group = (i) => items[i].group ?? 0, s = items.map(() => null), tried = items.map(() => 0);
    const gone = items.map(() => false);
    const all = items.flatMap((it, i) => it.marks.map((m) => ({ ...m, i }))), last = Math.max(0, ...items.map((_, i) => group(i)));
    const bars = items.flatMap((it, i) => [...(it.posts ?? []).map(([a, b]) => ({ a, b, i, post: true })), ...(it.beam ?? []).slice(1).map((b, n) => ({ a: it.beam[n], b, i }))]);
    let marks = [], rods = [];

    // その枠を、ほかの枠と関係なく置けるか。置けるなら線と点数を付ける
    function option(i, x, y) {
      const it = items[i], r = { x, y, w: it.w, h: it.h };
      if (x < GAP || y < GAP || x + it.w > frame.w - GAP || y + it.h > frame.h - GAP) return null;
      if (fixed.some((f) => hit(r, f, GAP)) || avoid.some((f) => hit(r, f)) || marks.some((m) => m.x > x - CLEAR && m.x < x + it.w + CLEAR && m.y > y - CLEAR && m.y < y + it.h + CLEAR)) return null;
      const lines = it.marks.map((m) => [m, near(m, r)]);
      if (lines.some(([a, b]) => marks.some((m) => m.i !== i && m.x > Math.min(a.x, b.x) - THIN && m.x < Math.max(a.x, b.x) + THIN && m.y > Math.min(a.y, b.y) - THIN && m.y < Math.max(a.y, b.y) + THIN && toLine(m, a, b) < Math.min(THIN, 0.6 * Math.hypot(m.x - a.x, m.y - a.y))) || fixed.some((f) => through(a, b, f)))) return null;
      // 自分の矢印には線を付けるが、端の線は横切らない
      if (rods.some(({ a, b, i: j, post }) => through(a, b, r, GAP) || ((j !== i || post) && lines.some(([c, d]) => cross(c, d, a, b) && (post || toLine(c, a, b) > ON))))) return null; // 区間の線の上にある印からは、どちらの側へも引ける
      const mean = (f) => lines.reduce((v, l) => v + f(l), 0) / lines.length;
      const lean = upright ? mean(([a]) => Math.abs(x + it.w / 2 - a.x) + 2 * Math.max(0, y + it.h + 20 - a.y)) : 0;
      // 枠と線をすべて囲む範囲。離れた二つを早く見分けるため
      let x0 = x, y0 = y, x1 = x + it.w, y1 = y + it.h; for (const m of it.marks) { x0 = Math.min(x0, m.x); y0 = Math.min(y0, m.y); x1 = Math.max(x1, m.x); y1 = Math.max(y1, m.y); }
      return { r, lines, x0, y0, x1, y1, cost: 22 * (mean(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y)) + lean) / diag + 6 * inkOf(ink, r) / (it.w * it.h) * (ink ? ink.step ** 2 : 1) };
    }
    const total = () => s.reduce((v, p) => v + (p ? p.cost : 1000), 0);
    let memo = {};
    // 近い所から探し、なければ全体を探す
    function options(i, wide) {
      const key = `${i}${wide}`; if (memo[key]) return memo[key];
      const it = items[i], m = it.marks[0], out = [], reach = wide ? Infinity : 260;
      const from = (v) => Math.max(GAP, GAP + STEP * Math.ceil((v - GAP) / STEP));
      for (let y = from(m.y - reach - it.h); y + it.h <= frame.h - GAP && y <= m.y + reach; y += STEP) for (let x = from(m.x - reach - it.w); x + it.w <= frame.w - GAP && x <= m.x + reach; x += STEP) { const o = option(i, x, y); if (o) out.push(o); }
      return (memo[key] = out.sort((a, b) => a.cost - b.cost || a.r.y - b.r.y || a.r.x - b.r.x));
    }
    const clash = (p, q) => p.x0 <= q.x1 + GAP && q.x0 <= p.x1 + GAP && p.y0 <= q.y1 + GAP && q.y0 <= p.y1 + GAP && (hit(p.r, q.r, GAP) || p.lines.some(([a, b]) => through(a, b, q.r, HUG) || q.lines.some(([c, d]) => cross(a, b, c, d))) || q.lines.some(([a, b]) => through(a, b, p.r, HUG)));

    // いちばん良い所。ほかの枠をどけるほうが得なら、どける枠も返す。何度もどけられた枠と、前の回の枠は、どけにくくする
    function choose(i, wide, g, push) {
      let pick = null, least = Infinity, out = [];
      for (const o of options(i, wide)) {
        if (o.cost >= least) break;
        let cost = o.cost; const bump = [];
        for (let j = 0; j < s.length && cost < least; j++) if (s[j] && clash(o, s[j])) { bump.push(j); cost += push ? 1.5 + 2.5 * tried[j] + (group(j) < g ? 60 : 0) : Infinity; }
        if (cost < least) { least = cost; pick = o; out = bump; }
      }
      return { pick, out };
    }
    // 混んだ図のための詰め直し: いったん重なりを許して置き、重なった枠を動かす、入れ替えるを繰り返して、重なりを減らす
    // 乱数の種は決まった値なので、結果はいつも同じ
    function squeeze(g) {
      let seed = 1; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, pick = (list) => list[Math.floor(rnd() * list.length)];
      const ids = items.map((_, i) => i).filter((i) => group(i) <= g && !gone[i] && options(i, true).length), free = ids.filter((i) => group(i) === g || !s[i]), STEPS = 60000;
      if (!free.length) return; // どこにも置けない件だけが残った。詰め直しても変わらない
      const t = [...s]; for (const i of ids) t[i] ??= options(i, true)[0];
      const against = (i, o, skip = -1) => { let n = 0; for (const j of ids) if (j !== i && j !== skip && clash(o, t[j])) n++; return n; };
      let best = null, fewest = Infinity;
      for (let n = 0; n < STEPS; n++) {
        const heat = 3 * (1 - n / STEPS) ** 2 + 0.02, price = 6 + 30 * n / STEPS;
        let i = pick(free); for (let k = 0; k < 3 && !against(i, t[i]); k++) i = pick(free);
        const old = t[i], j = rnd() < 0.35 ? pick(free) : i;
        if (j !== i) {
          const mine = t[j], a = option(i, mine.r.x, mine.r.y), b = option(j, old.r.x, old.r.y); if (!a || !b) continue;
          const before = old.cost + mine.cost + price * (against(i, old, j) + against(j, mine, i) + clash(old, mine));
          const after = a.cost + b.cost + price * (against(i, a, j) + against(j, b, i) + clash(a, b));
          if (after <= before || rnd() < Math.exp((before - after) / heat)) { t[i] = a; t[j] = b; } else continue;
        } else {
          const list = options(i, true), o = rnd() < 0.5 ? option(i, old.r.x + STEP * Math.round(8 * rnd() - 4), old.r.y + STEP * Math.round(8 * rnd() - 4)) : list[Math.floor(rnd() ** 2 * list.length)];
          if (!o) continue;
          const d = old.cost - o.cost + price * (against(i, old) - against(i, o)); if (d >= 0 || rnd() < Math.exp(d / heat)) t[i] = o; else continue;
        }
        if (n % 20 === 0 || n > STEPS * 0.8) { const bad = ids.reduce((v, k) => v + (against(k, t[k]) ? 1 : 0), 0); if (bad < fewest) { fewest = bad; best = [...t]; if (!bad) break; } }
      }
      // 重なりが残ったら、重なりの多い枠から外す
      if (!best) return; const out = [...best];
      for (;;) { let worst = -1, most = 0; for (const i of ids) if (out[i]) { let n = 0; for (const j of ids) if (j !== i && out[j] && clash(out[i], out[j])) n++; if (n > most || (n === most && n && group(i) > group(worst))) { most = n; worst = i; } } if (worst < 0) break; out[worst] = null; }
      const lost = (v) => ids.filter((i) => !v[i]).length; if (lost(out) < lost(s)) for (const i of ids) s[i] = out[i];
    }
    for (let g = 0; g <= last; g++) {
      memo = {}; tried.fill(0);
      // 外した件(off)の場所は、次に足す件へ明け渡す
      items.forEach((it, i) => { gone[i] = Boolean(it.off) && group(i) < g; if (gone[i]) s[i] = null; });
      marks = all.filter((m) => group(m.i) <= g && !gone[m.i]); rods = bars.filter((m) => group(m.i) <= g && !gone[m.i]);
      const now = items.map((_, i) => i).filter((i) => group(i) === g).sort((a, b) => items[a].marks[0].x - items[b].marks[0].x || items[a].marks[0].y - items[b].marks[0].y || a - b);
      if (keep && g === 0) for (const i of now) if (keep[i]) { const o = option(i, Math.min(frame.w - GAP - items[i].w, Math.max(GAP, keep[i].x)), Math.min(frame.h - GAP - items[i].h, Math.max(GAP, keep[i].y))); if (o && !s.some((p) => p && clash(o, p))) s[i] = o; } // 図の外に出る枠は、縁まで寄せるだけにする
      // 新しい印を隠してしまう前の枠だけは、置き直す
      const queue = now.filter((i) => !s[i]); for (let i = 0; i < s.length; i++) if (group(i) < g && s[i] && !option(i, s[i].r.x, s[i].r.y)) { s[i] = null; queue.push(i); }
      let low = Infinity, kept = null;
      for (let n = 0; queue.length && n < 25 * items.length; n++) {
        const v = total(); if (v < low) { low = v; kept = [...s]; }
        const i = queue.shift(); let { pick, out } = choose(i, false, g, true); if (!pick) ({ pick, out } = choose(i, true, g, true));
        if (!pick) continue;
        for (const j of out) { s[j] = null; tried[j]++; queue.push(j); }
        s[i] = pick;
      }
      if (total() > low) s.splice(0, s.length, ...kept); // 終わらなければ、途中でいちばん良かった配置に戻す
      if (!quick && s.some((p, i) => !p && !gone[i] && group(i) <= g)) squeeze(g);
      // 仕上げ: どけ合いの後に空いた、もっと良い所へ寄せる
      for (let round = 0; round < 3; round++) for (const i of now) { const was = s[i]; if (was && keep?.[i] && g === 0 && was.r.x === keep[i].x && was.r.y === keep[i].y) continue; s[i] = null; const { pick } = choose(i, !was, g, false); s[i] = pick && (!was || pick.cost < was.cost) ? pick : was; }
    }
    return { boxes: s.map((p) => p && p.r), missing: s.flatMap((p, i) => (p ? [] : [i])), score: total() };
  }
  return { solve, near, hit, cross, through, toLine, inkOf };
})();
if (typeof module !== 'undefined') module.exports = Layout;
