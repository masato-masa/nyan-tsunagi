// でたらめ操作の成功率。
//  でたらめな人 = 猫の順番と 出発する猫を ランダムに きめ、1 本ずつ「いま 行ける 隣のマス」から 一様に えらんで のばす（行き止まりで失敗）。
//  解が 1 つなので、成功する確率は 正解の道を たどる 確率の 積（1 / 行ける数）で 厳密に 出せる。
//  順番・出発の組を すべて（多いときは 決まった数だけ ランダムに）平均する。
import { mulberry32 } from '../src/rng.ts';
import { Play } from '../src/play.ts';
import { type Compiled, type LevelDef } from '../src/logic.ts';

const legal = (play: Play, k: number): number[] => {
  const p = play.paths[k]!;
  const h = p[p.length - 1]!;
  const out: number[] = [];
  for (let d = 0; d < 4; d++) {
    const t = play.C.nbr[h * 4 + d]!;
    if (t < 0) continue;
    const r = play.test(k, t);
    if ((r.kind === 'advance' || r.kind === 'complete') && r.cut.length === 0) out.push(t);
  }
  return out;
};

/** 1 つの (順番, 出発) の 成功確率（正解の道を たどる確率） */
export function walkProb(C: Compiled, sol: number[][], order: number[], flip: boolean[]): number {
  const play = new Play(C);
  let prob = 1;
  for (const k of order) {
    const path = flip[k] ? sol[k]!.slice().reverse() : sol[k]!;
    play.pick(path[0]!);
    for (let i = 1; i < path.length; i++) {
      const L = legal(play, k);
      if (!L.includes(path[i]!)) return 0;
      prob /= L.length;
      play.moveTo(k, path[i]!);
    }
  }
  return play.solved() ? prob : 0;
}

export function exactSuccess(C: Compiled, def: LevelDef, samples = 240): number {
  const rnd = mulberry32(def.seed ^ 0x5bd1e995);
  const ks = Array.from({ length: C.k }, (_, i) => i + 1);
  let sum = 0;
  const combos = factorial(C.k) * 2 ** C.k;
  if (combos <= samples) {
    const perms = permutations(ks);
    for (const order of perms)
      for (let mask = 0; mask < 2 ** C.k; mask++) {
        const flip = [false, ...ks.map((k) => !!(mask >> (k - 1) & 1))];
        sum += walkProb(C, def.sol, order, flip);
      }
    return sum / combos;
  }
  for (let s = 0; s < samples; s++) {
    const order = ks.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    const flip = [false, ...ks.map(() => rnd() < 0.5)];
    sum += walkProb(C, def.sol, order, flip);
  }
  return sum / samples;
}

/** 実際に でたらめに のばして 成功した割合 */
export function monteCarlo(C: Compiled, trials: number, seed: number): number {
  const rnd = mulberry32(seed);
  let ok = 0;
  const ks = Array.from({ length: C.k }, (_, i) => i + 1);
  for (let t = 0; t < trials; t++) {
    const play = new Play(C);
    const order = ks.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    let fail = false;
    for (const k of order) {
      const e = C.ends[k]![rnd() < 0.5 ? 0 : 1]!;
      play.pick(e);
      for (let guard = 0; guard < 200; guard++) {
        const L = legal(play, k);
        if (!L.length) {
          fail = true;
          break;
        }
        const r = play.moveTo(k, L[Math.floor(rnd() * L.length)]!);
        if (r.kind === 'complete') break;
      }
      if (fail || !play.isDone(k)) {
        fail = true;
        break;
      }
    }
    if (!fail && play.solved()) ok++;
  }
  return ok / trials;
}

function factorial(n: number): number {
  return n <= 1 ? 1 : n * factorial(n - 1);
}
function permutations(a: number[]): number[][] {
  if (a.length <= 1) return [a.slice()];
  const out: number[][] = [];
  a.forEach((x, i) => {
    for (const rest of permutations([...a.slice(0, i), ...a.slice(i + 1)])) out.push([x, ...rest]);
  });
  return out;
}
