// 下敷き: 国土地理院の地形図（標準地図）と標高。図のどこが大事か（文字枠で隠したくないか）も、地形図の色から測る。
const Base = (() => {
  const SHEET = 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png', MIN = 5, MAX = 18;
  const PHOTO = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg', SHARP = 14; // 14 以上が空中写真、13 以下は衛星画像
  const DEM = 'https://stars.optgeo.org/mapterhorn-japan-bridge/{z}/{x}/{y}';
  const CELL = 4, MARGIN = 0.16;
  const PALE = 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', LIGHT = 1000000; // 1/100万と、それより小さい縮尺は淡色地図。標準地図は等高線と注記が込み合い、文字が読みにくい
  const pale = (frame) => frame.scale >= LIGHT * 0.999, paper = (frame) => (pale(frame) ? PALE : SHEET);
  const url = (form, z, x, y) => form.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  // 画像を取る。つながらない、混んでいる、は取り直す。404 は「もともと画像がない範囲」（沖の海など）なので null
  // 測るときと描くときで同じ画像を使うため、取った物を持っておく
  const held = new Map(), WAITS = [400, 1200], PATIENCE = 8000;
  const fault = (say) => Object.assign(new Error(say), { say });
  async function take(address) {
    for (let n = 0; ; n++) {
      try {
        const res = await fetch(address, { signal: AbortSignal.timeout(PATIENCE) });
        if (res.ok) return await createImageBitmap(await res.blob());
        if (res.status === 404) return null;
      } catch { /* 下で取り直す */ }
      if (n >= WAITS.length) throw fault('地形図か写真の一部を、配信元から取得できません。欠けた図を見せないように止めています。時間をおいて開き直してください。');
      await new Promise((r) => setTimeout(r, WAITS[n]));
    }
  }
  const tile = (address) => { if (!held.has(address)) held.set(address, take(address).catch((e) => { held.delete(address); throw e; })); return held.get(address); };
  // 地図の部品にも、上の取り方で渡す。bare: 画像のない範囲が図に入ったか
  let bare = false, drawn = 0;
  const NONE = '図の範囲の画像を、配信元から一枚も取得できません。沖の海だけの範囲か、配信元の都合です。陸の地点を一つ足すか、時間をおいて開き直してください。';
  function serve(maplibre) {
    maplibre.addProtocol('sheet', async ({ url: address }) => { const im = await tile(address.replace('sheet://', 'https://')); if (im) drawn++; else bare = true; return { data: await createImageBitmap(im ?? Object.assign(document.createElement('canvas'), { width: 1, height: 1 })) }; });
  }
  const served = (address) => address.replace('https://', 'sheet://');
  const level = (frame) => Math.max(MIN, Math.min(MAX, Math.round(frame.zoom + 1))); // 地理院のズームは 256px が基準

  // 地形図の色から、文字枠で隠したくない度合いを決める。海は 0、国道などの赤い道は最も大きい
  function weight(r, g, b) {
    if (b > 225 && b - r > 40 && Math.abs(r - 190) < 25) return 0;
    if (r - g > 45 && r > 150 && r - b > 25) return 14;
    if (r > 200 && g > 190 && g - b > 70) return 5;
    return 0.25 + 1.6 * (1 - Math.min(r, g, b) / 255);
  }

  // 図の範囲より一回り広く測っておき、中心をずらした図にも使う
  async function measure(frame) {
    const z = level(frame), n = 2 ** z, { size, centre } = frame;
    const px = 2 ** (frame.zoom + 1 - z) * 256; // タイル 1 枚の画面上の大きさ
    const cx = (centre.lon + 180) / 360 * n, r = centre.lat * Math.PI / 180, cy = (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n;
    const mx = size.w * MARGIN, my = size.h * MARGIN, W = Math.ceil((size.w + 2 * mx) / CELL), H = Math.ceil((size.h + 2 * my) / CELL);
    const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2;
    const g = c.getContext('2d', { willReadFrequently: true }), k = 2 / CELL;
    g.fillStyle = '#ccc'; g.fillRect(0, 0, c.width, c.height);
    const left = cx - (size.w / 2 + mx) / px, top = cy - (size.h / 2 + my) / px, jobs = [];
    for (let x = Math.floor(left); x < left + c.width / k / px; x++) for (let y = Math.floor(top); y < top + c.height / k / px; y++) jobs.push(tile(url(paper(frame), z, x, y)).then((im) => { if (im) g.drawImage(im, (x - left) * px * k, (y - top) * px * k, px * k, px * k); return im; }));
    if (!(await Promise.all(jobs)).some(Boolean)) throw fault(NONE);
    const d = g.getImageData(0, 0, c.width, c.height).data, cell = new Float32Array(W * H);
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const i = (y * c.width + x) * 4; cell[(y >> 1) * W + (x >> 1)] += weight(d[i], d[i + 1], d[i + 2]) / 4; }
    // dx, dy: 図の中心をずらした割合。その図の左上から見た積算表を返す
    return (dx, dy) => {
      const cols = Math.ceil(size.w / CELL), rows = Math.ceil(size.h / CELL), ox = Math.round((mx + dx * size.w) / CELL), oy = Math.round((my + dy * size.h) / CELL), sum = new Float64Array((cols + 1) * (rows + 1));
      for (let y = 0; y < rows; y++) { let line = 0; for (let x = 0; x < cols; x++) { line += cell[Math.min(H - 1, y + oy) * W + Math.min(W - 1, x + ox)]; sum[(y + 1) * (cols + 1) + x + 1] = sum[y * (cols + 1) + x + 1] + line; } }
      return { step: CELL, cols, rows, sum };
    };
  }
  // 隅の位置図に使う、広い範囲の淡色地図。市の名前と海岸線が読めるズームを、画像の元の大きさのまま敷く。取れなければ null（位置図なしで図は出す）
  const WIDE = 8;
  async function around(centre, { w, h }) {
    const n = 2 ** WIDE, r = centre.lat * Math.PI / 180, left = (centre.lon + 180) / 360 * n - w / 512, top = (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n - h / 512, jobs = [];
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    for (let x = Math.floor(left); x < left + w / 256; x++) for (let y = Math.floor(top); y < top + h / 256; y++) jobs.push(tile(url(PALE, WIDE, x, y)).then((im) => { if (!im) throw fault(NONE); g.drawImage(im, Math.round((x - left) * 256), Math.round((y - top) * 256)); }));
    try { await Promise.all(jobs); } catch { return null; }
    return { image: c.toDataURL(), w, h, metres: 2 * Math.PI * 6378137 * Math.cos(r) / (256 * n) };
  }
  // 一枚も描けていなければ止める。白地に印だけの図を見せない
  const check = () => { if (!drawn) throw fault(NONE); };
  // 背景を写真にしても、配置は地形図の色で決めるので変わらない
  function sheet(frame, photo) {
    if (!photo) return { type: 'raster', tiles: [served(paper(frame))], tileSize: 256, minzoom: MIN, maxzoom: MAX };
    const z = level(frame), up = z >= SHARP - 2 && z < SHARP ? SHARP - z : 0; // あと少しで空中写真になる縮尺では、細かいタイルを縮めて使う
    return { type: 'raster', tiles: [served(PHOTO)], tileSize: 256 / 2 ** up, minzoom: MIN, maxzoom: MAX };
  }
  const SHEET_LAYER = { id: 'sheet', type: 'raster', source: 'sheet', paint: { 'raster-fade-duration': 0 } };
  // 縮小できる限り。写真は、使える写真がある縮尺まで
  const floor = (frame, photo) => Math.min(photo ? 8 : 4, frame.zoom) - 0.5;
  const style = (frame, photo) => ({
    version: 8,
    sources: { sheet: sheet(frame, photo) },
    layers: [SHEET_LAYER],
    sky: { 'sky-color': '#a9c6da', 'horizon-color': '#eef3f6', 'fog-color': '#eef3f6', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85 },
  });
  // 立体にだけ使う物。平らな図は、標高の配信元が止まっていても出せる
  const height = () => ({ type: 'raster-dem', tiles: [DEM], tileSize: 512, maxzoom: 16, encoding: 'terrarium' });
  const SHADE = { id: 'shade', type: 'hillshade', source: 'shade', paint: { 'hillshade-exaggeration': 0, 'hillshade-shadow-color': '#4a5560', 'hillshade-accent-color': '#4a5560', 'hillshade-highlight-color': '#ffffff' } };
  const LANDSAT = 'データソース：Landsat8画像（GSI,TSIC,GEO Grid/AIST）, Landsat8画像（courtesy of the U.S. Geological Survey）, 海底地形（GEBCO）';
  const credit = (frame, photo, inset) => (inset ? `${credit(frame, photo)}と淡色地図（位置図）` : !photo ? `国土地理院 地理院タイル（${pale(frame) ? '淡色' : '標準'}地図）` : level(frame) >= SHARP - 2 ? '国土地理院 地理院タイル（全国最新写真）' : `国土地理院 地理院タイル（全国ランドサットモザイク画像。${LANDSAT}）`);
  const hasPhoto = (frame) => level(frame) >= 9; // これより小さい縮尺の衛星画像は使わない
  return { floor, sheet, SHEET: SHEET_LAYER, around, measure, serve, check, fault, height, SHADE, get bare() { return bare; }, style, credit, hasPhoto, DEM_CREDIT: '標高: 国土地理院のデータを加工した mapterhorn-japan-bridge' };
})();
