// 視点: 真上から見た図（k=0）と立体（k=1）の間を、同じ中心のまま行き来する。文字も意味も知らない。
const View = (() => {
  const PITCH = 52, BACK = 0.45;
  // 高さの強調は縮尺だけで決める
  const lift = (scale) => (scale >= 500000 ? 4 : scale >= 150000 ? 3 : scale >= 50000 ? 2 : 1);

  // relief: 立体にするときに足す { height, shade }
  function create(box, frame, photo, relief) {
    const map = new maplibregl.Map({ container: box, style: relief.style(frame, photo), center: [frame.centre.lon, frame.centre.lat], zoom: frame.zoom, pitch: 0, bearing: 0, maxPitch: 75, minZoom: relief.floor(frame, photo), maxZoom: 18, attributionControl: false, locale: { 'Map.Title': '地図' }, dragRotate: false, pitchWithRotate: false, touchPitch: false, boxZoom: false, fadeDuration: 0, trackResize: false, canvasContextAttributes: { preserveDrawingBuffer: true } });
    map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation(); let k = 0, solid = null, posing = false, worn = frame, patched = 0; const kind = (f) => { const s = relief.sheet(f, photo); return s.tiles[0] + s.tileSize; };
    const faults = []; map.on('error', (e) => { faults.push({ source: e.sourceId, error: e.error }); console.warn(e.error?.message); });
    const until = (name, limit) => new Promise((done) => { let t; const over = () => (document.hidden ? wait() : done(false)), wait = () => { t = setTimeout(over, limit); }; wait(); map.once(name, () => { clearTimeout(t); done(true); }); }); // 裏にある間は、時間切れにしない
    const drawn = (limit) => { const done = until('idle', limit); map.triggerRepaint(); return done; }; // いまの範囲を描き終えるまで待つ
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
      // 強調は setTerrain で渡し直す。map.terrain に直接書くと、描く地面だけが変わり、印の高さ (project) が古いまま残る
      const tall = lift(frame.scale) * k, land = map.getTerrain();
      if (land ? land.exaggeration !== tall : k > 0) map.setTerrain({ source: 'dem', exaggeration: tall });
      if (k > 0) map.setPaintProperty('shade', 'hillshade-exaggeration', 0.3 * k);
      if (k > 0) map.setLayoutProperty('shade', 'visibility', 'visible');
      posing = true; map.jumpTo({ center: [frame.centre.lon, frame.centre.lat], zoom: frame.zoom - BACK * k, pitch: PITCH * k, bearing: turn * k }); posing = false;
    }
    // 図に戻ったら立体の部品を外し、開いたときと同じ絵にする
    function rest() { if (map.getTerrain()) map.setTerrain(null); if (map.getLayer('shade')) map.setLayoutProperty('shade', 'visibility', 'none'); }
    const spot = (p) => { if (k === 0) return frame.toScreen(p); const q = map.project([p.lon, p.lat]); return { x: q.x, y: q.y }; };
    // 立体で、印が山の陰に入っているか
    function hidden(p) {
      if (k < 0.99) return false;
      const s = spot(p), g = map.unproject([s.x, s.y]), m = Math.cos(p.lat * Math.PI / 180) * 111320;
      return Math.hypot((g.lng - p.lon) * m, (g.lat - p.lat) * 111320) > 25 * frame.metres;
    }
    // 立体のあいだ、地図が描かれるたびに呼ぶ。標高は後から届くので、印はそのつど合わせる
    const follow = (f) => map.on('render', () => { if (k > 0) f(); });
    // 担当者が図を動かすたびに呼ぶ
    const roam = (f) => map.on('move', () => { if (!posing && k === 0) f(); });
    // 指や輪で動かせるようにするか
    const free = (on) => { for (const h of ['scrollZoom', 'dragPan', 'touchZoomRotate', 'doubleClickZoom', 'keyboard']) map[h][on ? 'enable' : 'disable'](); if (on) { map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation(); } };
    const look = (next) => { frame = next; };
    // 下敷きは縮尺で変わる(標準地図と淡色地図、写真のタイルの細かさ)。worn: いま敷いている物を決めたときの図
    // again: 取れなかった画像を取り直せたとき、敷き直す
    function resheet(again) { const old = worn; worn = frame; if (!again && kind(old) === kind(frame)) return; patched = faults.length; const above = map.getStyle().layers[1]?.id; map.removeLayer('sheet'); map.removeSource('sheet'); map.addSource('sheet', relief.sheet(frame, photo)); map.addLayer(relief.SHEET, above); }
    return { map, get times() { return lift(frame.scale); }, roam, free, look, resheet, get worn() { return worn; }, drawn, get holed() { return faults.slice(patched).some((f) => f.source === 'sheet'); }, follow, ready, raise, pose, rest, spot, hidden, get k() { return k; } };
  }
  return { create };
})();
