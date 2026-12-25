// ベクトルタイルを読む: 一つの層の、線や点と、その性質を取り出す。中身の意味は知らない。
// 形式は Mapbox Vector Tile 2 (https://github.com/mapbox/vector-tile-spec)
const Mvt = (() => {
  // 返すのは [{ at: 性質, parts: [[[x, y], …], …] }]。x と y は、タイルの左上を 0、右下を 1 とする
  function read(buffer, layer) {
    const b = new Uint8Array(buffer), view = new DataView(b.buffer, b.byteOffset, b.length), text = new TextDecoder(); let p = 0;
    const num = () => { let v = 0, m = 1, c; do { if (p >= b.length) throw new Error('ベクトルタイルが途中で切れています'); c = b[p++]; v += (c & 127) * m; m *= 128; } while (c > 127); return v; };
    const zig = (n) => (n % 2 ? -(n + 1) / 2 : n / 2), string = (end) => text.decode(b.subarray(p, end)), numbers = (end) => { const out = []; while (p < end) out.push(num()); return out; };
    // 項目を順に渡す。長さのある項目は終わりの位置 end を、そうでない項目は値 v を渡す
    function each(end, f) {
      while (p < end) {
        const tag = num(), id = Math.floor(tag / 8), kind = tag % 8;
        if (kind === 2) { const n = num(), next = p + n; if (next > end) throw new Error('ベクトルタイルが途中で切れています'); f(id, next); p = next; }
        else if (kind === 0) f(id, null, num());
        else if (kind === 5) { f(id, null, view.getFloat32(p, true)); p += 4; }
        else if (kind === 1) { f(id, null, view.getFloat64(p, true)); p += 8; }
        else throw new Error('ベクトルタイルを読めません');
      }
    }
    function shape(cmds, extent) {
      const parts = []; let x = 0, y = 0;
      for (let i = 0; i < cmds.length;) { const c = cmds[i] % 8, n = Math.floor(cmds[i++] / 8); if (c === 7) continue; for (let k = 0; k < n; k++) { x += zig(cmds[i++]); y += zig(cmds[i++]); if (c === 1) parts.push([]); parts.at(-1).push([x / extent, y / extent]); } }
      return parts;
    }
    const out = [];
    each(b.length, (id, end) => {
      if (id !== 3) return;
      let name = '', extent = 4096; const keys = [], values = [], found = [];
      each(end, (k, e, v) => {
        if (k === 1) name = string(e); else if (k === 3) keys.push(string(e)); else if (k === 5) extent = v;
        else if (k === 4) { let got; each(e, (t, e2, w) => { got = t === 1 ? string(e2) : t === 6 ? zig(w) : t === 7 ? Boolean(w) : w; }); values.push(got); }
        else if (k === 2) { const f = { tags: [], cmds: [] }; each(e, (t, e2) => { if (t === 2) f.tags = numbers(e2); else if (t === 4) f.cmds = numbers(e2); }); found.push(f); }
      });
      if (name === layer) for (const f of found) { const at = {}; for (let i = 0; i < f.tags.length; i += 2) at[keys[f.tags[i]]] = values[f.tags[i + 1]]; out.push({ at, parts: shape(f.cmds, extent) }); }
    });
    return out;
  }
  return { read };
})();
if (typeof module !== 'undefined') module.exports = Mvt;
