// 離す: 近すぎて重なる印を、見分けられるだけ離す。地図でいう転位。地図も意味も知らない。
// 後から足した件（group が大きい件）だけが動き、前からある印は動かない。外した件(off)の場所は、後の件へ明け渡す。
const Spread = (() => {
  // items: [{ marks: [{x,y}], group, off }]  least: 印の中心どうしの最小の間隔。返すのは、離した後の marks の配列
  function apart(items, least) {
    const all = items.flatMap((it, i) => it.marks.map((m) => ({ x: m.x, y: m.y, i, g: it.group ?? 0, off: it.off })));
    for (let round = 0; round < 40; round++) {
      let moved = false;
      for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
        const p = all[a], q = all[b], dx = q.x - p.x, dy = q.y - p.y;
        if (p.i === q.i || Math.abs(dx) >= least || Math.abs(dy) >= least || (p.off && p.g < q.g) || (q.off && q.g < p.g)) continue;
        const d = Math.hypot(dx, dy); if (d >= least - 0.1) continue;
        // 同じ位置なら左右に並べる。3つ以上が一直線に固まらないよう、番号で少し向きを変える
        const t = 0.7 * (b - a - 1), ux = d < 0.01 ? Math.cos(t) : dx / d, uy = d < 0.01 ? Math.sin(t) : dy / d, need = least - d, share = p.g === q.g ? 0.5 : p.g < q.g ? 0 : 1;
        p.x -= ux * need * share; p.y -= uy * need * share; q.x += ux * need * (1 - share); q.y += uy * need * (1 - share); moved = true;
      }
      if (!moved) break;
    }
    return items.map((_, i) => all.filter((m) => m.i === i).map(({ x, y }) => ({ x, y })));
  }
  // 二つの印を半分ずつ離したときより大きく動いたか。動いた印には、本当の位置を添える
  const far = (p, q, least) => Math.hypot(p.x - q.x, p.y - q.y) > 0.6 * least;
  return { apart, far };
})();
if (typeof module !== 'undefined') module.exports = Spread;
