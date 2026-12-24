// 視点: 真上から見た図（k=0）と立体（k=1）の間を、同じ中心のまま行き来する。文字も意味も知らない。
const View = (() => {
  const PITCH = 52, BACK = 0.45;
  // 高さの強調は縮尺だけで決める
  const lift = (scale) => (scale >= 500000 ? 4 : scale >= 150000 ? 3 : scale >= 50000 ? 2 : 1);

  // relief: 立体にするときに足す { height, shade }
  function create(box, frame, style, relief) {
    const map = new maplibregl.Map({ container: box, style, center: [frame.centre.lon, frame.centre.lat], zoom: frame.zoom, pitch: 0, bearing: 0, maxPitch: 75, minZoom: 1, attributionControl: false, interactive: false, fadeDuration: 0, trackResize: false, canvasContextAttributes: { preserveDrawingBuffer: true } });
    const times = lift(frame.scale); let k = 0, solid = null;
    const faults = []; map.on('error', (e) => { faults.push({ source: e.sourceId, error: e.error }); console.warn(e.error?.message); });
    const until = (name, limit) => new Promise((done) => { let t; const over = () => (document.hidden ? wait() : done(false)), wait = () => { t = setTimeout(over, limit); }; wait(); map.once(name, () => { clearTimeout(t); done(true); }); }); // 裏にある間は、時間切れにしない
    // 平らな図の用意。下敷きが欠けたら、その誤りを投げる
    async function ready(limit) {
      const done = await until('load', limit), bad = faults.find((f) => f.source === 'sheet' || !f.source);
      if (bad) throw bad.error; return done;
    }
    // 立体の用意。標高を取れなければ false を返し、図は平らなまま
    function raise(limit) {
      return solid ??= (async () => {
        const from = faults.length;
        map.addSource('dem', relief.height()); map.addSource('shade', relief.height()); map.addLayer(relief.SHADE); map.setTerrain({ source: 'dem', exaggeration: 0 });
        const done = await until('idle', limit);
        if (done && !faults.slice(from).some((f) => (f.source === 'dem' || f.source === 'shade') && f.error?.status !== 404)) return true;
        map.setTerrain(null); map.removeLayer('shade'); map.removeSource('shade'); map.removeSource('dem'); solid = null; return false;
      })();
    }
    // turn: 立体のときの向き（度）。図に戻ると必ず北が上になる
    function pose(next, turn = 0) {
      k = next;
      if (k > 0 && !map.terrain) map.setTerrain({ source: 'dem', exaggeration: times * k });
      if (map.terrain) map.terrain.exaggeration = times * k;
      if (k > 0) map.setPaintProperty('shade', 'hillshade-exaggeration', 0.3 * k);
      if (k > 0) map.setLayoutProperty('shade', 'visibility', 'visible');
      map.jumpTo({ center: [frame.centre.lon, frame.centre.lat], zoom: frame.zoom - BACK * k, pitch: PITCH * k, bearing: turn * k });
    }
    // 図に戻ったら立体の部品を外し、開いたときと同じ絵にする
    function rest() { if (map.terrain) map.setTerrain(null); if (map.getLayer('shade')) map.setLayoutProperty('shade', 'visibility', 'none'); }
    const spot = (p) => { if (k === 0) return frame.toScreen(p); const q = map.project([p.lon, p.lat]); return { x: q.x, y: q.y }; };
    // 立体で、印が山の陰に入っているか
    function hidden(p) {
      if (k < 0.99) return false;
      const s = spot(p), g = map.unproject([s.x, s.y]), m = Math.cos(p.lat * Math.PI / 180) * 111320;
      return Math.hypot((g.lng - p.lon) * m, (g.lat - p.lat) * 111320) > 25 * frame.metres;
    }
    // 立体のあいだ、地図が描かれるたびに呼ぶ。標高は後から届くので、印はそのつど合わせる
    const follow = (f) => map.on('render', () => { if (k > 0) f(); });
    return { map, times, follow, ready, raise, pose, rest, spot, hidden, get k() { return k; } };
  }
  return { create };
})();
