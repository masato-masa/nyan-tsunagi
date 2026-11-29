// にゃんつなぎ — 規則の正本。
//
//  盤: rows × cols。マスの種類
//    .  ふつうのマス      #  かべ（通れない・うめなくてよい）
//    1〜9  猫（同じ数字は 2 匹 = 友だち）。毛糸の道の はしっこ
//    +  はし（縦の道と横の道が 1 本ずつ まっすぐ交わる）
//    -  まっすぐ（よこ向きに とおりぬける）   |  まっすぐ（たて向きに とおりぬける）
//  規則: 同じ猫の 2 匹を 上下左右の道で つなぐ。道は交わらない（はしだけ交わる）。
//        かべ以外の すべてのマスを 道で うめる（はしは 2 本とおる）。
//
//  計算のしかた: 道を「辺」（となり合うマスの間）の入り切りで表す。
//   ふつうのマスは 2 本、猫は 1 本、まっすぐは 軸の 2 本（直角は 0 本）、はしは 4 本ぜんぶ。
//   はしは「よこの道」と「たての道」の 2 つの節点に分け、それぞれ 2 本とおる。
//   できた道は 同じ猫の 2 匹を結び、輪にならない。

export const DR = [-1, 0, 1, 0];
export const DC = [0, 1, 0, -1];
export const K_NORMAL = 0;
export const K_WALL = 1;
export const K_END = 2;
export const K_BRIDGE = 3;
export const K_SH = 4; // よこ向きにまっすぐ
export const K_SV = 5; // たて向きにまっすぐ

export interface LevelDef {
  id: string;
  rows: number;
  cols: number;
  grid: string[];
  k: number; // 猫の組の数
  seed: number;
  tier: number; // 手筋の段（0〜3）= 論理だけで解くときの 先読みの回数から（solver.gradeOf）
  probes: number; // 先読みで決めた回数
  sol: number[][]; // 猫 1..k の道（マスの番号の列。はしは 2 回出る）
  tags: string[];
}

export interface Compiled {
  rows: number;
  cols: number;
  n: number;
  k: number;
  kind: Uint8Array;
  color: Uint8Array; // 猫のマスだけ 1..k
  ends: [number, number][]; // ends[色] = [a, b]（ends[0] は使わない）
  nbr: Int16Array; // n*4: となりのマス（盤の外・かべは -1）
  m: number; // 辺の数
  eu: Int16Array; // 辺の両端のマス
  ev: Int16Array;
  enu: Int16Array; // 辺の両端の節点（はしは レーンで分かれる）
  env: Int16Array;
  edgeAt: Int16Array; // n*4: マスから 向き d の辺の番号（無ければ -1）
  nodeEdges: number[][]; // 節点 → つながる辺（長さ 2n。n 以上は はしの たてレーン）
  need: Uint8Array; // 節点ごとの 必要な本数（0 = 使わない）
  bridges: number[];
}

export const isDigit = (ch: string): boolean => ch >= '1' && ch <= '9';

