// 絵はすべてコード製の SVG（画像ファイルは持たない）。猫は 色・柄・番号の 3 つで見分けられる。
//
//  1 オレンジ + ひたいのしま   2 あお + むじ      3 みどり + ぶち     4 あか + 白いむなもと
//  5 むらさき + 片目のぶち     6 きいろ + ハート    7 みずいろ + ほし    8 ちゃ + くびわ    9 ピンク + リボン
export const CAT_COLORS = ['', '#f08a3c', '#4a86d8', '#3fae6a', '#e0526a', '#9a6bd1', '#e8b42a', '#19a7b8', '#8a6a52', '#d95fa8'];
export const CAT_DARK = ['', '#b8601c', '#2a5ea8', '#25804a', '#a82e46', '#6e45a3', '#a87c0a', '#0f7886', '#5c4332', '#9c3a78'];
/** 道の しるし（色に頼らないよう、毛糸の 模様を 色ごとに ちがえる） */
export const YARN_DASH = ['', '', '1 9', '9 8', '2 7 9 7', '1 16', '18 6', '1 7 1 17', '5 5', '3 3 3 11'];

const wrap = (body: string, cls = ''): string => `<svg viewBox="0 0 100 100" aria-hidden="true" class="${cls}">${body}</svg>`;
const INK = '#3b2a1c';

/** 猫のかお（1 マスに入る）。happy = つながった（目をとじて わらう） */
export function catInner(k: number, happy = false): string {
  const c = CAT_COLORS[k]!;
  const d = CAT_DARK[k]!;
  const ears =
    `<path d="M18 40 L22 10 L46 28 Z M82 40 L78 10 L54 28 Z" fill="${c}" stroke="${d}" stroke-width="4" stroke-linejoin="round" />` +
    `<path d="M25 30 L27 19 L38 28 Z M75 30 L73 19 L62 28 Z" fill="#ffc9c9" />`;
  const face = `<ellipse cx="50" cy="55" rx="37" ry="33" fill="${c}" stroke="${d}" stroke-width="4" />`;
  let pat = '';
  if (k === 1) pat = `<path d="M50 24 v10 M41 26 l2 9 M59 26 l-2 9" stroke="${d}" stroke-width="3.6" stroke-linecap="round" />`;
  if (k === 2) pat = `<ellipse cx="50" cy="66" rx="14" ry="10" fill="#fff" opacity=".35" />`;
  if (k === 3) pat = `<circle cx="29" cy="62" r="5" fill="${d}" opacity=".55" /><circle cx="72" cy="42" r="4.5" fill="${d}" opacity=".55" /><circle cx="64" cy="71" r="3.4" fill="${d}" opacity=".55" />`;
  if (k === 4) pat = `<path d="M30 70 Q50 98 70 70 Q50 82 30 70 Z" fill="#fff" />`;
  if (k === 5) pat = `<ellipse cx="62" cy="48" rx="11" ry="10" fill="${d}" opacity=".6" />`;
  if (k === 6) pat = `<path d="M50 34 c-4 -6 -12 -1 -7 5 l7 6 l7 -6 c5 -6 -3 -11 -7 -5 z" fill="#fff" opacity=".85" />`;
  if (k === 7) pat = `<path d="M25 64 l2 -5 l2 5 l5 0 l-4 3 l2 5 l-5 -3 l-5 3 l2 -5 l-4 -3 z" fill="#fff" opacity=".7" /><path d="M75 64 l2 -5 l2 5 l5 0 l-4 3 l2 5 l-5 -3 l-5 3 l2 -5 l-4 -3 z" fill="#fff" opacity=".7" transform="translate(-10 0)" />`;
  if (k === 9) pat = `<path d="M50 30 l-14 -8 v16 z M50 30 l14 -8 v16 z" fill="#fff" stroke="${d}" stroke-width="2.4" stroke-linejoin="round" /><circle cx="50" cy="30" r="4.4" fill="${d}" />`;
  if (k === 8) pat = `<path d="M24 80 Q50 94 76 80" fill="none" stroke="#e8b42a" stroke-width="6" stroke-linecap="round" /><circle cx="50" cy="90" r="4.6" fill="#ffd45a" stroke="#a87c0a" stroke-width="1.6" />`;
  const eyes = happy
    ? `<path d="M30 52 q6 -8 12 0 M58 52 q6 -8 12 0" fill="none" stroke="${INK}" stroke-width="3.6" stroke-linecap="round" />`
    : `<circle cx="36" cy="52" r="5" fill="${INK}" /><circle cx="64" cy="52" r="5" fill="${INK}" /><circle cx="37.6" cy="50.2" r="1.7" fill="#fff" /><circle cx="65.6" cy="50.2" r="1.7" fill="#fff" />`;
  const mouth = `<path d="M46 62 h8 l-4 4 z" fill="#e5586b" /><path d="M50 66 q-5 6 -10 2 M50 66 q5 6 10 2" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" />`;
  const whisk = `<path d="M21 62 l-11 -3 M21 68 l-11 3 M79 62 l11 -3 M79 68 l11 3" stroke="${d}" stroke-width="2.2" stroke-linecap="round" />`;
  return ears + face + pat + eyes + mouth + whisk;
}

