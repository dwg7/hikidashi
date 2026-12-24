// 離す: 近すぎて重なる印を、見分けられるだけ離す。地図でいう転位。地図も意味も知らない。
// 後から足した件（group が大きい件）だけが動き、前からある印は動かない。外した件(off)の場所は、後の件へ明け渡す。
// 混み合って押し合いでは見分けられないときは、本当の位置を囲む輪に並べる。それでも読めなければ、読めない件を返す。
const Spread = (() => {
  const WIDEST = 2.3; // 輪の半径の上限（最小の間隔の何倍か）。これより遠いと、印と本当の位置のつながりを追えない
  const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const list = (items) => items.flatMap((it, i) => it.marks.map((m, j) => ({ x: m.x, y: m.y, i, j, g: it.group ?? 0, off: Boolean(it.off) })));
  const pack = (items, all) => items.map((it, i) => it.marks.map((_, j) => { const m = all.find((v) => v.i === i && v.j === j); return { x: m.x, y: m.y }; }));
  const apartFrom = (p, q) => p.i === q.i || (p.off && p.g < q.g) || (q.off && q.g < p.g); // 互いに気にしない二つ

  // 近すぎる二つを押し離すことを、落ち着くまで繰り返す
  function push(all, least) {
    for (let round = 0; round < 40; round++) {
      let moved = false;
      for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
        const p = all[a], q = all[b], dx = q.x - p.x, dy = q.y - p.y;
        if (Math.abs(dx) >= least || Math.abs(dy) >= least || apartFrom(p, q)) continue;
        const d = Math.hypot(dx, dy); if (d >= least - 0.1) continue;
        // 同じ位置なら左右に並べる。番号で少し向きを変える
        const t = 0.7 * (b - a - 1), ux = d < 0.01 ? Math.cos(t) : dx / d, uy = d < 0.01 ? Math.sin(t) : dy / d, need = least - d, share = p.g === q.g ? 0.5 : p.g < q.g ? 0 : 1;
        p.x -= ux * need * share; p.y -= uy * need * share; q.x += ux * need * (1 - share); q.y += uy * need * (1 - share); moved = true;
      }
      if (!moved) break;
    }
    return all;
  }
  // 印の読み取りやすさを調べる。root は本当の位置
  // dot: 大きく動いたので、本当の位置に点を置く印  lost: 点がほかの印に埋もれ、どこの話か追えない印
  function judge(all, root, least) {
    const R = least / 1.8, far = all.map((p, n) => gap(p, root[n]) > 0.6 * least), dot = all.map(() => false), lost = [];
    all.forEach((p, n) => {
      if (!far[n] || p.off) return;
      const over = all.flatMap((q, m) => (m !== n && !q.off && gap(q, root[n]) < 1.35 * R ? [m] : []));
      if (!over.length) dot[n] = true;
      else if (!over.some((m) => !far[m] && gap(p, all[m]) < 1.15 * least)) lost.push(n); // 本当の位置に動いていない印があり、その隣に並んでいれば、点がなくてもわかる
    });
    return { dot, lost };
  }
  // n と、本当の位置が近いつながりにある印
  function club(all, root, n, least) {
    const own = [n]; for (const a of own) all.forEach((q, b) => { if (!own.includes(b) && !q.off && q.g === all[n].g && gap(root[a], root[b]) < least) own.push(b); });
    return own;
  }
  // 混み合った印を、本当の位置を囲む輪に並べる
  function ring(all, root, lost, least) {
    const seen = new Set();
    for (const n of lost) {
      if (seen.has(n)) continue;
      const set = club(all, root, n, least);
      set.forEach((m) => seen.add(m));
      const c = { x: set.reduce((v, m) => v + root[m].x, 0) / set.length, y: set.reduce((v, m) => v + root[m].y, 0) / set.length }, reach = Math.max(...set.map((m) => gap(root[m], c)));
      const radius = Math.max(reach + 0.95 * least, set.length > 1 ? (1.02 * least) / (2 * Math.sin(Math.PI / set.length)) : 0); if (radius > WIDEST * least) continue;
      const angle = (m) => (gap(root[m], c) < 0.5 ? 0 : Math.atan2(root[m].y - c.y, root[m].x - c.x));
      set.sort((a, b) => angle(a) - angle(b) || a - b).forEach((m, k) => { const t = angle(set[0]) + (2 * Math.PI * k) / set.length; all[m].x = c.x + radius * Math.cos(t); all[m].y = c.y + radius * Math.sin(t); });
    }
    return all;
  }
  // items: [{ marks: [{x,y}], group, off }]  least: 見分けられる、印の中心どうしの間隔
  // 返すのは { at: 離した後の marks の配列, dots: 本当の位置に点を置くか, lost: 混みすぎて読めない所の件の番号 }
  function apart(items, least) {
    const root = list(items), one = items.map((it) => ({ marks: it.marks, off: it.off, group: 0 }));
    let all = null, seen = null;
    // 押し合い、輪、の順に試す。だめなら、前からある印も動かしてよいことにして、もう一度
    for (const [set, round] of [[items, false], [items, true], [one, false], [one, true]]) {
      all = push(list(set).filter((m) => set === items || !m.off), least);
      const own = all.map((m) => root.find((v) => v.i === m.i && v.j === m.j));
      seen = judge(all, own, least);
      if (seen.lost.length && round) { all = push(ring(all, own, seen.lost, least), least); seen = judge(all, own, least); }
      if (!seen.lost.length) break;
    }
    const own = all.map((m) => root.find((v) => v.i === m.i && v.j === m.j)), crowd = seen.lost.flatMap((n) => club(all, own, n, least));
    const full = root.map((m) => all.find((v) => v.i === m.i && v.j === m.j) ?? m);
    const dots = items.map((it, i) => it.marks.map((_, j) => seen.dot[all.findIndex((v) => v.i === i && v.j === j)] ?? false));
    return { at: pack(items, full), dots, lost: [...new Set(crowd.map((n) => all[n].i))].sort((a, b) => a - b) };
  }
  // 動いている間に使う。離した印を少しだけ押し合わせる。並べ方は変えないので、跳ばない
  const loosen = (items, least) => pack(items, push(list(items), least));
  return { apart, loosen };
})();
if (typeof module !== 'undefined') module.exports = Spread;
