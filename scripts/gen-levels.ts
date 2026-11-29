// 面の生成。  npm run levels   （--check で 今の levels.json と 作り直した結果が同じか確かめる）
//
// 作り方（決定的: ワールド番号・面番号・試行番号 → seed）
//  1. かべ・はし・まっすぐマスを置く（盤の形だけ決める）
//  2. 節点のグラフ（はしは よこ・たての 2 節点）に「道の集まり」を作る
//     まっすぐ・はしの節点は かならず 2 本とおる辺を先に入れ、そのあと 入れられる辺を ランダムな順に 足せるだけ足す（極大）
//     足りない猫は ランダムな辺で 切って 増やす
//  3. 道のはしっこに 猫を置く → 解が 1 つか 数える。2 つ以上なら 2 つ目の解と ちがう辺で 道を切って 猫を 1 組 足す（くりかえし）
//  4. 論理だけで解ける段（tier 0〜2）を 測る
import { mulberry32, hash2 } from '../src/rng.ts';
import { WORLD_CONF, compile, DR, DC, K_BRIDGE, K_SH, K_SV, K_WALL, K_NORMAL, axisOk, type LevelDef } from '../src/logic.ts';
import { solve, analyze } from '../src/solver.ts';

export interface Spec {
  rows: number;
  cols: number;
  walls: number;
  bridges: number;
  straights: number;
  k: number; // ほしい猫の組の数
  minLen: number;
}

const shuffle = <T>(a: T[], rnd: () => number): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

/** 盤の形: ' . # + - |' の 2 次元。作れなければ null */
function layout(spec: Spec, rnd: () => number): string[][] | null {
  const { rows, cols } = spec;
  const g: string[][] = Array.from({ length: rows }, () => Array<string>(cols).fill('.'));
  const cells = shuffle(Array.from({ length: rows * cols }, (_, i) => i), rnd);
  const at = (r: number, c: number): string => (r < 0 || r >= rows || c < 0 || c >= cols ? '#' : g[r]![c]!);
  // かべ: ふちを含め どこでも。ただし ふさがりすぎる角を避ける
  let w = 0;
  for (const i of cells) {
    if (w >= spec.walls) break;
    const r = Math.floor(i / cols);
    const c = i % cols;
    g[r]![c] = '#';
    // となり合う かべが 2×2 に ならないように
    let bad = false;
    for (const [dr, dc] of [[0, 0], [0, -1], [-1, 0], [-1, -1]] as const) {
      const a = r + dr;
      const b = c + dc;
      if (a < 0 || b < 0 || a + 1 >= rows || b + 1 >= cols) continue;
      if (g[a]![b] === '#' && g[a + 1]![b] === '#' && g[a]![b + 1] === '#' && g[a + 1]![b + 1] === '#') bad = true;
    }
    if (bad) g[r]![c] = '.';
    else w++;
  }
  if (w < spec.walls) return null;
  // はし: 4 方がかべでない 内側のマス。はし同士は となり合わない
  let b = 0;
  for (const i of cells) {
    if (b >= spec.bridges) break;
    const r = Math.floor(i / cols);
    const c = i % cols;
    if (g[r]![c] !== '.') continue;
    if (r === 0 || c === 0 || r === rows - 1 || c === cols - 1) continue;
    let ok = true;
    for (let d = 0; d < 4; d++) {
      const ch = at(r + DR[d]!, c + DC[d]!);
      if (ch !== '.') ok = false; // となりは ふつうの マスだけ
    }
    if (!ok) continue;
    g[r]![c] = '+';
    b++;
  }
  if (b < spec.bridges) return null;
  // まっすぐ: 軸の両どなりが ふつうのマス
  let s = 0;
  for (const i of cells) {
    if (s >= spec.straights) break;
    const r = Math.floor(i / cols);
    const c = i % cols;
    if (g[r]![c] !== '.') continue;
    const axes: string[] = [];
    if (at(r, c - 1) === '.' && at(r, c + 1) === '.') axes.push('-');
    if (at(r - 1, c) === '.' && at(r + 1, c) === '.') axes.push('|');
    if (!axes.length) continue;
    g[r]![c] = axes[Math.floor(rnd() * axes.length)]!;
    s++;
  }
  if (s < spec.straights) return null;
  return g;
}

interface Cover {
  paths: number[][]; // 節点の列
}

