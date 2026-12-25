// 引き出し線を描く。置き場所は受け取るだけで、決めない。
const Lead = (() => {
  const LOOK = { 通行止め: ['#b3261e', 'cross'], 孤立: ['#1d3f8f', 'dot'], 通行可能: ['#1b6b3a', 'ring'], 片側通行: ['#8a5200', 'bar'], その他: ['#222222', 'square'] };
  const plain = (state) => state.text === state.kind; // 印だけでわかる状況
  const TOWN = '町の代表の位置';
  const NS = 'http://www.w3.org/2000/svg';
  const make = (tag, at = {}, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
  function sign(kind, r) {
    const [color, shape] = LOOK[kind], g = make('g');
    if (shape === 'square') { g.append(make('rect', { x: -r * 0.8, y: -r * 0.8, width: r * 1.6, height: r * 1.6, fill: color, stroke: '#fff', 'stroke-width': r * 0.3 })); return g; }
    g.append(make('circle', { r, fill: shape === 'dot' ? color : '#fff', stroke: shape === 'dot' ? '#fff' : color, 'stroke-width': r * 0.3 }));
    const line = (x1, y1, x2, y2) => g.append(make('line', { x1, y1, x2, y2, stroke: color, 'stroke-width': r * 0.36 })), q = r * 0.42;
    if (shape === 'cross') { line(-q, -q, q, q); line(-q, q, q, -q); } if (shape === 'bar') line(-q * 1.2, 0, q * 1.2, 0);
    return g;
  }
  function create(svg, items, font) {
    const pad = font * 0.4, row = font * 1.28, R = Math.max(6, font * 0.5), pen = document.createElement('canvas').getContext('2d');
    const family = getComputedStyle(svg).fontFamily;
    const wide = (t, bold) => { pen.font = `${bold ? 700 : 600} ${font}px ${family}`; return pen.measureText(t).width; };
    const lines = make('g'), signs = make('g'), roots = make('g'), boxes = make('g'); svg.replaceChildren(lines, signs, roots, boxes);
    const parts = items.map((it) => {
      const color = LOOK[it.states[0].kind][0], indent = font * 1.15, base = pad + font * 0.86;
      const legs = [0].map(() => { const back = make('line', { stroke: '#fff', 'stroke-width': 4.5 }), line = make('line', { stroke: color, 'stroke-width': 1.8 }); lines.append(back, line); return [back, line]; });
      const marks = [0].map(() => { const m = sign(it.states[0].kind, R); signs.append(m); return m; });
      // 大きく離した印の、本当の位置に置く小さな点と、印までの細い線
      const ties = [0].map(() => { const line = make('line', { stroke: '#222', 'stroke-width': 1 }), dot = make('circle', { r: 2.4, fill: '#222', stroke: '#fff', 'stroke-width': 1 }); lines.append(line); roots.append(dot); return [line, dot]; });
      // 区間: 両端の点と線、両矢印。白い縁を先に描く
      const rod = make('g'); if (it.points.length > 1) lines.append(rod);
      const box = make('g'), icon = (kind, y) => { const g = sign(kind, font * 0.38); g.setAttribute('transform', `translate(${pad + font * 0.42} ${y - font * 0.34})`); return g; };
      const frame = (w, h) => make('rect', { width: w, height: h, fill: '#fff', stroke: color, 'stroke-width': it.key ? 3.6 : 1.4 }), high = (n) => Math.ceil(row * n + 2 * pad - font * 0.28);
      const word = (x, y, t, fill, weight = 600, size = font) => make('text', { x, y, 'font-weight': weight, 'font-size': size, fill }, t);
      // 札の書き方。full: 名前と状況を別の行に  town: さらに、町の代表の位置だという断りを足す  line: 1行。印でわかる状況は凡例に任せる
      function write(mode) {
        if (mode === 'line') {
          const said = it.states.filter((v, i) => i > 0 || !plain(v)) /* 印になるのは先頭の状況だけ。二つ目からは必ず文字で書く */, out = [icon(it.states[0].kind, base), word(pad + indent, base, it.name, '#111', 700)]; let x = pad + indent + wide(it.name, true);
          said.forEach((v, i) => { x += font * 0.5; const t = v.text + (i < said.length - 1 ? '、' : ''); out.push(word(x, base, t, LOOK[v.kind][0])); x += wide(t); });
          const w = Math.ceil(x + pad), h = high(1); return { w, h, out: [frame(w, h), ...out] };
        }
        const extra = mode === 'town' && it.coarse, small = font * 0.9; pen.font = `600 ${small}px ${family}`; const plus = extra ? pen.measureText(TOWN).width : 0;
        const w = Math.ceil(Math.max(wide(it.name, true), plus, ...it.states.map((v) => indent + wide(v.text))) + 2 * pad), h0 = high(1 + it.states.length), h = h0 + (extra ? Math.ceil(small * 1.3) : 0);
        return { w, h, out: [frame(w, h), word(pad, base, it.name, '#111', 700), ...it.states.flatMap((v, i) => { const y = base + row * (i + 1); return [icon(v.kind, y), word(pad + indent, y, v.text, LOOK[v.kind][0])]; }), ...(extra ? [word(pad, h0 - pad + small * 0.95, TOWN, '#111', 600, small)] : [])] };
      }
      boxes.append(box);
      if (it.off) for (const e of [box, rod, ...marks, ...legs.flat(), ...ties.flat()]) e.remove();
      const halo = make('circle', { r: R * 2, fill: 'none', stroke: color, 'stroke-width': 1.6, 'stroke-dasharray': '4 3' }); // 町名までの件を拡大したときの、破線の輪
      return { w: 0, h: 0, write, town: Boolean(it.coarse), halo, legs, marks, ties, box, rod, color, bold: it.key ? 3.4 : 2.4 };
    });
    // 札の書き方を替える。枠の大きさも変わる
    let dressed = null;
    function dress(mode) {
      if (mode === dressed) return; dressed = mode;
      for (const p of parts) { const { w, h, out } = p.write(mode); p.w = w; p.h = h; p.box.replaceChildren(...out); if (mode === 'town' && p.town) p.marks[0].prepend(p.halo); else p.halo.remove(); }
    }
    dress('full');
    let foot = font * 0.6, stamped = 0; const room = svg.clientWidth;
    // 左上の四角書き。置いた場所を返す
    function stamp(text, nth = 0) {
      const f = font * 1.7, m = font * 0.6; pen.font = `700 ${f}px ${family}`;
      const h = Math.ceil(f * 1.6), r = { x: m, y: m + nth * (h + m), w: Math.ceil(pen.measureText(text).width + f), h };
      foot = Math.max(foot, r.y + h + m); stamped = Math.max(stamped, r.x + r.w + m);
      svg.prepend(make('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: '#fff', stroke: '#b3261e', 'stroke-width': f * 0.12 }), make('text', { x: r.x + f / 2, y: r.y + f * 1.16, 'font-size': f, 'font-weight': 700, fill: '#b3261e' }, text));
      return r;
    }
    // 枠の中の添え書き。図の枠だけを写しても、意味が残るようにする。置いた場所を返す
    // said: 件数と縮尺  kinds: 1行の札の印の意味(凡例)
    // where: { points: 避ける点 } なら、四角書きの下から順に、点のない隅を探す。どこもふさがっていれば、いちばん点の少ない隅に置き、clash に点の数を入れる。{ corner } なら、前と同じ隅
    function plate(said, kinds = [], { points = [], corner = null } = {}) {
      svg.querySelector('#plate')?.remove(); if (!said && !kinds.length) return null;
      const f = font * 1.05, m = font * 0.6, gap = f * 0.6, g = make('svg', { id: 'plate', overflow: 'visible' }), limit = room ? room - 2 * m : Infinity; let x = gap, y = f * 1.35, w = 0, rows = 0; pen.font = `700 ${f}px ${family}`;
      const long = (t) => pen.measureText(t).width, turn = () => { x = gap; y += f * 1.5; }, put = (t) => { g.append(make('text', { x, y, 'font-size': f, 'font-weight': 700, fill: '#111' }, t)); x += long(t); w = Math.max(w, x + gap); };
      const say = (t) => { if (rows++ && x + long(t) > limit) turn(); put(t); x += f; };
      if (said) { said.forEach(say); if (kinds.length) turn(); }
      if (kinds.length) { rows = 0; put('凡例'); x += f * 0.8; for (const kind of kinds) { if (x + f * 1.3 + long(kind) > limit) turn(); const i = sign(kind, f * 0.4); i.setAttribute('transform', `translate(${x + f * 0.45} ${y - f * 0.36})`); g.append(i); x += f * 1.15; put(kind); x += f * 0.8; } }
      const bw = Math.ceil(w), bh = Math.ceil(y + f * 0.5), right = room - m - bw, low = svg.clientHeight - m - bh, away = R + 8;
      const spots = [[m, foot], [right, m], [right, low], [m, low]].map(([x, y], corner) => { const r = { x, y, w: bw, h: bh, corner }; return { ...r, clash: points.filter((p) => p.x > x - away && p.x < x + bw + away && p.y > y - away && p.y < y + bh + away).length + (corner === 1 && x < stamped ? 1000 : 0) }; });
      const at = corner != null ? spots[corner] : spots.reduce((a, b) => (b.clash < a.clash ? b : a)); g.setAttribute('x', at.x); g.setAttribute('y', at.y); g.prepend(make('rect', { width: at.w, height: at.h, fill: '#fff', stroke: '#333', 'stroke-width': 1.4 })); svg.insertBefore(g, lines); return at;
    }
    // 隅の位置図。赤い枠は、この図の範囲（小さすぎるときは、見える大きさまで広げる）
    function inset(at, { image, metres } = {}, frame, shift) {
      svg.querySelector('#inset')?.remove(); if (!at) return;
      const w = Math.max(12, frame.size.w * frame.metres / metres), h = Math.max(12, frame.size.h * frame.metres / metres), f = font * 0.95; pen.font = `700 ${f}px ${family}`;
      const g = make('g', { id: 'inset', transform: `translate(${at.x} ${at.y})` }), t = pen.measureText('位置図').width + f * 0.8;
      g.append(make('image', { href: image, width: at.w, height: at.h }), make('rect', { x: at.w / 2 + shift.x - w / 2, y: at.h / 2 + shift.y - h / 2, width: w, height: h, fill: 'none', stroke: '#fff', 'stroke-width': 5 }), make('rect', { x: at.w / 2 + shift.x - w / 2, y: at.h / 2 + shift.y - h / 2, width: w, height: h, fill: 'none', stroke: '#d0021b', 'stroke-width': 2.4 }));
      g.append(make('rect', { width: t, height: f * 1.5, fill: '#fff' }), make('text', { x: f * 0.4, y: f * 1.1, 'font-size': f, 'font-weight': 700, fill: '#111' }, '位置図'), make('rect', { width: at.w, height: at.h, fill: 'none', stroke: '#333', 'stroke-width': 1.4 })); svg.append(g);
    }
    // 区間が枠の外へ続く所に付ける「続く」
    function onward(p, q) {
      const f = font * 0.95; pen.font = `700 ${f}px ${family}`; const t = '続く', w = pen.measureText(t).width + f * 0.5, h = f * 1.4, x = Math.max(w / 2 + 3, Math.min(room - w / 2 - 3, q.x)), y = Math.max(h / 2 + 3, Math.min(svg.clientHeight - h / 2 - 3, q.y)); // 枠の中に収める
      return [make('rect', { x: x - w / 2, y: y - h / 2, width: w, height: h, fill: p.color, stroke: '#fff', 'stroke-width': 1.4 }), make('text', { x: x - w / 2 + f * 0.25, y: y + f * 0.36, 'font-size': f, 'font-weight': 700, fill: '#fff' }, t)];
    }
    // 道をなぞった線。端には短い線を立てる
    function pathOf(p, s) {
      const line = (points, stroke, width) => make('polyline', { points: points.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' '), fill: 'none', stroke, 'stroke-width': width, 'stroke-linejoin': 'round' }), W = p.bold * 2.1;
      return [...s.posts.map((v) => line(v, '#fff', 6.5)), line(s.beam, '#fff', W + 4), ...s.posts.map((v) => line(v, p.color, 3)), line(s.beam, p.color, W)];
    }
    function rodOf(p, s) {
      if (s.traced) return pathOf(p, s);
      const [a, b] = s.beam, l = Math.hypot(b.x - a.x, b.y - a.y) || 1, u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, T = Math.min(p.bold * 4.2, l / 3), S = T * 0.42;
      const tip = (q, d) => `${q.x},${q.y} ${q.x + d * u.x * T - u.y * S},${q.y + d * u.y * T + u.x * S} ${q.x + d * u.x * T + u.y * S},${q.y + d * u.y * T - u.x * S}`;
      const line = (c, d, stroke, width) => make('line', { x1: c.x, y1: c.y, x2: d.x, y2: d.y, stroke, 'stroke-width': width }), at = (q, d) => ({ x: q.x + d * u.x * T * 0.8, y: q.y + d * u.y * T * 0.8 });
      const heads = [tip(a, 1), tip(b, -1)];
      return [...s.posts.map(([c, d]) => line(c, d, '#fff', 5)), line(a, b, '#fff', p.bold + 3.4), ...heads.map((points) => make('polygon', { points, fill: '#fff', stroke: '#fff', 'stroke-width': 3.4 })),
        ...s.posts.map(([c, d]) => line(c, d, p.color, 1.8)), line(at(a, 1), at(b, -1), p.color, p.bold), ...heads.map((points) => make('polygon', { points, fill: p.color })),
        ...s.posts.map(([c]) => make('circle', { cx: c.x, cy: c.y, r: 3.6, fill: p.color, stroke: '#fff', 'stroke-width': 1.4 }))];
    }
    // least（下で返す）: 二つの印を見分けられる、中心どうしの間隔
    // spots: 印の位置（件ごとの配列）  at: 枠の左上（置けなかった件は null）
    // truth: 離す前の印の位置  dots: そこに点を置いて線でつなぐか
    // spans: 区間の形（区間でない件は null）。spots はその矢印の真ん中
    function draw(spots, at, truth, dots, spans, dim = () => false, seen = null, cuts = spans.map(() => [])) {
      parts.forEach((p, i) => {
        const gone = Boolean(seen && !seen[i]); // 範囲の外の件は、印も線も出さない。件数と合わせる
        const b = gone ? null : at[i], show = b ? '' : 'none'; p.box.style.display = show; p.rod.replaceChildren(...(spans[i] ? [...rodOf(p, spans[i]), ...cuts[i].flatMap((q) => onward(p, q))] : [])); p.rod.style.display = gone ? 'none' : ''; p.marks[0].style.display = spans[i] || gone ? 'none' : ''; p.rod.style.opacity = dim(i, 0) ? 0.35 : 1;
        if (b) p.box.setAttribute('transform', `translate(${b.x.toFixed(1)} ${b.y.toFixed(1)})`);
        spots[i].forEach((s, j) => {
          p.marks[j].setAttribute('transform', `translate(${s.x.toFixed(1)} ${s.y.toFixed(1)})`); p.marks[j].style.opacity = dim(i, j) ? 0.35 : 1;
          const q = truth[i][j], [tie, dot] = p.ties[j], apart = dots[i][j] && !gone; tie.style.display = dot.style.display = apart ? '' : 'none';
          if (apart) { dot.setAttribute('cx', q.x); dot.setAttribute('cy', q.y); tie.setAttribute('x1', q.x); tie.setAttribute('y1', q.y); tie.setAttribute('x2', s.x); tie.setAttribute('y2', s.y); }
          const to = b && Layout.near(s, { ...b, w: p.w, h: p.h });
          for (const l of p.legs[j]) { l.style.display = show; if (to) { l.setAttribute('x1', s.x); l.setAttribute('y1', s.y); l.setAttribute('x2', to.x); l.setAttribute('y2', to.y); } }
        });
      });
    }
    return { get sizes() { return parts.map(({ w, h }) => ({ w, h })); }, dress, draw, stamp, plate, inset, least: R * 1.8, reach: font * 1.7 };
  }
  return { create, LOOK };
})();