export function compile(def: Pick<LevelDef, 'rows' | 'cols' | 'grid'>): Compiled {
  const { rows, cols } = def;
  const n = rows * cols;
  const kind = new Uint8Array(n);
  const color = new Uint8Array(n);
  let k = 0;
  const bridges: number[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const ch = def.grid[r]![c]!;
      const i = r * cols + c;
      if (ch === '#') kind[i] = K_WALL;
      else if (isDigit(ch)) {
        kind[i] = K_END;
        color[i] = Number(ch);
        k = Math.max(k, Number(ch));
      } else if (ch === '+') {
        kind[i] = K_BRIDGE;
        bridges.push(i);
      } else if (ch === '-') kind[i] = K_SH;
      else if (ch === '|') kind[i] = K_SV;
    }
  const ends: [number, number][] = Array.from({ length: k + 1 }, () => [-1, -1] as [number, number]);
  for (let i = 0; i < n; i++)
    if (kind[i] === K_END) {
      const e = ends[color[i]!]!;
      if (e[0] < 0) e[0] = i;
      else e[1] = i;
    }
  const nbr = new Int16Array(n * 4).fill(-1);
  for (let i = 0; i < n; i++) {
    if (kind[i] === K_WALL) continue;
    const r = Math.floor(i / cols);
    const c = i % cols;
    for (let d = 0; d < 4; d++) {
      const rr = r + DR[d]!;
      const cc = c + DC[d]!;
      if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
      const j = rr * cols + cc;
      if (kind[j] !== K_WALL) nbr[i * 4 + d] = j;
    }
  }
  const eu: number[] = [];
  const ev: number[] = [];
  const edgeAt = new Int16Array(n * 4).fill(-1);
  for (let i = 0; i < n; i++)
    for (const d of [1, 2]) {
      const j = nbr[i * 4 + d]!;
      if (j < 0) continue;
      const e = eu.length;
      eu.push(i);
      ev.push(j);
      edgeAt[i * 4 + d] = e;
      edgeAt[j * 4 + ((d + 2) & 3)] = e;
    }
  const m = eu.length;
  const node = (cell: number, d: number): number => (kind[cell] === K_BRIDGE && (d & 1) === 0 ? n + cell : cell);
  const enu = new Int16Array(m);
  const env = new Int16Array(m);
  const nodeEdges: number[][] = Array.from({ length: 2 * n }, () => []);
  for (let e = 0; e < m; e++) {
    const a = eu[e]!;
    const b = ev[e]!;
    const d = b === a + 1 ? 1 : 2; // a から見た向き（右か下）
    enu[e] = node(a, d);
    env[e] = node(b, (d + 2) & 3);
    nodeEdges[enu[e]!]!.push(e);
    nodeEdges[env[e]!]!.push(e);
  }
  const need = new Uint8Array(2 * n);
  for (let i = 0; i < n; i++) {
    if (kind[i] === K_WALL) continue;
    need[i] = kind[i] === K_END ? 1 : 2;
    if (kind[i] === K_BRIDGE) need[n + i] = 2;
  }
  return {
    rows, cols, n, k, kind, color, ends, nbr, m,
    eu: Int16Array.from(eu), ev: Int16Array.from(ev), enu, env, edgeAt, nodeEdges, need, bridges,
  };
}

/** 向き d（0 上 1 右 2 下 3 左）が 軸として通れるか（まっすぐマスは 軸の向きだけ） */
export const axisOk = (kind: number, d: number): boolean => (kind === K_SH ? (d & 1) === 1 : kind === K_SV ? (d & 1) === 0 : true);

/** はじめの辺の状態。0 = まだ、1 = 通る、2 = 通らない。まっすぐマスの直角の辺は 通らない */
export function initEdges(C: Compiled): Int8Array {
  const st = new Int8Array(C.m);
  for (let i = 0; i < C.n; i++) {
    const kd = C.kind[i]!;
    if (kd !== K_SH && kd !== K_SV) continue;
    for (let d = 0; d < 4; d++) {
      const e = C.edgeAt[i * 4 + d]!;
      if (e >= 0 && !axisOk(kd, d)) st[e] = 2;
    }
  }
  return st;
}