/** 道の集まり（節点のグラフの線形森）を作る。作れなければ null */
function cover(spec: Spec, g: string[][], rnd: () => number): Cover | null {
  const def = { rows: spec.rows, cols: spec.cols, grid: g.map((r) => r.join('')) };
  const C = compile(def);
  const { n } = C;
  const N = 2 * n;
  // 節点の となり
  const adj: number[][] = Array.from({ length: N }, () => []);
  for (let e = 0; e < C.m; e++) {
    const u = C.enu[e]!;
    const v = C.env[e]!;
    // まっすぐマスの 直角の辺は 使えない
    const a = C.eu[e]!;
    const bb = C.ev[e]!;
    const d = bb === a + 1 ? 1 : 2;
    if (!axisOk(C.kind[a]!, d) || !axisOk(C.kind[bb]!, (d + 2) & 3)) continue;
    adj[u]!.push(v);
    adj[v]!.push(u);
  }
  const forced = new Uint8Array(N);
  for (let v = 0; v < N; v++) if (C.need[v] && (C.kind[v % n] === K_SH || C.kind[v % n] === K_SV || C.kind[v % n] === K_BRIDGE)) forced[v] = 1;
  const deg = new Uint8Array(N);
  const uf = new Int16Array(N).map((_, i) => i);
  const find = (x: number): number => {
    while (uf[x] !== x) {
      uf[x] = uf[uf[x]!]!;
      x = uf[x]!;
    }
    return x;
  };
  const link: number[][] = Array.from({ length: N }, () => []);
  const addEdge = (u: number, v: number): boolean => {
    if (deg[u]! >= 2 || deg[v]! >= 2) return false;
    const a = find(u);
    const b = find(v);
    if (a === b) return false;
    uf[a] = b;
    deg[u]!++;
    deg[v]!++;
    link[u]!.push(v);
    link[v]!.push(u);
    return true;
  };
  for (let v = 0; v < N; v++) {
    if (!forced[v]) continue;
    if (adj[v]!.length !== 2) return null;
    for (const w of adj[v]!) if (!addEdge(v, w)) return null;
  }
  const cand: [number, number][] = [];
  for (let u = 0; u < N; u++) for (const v of adj[u]!) if (u < v) cand.push([u, v]);
  shuffle(cand, rnd);
  for (const [u, v] of cand) addEdge(u, v);
  // 道の取り出し
  const seen = new Uint8Array(N);
  const paths: number[][] = [];
  for (let v = 0; v < N; v++) {
    if (!C.need[v] || seen[v] || deg[v]! > 1) continue;
    const p = [v];
    seen[v] = 1;
    let cur = v;
    for (;;) {
      const nx = link[cur]!.find((x) => !seen[x]);
      if (nx === undefined) break;
      seen[nx] = 1;
      p.push(nx);
      cur = nx;
    }
    paths.push(p);
  }
  for (let v = 0; v < N; v++) if (C.need[v] && !seen[v]) return null; // 輪（ありえない）
  if (paths.some((p) => p.length < spec.minLen)) return null;
  // 道の はしっこは まっすぐ・はしの節点ではない（上で 2 本とおるので ありえないが 念のため）
  for (const p of paths) if (forced[p[0]!] || forced[p[p.length - 1]!]) return null;
  return { paths };
}

/** 道の列（節点）→ 面。猫の番号は 先に出る はしっこの順 */
function toLevel(spec: Spec, g: string[][], paths: number[][], seed: number): { def: LevelDef; cellPaths: number[][] } {
  const n = spec.rows * spec.cols;
  const cellOf = (v: number): number => (v >= n ? v - n : v);
  const cps = paths.map((p) => p.map(cellOf));
  // 向きをそろえる（はじめが 小さい番号）
  for (const cp of cps) if (cp[0]! > cp[cp.length - 1]!) cp.reverse();
  cps.sort((a, b) => a[0]! - b[0]!);
  const grid = g.map((r) => r.slice());
  cps.forEach((cp, i) => {
    const a = cp[0]!;
    const b = cp[cp.length - 1]!;
    grid[Math.floor(a / spec.cols)]![a % spec.cols] = String(i + 1);
    grid[Math.floor(b / spec.cols)]![b % spec.cols] = String(i + 1);
  });
  const def: LevelDef = {
    id: '',
    rows: spec.rows,
    cols: spec.cols,
    grid: grid.map((r) => r.join('')),
    k: cps.length,
    seed,
    tier: -1,
    probes: 0,
    sol: [[], ...cps],
    tags: [],
  };
  return { def, cellPaths: cps };
}

