// 束ねたタイル(PMTiles 3)から、一枚ずつ取り出す。中身の意味は知らない。
// 形式は https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md 。get(始まり, 長さ) は、束の一部をバイト列で返す関数
const Archive = (() => {
  const HEAD = 16384, GZIP = 2, PLAIN = 1; // 先頭の 16KB に、見出しと、いちばん上の目次がある
  const fault = () => new Error('束ねたタイルを読めません');
  async function open(bytes, how) {
    if (how === PLAIN) return bytes; if (how !== GZIP) throw fault();
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  // タイルの通し番号。同じズームの中は、ヒルベルト曲線の順
  function number(z, x, y) {
    let d = (4 ** z - 1) / 3;
    for (let s = 2 ** (z - 1); s >= 1; s /= 2) { const rx = Math.floor(x / s) % 2, ry = Math.floor(y / s) % 2; d += s * s * ((3 * rx) ^ ry); x %= s; y %= s; if (!ry) { if (rx) { x = s - 1 - x; y = s - 1 - y; } [x, y] = [y, x]; } }
    return d;
  }
  function list(bytes) {
    let p = 0; const num = () => { let v = 0, m = 1, c; do { if (p >= bytes.length) throw fault(); c = bytes[p++]; v += (c & 127) * m; m *= 128; } while (c > 127); return v; };
    const n = num(), out = Array.from({ length: n }, () => ({})); let id = 0;
    for (const e of out) e.id = id += num(); for (const e of out) e.run = num(); for (const e of out) e.size = num();
    out.forEach((e, i) => { const v = num(); e.at = v ? v - 1 : out[i - 1].at + out[i - 1].size; }); return out;
  }
  function create(get) {
    let head = null; const lists = new Map();
    const keep = (made, drop) => made.catch((e) => { drop(); throw e; }); // 取れなかった物は覚えない。次に取り直す
    const start = () => head ??= keep((async () => {
      const b = await get(0, HEAD), v = new DataView(b.buffer, b.byteOffset, b.length), far = (at) => Number(v.getBigUint64(at, true)); if (new TextDecoder().decode(b.subarray(0, 7)) !== 'PMTiles' || b[7] !== 3) throw fault();
      const at = far(8), size = far(16); return { root: list(await open(b.subarray(at, at + size), b[97])), leaf: far(40), data: far(56), inside: b[97], outside: b[98] };
    })(), () => { head = null; });
    const branch = (h, e) => { if (!lists.has(e.at)) lists.set(e.at, keep(get(h.leaf + e.at, e.size).then((b) => open(b, h.inside)).then(list), () => lists.delete(e.at))); return lists.get(e.at); };
    // 束にないタイルは null
    async function tile(z, x, y) {
      const h = await start(), id = number(z, x, y); let dir = h.root;
      for (let depth = 0; depth < 4; depth++) {
        let lo = 0, hi = dir.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (dir[m].id <= id) lo = m; else hi = m - 1; }
        const e = dir[lo]; if (!e || e.id > id) return null;
        if (e.run) return id < e.id + e.run ? open(await get(h.data + e.at, e.size), h.outside) : null;
        dir = await branch(h, e);
      }
      throw fault();
    }
    return { tile };
  }
  return { create, number };
})();
if (typeof module !== 'undefined') module.exports = Archive;
