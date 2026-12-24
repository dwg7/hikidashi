// 縮尺の部品: hfu/maplibre-gl-scale-denominator-control を、手を加えずに使う。いまの縮尺を出し、押すとキリのよい縮尺に合わせる。
const Rule = (() => {
  const kit = MapLibreGlScaleDenominatorControl;
  // この部品は、見ている所を住所の # の後ろに書く。そこにはこの図の中身が入っているので、書き込みを受けるだけの窓を渡す
  function facade(map) {
    const mute = { location: { hash: '' }, history: { state: null, replaceState() {} }, addEventListener() {}, removeEventListener() {} };
    const box = { ownerDocument: { defaultView: mute, createElement: (tag) => document.createElement(tag) } };
    return new Proxy(map, { get: (m, key) => (key === 'getContainer' ? () => box : typeof m[key] === 'function' ? m[key].bind(m) : m[key]) });
  }
  // paper: 図を貼る幅(m)。画面の 1px を紙の上の長さに直して渡すので、図の下に出す縮尺と同じ値になる
  function create(map, width, paper) {
    const control = new kit.ScaleDenominatorControl({ dpi: 0.0254 * width / paper }), box = control.onAdd(facade(map)), button = box.querySelector('button');
    const near = () => kit.nearestRoundDenominator(control.getScale().denominator), round = () => Math.abs(control.getScale().denominator / near() - 1) < 5e-4;
    const label = () => { button.title = 'いまの縮尺。押すと、近いキリのよい縮尺に合わせます'; button.setAttribute('aria-label', button.title); if (round()) delete button.dataset.to; else button.dataset.to = `1:${near().toLocaleString()} にする`; };
    const snap = () => { control.snapToRoundScale(); label(); };
    button.addEventListener('click', label); map.on('moveend', label); label();
    return { box, snap, step(by) { map.jumpTo({ zoom: map.getZoom() + by }); snap(); } };
  }
  return { create };
})();
