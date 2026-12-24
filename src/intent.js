// 意図: URL の文字を、生成AIと職員が確定した内容として読む。推測も補完もしない。読めなければ理由を返す。
//   #題名/時点/出どころ/地点名@緯度,経度:状況/地点名@…
//   状況は、種類の言葉で始める（通行止め2箇所、孤立8人）。それ以外の文は、色のない吹き出しに文字のまま出す。
//   区間は 緯度,経度~緯度,経度。状況の後に付ける言葉: :重要（特に見せたい） :町名まで（詳しい位置は不明） :外す（前の図から外した）
//   図全体の頼みは、出どころの後に @ のない言葉で置く: /訓練 /試験（左上に四角書き） /写真（背景） /追加（この後は、前の図に足した件）
//   いちばん最後に /以上 と置く。リンクが途中で切れていないことの印。/以上18件 と書けば、件数も合わせる（外した件は数えない）
const Intent = (() => {
  // 種類の言葉の後ろに打ち消しが続くと、印の意味が逆になる: 「通行止め解除」「孤立なし」
  // 予定や見込みはまだ続いているので通す。「う回路なし」のように、別のことの「なし」も通す
  const YET = '(?!予定|見込|見通|まで|未|時期|時刻|目標|目途|めど|後|は(?!完了|済)|の|に向|なし|され(?:て(?:い)?ない|ず)|せず|でき)';
  const UNDONE = new RegExp(`^(解除|解消)|(通行止め|通行可能|片側通行|孤立)(.*(解除|解消|終了)${YET}|.*(→|⇒|->|から(通行可|片側))|([^(、。]{0,8}|\\()(なし|無し))`);
  const KINDS = ['通行止め', '通行可能', '片側通行', '孤立'];
  const JAPAN = { south: 20, north: 46, west: 122, east: 154 };
  const MAX = 50, OTHER = 'その他', STAMP = /^(訓練|試験)(\(.{1,20}\))?$/;
  // 状況の区切り。15:30 のような時刻の「:」では分けない
  const split = (v) => v.split(/:(?!(?<=(?<!\d)\d{1,2}:)\d{2}(?!\d))/).map((x) => x.trim()).filter(Boolean);
  const digits = (v) => (/\.(\d+)$/.exec(v.trim())?.[1] ?? '').length;
  const FLAGS = { 重要: 'key', 町名まで: 'coarse', 外す: 'off' };

  const END = /^以上(?:(\d+)件)?$/;

  // %E5… を文字に戻す。文の中の「50%」はそのまま残す。文字の途中で切れた %E5 があれば null
  function decode(text) {
    let broken = false;
    for (let i = 0; i < 2; i++) text = text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => { try { return decodeURIComponent(run); } catch { broken = true; return run; } });
    return broken || /%[0-9a-f]$/i.test(text) ? null : text;
  }

  function parse(input) {
    const at = input.indexOf('#');
    const raw = (at >= 0 ? input.slice(at + 1) : '').replace(/&amp;/g, '&'), read = decode(raw);
    if (read == null) return { text: raw, problem: 'リンクの文字が、途中で切れているか壊れています。リンクを作り直してください。' };
    const text = read.normalize('NFKC').replace(/[〜∼]/g, '~').trim();
    if (!text) return { empty: true };
    const fail = (problem) => ({ text, problem });
    const [title, asof, source, ...rows] = text.split('/').map((v) => v.trim()).filter(Boolean);
    if ([title, asof, source].some((v) => !v || v.includes('@'))) return fail('はじめに、題名、時点、出どころの三つを書きます。');
    if (source === '写真' || source === '追加' || STAMP.test(source)) return fail(`出どころがありません。三つ目が「${source}」になっています。`);
    if (!/\d/.test(asof)) return fail(`時点に日付がありません: ${asof}`);
    if (/^\d{1,5}$/.test(asof)) return fail(`時点が「${asof}」だけになっています。「/」は区切りの文字なので、日付は「1月3日」のように書きます。`);
    if (!rows.length) return fail('地点が一つも書かれていません。');
    // 終わりの印。前の書き方のリンクにはないので、なくても読み、whole: false で知らせる
    const end = END.exec(rows.at(-1)), whole = Boolean(end); if (whole) rows.pop();
    if (rows.some((v) => END.test(v))) return fail('「以上」の後に続きがあります。「以上」は、リンクのいちばん最後に一つだけ置きます。');
    const items = []; let group = 0, stamps = [], photo = false;
    for (const row of rows) {
      if (!row.includes('@')) {
        if (row === '写真') photo = true; else if (row === '追加') group++; else if (STAMP.test(row)) stamps = [...stamps.filter((v) => v.slice(0, 2) !== row.slice(0, 2)), row].sort((a, b) => b.startsWith('訓練') - a.startsWith('訓練')); // 訓練と試験は並べて出す。片方がもう片方を消さない
        else return fail(!whole && row === rows.at(-1) ? `リンクの最後の「${row}」を読み取れません。リンクが途中で切れているかもしれません。` : `「${row}」という頼みは、この地図では受けられません。`);
        continue;
      }
      const cut = row.indexOf(':', row.indexOf('@')), head = cut < 0 ? row : row.slice(0, cut), states = cut < 0 ? [] : split(row.slice(cut + 1)), m = /^([^@:]+)@([\d.,~\s]+)$/.exec(head);
      const ends = m?.[2].split('~').map((p) => p.split(',').map((v) => (v.trim() ? Number(v) : NaN)));
      if (!ends || ends.length > 2 || ends.some((p) => p.length !== 2 || p.some(Number.isNaN))) return fail(`地点を読み取れません: ${row}`);
      if (ends.some(([lat, lon]) => lat < JAPAN.south || lat > JAPAN.north || lon < JAPAN.west || lon > JAPAN.east)) return fail(`「${m[1]}」の位置が、日本の範囲の外です。緯度、経度の順に書きます。`);
      // 桁の足りない位置は、どこを指すかわからない。0.01度は約1km。末尾の 0 を省いた値もあるので、緯度と経度の両方が足りないときだけ止める
      if (m[2].split('~').some((p) => p.split(',').every((v) => digits(v) < 3))) return fail(`「${m[1].trim()}」の位置が粗すぎます。緯度と経度を、37.400 のように小数3桁以上で書きます。`);
      const item = { name: m[1].trim(), points: ends.map(([lat, lon]) => ({ lat, lon })), group };
      const said = states.filter((s) => { if (Object.hasOwn(FLAGS, s)) item[FLAGS[s]] = true; return !Object.hasOwn(FLAGS, s); }).map((s) => ({ kind: KINDS.find((k) => s.replace(/^(全面|全線)(?=通行止め)/, '').startsWith(k)) ?? OTHER, text: s }));
      const bare = said.find((s) => /^\d+$/.test(s.text));
      if (bare) return fail(`「${item.name}」の状況が「${bare.text}」という数字だけになっています。`);
      if (!said.length) return fail(`「${item.name}」の状況が書かれていません。`);
      const undone = !item.off && said.find((s) => UNDONE.test(s.text));
      if (undone) return fail(`「${item.name}」の「${undone.text}」は、印の意味が逆になるため描けません。なくなった件は行の末尾に「:外す」を付け、通れるようになった所は「通行可能」と書きます。`);
      items.push({ ...item, states: said });
    }
    if (!items.some((it) => !it.off)) return fail('地点が一つも残っていません。');
    const shown = items.filter((it) => !it.off).length;
    if (shown > MAX) return fail(`地点が ${shown} 件あります。${MAX} 件までに分けてください。`);
    if (end?.[1] && Number(end[1]) !== shown) return fail(`リンクの終わりに「以上${end[1]}件」とありますが、読み取れたのは ${shown} 件です。抜けか重なりがないか確かめてください。`);
    return { text, whole, title, asof, source, items, stamps, photo };
  }
  return { parse, KINDS };
})();
if (typeof module !== 'undefined') module.exports = Intent;