/** 猫（番号のバッジつき） */
export function catSvg(k: number, happy = false): string {
  return wrap(
    catInner(k, happy) +
      `<circle cx="82" cy="82" r="15" fill="#fff" stroke="${CAT_DARK[k]}" stroke-width="3.5" /><text x="82" y="89" text-anchor="middle" font-size="21" font-weight="800" fill="${CAT_DARK[k]}" font-family="system-ui,sans-serif">${k}</text>`,
    'cat',
  );
}

/** かべ（石） */
export function wallSvg(): string {
  return wrap(
    `<rect x="3" y="3" width="94" height="94" rx="12" fill="#a79f94" /><rect x="3" y="3" width="94" height="89" rx="12" fill="#c3bbaf" />` +
      `<path d="M3 34 H97 M3 64 H97 M38 3 V34 M70 34 V64 M30 64 V92" stroke="#8f877b" stroke-width="3" fill="none" />` +
      `<rect x="3" y="3" width="94" height="89" rx="12" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2" />`,
  );
}

/** はし（たての板と よこの板が 交わる） */
export function bridgeMark(): string {
  return wrap(
    `<rect x="8" y="8" width="84" height="84" rx="14" fill="#f1e2c4" stroke="#c9a56a" stroke-width="3" />` +
      `<rect x="2" y="36" width="96" height="28" fill="#d9b26c" stroke="#a9803c" stroke-width="3" opacity=".9" />` +
      `<rect x="36" y="2" width="28" height="96" fill="#d9b26c" stroke="#a9803c" stroke-width="3" opacity=".9" />` +
      `<rect x="37" y="37" width="26" height="26" fill="#d9b26c" />` +
      `<path d="M2 50 H98 M50 2 V98" stroke="#a9803c" stroke-width="2" stroke-dasharray="1 9" stroke-linecap="round" />`,
  );
}

/** まっすぐマス（両はじに 矢じり） */
export function straightMark(axis: 'h' | 'v'): string {
  const body =
    `<rect x="8" y="8" width="84" height="84" rx="14" fill="#e6eefb" stroke="#8fa9d6" stroke-width="3" />` +
    `<path d="M20 50 H80 M20 50 l12 -11 M20 50 l12 11 M80 50 l-12 -11 M80 50 l-12 11" fill="none" stroke="#4a6fb5" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" />`;
  return wrap(axis === 'h' ? body : `<g transform="rotate(90 50 50)">${body}</g>`);
}

/** アプリアイコン: 毛糸の道で つながる 2 匹の猫 */
export function iconSvg(): string {
  return (
    `<rect width="100" height="100" fill="#f6f5ef" />` +
    `<path d="M30 70 C30 52 50 62 50 50 C50 38 70 48 70 30" fill="none" stroke="#f08a3c" stroke-width="11" stroke-linecap="round" />` +
    `<path d="M30 70 C30 52 50 62 50 50 C50 38 70 48 70 30" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="1 9" />` +
    `<g transform="translate(3 48) scale(.5)">${catInner(1, true)}</g>` +
    `<g transform="translate(47 2) scale(.5)">${catInner(1, true)}</g>`
  );
}

/** ホームの絵: 毛糸でつながる 猫（CSS で ちょっと うごく） */
export function heroHtml(): string {
  const t = 100;
  let bg = '';
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) bg += `<rect x="${c * t + 4}" y="${r * t + 4}" width="${t - 8}" height="${t - 8}" rx="14" fill="${(r + c) % 2 ? '#efe5cc' : '#f7f0de'}" />`;
  let yarn = '';
  let cats = '';
  const rows: [number, number][] = [[0, 1], [1, 2], [2, 3]];
  rows.forEach(([r, k], i) => {
    const y = r * t + 50;
    const path = r === 1 ? `M50 ${y} L150 ${y} L150 ${y - 30} L250 ${y - 30} L250 ${y} L350 ${y}` : `M50 ${y} L350 ${y}`;
    yarn += `<path d="${path}" fill="none" stroke="${CAT_COLORS[k]}" stroke-width="30" stroke-linecap="round" stroke-linejoin="round" />` +
      `<path d="${path}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="4" stroke-linecap="round" stroke-dasharray="${YARN_DASH[k] || '1 9'}" />`;
    cats += `<g class="hero-cat hero-cat${i}" transform="translate(0 ${r * t})"><g class="hero-cat-in">${catInner(k, true)}</g></g><g class="hero-cat hero-cat${i}" transform="translate(300 ${r * t})"><g class="hero-cat-in">${catInner(k, true)}</g></g>`;
  });
  return `<div class="hero" role="img" aria-label="毛糸の道で つながる 猫たちの絵"><svg class="hero-svg" viewBox="0 0 400 300">${bg}${yarn}${cats}</svg></div>`;
}
