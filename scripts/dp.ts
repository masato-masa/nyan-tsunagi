// 実装 2（B）: フロンティア DP（行ごとの「道の切り口」の状態を数える）。実装 1（辺の伝播 + 探索）とは別物。
//
// 盤を 左上から 1 マスずつ 処理する。切り口（まだ つながっていない 道の はしっこ）を 並べた列が 状態。
//   0       道がない
//   1〜9    その猫から のびてきた道（相手の猫に まだ とどいていない）
//   20 以上 猫のない 道のかたまり（同じ番号が 2 つ = 同じかたまりの両はし）
// 輪になる接続・ちがう猫どうしの接続はできない。はしは 2 本の道が 縦横に とおりぬける。
// 解の数を 2 で打ち切って 数える。
export function countDP(rows: number, cols: number, grid: string[]): number {
  const R = rows;
  const W = cols;
  const ch = (r: number, c: number): string => (r < 0 || r >= R || c < 0 || c >= W ? '#' : grid[r]![c]!);
  const enc = (p: number[]): string => String.fromCharCode(...p.map((x) => x + 48));
  const canon = (p: number[]): number[] => {
    const map = new Map<number, number>();
    let next = 20;
    return p.map((x) => {
      if (x < 20) return x;
      if (!map.has(x)) map.set(x, next++);
      return map.get(x)!;
    });
  };
  /** 切り口 i と j を つなぐ。できなければ null */
  const join = (p: number[], i: number, j: number): number[] | null => {
    const a = p[i]!;
    const b = p[j]!;
    const q = p.slice();
    q[i] = 0;
    q[j] = 0;
    if (a < 20 && b < 20) return a === b ? q : null;
    if (a < 20 || b < 20) {
      const k = a < 20 ? a : b;
      const f = a < 20 ? b : a;
      const o = q.findIndex((x) => x === f);
      if (o < 0) return null;
      q[o] = k;
      return q;
    }
    if (a === b) return null; // 輪
    const o1 = q.findIndex((x) => x === a);
    const o2 = q.findIndex((x) => x === b);
    if (o1 < 0 || o2 < 0) return null;
    q[o1] = a;
    q[o2] = a;
    return q;
  };

  let cur = new Map<string, { p: number[]; n: number }>();
  cur.set(enc(new Array(W + 1).fill(0)), { p: new Array(W + 1).fill(0), n: 1 });
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < W; c++) {
      const cell = ch(r, c);
      const canRight = c + 1 < W && ch(r, c + 1) !== '#' && ch(r, c + 1) !== '|';
      const canDown = r + 1 < R && ch(r + 1, c) !== '#' && ch(r + 1, c) !== '-';
      const nxt = new Map<string, { p: number[]; n: number }>();
      const add = (p: number[]): void => {
        const q = canon(p);
        const key = enc(q);
        const from = cur.get(curKey)!;
        const e = nxt.get(key);
        if (e) e.n = Math.min(2, e.n + from.n);
        else nxt.set(key, { p: q, n: from.n });
      };
      let curKey = '';
      for (const [key, st] of cur) {
        curKey = key;
        const p = st.p;
        const L = p[c]!;
        const U = p[c + 1]!;
        const base = p.slice();
        base[c] = 0;
        base[c + 1] = 0;
        if (cell === '#') {
          if (L === 0 && U === 0) add(base);
        } else if (cell === '+') {
          if (L && U && canRight && canDown) {
            const q = base.slice();
            q[c + 1] = L; // 右へ
            q[c] = U; // 下へ
            add(q);
          }
        } else if (cell === '-') {
          if (L && !U && canRight) {
            const q = base.slice();
            q[c + 1] = L;
            add(q);
          }
        } else if (cell === '|') {
          if (U && !L && canDown) {
            const q = base.slice();
            q[c] = U;
            add(q);
          }
        } else if (cell >= '1' && cell <= '9') {
          const k = Number(cell);
          if (L && U) continue;
          if (L || U) {
            const x = L || U;
            const pos = L ? c : c + 1;
            if (x < 20) {
              if (x === k) add(base);
            } else {
              const q = p.slice();
              q[pos] = 0;
              const o = q.findIndex((v) => v === x);
              if (o < 0) continue;
              q[o] = k;
              q[c] = L ? 0 : q[c]!;
              // 使った切り口 以外は そのまま。このマスの出口は 無い
              q[c] = 0;
              q[c + 1] = 0;
              add(q);
            }
          } else {
            if (canRight) {
              const q = base.slice();
              q[c + 1] = k;
              add(q);
            }
            if (canDown) {
              const q = base.slice();
              q[c] = k;
              add(q);
            }
          }
        } else {
          // ふつうのマス
          if (L && U) {
            const j = join(p, c, c + 1);
            if (j) add(j);
          } else if (L || U) {
            const x = L || U;
            if (canRight) {
              const q = base.slice();
              q[c + 1] = x;
              add(q);
            }
            if (canDown) {
              const q = base.slice();
              q[c] = x;
              add(q);
            }
          } else if (canRight && canDown) {
            const q = base.slice();
            q[c] = 99;
            q[c + 1] = 99;
            add(q);
          }
        }
      }
      cur = nxt;
    }
    // 行の終わり: 右端の切り口は 無い。1 つ右へずらす
    const shifted = new Map<string, { p: number[]; n: number }>();
    for (const [, st] of cur) {
      if (st.p[W] !== 0) continue;
      const q = [0, ...st.p.slice(0, W)];
      const key = enc(q);
      const e = shifted.get(key);
      if (e) e.n = Math.min(2, e.n + st.n);
      else shifted.set(key, { p: q, n: st.n });
    }
    cur = shifted;
  }
  const zero = enc(new Array(W + 1).fill(0));
  return cur.get(zero)?.n ?? 0;
}
