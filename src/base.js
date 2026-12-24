// 下敷き: 国土地理院の地形図（標準地図）と標高。図のどこが大事か（文字枠で隠したくないか）も、地形図の色から測る。
const Base = (() => {
  const SHEET = 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png', MIN = 5, MAX = 18;
  const PHOTO = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg', SHARP = 14; // 14 以上が空中写真、13 以下は衛星画像
  const DEM = 'https://stars.optgeo.org/mapterhorn-japan-bridge/{z}/{x}/{y}';
  const CELL = 4, MARGIN = 0.16;
  const url = (z, x, y) => SHEET.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  const level = (frame) => Math.max(MIN, Math.min(MAX, Math.round(frame.zoom + 1))); // 地理院のズームは 256px が基準

  // 地形図の色から、文字枠で隠したくない度合いを決める。海は 0、国道などの赤い道は最も大きい
  function weight(r, g, b) {
    if (b > 225 && b - r > 40 && Math.abs(r - 190) < 25) return 0;
    if (r - g > 45 && r > 150 && r - b > 25) return 14;
    if (r > 200 && g > 190 && g - b > 70) return 5;
    return 0.25 + 1.6 * (1 - Math.min(r, g, b) / 255);
  }
  const load = (z, x, y) => new Promise((done) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => done(im); im.onerror = () => done(null); im.src = url(z, x, y); });

  // 図の範囲より一回り広く測っておき、中心をずらした図にも使う
  async function measure(frame) {
    const z = level(frame), n = 2 ** z, { size, centre } = frame;
    const px = 2 ** (frame.zoom + 1 - z) * 256; // タイル 1 枚の画面上の大きさ
    const cx = (centre.lon + 180) / 360 * n, r = centre.lat * Math.PI / 180, cy = (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n;
    const mx = size.w * MARGIN, my = size.h * MARGIN, W = Math.ceil((size.w + 2 * mx) / CELL), H = Math.ceil((size.h + 2 * my) / CELL);
    const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2;
    const g = c.getContext('2d', { willReadFrequently: true }), k = 2 / CELL;
    g.fillStyle = '#ccc'; g.fillRect(0, 0, c.width, c.height);
    const left = cx - (size.w / 2 + mx) / px, top = cy - (size.h / 2 + my) / px, jobs = []; let got = 0;
    for (let x = Math.floor(left); x < left + c.width / k / px; x++) for (let y = Math.floor(top); y < top + c.height / k / px; y++) jobs.push(load(z, x, y).then((im) => { if (im) { got++; g.drawImage(im, (x - left) * px * k, (y - top) * px * k, px * k, px * k); } }));
    await Promise.all(jobs);
    if (!got) throw new Error('地形図を取得できません');
    const d = g.getImageData(0, 0, c.width, c.height).data, cell = new Float32Array(W * H);
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const i = (y * c.width + x) * 4; cell[(y >> 1) * W + (x >> 1)] += weight(d[i], d[i + 1], d[i + 2]) / 4; }
    // dx, dy: 図の中心をずらした割合。その図の左上から見た積算表を返す
    return (dx, dy) => {
      const cols = Math.ceil(size.w / CELL), rows = Math.ceil(size.h / CELL), ox = Math.round((mx + dx * size.w) / CELL), oy = Math.round((my + dy * size.h) / CELL), sum = new Float64Array((cols + 1) * (rows + 1));
      for (let y = 0; y < rows; y++) { let line = 0; for (let x = 0; x < cols; x++) { line += cell[Math.min(H - 1, y + oy) * W + Math.min(W - 1, x + ox)]; sum[(y + 1) * (cols + 1) + x + 1] = sum[y * (cols + 1) + x + 1] + line; } }
      return { step: CELL, cols, rows, sum };
    };
  }
  // 背景を写真にしても、配置は地形図の色で決めるので変わらない
  function sheet(frame, photo) {
    if (!photo) return { type: 'raster', tiles: [SHEET], tileSize: 256, minzoom: MIN, maxzoom: MAX };
    const z = level(frame), up = z >= SHARP - 2 && z < SHARP ? SHARP - z : 0; // あと少しで空中写真になる縮尺では、細かいタイルを縮めて使う
    return { type: 'raster', tiles: [PHOTO], tileSize: 256 / 2 ** up, minzoom: MIN, maxzoom: MAX };
  }
  const style = (frame, photo) => ({
    version: 8,
    sources: { sheet: sheet(frame, photo), dem: { type: 'raster-dem', tiles: [DEM], tileSize: 512, maxzoom: 16, encoding: 'terrarium' }, shade: { type: 'raster-dem', tiles: [DEM], tileSize: 512, maxzoom: 16, encoding: 'terrarium' } },
    layers: [{ id: 'sheet', type: 'raster', source: 'sheet', paint: { 'raster-fade-duration': 0 } }, { id: 'shade', type: 'hillshade', source: 'shade', paint: { 'hillshade-exaggeration': 0, 'hillshade-shadow-color': '#4a5560', 'hillshade-accent-color': '#4a5560', 'hillshade-highlight-color': '#ffffff' } }],
    terrain: { source: 'dem', exaggeration: 0 },
    sky: { 'sky-color': '#a9c6da', 'horizon-color': '#eef3f6', 'fog-color': '#eef3f6', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85 },
  });
  const LANDSAT = 'データソース：Landsat8画像（GSI,TSIC,GEO Grid/AIST）, Landsat8画像（courtesy of the U.S. Geological Survey）, 海底地形（GEBCO）';
  const credit = (frame, photo) => (!photo ? '国土地理院 地理院タイル（標準地図）' : level(frame) >= SHARP - 2 ? '国土地理院 地理院タイル（全国最新写真）' : `国土地理院 地理院タイル（全国ランドサットモザイク画像。${LANDSAT}）`);
  const hasPhoto = (frame) => level(frame) >= 9; // これより小さい縮尺の衛星画像は使わない
  return { measure, style, credit, hasPhoto, DEM_CREDIT: '標高: 国土地理院のデータを加工した mapterhorn-japan-bridge' };
})();
