// 意図: URL の文字を、生成AIと職員が確定した内容として読む。推測も補完もしない。読めなければ理由を返す。
//   #題名/時点/出どころ/地点名@緯度,経度:状況/地点名@…
//   状況は、種類の言葉で始める（通行止め2箇所、孤立8人）。それ以外の文は、色のない吹き出しに文字のまま出す。
//   区間は 緯度,経度~緯度,経度。状況の後に付ける言葉: :重要（特に見せたい） :町名まで（詳しい位置は不明） :外す（前の図から外した）
//   図全体の頼みは、出どころの後に @ のない言葉で置く: /訓練 /試験（左上に四角書き） /写真（背景） /追加（この後は、前の図に足した件）
const Intent = (() => {
  // 種類の言葉の後ろに打ち消しが続くと、印の意味が逆になる: 「通行止め解除」「孤立なし」
  const UNDONE = /^(解除|解消)|(通行止め|通行可能|片側通行|孤立)([^(、。]{0,8}|\()(解除|解消|なし|無し)/;
  const KINDS = ['通行止め', '通行可能', '片側通行', '孤立'];
  const JAPAN = { south: 20, north: 46, west: 122, east: 154 };
  const MAX = 50, OTHER = 'その他', STAMP = /^(訓練|試験)(\(.{1,20}\))?$/;
  const FLAGS = { 重要: 'key', 町名まで: 'coarse', 外す: 'off' };

  function parse(input) {
    const at = input.indexOf('#');
    let text = (at >= 0 ? input.slice(at + 1) : '').replace(/&amp;/g, '&');
    for (let i = 0; i < 2 && /%[0-9a-f]{2}/i.test(text); i++) { try { text = decodeURIComponent(text); } catch { break; } }
    text = text.normalize('NFKC').replace(/[〜∼]/g, '~').trim();
    if (!text) return { empty: true };
    const fail = (problem) => ({ text, problem });
    const [title, asof, source, ...rows] = text.split('/').map((v) => v.trim()).filter(Boolean);
    if ([title, asof, source].some((v) => !v || v.includes('@'))) return fail('はじめに、題名、時点、出どころの三つを書きます。');
    if (source === '写真' || source === '追加' || STAMP.test(source)) return fail(`出どころがありません。三つ目が「${source}」になっています。`);
    if (!/\d/.test(asof)) return fail(`時点に日付がありません: ${asof}`);
    if (!rows.length) return fail('地点が一つも書かれていません。');
    const items = [], split = (v) => v.split(':').map((x) => x.trim()).filter(Boolean); let group = 0, stamps = [], photo = false;
    for (const row of rows) {
      if (!row.includes('@')) {
        if (row === '写真') photo = true; else if (row === '追加') group++; else if (STAMP.test(row)) stamps = [...stamps.filter((v) => v.slice(0, 2) !== row.slice(0, 2)), row].sort((a, b) => b.startsWith('訓練') - a.startsWith('訓練')); // 訓練と試験は並べて出す。片方がもう片方を消さない
        else return fail(`「${row}」という頼みは、この地図では受けられません。`);
        continue;
      }
      const [head, ...states] = split(row), m = /^([^@]+)@([\d.,~\s]+)$/.exec(head);
      const ends = m?.[2].split('~').map((p) => p.split(',').map((v) => (v.trim() ? Number(v) : NaN)));
      if (!ends || ends.length > 2 || ends.some((p) => p.length !== 2 || p.some(Number.isNaN))) return fail(`地点を読み取れません: ${row}`);
      if (ends.some(([lat, lon]) => lat < JAPAN.south || lat > JAPAN.north || lon < JAPAN.west || lon > JAPAN.east)) return fail(`「${m[1]}」の位置が、日本の範囲の外です。緯度、経度の順に書きます。`);
      const item = { name: m[1].trim(), points: ends.map(([lat, lon]) => ({ lat, lon })), group };
      const said = states.filter((s) => { if (Object.hasOwn(FLAGS, s)) item[FLAGS[s]] = true; return !Object.hasOwn(FLAGS, s); }).map((s) => ({ kind: KINDS.find((k) => s.replace(/^(全面|全線)(?=通行止め)/, '').startsWith(k)) ?? OTHER, text: s }));
      if (!said.length) return fail(`「${item.name}」の状況が書かれていません。`);
      const undone = !item.off && said.find((s) => UNDONE.test(s.text));
      if (undone) return fail(`「${item.name}」の「${undone.text}」は、印の意味が逆になるため描けません。なくなった件は行の末尾に「:外す」を付け、通れるようになった所は「通行可能」と書きます。`);
      items.push({ ...item, states: said });
    }
    if (!items.some((it) => !it.off)) return fail('地点が一つも残っていません。');
    const shown = items.filter((it) => !it.off).length;
    if (shown > MAX) return fail(`地点が ${shown} 件あります。${MAX} 件までに分けてください。`);
    return { text, title, asof, source, items, stamps, photo };
  }
  return { parse, KINDS };
})();
if (typeof module !== 'undefined') module.exports = Intent;
