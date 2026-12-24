// 引き出し線を描く。置き場所は受け取るだけで、決めない。
const Lead = (() => {
  const LOOK = { 通行止め: ['#b3261e', 'cross'], 孤立: ['#1d3f8f', 'dot'], 通行可能: ['#1b6b3a', 'ring'], 片側通行: ['#8a5200', 'bar'], その他: ['#222222', 'square'] };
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
      const color = LOOK[it.states[0].kind][0], indent = font * 1.15;
      const w = Math.ceil(Math.max(wide(it.name, true), ...it.states.map((s) => indent + wide(s.text))) + 2 * pad), h = Math.ceil(row * (1 + it.states.length) + 2 * pad - font * 0.28);
      const legs = [0].map(() => { const back = make('line', { stroke: '#fff', 'stroke-width': 4.5 }), line = make('line', { stroke: color, 'stroke-width': 1.8 }); lines.append(back, line); return [back, line]; });
      const marks = [0].map(() => { const m = sign(it.states[0].kind, R); signs.append(m); return m; });
      // 大きく離した印の、本当の位置に置く小さな点と、印までの細い線
      const ties = [0].map(() => { const line = make('line', { stroke: '#222', 'stroke-width': 1 }), dot = make('circle', { r: 2.4, fill: '#222', stroke: '#fff', 'stroke-width': 1 }); lines.append(line); roots.append(dot); return [line, dot]; });
      // 区間: 両端の点と線、両矢印。白い縁を先に描く
      const rod = make('g'); if (it.points.length > 1) lines.append(rod);
      const box = make('g'); box.append(make('rect', { width: w, height: h, fill: '#fff', stroke: color, 'stroke-width': it.key ? 3.6 : 1.4 }));
      box.append(make('text', { x: pad, y: pad + font * 0.86, 'font-weight': 700, 'font-size': font, fill: '#111' }, it.name));
      it.states.forEach((s, i) => { const y = pad + font * 0.86 + row * (i + 1), c = LOOK[s.kind][0], g = sign(s.kind, font * 0.38); g.setAttribute('transform', `translate(${pad + font * 0.42} ${y - font * 0.34})`); box.append(g, make('text', { x: pad + indent, y, 'font-weight': 600, 'font-size': font, fill: c }, s.text)); });
      boxes.append(box);
      if (it.off) for (const e of [box, rod, ...marks, ...legs.flat(), ...ties.flat()]) e.remove();
      // 町名までの件を拡大したときに足す物: 破線の輪と、代表の位置だという断り
      const f = font * 0.9, plus = make('text', { x: pad, y: h - pad + f * 0.95, 'font-weight': 600, 'font-size': f, fill: '#111' }, TOWN), halo = make('circle', { r: R * 2, fill: 'none', stroke: color, 'stroke-width': 1.6, 'stroke-dasharray': '4 3' }), full = Math.ceil(f * 1.3); pen.font = `600 ${f}px ${family}`;
      const wider = Math.max(w, Math.ceil(pen.measureText(TOWN).width + 2 * pad));
      return { w, h, flat: [w, h], more: it.coarse && !it.off ? [wider, h + full] : null, plus, halo, legs, marks, ties, box, rod, color, bold: it.key ? 3.4 : 2.4 };
    });
    // 町名までしかわからない件に、代表の位置だと書き足す。枠の大きさが変わる
    function careful(on) {
      for (const p of parts) if (p.more) { [p.w, p.h] = on ? p.more : p.flat; const r = p.box.firstChild; r.setAttribute('width', p.w); r.setAttribute('height', p.h); if (on) { p.box.append(p.plus); p.marks[0].prepend(p.halo); } else { p.plus.remove(); p.halo.remove(); } }
    }
    // 左上の四角書き。置いた場所を返す
    function stamp(text, nth = 0) {
      const f = font * 1.7, m = font * 0.6; pen.font = `700 ${f}px ${family}`;
      const h = Math.ceil(f * 1.6), r = { x: m, y: m + nth * (h + m), w: Math.ceil(pen.measureText(text).width + f), h };
      svg.append(make('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: '#fff', stroke: '#b3261e', 'stroke-width': f * 0.12 }), make('text', { x: r.x + f / 2, y: r.y + f * 1.16, 'font-size': f, 'font-weight': 700, fill: '#b3261e' }, text));
      return r;
    }
    // 隅の位置図。赤い枠は、この図の範囲（小さすぎるときは、見える大きさまで広げる）
    function inset(at, { image, metres } = {}, frame, shift) {
      svg.querySelector('#inset')?.remove(); if (!at) return;
      const w = Math.max(12, frame.size.w * frame.metres / metres), h = Math.max(12, frame.size.h * frame.metres / metres), f = font * 0.95; pen.font = `700 ${f}px ${family}`;
      const g = make('g', { id: 'inset', transform: `translate(${at.x} ${at.y})` }), t = pen.measureText('位置図').width + f * 0.8;
      g.append(make('image', { href: image, width: at.w, height: at.h }), make('rect', { x: at.w / 2 + shift.x - w / 2, y: at.h / 2 + shift.y - h / 2, width: w, height: h, fill: 'none', stroke: '#fff', 'stroke-width': 5 }), make('rect', { x: at.w / 2 + shift.x - w / 2, y: at.h / 2 + shift.y - h / 2, width: w, height: h, fill: 'none', stroke: '#d0021b', 'stroke-width': 2.4 }));
      g.append(make('rect', { width: t, height: f * 1.5, fill: '#fff' }), make('text', { x: f * 0.4, y: f * 1.1, 'font-size': f, 'font-weight': 700, fill: '#111' }, '位置図'), make('rect', { width: at.w, height: at.h, fill: 'none', stroke: '#333', 'stroke-width': 1.4 })); svg.append(g);
    }
    function rodOf(p, s) {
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
    function draw(spots, at, truth, dots, spans, dim = () => false) {
      parts.forEach((p, i) => {
        const b = at[i], show = b ? '' : 'none'; p.box.style.display = show; p.rod.replaceChildren(...(spans[i] ? rodOf(p, spans[i]) : [])); p.marks[0].style.display = spans[i] ? 'none' : ''; p.rod.style.opacity = dim(i, 0) ? 0.35 : 1;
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
    return { get sizes() { return parts.map(({ w, h }) => ({ w, h })); }, careful, draw, stamp, inset, least: R * 1.8, reach: font * 1.7 };
  }
  return { create };
})();
