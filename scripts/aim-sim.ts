// ゆびの ぶれを 入れた 擬似ドラッグで、解の道を なぞったときの 誤爆ストローク率を 測る。  node --experimental-strip-types scripts/aim-sim.ts
//  列: [ヒステリシス, 吸着, 補間]。0 0 0 が 旧来（マスの切り方が 床だけ）。1 マス = 306px / 列数（320px 幅の画面）。
//  ゆびの モデル: 中心線を 数 px おきに 打ち、かどを 切り（移動平均）、AR(1) の ぶれ + ストロークごとの かたよりを足す。
import { readFileSync } from 'node:fs';
const ALL_LEVELS = (JSON.parse(readFileSync(new URL('../src/levels.json', import.meta.url), 'utf8')) as { levels: any[] }[]).flatMap((w) => w.levels);
import { compile } from '../src/logic.ts';
import { Play } from '../src/play.ts';
import { Stroke, aimCell, rawCell, snapStart } from '../src/aim.ts';
import { mulberry32 } from '../src/rng.ts';

const gauss = (r: () => number): number => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

function trial(level: any, t: number, sigma: number, hyst: number, snap: number, interp: boolean, rnd: () => number): { strokes: number; bad: number } {
  const C = compile(level);
  const play = new Play(C);
  const { rows, cols } = C;
  let bad = 0;
  for (let k = 1; k <= C.k; k++) {
    const sol = level.sol[k]!;
    // 理想の ゆびの 軌跡（マスの中心を 結ぶ）を 6px 刻みで
    const pts: [number, number][] = [];
    const ctr = (c: number): [number, number] => [(c % cols + 0.5) * t, (Math.floor(c / cols) + 0.5) * t];
    for (let i = 0; i + 1 < sol.length; i++) {
      const [x0, y0] = ctr(sol[i]!);
      const [x1, y1] = ctr(sol[i + 1]!);
      const n = Math.max(1, Math.round(t / (4 + rnd() * 5)));
      for (let j = 0; j < n; j++) pts.push([x0 + ((x1 - x0) * j) / n, y0 + ((y1 - y0) * j) / n]);
    }
    pts.push(ctr(sol[sol.length - 1]!));
    // かどを 切る（移動平均）
    const w = Math.max(1, Math.round((0.35 * t) / (t / Math.max(1, Math.round(t / 6.5)))));
    const sm = pts.map((_, i) => {
      let sx = 0, sy = 0, n = 0;
      for (let j = i - w; j <= i + w; j++) { const q = pts[Math.min(pts.length - 1, Math.max(0, j))]!; sx += q[0]; sy += q[1]; n++; }
      return [sx / n, sy / n] as [number, number];
    });
    { const [ex, ey] = ctr(sol[sol.length - 1]!); sm.push([(sm[sm.length - 1]![0] + ex) / 2, (sm[sm.length - 1]![1] + ey) / 2], [ex, ey], [ex, ey]); }
    // 雑音: 縦横それぞれ AR(1)、ストロークごとの かたより
    let nx = gauss(rnd) * sigma * 0.6, ny = gauss(rnd) * sigma * 0.6;
    const bx = gauss(rnd) * sigma * 0.5, by = gauss(rnd) * sigma * 0.5;
    const ev = sm.map(([x, y]) => {
      nx = 0.85 * nx + Math.sqrt(1 - 0.85 ** 2) * gauss(rnd) * sigma;
      ny = 0.85 * ny + Math.sqrt(1 - 0.85 ** 2) * gauss(rnd) * sigma;
      return [x + nx + bx, y + ny + by] as [number, number];
    });
    // 押す
    const [dx, dy] = ev[0]!;
    const cell0 = rawCell(dx, dy, t, rows, cols);
    if (cell0 < 0) { bad++; continue; }
    const pickCell = snapStart(dx, dy, t, rows, cols, (c) => play.canPick(c) > 0, snap);
    const kk = play.canPick(pickCell);
    if (kk !== k) { bad++; (globalThis as any).__start = ((globalThis as any).__start ?? 0) + 1; continue; }
    const st = new Stroke(play, C, k, pickCell);
    let started = false;
    if (interp) st.origin(dx, dy);
    for (const [x, y] of ev) {
      if (!started) {
        if (Math.hypot(x - dx, y - dy) < 7) continue;
        started = true;
        play.pick(pickCell);
      }
      if (interp) st.pointer(x, y, t, rows, cols, hyst);
      else st.feed(aimCell(x, y, t, rows, cols, st.last, hyst));
    }
    let ok = JSON.stringify(play.paths[k]) === JSON.stringify(sol);
    for (let j = 1; j < k; j++) if (JSON.stringify(play.paths[j]) !== JSON.stringify(level.sol[j])) ok = false;
    if (!ok) {
      bad++;
      // 続きの ストロークを 正しい状態から はじめるため、正解の道に 直す
      play.paths[k] = sol.slice();
      for (let j = 1; j < k; j++) play.paths[j] = level.sol[j]!.slice();
    }
  }
  return { strokes: C.k, bad };
}

(globalThis as any).__n = 0;
const sizes = (cols: number): number => Math.floor(306 / cols);
console.log('sigma hyst snap | 全体(誤爆ストローク/全) | 9x9のみ');
for (const sigma of [5, 6, 7, 8]) {
  for (const [hyst, snap, ip] of ([[0, 0, 0], [0.1, 0, 1], [0.1, 0.15, 1], [0.14, 0.15, 1]]) as [number, number, number][]) {
    let a = 0, b = 0, a9 = 0, b9 = 0; (globalThis as any).__start = 0;
    for (const lv of ALL_LEVELS) {
      for (let rep = 0; rep < 60; rep++) {
        const rnd = mulberry32(1000 + rep * 7 + lv.rows * 131 + Math.round(sigma));
        const r = trial(lv, sizes(lv.cols), sigma, hyst, snap, !!ip, rnd);
        a += r.strokes; b += r.bad;
        if (lv.rows === 9) { a9 += r.strokes; b9 += r.bad; }
      }
    }
    console.log(`start失敗${(globalThis as any).__start ?? 0} ${sigma}px  ${hyst}  ${snap} ip${ip} | ${((b / a) * 100).toFixed(2)}% (${b}/${a}) | ${((b9 / a9) * 100).toFixed(2)}%`);
  }
}
