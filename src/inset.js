// 位置図: 大きな縮尺の図の隅に置く、小さな広い地図。置くかどうかと、置く隅を決める。
const Inset = (() => {
  const layout = typeof require === 'function' ? require('./layout.js') : Layout;
  const LARGE = 50000, EDGE = 10, AWAY = 16; // 1/5万と、それより大きい縮尺に付ける
  const wanted = (scale) => scale <= LARGE;
  const box = (size) => { const w = Math.round(Math.max(150, Math.min(260, 0.2 * size.w))); return { w, h: Math.round(0.8 * w) }; };
  // 印も区間も隠さない隅を、決まった順に探す。どの隅もふさがっていれば null
  function corner(size, points, links, fixed) {
    const { w, h } = box(size), right = size.w - w - EDGE, low = size.h - h - EDGE;
    return [[right, EDGE], [EDGE, low], [right, low], [EDGE, EDGE]].map(([x, y]) => ({ x, y, w, h }))
      .find((r) => !fixed.some((f) => layout.hit(r, f, EDGE)) && !points.some((p) => layout.hit(r, { ...p, w: 0, h: 0 }, AWAY)) && !links.some(([a, b]) => layout.through(a, b, r, AWAY))) ?? null;
  }
  return { wanted, box, corner };
})();
if (typeof module !== 'undefined') module.exports = Inset;
