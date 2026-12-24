// 視点: 真上から見た図（k=0）と立体（k=1）の間を、同じ中心のまま行き来する。文字も意味も知らない。
const View = (() => {
  const PITCH = 52, BACK = 0.45;
  // 高さの強調は縮尺だけで決める
  const lift = (scale) => (scale >= 500000 ? 4 : scale >= 150000 ? 3 : scale >= 50000 ? 2 : 1);

  function create(box, frame, style) {
    const map = new maplibregl.Map({ container: box, style, center: [frame.centre.lon, frame.centre.lat], zoom: frame.zoom, pitch: 0, bearing: 0, maxPitch: 75, minZoom: 1, attributionControl: false, interactive: false, fadeDuration: 0, canvasContextAttributes: { preserveDrawingBuffer: true } });
    const times = lift(frame.scale); let k = 0;
    // turn: 立体のときの向き（度）。図に戻ると必ず北が上になる
    function pose(next, turn = 0) {
      k = next;
      if (map.terrain) map.terrain.exaggeration = times * k;
      map.setPaintProperty('shade', 'hillshade-exaggeration', 0.3 * k);
      map.jumpTo({ center: [frame.centre.lon, frame.centre.lat], zoom: frame.zoom - BACK * k, pitch: PITCH * k, bearing: turn * k });
    }
    const spot = (p) => { if (k === 0) return frame.toScreen(p); const q = map.project([p.lon, p.lat]); return { x: q.x, y: q.y }; };
    // 立体で、印が山の陰に入っているか
    function hidden(p) {
      if (k < 0.99) return false;
      const s = spot(p), g = map.unproject([s.x, s.y]), m = Math.cos(p.lat * Math.PI / 180) * 111320;
      return Math.hypot((g.lng - p.lon) * m, (g.lat - p.lat) * 111320) > 25 * frame.metres;
    }
    return { map, times, pose, spot, hidden, get k() { return k; } };
  }
  return { create };
})();
