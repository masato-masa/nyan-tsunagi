// 指で道をのばす操作の規則（画面に依らない部分）。audit からも 同じものを 動かす。
//
//  paths[色] = その猫の道（マスの番号の列。はじめは 猫のマス）。はしは 2 回出ることがある。
//  moveTo(色, マス) で 頭を 1 マスのばす。
//    - 自分の道の上に もどると 巻き戻る（その マスまで ちぢむ）
//    - ほかの色の道を ふむと その道を ふんだ所から 先を 切る（頭の側が 消える）
//    - かべ・ほかの色の猫・まっすぐマスの直角・はしの 曲がり は とおれない
//    - 同じ色の もう 1 匹の猫に とどくと つながる
import { DC, DR, K_BRIDGE, K_END, K_WALL, axisOk, type Compiled } from './logic.ts';

export type MoveKind = 'none' | 'blocked' | 'advance' | 'rewind' | 'complete';
export interface MoveResult {
  kind: MoveKind;
  cut: number[]; // 切られた色
  steps: number; // のびた長さ（巻き戻しは 負）
}
const NONE: MoveResult = { kind: 'none', cut: [], steps: 0 };

export class Play {
  readonly C: Compiled;
  paths: number[][];
  constructor(C: Compiled) {
    this.C = C;
    this.paths = Array.from({ length: C.k + 1 }, () => []);
  }

  snapshot(): number[][] {
    return this.paths.map((p) => p.slice());
  }
  restoreRaw(s: number[][]): void {
    this.paths = s.map((p) => p.slice());
  }
  clear(): void {
    this.paths = Array.from({ length: this.C.k + 1 }, () => []);
  }

  /** a から b への向き（となり合うとき）。そうでなければ -1 */
  dir(a: number, b: number): number {
    const { cols } = this.C;
    if (b === a - cols) return 0;
    if (b === a + 1 && Math.floor(a / cols) === Math.floor(b / cols)) return 1;
    if (b === a + cols) return 2;
    if (b === a - 1 && Math.floor(a / cols) === Math.floor(b / cols)) return 3;
    return -1;
  }

  isDone(k: number): boolean {
    const p = this.paths[k]!;
    return p.length >= 2 && this.C.kind[p[p.length - 1]!] === K_END && this.C.color[p[p.length - 1]!] === k && p[0] !== p[p.length - 1];
  }
  doneCount(): number {
    let n = 0;
    for (let k = 1; k <= this.C.k; k++) if (this.isDone(k)) n++;
    return n;
  }
  /** 道が ふくむ マスの延べ数（はしは 2 本とおれば 2） */
  visits(): number {
    let n = 0;
    for (let k = 1; k <= this.C.k; k++) n += this.paths[k]!.length;
    return n;
  }
  totalVisits(): number {
    let n = 0;
    for (let i = 0; i < this.C.n; i++) if (this.C.kind[i] !== K_WALL) n += this.C.kind[i] === K_BRIDGE ? 2 : 1;
    return n;
  }
  solved(): boolean {
    return this.doneCount() === this.C.k && this.visits() === this.totalVisits();
  }

  /** そのマスの上にある道（なければ null）。はしは lane = 0 たて / 1 よこ を指定できる（-1 = どちらでも先に見つかる方） */
  owner(cell: number, lane = -1): { k: number; i: number } | null {
    const { C } = this;
    for (let k = 1; k <= C.k; k++) {
      const p = this.paths[k]!;
      for (let i = 0; i < p.length; i++) {
        if (p[i] !== cell) continue;
        if (C.kind[cell] === K_BRIDGE && lane >= 0) {
          const a = this.visitAxis(p, i);
          if (a !== lane) continue;
        }
        return { k, i };
      }
    }
    return null;
  }
  /** 道 p の i 番目の訪問の 軸（0 = たて、1 = よこ）。頭が はしの上で まだ向きが無いときは -1 */
  visitAxis(p: number[], i: number): number {
    const prev = i > 0 ? p[i - 1]! : -1;
    const next = i + 1 < p.length ? p[i + 1]! : -1;
    const d = prev >= 0 ? this.dir(prev, p[i]!) : next >= 0 ? this.dir(p[i]!, next) : -1;
    return d < 0 ? -1 : d & 1;
  }

  /** そこから ドラッグを はじめると どの猫の道を のばすか（動かさない）。0 = なし */
  canPick(cell: number): number {
    const { C } = this;
    if (C.kind[cell] === K_END) return C.color[cell]!;
    if (C.kind[cell] === K_BRIDGE) {
      // はしの途中は つかめない（頭だけ）
      for (let k = 1; k <= C.k; k++) {
        const p = this.paths[k]!;
        if (p.length && p[p.length - 1] === cell) return k;
      }
      return 0;
    }
    const o = this.owner(cell);
    return o ? o.k : 0;
  }

  /** ドラッグをはじめる。猫のマスなら その猫の道を 最初から。道の上なら そこまで ちぢめて つづける。 */
  pick(cell: number): number {
    const { C } = this;
    const k = this.canPick(cell);
    if (!k) return 0;
    if (C.kind[cell] === K_END) {
      this.paths[k] = [cell];
      return k;
    }
    if (C.kind[cell] === K_BRIDGE) return k; // 頭のまま
    const o = this.owner(cell)!;
    this.paths[k] = this.paths[k]!.slice(0, o.i + 1);
    return k;
  }