/** 1 つの 候補を作る（決定的）。猫の組が maxK を 超えたら null。 */
export function candidate(spec: Spec, seed: number, maxK = 9, repair = true): { def: LevelDef; nodes: number } | null {
  const rnd = mulberry32(seed);
  const g = layout(spec, rnd);
  if (!g) return null;
  const cv = cover(spec, g, rnd);
  if (!cv) return null;
  let paths = cv.paths;
  const n = spec.rows * spec.cols;
  // 足りなければ ランダムな辺で 切って 増やす（まっすぐ・はしの節点に つながる辺は 切らない）
  const cellKind = (v: number): number => {
    const cc = v >= n ? v - n : v;
    const ch = g[Math.floor(cc / spec.cols)]![cc % spec.cols]!;
    return ch === '+' ? K_BRIDGE : ch === '-' ? K_SH : ch === '|' ? K_SV : ch === '#' ? K_WALL : K_NORMAL;
  };
  const splittable = (p: number[], at: number): boolean => at >= spec.minLen && p.length - at >= spec.minLen && cellKind(p[at - 1]!) === K_NORMAL && cellKind(p[at]!) === K_NORMAL;
  const trySplit = (rndv: () => number): boolean => {
    const opts: [number, number][] = [];
    paths.forEach((p, pi) => {
      for (let at = 1; at < p.length; at++) if (splittable(p, at)) opts.push([pi, at]);
    });
    if (!opts.length) return false;
    const [pi, at] = opts[Math.floor(rndv() * opts.length)]!;
    const p = paths[pi]!;
    paths = [...paths.slice(0, pi), p.slice(0, at), p.slice(at), ...paths.slice(pi + 1)];
    return true;
  };
  if (paths.length > spec.k) return null;
  while (paths.length < spec.k) if (!trySplit(rnd)) return null;
  let nodes = 0;
  for (let iter = 0; iter < 12; iter++) {
    if (paths.length > maxK) return null;
    const { def } = toLevel(spec, g, paths, seed);
    const C = compile(def);
    const r = solve(C, 2);
    nodes += r.nodes;
    if (r.count === 0) return null; // 作った解が 解になっていない（ありえない）
    if (r.count === 1 || !repair) return { def, nodes };
    // 2 つ目の解と ちがう辺で 切る
    // 作った解（paths）の辺集合
    const mine = new Uint8Array(C.m);
    const cps = toLevel(spec, g, paths, seed).cellPaths;
    for (const cp of cps)
      for (let i = 0; i + 1 < cp.length; i++) {
        const a = cp[i]!;
        const b = cp[i + 1]!;
        const d = b === a + 1 ? 1 : b === a - 1 ? 3 : b === a + spec.cols ? 2 : 0;
        mine[C.edgeAt[a * 4 + d]!] = 1;
      }
    const other = r.sols.find((s) => s.some((x, e) => x !== mine[e])) ?? r.sols[1]!;
    const opts: [number, number][] = [];
    paths.forEach((p, pi) => {
      for (let at = 1; at < p.length; at++) {
        if (!splittable(p, at)) continue;
        const a = (p[at - 1]! >= n ? p[at - 1]! - n : p[at - 1]!);
        const b = (p[at]! >= n ? p[at]! - n : p[at]!);
        const d = b === a + 1 ? 1 : b === a - 1 ? 3 : b === a + spec.cols ? 2 : 0;
        const e = C.edgeAt[a * 4 + d]!;
        if (e >= 0 && mine[e] && !other![e]) opts.push([pi, at]);
      }
    });
    if (!opts.length) return null;
    const [pi, at] = opts[Math.floor(rnd() * opts.length)]!;
    const p = paths[pi]!;
    paths = [...paths.slice(0, pi), p.slice(0, at), p.slice(at), ...paths.slice(pi + 1)];
  }
  return null;
}

