// 区間: 二つの端を、両端から立てた線と両矢印で見せる形を決める。道の形(track)を渡されたら、矢印の代わりに、その線をなぞる。地図も意味も知らない。
const Span = (() => {
  const layout = typeof require === 'function' ? require('./layout.js') : Layout;
  const LEAST = 8 / 150; // 幅 15cm の図で 8mm。両端がこれより近ければ、矢印が潰れるので印一つにする
  const TAIL = 5; // 端の線が、矢印より先へ出る長さ
  const long = ([a, b], size) => Math.hypot(a.x - b.x, a.y - b.y) >= LEAST * size.w;
  const TICK = 9; // なぞった線の端に立てる、短い線の長さの半分
  // 見た目が変わらない範囲で、折れ線の点を減らす
  function thin(line, slack = 0.8) {
    if (line.length < 3) return line;
    let far = 0, cut = 0; for (let i = 1; i < line.length - 1; i++) { const d = layout.toLine(line[i], line[0], line.at(-1)); if (d > far) { far = d; cut = i; } }
    return far <= slack ? [line[0], line.at(-1)] : [...thin(line.slice(0, cut + 1), slack).slice(0, -1), ...thin(line.slice(cut), slack)];
  }
  const pairs = (line) => line.slice(1).map((q, i) => [line[i], q]);
  // 折れ線の、割合 t (0から1) の所
  function along(line, t) {
    const all = pairs(line), size = all.map(([a, b]) => Math.hypot(b.x - a.x, b.y - a.y)); let left = t * size.reduce((v, l) => v + l, 0);
    for (const [i, [a, b]] of all.entries()) { if (left <= size[i] || i === all.length - 1) { const u = size[i] ? Math.min(1, left / size[i]) : 0; return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }; } left -= size[i]; }
  }
  // way: 矢印なら、端からどれだけ離して引くか。正負で、どちらの側かを表す。なぞった線なら、札の線を付ける所(割合)
  function shape([a, b], way, track = null) {
    if (track) {
      const beam = thin(track), post = (p, q) => { const l = Math.hypot(q.x - p.x, q.y - p.y) || 1, n = { x: -(q.y - p.y) / l * TICK, y: (q.x - p.x) / l * TICK }; return [{ x: p.x - n.x, y: p.y - n.y }, { x: p.x + n.x, y: p.y + n.y }]; };
      return { beam, posts: [post(beam[0], beam[1]), post(beam.at(-1), beam.at(-2))], mid: along(beam, way), traced: true };
    }
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, n = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l }, off = (p, d) => ({ x: p.x + n.x * d, y: p.y + n.y * d });
    const beam = [off(a, way), off(b, way)], end = way + Math.sign(way) * TAIL;
    return { beam, posts: [[a, off(a, end)], [b, off(b, end)]], mid: { x: (beam[0].x + beam[1].x) / 2, y: (beam[0].y + beam[1].y) / 2 } };
  }
  // 図に見えている部分の真ん中。札はここに付ける。見えていなければ null
  function middle({ beam, mid, traced }, { w, h }) {
    const inside = (p) => p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h, [a, b] = beam;
    if (traced) {
      if (inside(mid)) return mid;
      const dots = Array.from({ length: 201 }, (_, i) => along(beam, i / 200)); let best = [], run = []; // いちばん長く続けて見えている所の真ん中
      for (const p of dots) { if (inside(p)) run.push(p); else run = []; if (run.length > best.length) best = run; } return best[best.length >> 1] ?? null;
    }
    let t0 = 0, t1 = 1;
    for (const [p, d, hi] of [[a.x, b.x - a.x, w], [a.y, b.y - a.y, h]]) { if (Math.abs(d) < 1e-9) { if (p < 0 || p > hi) return null; continue; } const u = -p / d, v = (hi - p) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
    if (t0 >= t1) return null; const t = (t0 + t1) / 2; return t0 === 0 && t1 === 1 ? mid : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  // 枠の外へ続く端ごとに、枠の縁と、続く向き
  function cuts({ beam, traced }, { w, h }) {
    const [a, b] = beam;
    const out = (p) => p.x < 0 || p.y < 0 || p.x > w || p.y > h, edge = (p, q) => { let t = 0; for (const [s, d, hi] of [[p.x, q.x - p.x, w], [p.y, q.y - p.y, h]]) if (Math.abs(d) > 1e-9) t = Math.max(t, Math.min(-s / d, (hi - s) / d)); const l = Math.hypot(p.x - q.x, p.y - q.y) || 1; return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, }; };
    // なぞった線は、端からたどって初めて枠に入る所。折れ点が枠の中に一つもないこともある
    if (traced) return [beam, [...beam].reverse()].flatMap((line) => { if (!out(line[0])) return []; const hit = pairs(line).find(([p, q]) => layout.through(p, q, { x: 0, y: 0, w, h })); return hit ? [edge(...hit)] : []; });
    return [[a, b], [b, a]].flatMap(([p, q]) => (out(p) ? [edge(p, q)] : []));
  }
  const lines = (s) => [...pairs(s.beam), ...s.posts];
  // items: [{ ends: [{x,y},{x,y}] か null, track, marks: [{x,y}], group, off }] 区間でない件は ends が null
  // 矢印が、ほかの印、ほかの区間、備品、下敷きの大事な所をなるべく避ける側を選ぶ。後から足した件は見ないので、足しても矢印は動かない
  function pick(items, size, reach, { fixed = [], ink = null } = {}) {
    const out = items.map(() => null), order = items.map((_, i) => i).filter((i) => items[i].ends).sort((a, b) => items[a].group - items[b].group || !items[a].track - !items[b].track || a - b); // なぞった線は動かせないので、先に決める
    for (const i of order) {
      const g = items[i].group, seen = (j) => j !== i && items[j].group <= g && !(items[j].off && items[j].group < g);
      const others = items.flatMap((it, j) => (seen(j) ? it.marks : [])), taken = out.flatMap((s, j) => (s && seen(j) ? lines(s) : []));
      let least = Infinity;
      if (items[i].track) {
        for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) { // 札の線を付ける所。ほかの印や備品に近い所は避ける
          const s = shape(items[i].ends, t, items[i].track), m = s.mid, r = { x: m.x - 1, y: m.y - 1, w: 2, h: 2 }, cost = 20 * Math.abs(t - 0.5) + 30 * others.filter((q) => Math.hypot(q.x - m.x, q.y - m.y) < 0.8 * reach).length + (fixed.some((f) => layout.hit(r, f, 8)) || m.x < 8 || m.y < 8 || m.x > size.w - 8 || m.y > size.h - 8 ? 200 : 0);
          if (cost < least - 1e-9) { least = cost; out[i] = { ...s, way: t }; }
        }
        continue;
      }
      for (const far of [1, 1.7, 2.4]) for (const side of [-1, 1]) {
        const s = shape(items[i].ends, side * far * reach), own = lines(s); let cost = 4 * far;
        for (const p of [...s.beam, ...s.posts.map((v) => v[1])]) if (p.x < 8 || p.y < 8 || p.x > size.w - 8 || p.y > size.h - 8) cost += 200;
        for (const [a, b] of own) {
          if (fixed.some((r) => layout.through(a, b, r, 4))) cost += 200;
          cost += 30 * others.filter((m) => layout.toLine(m, a, b) < 0.7 * reach).length + 60 * taken.filter(([c, d]) => layout.cross(a, b, c, d)).length;
        }
        const [a, b] = s.beam, N = 12; let hid = 0;
        for (let n = 0; n <= N; n++) hid += layout.inkOf(ink, { x: a.x + (b.x - a.x) * n / N - 8, y: a.y + (b.y - a.y) * n / N - 8, w: 16, h: 16 }) * (ink ? ink.step ** 2 : 1) / 256 / (N + 1);
        cost += 4 * hid;
        if (cost < least - 1e-9) { least = cost; out[i] = { ...s, way: side * far * reach }; }
      }
    }
    return out;
  }
  return { long, shape, pick, middle, cuts, lines, pairs, along };
})();
if (typeof module !== 'undefined') module.exports = Span;