  /** 猫 k の道の頭を t へ のばす（となり合うマスのとき）。 */
  moveTo(k: number, t: number): MoveResult {
    const { C } = this;
    const p = this.paths[k]!;
    if (!p.length) return NONE;
    const h = p[p.length - 1]!;
    if (t === h) return NONE;
    const d = this.dir(h, t);
    if (d < 0) return NONE;
    if (C.kind[t] === K_WALL) return { kind: 'blocked', cut: [], steps: 0 };
    const axis = d & 1;
    // 自分の道の上に もどった → 巻き戻し（はしは 同じ向きの 通過だけ）
    for (let i = p.length - 2; i >= 0; i--) {
      if (p[i] !== t) continue;
      if (C.kind[t] === K_BRIDGE && this.visitAxis(p, i) !== axis) continue;
      const before = p.length;
      this.paths[k] = p.slice(0, i + 1);
      return { kind: 'rewind', cut: [], steps: this.paths[k]!.length - before };
    }
    if (this.isDone(k)) return { kind: 'blocked', cut: [], steps: 0 };
    // 頭から出られるか
    const hk = C.kind[h]!;
    if (!axisOk(hk, d)) return { kind: 'blocked', cut: [], steps: 0 };
    if (hk === K_BRIDGE) {
      const a = p.length >= 2 ? this.dir(p[p.length - 2]!, h) : -1;
      if (a >= 0 && a !== d) return { kind: 'blocked', cut: [], steps: 0 };
    }
    const tk = C.kind[t]!;
    if (!axisOk(tk, d)) return { kind: 'blocked', cut: [], steps: 0 };
    if (tk === K_END) {
      if (C.color[t] !== k || t === p[0]) return { kind: 'blocked', cut: [], steps: 0 };
      p.push(t);
      return { kind: 'complete', cut: [], steps: 1 };
    }
    // ほかの色の道を ふむ → 切る
    const cut: number[] = [];
    const lane = tk === K_BRIDGE ? axis : -1;
    // 自分の道が 同じレーンに いる場合は 上の巻き戻しで 済んでいる
    for (let j = 1; j <= C.k; j++) {
      if (j === k) continue;
      const q = this.paths[j]!;
      for (let i = 0; i < q.length; i++) {
        if (q[i] !== t) continue;
        if (tk === K_BRIDGE && this.visitAxis(q, i) !== lane) continue;
        this.paths[j] = q.slice(0, i);
        cut.push(j);
        break;
      }
    }
    p.push(t);
    return { kind: 'advance', cut, steps: 1 };
  }

  /** 動かさずに 試す（audit・でたらめ操作の数え上げ用） */
  test(k: number, t: number): MoveResult {
    const old = this.paths.slice();
    const p = this.paths[k]!;
    const len = p.length;
    const r = this.moveTo(k, t);
    this.paths = old;
    if (p.length > len) p.length = len;
    return r;
  }

  /** 保存された道を 規則どおりに 組み直す（壊れた保存は 途中まで） */
  restore(saved: number[][]): void {
    this.clear();
    for (let k = 1; k <= this.C.k; k++) {
      const q = saved[k];
      if (!Array.isArray(q) || !q.length || !q.every((x) => Number.isInteger(x) && x >= 0 && x < this.C.n)) continue;
      if (this.C.kind[q[0]!] !== K_END || this.C.color[q[0]!] !== k) continue;
      this.paths[k] = [q[0]!];
      for (let i = 1; i < q.length; i++) {
        const r = this.moveTo(k, q[i]!);
        if (r.kind === 'blocked' || r.kind === 'none') break;
      }
    }
  }
}

/** 2 つのマスの間を 通る マスの列（a を含まず b を含む）。ななめに とぶときは かどを 1 つ はさむ。 */
export function lineCells(C: Compiled, a: number, b: number, prefer?: (corner: number) => boolean): number[] {
  const { cols } = C;
  let r = Math.floor(a / cols);
  let c = a % cols;
  const r2 = Math.floor(b / cols);
  const c2 = b % cols;
  const out: number[] = [];
  const dr = Math.abs(r2 - r);
  const dc = Math.abs(c2 - c);
  const sr = r < r2 ? 1 : -1;
  const sc = c < c2 ? 1 : -1;
  let err = dc - dr;
  let guard = 0;
  while ((r !== r2 || c !== c2) && guard++ < 400) {
    const e2 = 2 * err;
    let nr = r;
    let nc = c;
    if (e2 > -dr) {
      err -= dr;
      nc += sc;
    }
    if (e2 < dc) {
      err += dc;
      nr += sr;
    }
    if (nr !== r && nc !== c) {
      // ななめ: かどを 1 つ はさむ
      const c1 = r * cols + nc;
      const c2b = nr * cols + c;
      out.push(prefer ? (prefer(c1) || !prefer(c2b) ? c1 : c2b) : c1);
    }
    r = nr;
    c = nc;
    out.push(r * cols + c);
  }
  return out;
}

export { DR, DC };
