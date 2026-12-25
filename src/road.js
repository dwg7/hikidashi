// 道: 区間の二つの端を、道に沿って結ぶ。結び方が一つに決まるときだけ答え、少しでも迷うときは null を返す。画面も意味も知らない。
// 道の線は、国土地理院の最適化ベクトルタイルの道路中心線。渡された load から、要る所だけを順に読む。
const Road = (() => {
  const Z = 14, N = 2 ** Z, R = 6378137, rad = Math.PI / 180;
  const NEAR = 75;    // 端が道からこれより離れていたら(m)、どの道の話か決めない。小数3桁の丸めで、およそ 70m ずれうる
  const WINDS = 2;    // 道のりが、直線の何倍までなら認めるか。これより長いのは、途中の道がつながっていないとき
  const BUDGET = 3;   // 別の道がないかを、直線の何倍の道のりまで調べるか
  const BESIDE = 60;  // 選んだ道からこれより近い線(m)は、同じ道とみなす。上下線が分かれた道や、交差点の中
  const RIVAL = 2.5;  // 別の道が、置き換わる部分の何倍までなら、迷う相手とみなすか
  const TILES = 60, STEP = 30, JOIN = 1.5, SIGN = 15;
  const GAP = 50;     // 行き止まりの先が、この近さ(m)で別の線に当たるなら、線の切れ目かもしれないとみて、別の道を探すときだけつなぐ
  const STACK = 200;  // 重なった路線の番号の印は、この近さ(m)に並べて置かれている

  // 件の名前に書かれた、道の種類と路線の番号。種類が書いていないか、二つ以上あれば null
  function named(name) {
    if (/自動車|高速|旧|沿い|並行|[市町村区]道(?!道(?!路))|農道|林道|\([市町村]\)/.test(name)) return null; // 「国道沿いの市道」のように、国道そのものではない
    const country = /国道|\(国\)/.test(name), pref = /県道|都道|府道|道道(?!路)|\(主\)|\(一\)/.test(name); if (country === pref) return null;
    const all = [...new Set([...name.matchAll(/(?:国道|\(国\))(\d+)号/g)].map((m) => m[1]))]; if (all.length > 1) return null;
    return { kind: country ? '国道' : '都道府県道', number: all[0] ?? null };
  }

  const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const onto = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0; return { x: a.x + t * dx, y: a.y + t * dy, t }; };
  // タイルの中の部分だけを残す。はみ出しは隣のタイルにもあるので、縁でちょうど切ってつなぐ
  function clip(part) {
    const out = []; let run = null;
    for (let i = 1; i < part.length; i++) {
      const [a, b] = [part[i - 1], part[i]]; let t0 = 0, t1 = 1;
      for (const k of [0, 1]) { const d = b[k] - a[k]; if (!d) { if (a[k] < 0 || a[k] > 1) t1 = -1; continue; } const u = -a[k] / d, v = (1 - a[k]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
      if (t0 >= t1) { run = null; continue; }
      const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (!run || t0 > 0) out.push(run = [at(t0)]); run.push(at(t1)); if (t1 < 1) run = null;
    }
    return out;
  }

  // 道のつながり。点は m の平面(その場所の縮みを直した物)に置く
  function network() {
    const nodes = [], links = [], cells = new Map(), key = (x, y) => `${Math.floor(x / 4)},${Math.floor(y / 4)}`;
    function node(x, y, border) {
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const n of cells.get(key(x + 4 * i, y + 4 * j)) ?? []) if (Math.hypot(nodes[n].x - x, nodes[n].y - y) < JOIN) { nodes[n].border.push(...border); return n; }
      const n = nodes.push({ x, y, border: [...border] }) - 1, k = key(x, y); links.push(new Map()); cells.has(k) ? cells.get(k).push(n) : cells.set(k, [n]); return n;
    }
    const join = (a, b) => { if (a === b) return; const d = gap(nodes[a], nodes[b]); links[a].set(b, d); links[b].set(a, d); };
    const around = (p, r) => { const out = []; for (let x = p.x - r; x <= p.x + r + 4; x += 4) for (let y = p.y - r; y <= p.y + r + 4; y += 4) for (const n of cells.get(key(x, y)) ?? []) if (gap(nodes[n], p) <= r) out.push(n); return out; };
    return { nodes, links, node, join, around };
  }
  // 行き止まりと、そのすぐ先にある線との組
  function gaps(net) {
    const out = new Map(), add = (a, b, d) => out.has(a) ? out.get(a).push([b, d]) : out.set(a, [[b, d]]);
    net.links.forEach((l, n) => { if (l.size !== 1) return; for (const m of net.around(net.nodes[n], GAP)) if (m !== n && !l.has(m)) { const d = gap(net.nodes[n], net.nodes[m]); add(n, m, d); add(m, n, d); } });
    return out;
  }
  // from: [[点, そこまでの道のり], …]  only: 通ってよい点か
  // loose: 切れ目かもしれない所も渡る
  function walk(net, from, limit, only = () => true, loose = null) {
    const far = new Map(), back = new Map(), heap = []; // 小さい順に取り出す山
    const push = (v) => { let i = heap.push(v) - 1; while (i) { const j = (i - 1) >> 1; if (heap[j][0] <= v[0]) break; heap[i] = heap[j]; i = j; } heap[i] = v; };
    const pop = () => { const top = heap[0], v = heap.pop(); if (heap.length) { let i = 0; for (;;) { let j = 2 * i + 1; if (j >= heap.length) break; if (j + 1 < heap.length && heap[j + 1][0] < heap[j][0]) j++; if (heap[j][0] >= v[0]) break; heap[i] = heap[j]; i = j; } heap[i] = v; } return top; };
    for (const [n, d] of from) if (d < (far.get(n) ?? Infinity)) { far.set(n, d); push([d, n]); }
    while (heap.length) { const [d, n] = pop(); if (d > far.get(n) || !only(n)) continue; for (const [m, l] of loose?.has(n) ? [...net.links[n], ...loose.get(n)] : net.links[n]) { const e = d + l; if (e <= limit && e < (far.get(m) ?? Infinity)) { far.set(m, e); back.set(m, n); push([e, m]); } } }
    return { far, back };
  }

  // ends: [{ lat, lon }, { lat, lon }]  want: named の答え  load(x, y): z14 のタイルの { roads: [{ kind, parts }], signs: [{ text, at }] }
  // 返すのは { path: 道に沿った [{ lat, lon }, …] }。決められなければ { why: 訳 }
  async function trace(ends, want, load) {
    const lat = (ends[0].lat + ends[1].lat) / 2, unit = 2 * Math.PI * R * Math.cos(lat * rad); // 世界の幅を 1 としたときの、この場所の長さ
    const world = (p) => ({ x: (p.lon + 180) / 360 * unit, y: (1 - Math.asinh(Math.tan(p.lat * rad)) / Math.PI) / 2 * unit }), side = unit / N;
    const [a, b] = ends.map(world), d = gap(a, b), net = network(), had = new Set(), signs = []; if (d < 1) return { why: '端が同じ' };
    const id = (x, y) => `${x},${y}`;
    async function take(list) {
      const fresh = [...new Map(list.map((v) => [id(...v), v])).values()].filter((v) => !had.has(id(...v))); fresh.forEach((v) => had.add(id(...v))); if (had.size > TILES) return false;
      for (const [[x, y], got] of await Promise.all(fresh.map(async (v) => [v, await load(...v)]))) {
        const put = ([u, v]) => { const border = []; if (u < 1e-6) border.push([x - 1, y]); if (u > 1 - 1e-6) border.push([x + 1, y]); if (v < 1e-6) border.push([x, y - 1]); if (v > 1 - 1e-6) border.push([x, y + 1]); return net.node((x + u) * side, (y + v) * side, border); };
        for (const s of got.signs) signs.push({ text: s.text, x: (x + s.at[0]) * side, y: (y + s.at[1]) * side });
        for (const road of got.roads) if (road.kind === want.kind) for (const part of road.parts.flatMap(clip)) {
          let last = put(part[0]);
          for (let i = 1; i < part.length; i++) { const [p, q] = [part[i - 1], part[i]], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) * side / STEP)); for (let k = 1; k <= n; k++) { const next = put([p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n]); net.join(last, next); last = next; } }
        }
      }
      return true;
    }
    // 端の周りのタイルを読み、いちばん近い道の上の点を、つながりに足す
    const around = (p) => [-NEAR, NEAR].flatMap((i) => [-NEAR, NEAR].map((j) => [Math.floor((p.x + i) / side), Math.floor((p.y + j) / side)]));
    if (!(await take([a, b].flatMap(around)))) return { why: '広すぎる' };
    const feet = [a, b].map((p) => { let best = null, least = NEAR; net.links.forEach((l, i) => l.forEach((_, j) => { if (i > j) return; const q = onto(p, net.nodes[i], net.nodes[j]), g = gap(p, q); if (g < least) { least = g; best = { q, i, j }; } })); return best; });
    if (feet.some((f) => !f)) return { why: '端が道から遠い' };
    const [from, to] = feet.map(({ q, i, j }) => { const n = net.node(q.x, q.y, []); net.join(n, i); net.join(n, j); return n; }); if (from === to) return { why: '端が同じ' };
    // 端の近くにある線は、選ばなかったほうも全部たどる
    const close = (p) => net.around(p, NEAR + STEP / 2).map((n) => [n, gap(p, net.nodes[n])]); let loose;
    // 道をたどって届く所のタイルを、もう広がらなくなるまで読む
    for (;;) {
      loose = gaps(net);
      const next = [[a, b], [b, a]].flatMap(([p, goal]) => [...walk(net, close(p), BUDGET * d, undefined, loose).far].flatMap(([m, l]) => (net.nodes[m].border.length && l + gap(net.nodes[m], goal) <= BUDGET * d ? net.nodes[m].border : [])).filter((v) => !had.has(id(...v))));
      if (!next.length) break; if (!(await take(next))) return { why: '広すぎる' };
    }
    const { far, back } = walk(net, [[from, 0]], WINDS * d), long = far.get(to); if (long == null) return { why: 'つながらない' };
    const joined = walk(net, [[from, 0]], BUDGET * d).far, path = [to]; while (path[0] !== from) path.unshift(back.get(path[0]));
    const line = path.map((n) => net.nodes[n]), at = path.map((n) => far.get(n));
    // 選んだ道への近さと、その道の上の位置
    const beside = (p) => { let least = Infinity, s = 0; for (let i = 1; i < line.length; i++) { const q = onto(p, line[i - 1], line[i]), g = gap(p, q); if (g < least) { least = g; s = at[i - 1] + (at[i] - at[i - 1]) * q.t; } } return { least, s }; };
    // 違う番号の印だけが道の上にあれば、別の道をたどっている
    const own = signs.filter((s) => s.text === want.number);
    if (want.number && signs.some((s) => s.text !== want.number && beside(s).least < SIGN && !own.some((o) => gap(o, s) < STACK))) return { why: '路線の番号が違う' };
    // 名前の番号の印が両端の間にあるのに、選んだ道の近くには一つもなければ、本来の道はほかにある
    const between = (s) => { const t = ((s.x - a.x) * (b.x - a.x) + (s.y - a.y) * (b.y - a.y)) / d ** 2; return t > 0.05 && t < 0.95 && gap(s, a) + gap(s, b) <= WINDS * d; };
    if (own.some(between) && !own.some((s) => beside(s).least < STACK)) return { why: '路線の番号が違う' };
    // 離れて、また戻る道があれば、どちらを通るのか決められない
    const spots = net.nodes.map(beside), out = (n) => spots[n].least > BESIDE;
    // 端の近くに、選んだ道とつながらず、離れていく線があれば、どちらの話か決められない
    const lone = [a, b].flatMap(close).filter(([n]) => !joined.has(n)); if ([...walk(net, lone, BUDGET * d).far.keys()].some(out)) return { why: '端の近くに別の道がある' };
    for (let n = 0; n < spots.length; n++) {
      if (out(n)) continue; const start = [...net.links[n], ...(loose.get(n) ?? [])].filter(([m]) => out(m)); if (!start.length) continue;
      for (const [m, l] of walk(net, start, BUDGET * d, out, loose).far) { if (out(m)) continue; const skip = Math.abs(spots[m].s - spots[n].s); if (skip > BESIDE && l <= RIVAL * skip && long - skip + l <= BUDGET * d) return { why: '別の道がある' }; }
    }
    return { path: line.map((p) => ({ lon: p.x / unit * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * p.y / unit))) / rad })) };
  }
  return { named, trace, Z };
})();
if (typeof module !== 'undefined') module.exports = Road;
