// 引き出し線を描く。置き場所は受け取るだけで、決めない。
const Lead = (() => {
  const LOOK = { 通行止め: ['#b3261e', 'cross'], 孤立: ['#1d3f8f', 'dot'], 通行可能: ['#1b6b3a', 'ring'], 片側通行: ['#8a5200', 'bar'], その他: ['#222222', 'square'] };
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
      const color = LOOK[it.states[0].kind][0], indent = font * 1.15;
      const w = Math.ceil(Math.max(wide(it.name, true), ...it.states.map((s) => indent + wide(s.text))) + 2 * pad), h = Math.ceil(row * (1 + it.states.length) + 2 * pad - font * 0.28);
      const legs = it.points.map(() => { const back = make('line', { stroke: '#fff', 'stroke-width': 4.5 }), line = make('line', { stroke: color, 'stroke-width': 1.8 }); lines.append(back, line); return [back, line]; });
      const marks = it.points.map(() => { const m = sign(it.states[0].kind, R); signs.append(m); return m; });
      // 大きく離した印の、本当の位置に置く小さな点と、印までの細い線
      const ties = it.points.map(() => { const line = make('line', { stroke: '#222', 'stroke-width': 1 }), dot = make('circle', { r: 2.4, fill: '#222', stroke: '#fff', 'stroke-width': 1 }); lines.append(line); roots.append(dot); return [line, dot]; });
      const box = make('g'); box.append(make('rect', { width: w, height: h, fill: '#fff', stroke: color, 'stroke-width': it.key ? 3.6 : 1.4 }));
      box.append(make('text', { x: pad, y: pad + font * 0.86, 'font-weight': 700, 'font-size': font, fill: '#111' }, it.name));
      it.states.forEach((s, i) => { const y = pad + font * 0.86 + row * (i + 1), c = LOOK[s.kind][0], g = sign(s.kind, font * 0.38); g.setAttribute('transform', `translate(${pad + font * 0.42} ${y - font * 0.34})`); box.append(g, make('text', { x: pad + indent, y, 'font-weight': 600, 'font-size': font, fill: c }, s.text)); });
      boxes.append(box);
      if (it.off) for (const e of [box, ...marks, ...legs.flat(), ...ties.flat()]) e.remove();
      return { w, h, legs, marks, ties, box };
    });
    // 左上の四角書き。置いた場所を返す
    function stamp(text, nth = 0) {
      const f = font * 1.7, m = font * 0.6; pen.font = `700 ${f}px ${family}`;
      const h = Math.ceil(f * 1.6), r = { x: m, y: m + nth * (h + m), w: Math.ceil(pen.measureText(text).width + f), h };
      svg.append(make('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: '#fff', stroke: '#b3261e', 'stroke-width': f * 0.12 }), make('text', { x: r.x + f / 2, y: r.y + f * 1.16, 'font-size': f, 'font-weight': 700, fill: '#b3261e' }, text));
      return r;
    }
    // least（下で返す）: 二つの印を見分けられる、中心どうしの間隔
    // spots: 印の位置（件ごとの配列）  at: 枠の左上（置けなかった件は null）
    // truth: 離す前の印の位置  dots: そこに点を置いて線でつなぐか
    function draw(spots, at, truth, dots, dim = () => false) {
      parts.forEach((p, i) => {
        const b = at[i], show = b ? '' : 'none'; p.box.style.display = show;
        if (b) p.box.setAttribute('transform', `translate(${b.x.toFixed(1)} ${b.y.toFixed(1)})`);
        spots[i].forEach((s, j) => {
          p.marks[j].setAttribute('transform', `translate(${s.x.toFixed(1)} ${s.y.toFixed(1)})`); p.marks[j].style.opacity = dim(i, j) ? 0.35 : 1;
          const q = truth[i][j], [tie, dot] = p.ties[j], apart = dots[i][j]; tie.style.display = dot.style.display = apart ? '' : 'none';
          if (apart) { dot.setAttribute('cx', q.x); dot.setAttribute('cy', q.y); tie.setAttribute('x1', q.x); tie.setAttribute('y1', q.y); tie.setAttribute('x2', s.x); tie.setAttribute('y2', s.y); }
          const to = b && Layout.near(s, { ...b, w: p.w, h: p.h });
          for (const l of p.legs[j]) { l.style.display = show; if (to) { l.setAttribute('x1', s.x); l.setAttribute('y1', s.y); l.setAttribute('x2', to.x); l.setAttribute('y2', to.y); } }
        });
      });
    }
    return { sizes: parts.map(({ w, h }) => ({ w, h })), draw, stamp, least: R * 1.8 };
  }
  return { create };
})();
