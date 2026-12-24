// 図の枠: 縮尺と範囲を決める。きりのよい縮尺から、印がすべて入り、文字を置く余地が残る最も大きいものを選ぶ。
// 縮尺の分母は、図を幅 15cm で資料に貼ったときの値。
const Frame = (() => {
  const SCALES = [10000, 25000, 50000, 100000, 150000, 200000, 300000, 500000, 1000000, 2000000, 5000000, 10000000, 15000000, 20000000];
  const PAPER = 0.15, ROOM = 0.84;
  const R = 6378137, rad = Math.PI / 180;
  const merc = ({ lat, lon }) => ({ x: R * lon * rad, y: R * Math.asinh(Math.tan(lat * rad)) });
  // その緯度の、東西方向の縮み。地球の丸みは GRS80 楕円体で測る(縮尺の部品と同じ)
  const E2 = (2 - 1 / 298.257222101) / 298.257222101, local = (lat) => Math.cos(lat * rad) / Math.sqrt(1 - E2 * Math.sin(lat * rad) ** 2);
  const back = ({ x, y }) => ({ lon: x / R / rad, lat: Math.atan(Math.sinh(y / R)) / rad });

  // least: これより大きい縮尺にしない（分母の下限）
  // step: 文字が入りきらないとき、何段小さい縮尺にするか
  function fit(points, size, step = 0, least = 0) {
    const m = points.map(merc), xs = m.map((p) => p.x), ys = m.map((p) => p.y);
    const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    const centre = back(mid), k = local(centre.lat);
    const wide = (Math.max(...xs) - Math.min(...xs)) * k, tall = (Math.max(...ys) - Math.min(...ys)) * k;
    const i = SCALES.findIndex((s) => s >= least && wide <= PAPER * s * ROOM && tall <= PAPER * s * size.h / size.w * ROOM);
    return at(centre, SCALES[Math.min(SCALES.length - 1, (i < 0 ? SCALES.length : i) + step)], size);
  }
  // 中心と縮尺から、画面の位置に直す関数を作る
  function at(centre, scale, size) {
    const c = merc(centre), metres = PAPER * scale / size.w, unit = metres / local(centre.lat);
    return {
      centre, scale, size, metres,
      zoom: Math.log2(2 * Math.PI * R / (512 * unit)), // MapLibre のズーム（512px が基準）
      toScreen: (p) => { const q = merc(p); return { x: size.w / 2 + (q.x - c.x) / unit, y: size.h / 2 - (q.y - c.y) / unit }; },
      moved: (dx, dy) => at(back({ x: c.x + dx * size.w * unit, y: c.y - dy * size.h * unit }), scale, size),
    };
  }
  // 地図の部品の中心とズームから作る。担当者が動かした後の図
  const seen = (centre, zoom, size) => at(centre, 2 * Math.PI * R / (512 * 2 ** zoom) * local(centre.lat) * size.w / PAPER, size);
  // キリのよい値ならそのまま、半端なら「約」を付けて3桁で書く
  function name(scale) { const p = Number(scale.toPrecision(2)); return Math.abs(scale / p - 1) < 5e-4 ? `1/${p.toLocaleString()}` : `約1/${Number(scale.toPrecision(3)).toLocaleString()}`; }
  function bar(metres, max) {
    const top = max * metres, base = 10 ** Math.floor(Math.log10(top)), len = [5, 2, 1].map((v) => v * base).find((v) => v <= top);
    return { px: len / metres, label: len >= 1000 ? `${len / 1000}km` : `${len}m` };
  }
  return { fit, at, seen, name, bar, SCALES, PAPER };
})();
if (typeof module !== 'undefined') module.exports = Frame;