/** 辺の集合 on（1 = 通る）から、猫ごとの道（マスの列）を作る。形が合わなければ null。 */
export function tracePaths(C: Compiled, on: ArrayLike<number>): number[][] | null {
  const { n } = C;
  // 節点ごとの 通る辺
  const inc: number[][] = Array.from({ length: 2 * n }, () => []);
  for (let e = 0; e < C.m; e++)
    if (on[e] === 1) {
      inc[C.enu[e]!]!.push(e);
      inc[C.env[e]!]!.push(e);
    }
  for (let v = 0; v < 2 * n; v++) if (inc[v]!.length !== C.need[v]!) return null;
  // まっすぐマスの直角の辺が無いこと
  for (let e = 0; e < C.m; e++) {
    if (on[e] !== 1) continue;
    for (const cell of [C.eu[e]!, C.ev[e]!]) {
      const kd = C.kind[cell]!;
      if (kd !== K_SH && kd !== K_SV) continue;
      const other = cell === C.eu[e] ? C.ev[e]! : C.eu[e]!;
      const d = other === cell + 1 ? 1 : other === cell - 1 ? 3 : other === cell + C.cols ? 2 : 0;
      if (!axisOk(kd, d)) return null;
    }
  }
  const seen = new Uint8Array(2 * n);
  const out: number[][] = Array.from({ length: C.k + 1 }, () => []);
  const cellOf = (v: number): number => (v >= n ? v - n : v);
  for (let col = 1; col <= C.k; col++) {
    const [a, b] = C.ends[col]!;
    if (a < 0 || b < 0) return null;
    const path = [a];
    seen[a] = 1;
    let v = a;
    let prev = -1;
    for (let guard = 0; guard < 4 * n; guard++) {
      const es = inc[v]!;
      const e = es.find((x) => x !== prev);
      if (e === undefined) return null;
      const w = C.enu[e] === v ? C.env[e]! : C.enu[e]!;
      if (seen[w]) return null;
      seen[w] = 1;
      path.push(cellOf(w));
      prev = e;
      v = w;
      if (C.need[v] === 1 || (v < n && C.kind[v] === K_END)) break;
    }
    if (path[path.length - 1] !== b) return null;
    out[col] = path;
  }
  for (let v = 0; v < 2 * n; v++) if (C.need[v] && !seen[v]) return null; // 輪がある
  return out;
}

/** 猫の道（マスの列）から、辺の集合を作る */
export function edgesOfPaths(C: Compiled, paths: ArrayLike<ArrayLike<number>>, on?: Uint8Array): Uint8Array {
  const out = on ?? new Uint8Array(C.m);
  out.fill(0);
  for (let col = 1; col < paths.length; col++) {
    const p = paths[col]!;
    for (let i = 0; i + 1 < p.length; i++) {
      const a = p[i]!;
      const b = p[i + 1]!;
      const d = b === a + 1 ? 1 : b === a - 1 ? 3 : b === a + C.cols ? 2 : b === a - C.cols ? 0 : -1;
      if (d < 0) continue;
      const e = C.edgeAt[a * 4 + d]!;
      if (e >= 0) out[e] = 1;
    }
  }
  return out;
}

/** 解（道の列）が 規則どおりか。盤の上の道だけ見る独立の検査（実装 1 の判定は tracePaths） */
export function isSolution(C: Compiled, sol: number[][]): boolean {
  const on = edgesOfPaths(C, sol);
  const back = tracePaths(C, on);
  if (!back) return false;
  for (let col = 1; col <= C.k; col++) {
    const p = sol[col]!;
    const q = back[col]!;
    const same = p.length === q.length && p.every((x, i) => x === q[i]);
    const rev = p.length === q.length && p.every((x, i) => x === q[q.length - 1 - i]);
    if (!same && !rev) return false;
  }
  return true;
}

export const starsOf = (hints: number): 1 | 2 | 3 => (hints === 0 ? 3 : hints <= 2 ? 2 : 1);

/** ワールドの名前と 1 面目で教えること */
export const WORLD_CONF: { name: string; teach: string }[] = [
  { name: 'つなぐ', teach: '同じ猫を 毛糸の道で つなごう。猫から ゆびで なぞる。道は かべ以外の ぜんぶの マスを うめる' },
  { name: 'かべ', teach: '石の かべは とおれない。かべの ぶんは うめなくていいよ' },
  { name: 'はし', teach: '「はし」の マスは、たての道と よこの道が 1 本ずつ まっすぐ 交わる。どちらも とおす' },
  { name: 'まっすぐ', teach: '矢印の マスは、矢印の 向きに まっすぐ とおりぬける（曲がれない）' },
  { name: 'たくさんの猫', teach: '猫が 5 組いじょう。となりの 猫の道に じゃまされないように、かどから つなごう' },
  { name: 'かべ と はし', teach: 'かべと はしが いっしょに でる。はしは 2 本とおる ことを わすれずに' },
  { name: 'はし と まっすぐ', teach: 'はしと 矢印の マスが まざる。矢印の マスは 曲がれない' },
  { name: 'ぜんぶ', teach: 'ぜんぶの しかけが まざる 大きな 盤。1 つずつ 決めていこう' },
];
