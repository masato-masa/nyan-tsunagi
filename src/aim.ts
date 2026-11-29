// ゆびの位置 → マス の決め方（画面に依らない部分）。audit と 誤爆の測定からも 同じものを 動かす。
//
//  ・ヒステリシス: 直前のマスの 外へ 余白 m だけ はみ出すまでは、そのマスに いる とみなす。
//    ゆびの ぶれで 境目を ちらっと こえても 隣のマスへ 入らない。
//  ・斜めの補正: 片方の軸だけ 出たときは、もう片方の軸は 直前のマスに そろえる。
//    角ぎりぎりを 通るときの 斜めとびを 防ぐ。両方の軸で 出たときだけ 本当の斜め。
//  ・ドラッグ開始の吸着: 猫の すぐ きわを おさえたとき、つかめる マスが 近くに あれば そこを 使う。
import { K_WALL, type Compiled } from './logic.ts';
import { Play, lineCells, type MoveResult } from './play.ts';

/** マスの大きさに対する 余白（0 で 旧来の 切り方） */
export const HYST = 0.1;
/** 吸着の距離（マスの大きさに対する、となりのマスの 枠からの 距離） */
export const SNAP = 0.15;

export function rawCell(x: number, y: number, t: number, rows: number, cols: number): number {
  const c = Math.floor(x / t);
  const r = Math.floor(y / t);
  if (c < 0 || c >= cols || r < 0 || r >= rows) return -1;
  return r * cols + c;
}

/** last = 直前の ゆびの マス（無ければ -1） */
export function aimCell(x: number, y: number, t: number, rows: number, cols: number, last: number, hyst = HYST): number {
  const raw = rawCell(x, y, t, rows, cols);
  if (raw < 0 || last < 0 || hyst <= 0) return raw;
  const lr = Math.floor(last / cols);
  const lc = last % cols;
  const m = hyst * t;
  const outX = x < lc * t - m || x >= (lc + 1) * t + m;
  const outY = y < lr * t - m || y >= (lr + 1) * t + m;
  const c = outX ? raw % cols : lc;
  const r = outY ? Math.floor(raw / cols) : lr;
  return r * cols + c;
}

/** 押した位置の マスが つかめないとき、枠の すぐ外の つかめる マスを さがす。なければ 押したマス。 */
export function snapStart(x: number, y: number, t: number, rows: number, cols: number, canPick: (cell: number) => boolean, snap = SNAP): number {
  const raw = rawCell(x, y, t, rows, cols);
  if (raw < 0 || snap <= 0 || canPick(raw)) return raw;
  const rr = Math.floor(raw / cols);
  const rc = raw % cols;
  const m = snap * t;
  let best = raw;
  let bd = Infinity;
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const r = rr + dr;
      const c = rc + dc;
      if (r < 0 || c < 0 || r >= rows || c >= cols || !canPick(r * cols + c)) continue;
      // その マスの 枠までの 距離
      const ex = Math.max(c * t - x, 0, x - (c + 1) * t);
      const ey = Math.max(r * t - y, 0, y - (r + 1) * t);
      const d = Math.hypot(ex, ey);
      if (d <= m && d < bd) {
        bd = d;
        best = r * cols + c;
      }
    }
  return best;
}

/** 1 本の ドラッグ。ゆびの マスの 変化から、頭を のばす。 */
export class Stroke {
  last: number;
  readonly play: Play;
  readonly C: Compiled;
  readonly k: number;
  private readonly onMove?: (r: MoveResult, before: number) => void;
  constructor(play: Play, C: Compiled, k: number, start: number, onMove?: (r: MoveResult, before: number) => void) {
    this.play = play;
    this.C = C;
    this.k = k;
    this.onMove = onMove;
    this.last = start;
  }
  private apply(cell: number): MoveResult {
    const before = this.play.paths[this.k]!.length;
    const r = this.play.moveTo(this.k, cell);
    this.onMove?.(r, before);
    return r;
  }
  /** ゆびの 位置（盤の左上からの px）。前の位置との間を こまかく たどって、通ったマスを 順に 渡す。 */
  pointer(x: number, y: number, t: number, rows: number, cols: number, hyst = HYST): void {
    const px = this.px;
    const py = this.py;
    this.px = x;
    this.py = y;
    if (px === undefined || py === undefined) {
      this.feed(aimCell(x, y, t, rows, cols, this.last, hyst));
      return;
    }
    const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / (t * 0.2)));
    for (let i = 1; i <= n; i++) this.feed(aimCell(px + ((x - px) * i) / n, py + ((y - py) * i) / n, t, rows, cols, this.last, hyst));
  }
  /** 押した位置（ここから たどる） */
  origin(x: number, y: number): void {
    this.px = x;
    this.py = y;
  }
  private px: number | undefined;
  private py: number | undefined;
  feed(to: number): void {
    const { play, C } = this;
    if (to < 0) {
      this.last = -1;
      return;
    }
    if (this.last < 0) {
      this.last = to;
      this.apply(to);
      return;
    }
    if (to === this.last) return;
    const head = (): number => {
      const p = play.paths[this.k]!;
      return p[p.length - 1]!;
    };
    const prefer = (corner: number): boolean => play.dir(head(), corner) >= 0 && C.kind[corner] !== K_WALL;
    for (const cell of lineCells(C, this.last, to, prefer)) {
      const r = this.apply(cell);
      if (r.kind === 'blocked') break;
    }
    this.last = to;
  }
}
