// ヒント: 人が使える「手筋」だけで 次の 1 本を 示す。
//   手筋の名前 + 理由 1 行。今かいてある道が 正解の一部なら、その続きを 決められる中で いちばん早く 決まる 1 本。
//   まちがった道が あれば「ここから ちがう」と 教える。
import { K_BRIDGE, K_END, K_SH, K_SV, type Compiled, type LevelDef, edgesOfPaths, initEdges } from './logic.ts';
import { Engine, ON, type Step } from './solver.ts';

export interface Hint {
  kind: 'edge' | 'wrong' | 'done';
  e: number; // 示す辺
  from: number; // 道をのばす元のマス（頭）
  to: number;
  name: string; // 手筋の名前
  text: string; // 理由 1 行
  why: number; // 理由になっている マス（無ければ -1）
  tier: number; // 0 = 直接、1 = 先読み
  cells: number[]; // 光らせる マス
}

const WHY_TEXT: Record<string, string> = {
  degree: 'ここを通らないと、どこかのマスがうめられなくなる',
  reach: 'ここを通らないと、ある猫が相手にとどかなくなる',
  loop: 'ここを通らないと、道がぐるっと輪になってしまう',
  color: 'ここを通らないと、違う猫の道がぶ使ってしまう',
};

/** 1 つの 手順（辺を通る）の 名前と 理由 */
export function explain(C: Compiled, s: Step): { name: string; text: string; why: number } {
  if (s.rule === 'probe') return { name: '一つ先をよむ', text: WHY_TEXT[s.why] ?? 'ここを通らないと辻褄が合わない', why: -1 };
  const cell = s.node >= 0 ? s.node % C.n : -1;
  if (s.rule === 'need' && cell >= 0) {
    const kd = C.kind[cell]!;
    if (kd === K_SH || kd === K_SV) return { name: 'まっすぐマス', text: '矢印のマスは曲がれない。矢印の向きにそのまま抜ける', why: cell };
    if (kd === K_BRIDGE) return { name: 'はしはまっすぐ', text: 'はしは縦も横も 1 本ずつまっすぐとおり抜ける', why: cell };
    let open = 0;
    for (let d = 0; d < 4; d++) if (C.nbr[cell * 4 + d]! >= 0) open++;
    if (kd === K_END) return { name: '猫の出口', text: 'この猫の周りで空いているのはここだけ', why: cell };
    if (open === 2) return { name: 'かどは曲がる', text: 'このマスは 2 方向しかひらいていないので、両方へのびる', why: cell };
    if (open === 3) return { name: 'へり・壁際', text: 'へり（壁際）のマスで 1 方向ふさがった。残りの 2 方向へのびる', why: cell };
    return { name: '行きどまりをさける', text: '他の隣はふさがっている。ここを通らないと行きどまり', why: cell };
  }
  if (s.rule === 'loop') return { name: '輪をつくらない', text: 'ここをつなぐと道が輪になってしまう', why: -1 };
  if (s.rule === 'color') return { name: '違う猫はつなげない', text: '違う猫の道どうしはつなげない', why: -1 };
  return { name: 'もう揃った', text: 'このマスは道が揃ったのでほかへはのびない', why: cell };
}

/** 猫 k の道の頭になれる マス */
export function headsOf(C: Compiled, paths: number[][]): number[] {
  const out: number[] = [];
  for (let k = 1; k <= C.k; k++) {
    const p = paths[k]!;
    if (!p.length) out.push(C.ends[k]![0], C.ends[k]![1]);
    else {
      const last = p[p.length - 1]!;
      const done = p.length >= 2 && C.kind[last] === K_END && C.color[last] === k && p[0] !== last;
      if (!done) out.push(last);
    }
  }
  return out;
}

const cellEdge = (C: Compiled, a: number, b: number): number => {
  for (let d = 0; d < 4; d++) if (C.nbr[a * 4 + d] === b) return C.edgeAt[a * 4 + d]!;
  return -1;
};

export function hint(C: Compiled, def: LevelDef, paths: number[][], solOn: Uint8Array): Hint {
  const none: Hint = { kind: 'done', e: -1, from: -1, to: -1, name: '', text: '', why: -1, tier: 0, cells: [] };
  const drawn = edgesOfPaths(C, paths);
  // まちがい: 今の道に 解に無い辺が ある
  for (let k = 1; k <= C.k; k++) {
    const p = paths[k]!;
    for (let i = 0; i + 1 < p.length; i++) {
      const e = cellEdge(C, p[i]!, p[i + 1]!);
      if (e >= 0 && !solOn[e]) {
        return { ...none, kind: 'wrong', e, from: p[i]!, to: p[i + 1]!, name: 'ここから違うかも', text: 'この先は正しい道ではないよ。ここまで戻してみよう', cells: p.slice(i) };
      }
    }
  }
  const heads = headsOf(C, paths);
  if (!heads.length) return none;
  const E = new Engine(C);
  const st = initEdges(C);
  for (let e = 0; e < C.m; e++) if (drawn[e]) st[e] = ON;
  const log: Step[] = [];
  E.logic(st, 1, log);
  // はしの上で 止まっている頭は まっすぐにしか のびられない（来た向きと 同じ向き）
  const arrival = new Map<number, number>();
  for (let k = 1; k <= C.k; k++) {
    const p = paths[k]!;
    if (p.length < 2) continue;
    const h = p[p.length - 1]!;
    if (C.kind[h] !== K_BRIDGE) continue;
    for (let d = 0; d < 4; d++) if (C.nbr[p[p.length - 2]! * 4 + d] === h) arrival.set(h, d);
  }
  const okFrom = (h: number, to: number): boolean => {
    const need = arrival.get(h);
    if (need === undefined) return true;
    return C.nbr[h * 4 + need] === to;
  };
  const incident = (e: number): number => {
    const a = C.eu[e]!;
    const b = C.ev[e]!;
    if (heads.includes(a) && okFrom(a, b)) return a;
    if (heads.includes(b) && okFrom(b, a)) return b;
    return -1;
  };
  for (const s of log) {
    if (s.v !== ON || drawn[s.e] || !solOn[s.e]) continue;
    const h = incident(s.e);
    if (h < 0) continue;
    const to = C.eu[s.e] === h ? C.ev[s.e]! : C.eu[s.e]!;
    const x = explain(C, s);
    return { kind: 'edge', e: s.e, from: h, to, name: x.name, text: x.text, why: x.why, tier: s.tier > 0 ? 1 : 0, cells: [h, to] };
  }
  // 論理で 決まらなかったとき（保険）: 正解の辺を 示す
  for (let e = 0; e < C.m; e++) {
    if (!solOn[e] || drawn[e]) continue;
    const h = incident(e);
    if (h < 0) continue;
    const to = C.eu[e] === h ? C.ev[e]! : C.eu[e]!;
    return { kind: 'edge', e, from: h, to, name: 'ここしかない', text: '他の行き方ではどこかがつながらなくなる', why: -1, tier: 1, cells: [h, to] };
  }
  return none;
}

export const solEdges = (C: Compiled, def: LevelDef): Uint8Array => edgesOfPaths(C, def.sol);
