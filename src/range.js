// 範囲: どの件に合わせて、縮尺と中心を決めるか。地図も画面の部品も知らない。
const Range = (() => {
  const shape = typeof require === 'function' ? require('./frame.js') : Frame;
  const TOWN = 200000; // 町名までしかわからない件があれば、これより大きい縮尺にしない
  const LINE = 500000; // これと、これより小さい縮尺では、札を1行にする
  const style = (scale) => (scale >= LINE * 0.999 ? 'line' : scale < TOWN * 0.999 ? 'town' : 'full');
  const NEAR = 50000; // 町名までしかわからない件がある図は、担当者が動かしても、これより大きく見せない。町の代表の位置が、起きた場所に見えてしまう
  const EDGE = 30;
  const marks = (items) => items.flatMap((it) => [...it.points, ...(it.track ?? [])]); // 道が両端より外へふくらむ区間も、図に収める
  // 中心は初めからある件で決める。足した件は、図に入る限り、図を動かさない
  const base = (items) => { const first = items.filter((it) => it.group === 0); return marks(first.length ? first : items); };
  function holds(points, frame) {
    const q = points.map(frame.toScreen), wide = (k) => Math.max(...q.map((p) => p[k])) - Math.min(...q.map((p) => p[k]));
    return wide('x') <= frame.size.w - 2 * EDGE && wide('y') <= frame.size.h - 2 * EDGE;
  }
  // step: 何段小さい縮尺にするか。いちばん小さい縮尺でも収まらなければ null
  function start(items, size, step = 0) {
    const least = items.some((it) => it.coarse) ? TOWN : 0, all = marks(items);
    let frame = shape.fit(base(items), size, step, least);
    if (!holds(all, frame)) frame = shape.fit(all, size, step, least);
    return holds(all, frame) ? frame : null;
  }
  // 外した件は、並びを保つために場所だけ残す。ただし、残すと縮尺が変わる件（位置の間違いを直した後など）は、残さない
  function cast(items, size) {
    const live = items.filter((it) => !it.off), goal = start(live, size)?.scale, kept = new Set(live);
    for (const it of items) if (it.off) { kept.add(it); if (start(items.filter((v) => kept.has(v)), size)?.scale !== goal) kept.delete(it); }
    return items.filter((it) => kept.has(it));
  }
  return { style, start, cast, base, marks, EDGE, TOWN, NEAR };
})();
if (typeof module !== 'undefined') module.exports = Range;