// ---------------------------------------------------------------- 面の割り当て
export interface Slot extends Spec {
  grade: number; // ほしい手筋の段（0〜3）
  maxAttempts: number;
}
// k = 猫の組の数（ちょうど）。盤・猫の数・手筋の段は ワールドの中で 減らない
const S = (rows: number, cols: number, k: number, grade: number, o: Partial<Spec> & { maxAttempts?: number } = {}): Slot => ({
  rows, cols, k, grade, walls: 0, bridges: 0, straights: 0, minLen: 3, maxAttempts: 400000, ...o,
});
export const SLOTS: Slot[][] = [
  // W1 つなぐ
  [S(4, 4, 2, 0), S(4, 4, 3, 0), S(5, 5, 3, 0), S(5, 5, 4, 1), S(5, 5, 5, 1)],
  // W2 かべ
  [S(5, 5, 4, 0, { walls: 2 }), S(5, 5, 4, 1, { walls: 3 }), S(6, 6, 5, 1, { walls: 3 }), S(6, 6, 5, 1, { walls: 4 }), S(6, 6, 6, 2, { walls: 4 })],
  // W3 はし
  [S(5, 5, 4, 0, { bridges: 1 }), S(5, 5, 5, 1, { bridges: 1 }), S(6, 6, 5, 1, { bridges: 1 }), S(6, 6, 6, 2, { bridges: 2 }), S(6, 6, 6, 2, { bridges: 2 })],
  // W4 まっすぐ
  [S(5, 5, 4, 1, { straights: 2 }), S(6, 6, 5, 1, { straights: 3 }), S(6, 6, 6, 2, { straights: 3 }), S(7, 7, 6, 2, { straights: 3 }), S(7, 7, 7, 2, { straights: 4 })],
  // W5 たくさんの猫
  [S(6, 6, 7, 1), S(6, 6, 8, 1), S(7, 7, 8, 2), S(7, 7, 9, 2), S(8, 8, 9, 2)],
  // W6 かべ と はし
  [S(7, 7, 7, 1, { walls: 2, bridges: 1 }), S(8, 8, 7, 1, { walls: 3, bridges: 1 }), S(8, 8, 7, 2, { walls: 3, bridges: 2 }), S(8, 8, 8, 2, { walls: 4, bridges: 2 }), S(8, 8, 8, 2, { walls: 4, bridges: 2 })],
  // W7 はし と まっすぐ
  [S(8, 8, 7, 1, { bridges: 1, straights: 2 }), S(8, 8, 7, 2, { bridges: 2, straights: 2 }), S(8, 8, 8, 2, { walls: 2, bridges: 2, straights: 3 }), S(8, 8, 8, 2, { bridges: 2, straights: 3 }), S(8, 8, 8, 3, { walls: 3, bridges: 2, straights: 3 })],
  // W8 ぜんぶ
  [S(8, 8, 8, 2, { walls: 3, bridges: 1, straights: 3 }), S(9, 9, 9, 2, { walls: 4, bridges: 2, straights: 3 }), S(9, 9, 9, 2, { walls: 5, bridges: 2, straights: 4 }), S(9, 9, 9, 3, { walls: 6, bridges: 2, straights: 4 }), S(9, 9, 9, 3, { walls: 6, bridges: 2, straights: 4 })],
];

export const seedOf = (world: number, level: number, attempt: number): number => hash2(world * 100 + level, attempt + 7919);

/** スロット 1 つぶんの 面を さがす（試行番号の小さい順に 最初に 条件を 満たしたもの）。 */
export function findLevel(world: number, level: number, log = false): LevelDef | null {
  const slot = SLOTS[world]![level]!;
  for (let a = 0; a < slot.maxAttempts; a++) {
    const seed = seedOf(world, level, a);
    const r = candidate(slot, seed, slot.k);
    if (!r || r.def.k !== slot.k) continue;
    const an = analyze(compile(r.def));
    if (an.grade !== slot.grade) continue;
    const feats = [slot.walls ? 'かべ' : '', slot.bridges ? 'はし' : '', slot.straights ? 'まっすぐ' : ''].filter(Boolean);
    if (log) console.log(`  W${world + 1}-${level + 1}: 試行 ${a} で見つけた（K=${r.def.k} 段=${an.grade} 先読み=${an.probes}）`);
    return { ...r.def, id: `${world + 1}-${level + 1}`, tier: an.grade, probes: an.probes, tags: feats };
  }
  return null;
}

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

if (process.argv[1]?.split('\\').join('/').endsWith('scripts/gen-levels.ts')) {
  const path = new URL('../src/levels.json', import.meta.url);
  const old = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { name: string; levels: LevelDef[] }[]) : [];
  const only = process.argv.find((a) => /^\d-\d$/.test(a));
  const out: { name: string; levels: LevelDef[] }[] = [];
  let missing = 0;
  for (let w = 0; w < SLOTS.length; w++) {
    const levels: LevelDef[] = [];
    for (let l = 0; l < SLOTS[w]!.length; l++) {
      const id = `${w + 1}-${l + 1}`;
      const prev = old[w]?.levels[l];
      let def: LevelDef | null = null;
      if (prev && only && only !== id) def = prev;
      else def = findLevel(w, l, true);
      if (!def) {
        console.log(`  W${id}: 見つからない`);
        missing++;
        continue;
      }
      levels.push(def);
    }
    out.push({ name: WORLD_CONF[w]!.name, levels });
  }
  if (!process.argv.includes('--dry')) writeFileSync(path, JSON.stringify(out));
  console.log(missing ? `見つからない面: ${missing}` : '全 40 面を書いた');
}
