// 拍: 裏にある窓では、画面の描き直しの合図 (requestAnimationFrame) が止まり、地図の用意が進まない。
// 合図が来なければ時計で代わりに進める。合図が来ている間は、何も変えない。
(() => {
  if (typeof window === 'undefined') return;
  const ask = window.requestAnimationFrame.bind(window), drop = window.cancelAnimationFrame.bind(window), LATE = 250, open = new Map(); let last = 0;
  window.requestAnimationFrame = (f) => {
    const id = ++last, go = (now) => { const p = open.get(id); if (!p) return; open.delete(id); drop(p.frame); clearTimeout(p.timer); f(now); };
    open.set(id, { frame: ask(go), timer: setTimeout(() => go(performance.now()), LATE) }); return id;
  };
  window.cancelAnimationFrame = (id) => { const p = open.get(id); if (p) { open.delete(id); drop(p.frame); clearTimeout(p.timer); } };
})();
