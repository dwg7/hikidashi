// 試験用の道: 緯度経度の線から、道路のベクトルタイルと、それを束ねた PMTiles を作る
const zlib = require('node:zlib'), Archive = require('../src/archive.js');
const Z = 14, N = 2 ** Z, rad = Math.PI / 180, EXTENT = 4096, OVER = 0.02;
const world = ([lat, lon]) => [(lon + 180) / 360 * N, (1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2 * N];
// roads: [{ kind, line: [[緯度, 経度], …], code }]  signs: [{ text, at: [緯度, 経度] }]  返すのは "x,y" → { roads, signs }（位置はタイルの中の 0 から 1）
function cut(roads, signs = []) {
  const tiles = new Map(), of = (x, y) => { const k = `${x},${y}`; if (!tiles.has(k)) tiles.set(k, { roads: [], signs: [] }); return tiles.get(k); };
  for (const { kind, line, code = 2701 } of roads) {
    const w = line.map(world), xs = w.map((p) => p[0]), ys = w.map((p) => p[1]);
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
      // 本物と同じく、縁を少しはみ出させて切る。一つの線が、二つに分かれることもある
      const parts = []; let run = null;
      for (let i = 1; i < w.length; i++) {
        const a = [w[i - 1][0] - x, w[i - 1][1] - y], b = [w[i][0] - x, w[i][1] - y]; let t0 = 0, t1 = 1;
        for (const k of [0, 1]) { const d = b[k] - a[k]; if (!d) { if (a[k] < -OVER || a[k] > 1 + OVER) t1 = -1; continue; } const u = (-OVER - a[k]) / d, v = (1 + OVER - a[k]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
        if (t0 >= t1) { run = null; continue; } const at = (t) => [0, 1].map((k) => Math.round((a[k] + (b[k] - a[k]) * t) * EXTENT) / EXTENT);
        if (!run || t0 > 0) parts.push(run = [at(t0)]); run.push(at(t1)); if (t1 < 1) run = null;
      }
      if (parts.length) of(x, y).roads.push({ kind, code, parts });
    }
  }
  for (const { text, at } of signs) { const [x, y] = world(at), i = Math.floor(x), j = Math.floor(y); of(i, j).signs.push({ text, at: [x - i, y - j] }); }
  return tiles;
}
const load = (tiles) => async (x, y) => tiles.get(`${x},${y}`) ?? { roads: [], signs: [] };

const num = (v) => { const out = []; do { const c = v % 128; v = Math.floor(v / 128); out.push(v ? c + 128 : c); } while (v); return Buffer.from(out); };
const zig = (v) => (v < 0 ? -2 * v - 1 : 2 * v), field = (id, body) => Buffer.concat([num(id * 8 + 2), num(body.length), body]), value = (id, v) => Buffer.concat([num(id * 8), num(v)]);
function layer(name, features) {
  const keys = [], values = [], index = (list, v) => { let i = list.indexOf(v); if (i < 0) i = list.push(v) - 1; return i; };
  const made = features.map(({ at, parts, type }) => {
    const tags = Object.entries(at).flatMap(([k, v]) => [index(keys, k), index(values, v)]), cmds = []; let x = 0, y = 0;
    for (const part of parts) part.forEach(([u, v], i) => { const X = Math.round(u * EXTENT), Y = Math.round(v * EXTENT); if (i === 0) cmds.push(9); if (i === 1) cmds.push((part.length - 1) * 8 + 2); cmds.push(zig(X - x), zig(Y - y)); x = X; y = Y; });
    return field(2, Buffer.concat([field(2, Buffer.concat(tags.map(num))), value(3, type), field(4, Buffer.concat(cmds.map(num)))]));
  });
  return field(3, Buffer.concat([field(1, Buffer.from(name)), ...made, ...keys.map((k) => field(3, Buffer.from(k))), ...values.map((v) => field(4, typeof v === 'string' ? field(1, Buffer.from(v)) : value(5, v))), value(5, EXTENT), value(15, 2)]));
}
const vector = ({ roads, signs }) => Buffer.concat([layer('RdCL', roads.map((r) => ({ type: 2, parts: r.parts, at: { vt_code: r.code, vt_rdctg: r.kind } }))), layer('Anno', signs.map((s) => ({ type: 1, parts: [[s.at]], at: { vt_code: 2901, vt_text: s.text } })))]);
// deep: 目次を二段にする
function bundle(tiles, deep = false) {
  const all = [...tiles].map(([k, t]) => ({ id: Archive.number(Z, ...k.split(',').map(Number)), body: zlib.gzipSync(vector(t)) })).sort((a, b) => a.id - b.id);
  const list = (rows) => zlib.gzipSync(Buffer.concat([num(rows.length), ...rows.map((r, i) => num(r.id - (rows[i - 1]?.id ?? 0))), ...rows.map((r) => num(r.run)), ...rows.map((r) => num(r.size)), ...rows.map((r) => num(r.at + 1))]));
  let at = 0; const rows = all.map(({ id, body }) => { const r = { id, run: 1, size: body.length, at }; at += body.length; return r; });
  const leaf = deep ? list(rows) : Buffer.alloc(0), root = deep ? list([{ id: rows[0].id, run: 0, size: leaf.length, at: 0 }]) : list(rows), head = Buffer.alloc(127); head.write('PMTiles'); head[7] = 3;
  [[8, 127], [16, root.length], [24, 127 + root.length], [40, 127 + root.length], [48, leaf.length], [56, 127 + root.length + leaf.length], [64, at]].forEach(([p, v]) => head.writeBigUInt64LE(BigInt(v), p)); head[97] = 2; head[98] = 2; head[99] = 1;
  return Buffer.concat([head, root, leaf, ...all.map((v) => v.body)]);
}
module.exports = { cut, load, bundle };
