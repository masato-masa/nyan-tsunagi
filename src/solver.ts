// 実装 1（A）: 辺の入り切りを 制約伝播 + 深さ優先で解く。
//  - 伝播（段 0）: 節点の次数・輪の禁止・ちがう猫の道は つなげない
//  - 到達（矛盾の検出）: 猫の 2 匹が 道でとどく可能性が のこっているか
//  - 仮定（段 1・段 2）: 「ここを通る / 通らない」と 仮定して 矛盾が出たら 逆が決まる。段 2 は その中でも 段 1 を使う
//  - 探索: 上の どれでも 決まらないとき 辺を 1 本 えらんで 両方試す
import { type Compiled, initEdges, tracePaths } from './logic.ts';

export const ON = 1;
export const OFF = 2;

export type Rule = 'need' | 'full' | 'loop' | 'color' | 'probe';
export interface Step {
  e: number;
  v: 1 | 2;
  rule: Rule;
  node: number; // 次数の規則のとき 対象の節点。ほかは -1
  tier: number; // 0 / 1 / 2
  why: string; // 仮定のときの矛盾の種類（degree / loop / color / reach）
  depth: number; // 仮定の深さ
}

export class Engine {
  readonly C: Compiled;
  private uf: Int16Array;
  private cc: Uint8Array;
  private active: number[];
  private ends: Int16Array; // 猫の節点 → 色
  private queue: Int16Array;
  why = '';
  constructor(C: Compiled) {
    this.C = C;
    this.uf = new Int16Array(2 * C.n);
    this.cc = new Uint8Array(2 * C.n);
    this.queue = new Int16Array(2 * C.n);
    this.active = [];
    for (let v = 0; v < 2 * C.n; v++) if (C.need[v]) this.active.push(v);
    this.ends = new Int16Array(2 * C.n);
  }

  find(x: number): number {
    const uf = this.uf;
    while (uf[x] !== x) {
      uf[x] = uf[uf[x]!]!;
      x = uf[x]!;
    }
    return x;
  }

  /** 通る辺で 連結成分を作る。輪 / 色の衝突があれば false */
  build(st: Int8Array): boolean {
    const { C } = this;
    const uf = this.uf;
    const cc = this.cc;
    for (let v = 0; v < 2 * C.n; v++) {
      uf[v] = v;
      cc[v] = 0;
    }
    for (let e = 0; e < C.m; e++) {
      if (st[e] !== ON) continue;
      const a = this.find(C.enu[e]!);
      const b = this.find(C.env[e]!);
      if (a === b) {
        this.why = 'loop';
        return false;
      }
      uf[a] = b;
    }
    for (let col = 1; col <= C.k; col++)
      for (const cell of C.ends[col]!) {
        const r = this.find(cell);
        if (cc[r] === 0) cc[r] = col;
        else if (cc[r] !== col) {
          this.why = 'color';
          return false;
        }
      }
    return true;
  }

  /** 伝播。矛盾なら false（why に種類）。log があれば 決めた辺を順に積む。 */
  propagate(st: Int8Array, log?: Step[], tier = 0, depth = 0): boolean {
    const { C } = this;
    const push = (e: number, v: 1 | 2, rule: Rule, node: number): void => {
      st[e] = v;
      log?.push({ e, v, rule, node, tier, why: '', depth });
    };
    for (;;) {
      let changed = false;
      for (const v of this.active) {
        const need = C.need[v]!;
        let on = 0;
        let unk = 0;
        for (const e of C.nodeEdges[v]!) {
          const s = st[e]!;
          if (s === ON) on++;
          else if (s === 0) unk++;
        }
        if (on > need || on + unk < need) {
          this.why = 'degree';
          return false;
        }
        if (unk === 0) continue;
        if (on === need) {
          for (const e of C.nodeEdges[v]!) if (st[e] === 0) push(e, OFF, 'full', v);
          changed = true;
        } else if (on + unk === need) {
          for (const e of C.nodeEdges[v]!) if (st[e] === 0) push(e, ON, 'need', v);
          changed = true;
        }
      }
      if (!this.build(st)) return false;
      for (let e = 0; e < C.m; e++) {
        if (st[e] !== 0) continue;
        const ru = this.find(C.enu[e]!);
        const rv = this.find(C.env[e]!);
        if (ru === rv) {
          push(e, OFF, 'loop', -1);
          changed = true;
        } else {
          const cu = this.cc[ru]!;
          const cv = this.cc[rv]!;
          if (cu && cv && cu !== cv) {
            push(e, OFF, 'color', -1);
            changed = true;
          }
        }
      }
      if (!changed) return true;
    }
  }

  /** 猫の組が まだ つながれる可能性があるか（通れる辺だけで 到達できるか） */
  reach(st: Int8Array): boolean {
    const { C } = this;
    if (!this.build(st)) return false;
    const seen = new Uint8Array(2 * C.n);
    const q = this.queue;
    for (let col = 1; col <= C.k; col++) {
      const [a, b] = C.ends[col]!;
      if (this.find(a) === this.find(b)) continue;
      seen.fill(0);
      let h = 0;
      let t = 0;
      q[t++] = a;
      seen[a] = 1;
      let ok = false;
      while (h < t && !ok) {
        const v = q[h++]!;
        for (const e of C.nodeEdges[v]!) {
          if (st[e] === OFF) continue;
          const w = C.enu[e] === v ? C.env[e]! : C.enu[e]!;
          if (seen[w]) continue;
          const c = this.cc[this.find(w)]!;
          if (c !== 0 && c !== col) continue;
          if (w === b) {
            ok = true;
            break;
          }
          seen[w] = 1;
          q[t++] = w;
        }
      }
      if (!ok) {
        this.why = 'reach';
        return false;
      }
    }
    return true;
  }

  unknownCount(st: Int8Array): number {
    let u = 0;
    for (let e = 0; e < this.C.m; e++) if (st[e] === 0) u++;
    return u;
  }

  /** 矛盾の検出つきの伝播（仮定の検証に使う） */
  check(st: Int8Array): boolean {
    return this.propagate(st) && this.reach(st);
  }

  /** 論理だけで 解く。maxTier = 使ってよい 段（0〜2）。log に 決めた辺を順に積む。
   *  戻り: 'solved' | 'stuck' | 'conflict' と、使った いちばん高い段 */
  logic(st: Int8Array, maxTier: number, log?: Step[], depth = 0): { res: 'solved' | 'stuck' | 'conflict'; tier: number } {
    let tier = 0;
    if (!this.propagate(st, log, 0, depth)) return { res: 'conflict', tier };
    for (;;) {
      if (this.unknownCount(st) === 0) return { res: this.reach(st) ? 'solved' : 'conflict', tier };
      if (!this.reach(st)) return { res: 'conflict', tier };
      let found = false;
      let lastT = 0;
      for (let t = 1; t <= maxTier && !found; t++) {
        for (let e = 0; e < this.C.m && !found; e++) {
          if (st[e] !== 0) continue;
          for (const v of [ON, OFF] as const) {
            const st2 = st.slice();
            st2[e] = v;
            let bad: boolean;
            let why: string;
            if (t === 1) {
              bad = !this.check(st2);
              why = this.why;
            } else {
              const r = this.logic(st2, t - 1, undefined, depth + 1);
              bad = r.res === 'conflict';
              why = this.why;
            }
            if (!bad) continue;
            const opp = v === ON ? OFF : ON;
            st[e] = opp;
            log?.push({ e, v: opp, rule: 'probe', node: -1, tier: t, why, depth });
            tier = Math.max(tier, t);
            lastT = t;
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (!found) return { res: 'stuck', tier };
      if (!this.propagate(st, log, lastT, depth)) return { res: 'conflict', tier };
    }
  }
}

/** 解の数（limit まで）。見つけた解は 辺の集合（通る = 1）。 */
export function solve(C: Compiled, limit = 2): { count: number; sols: Uint8Array[]; nodes: number } {
  const E = new Engine(C);
  const sols: Uint8Array[] = [];
  let nodes = 0;
  const dfs = (st: Int8Array): void => {
    if (sols.length >= limit) return;
    nodes++;
    if (!E.check(st)) return;
    // 分かれ道: 未決の辺を持つ節点のうち いちばん 選べる辺が少ないもの
    let best = -1;
    let bestUnk = 99;
    for (let v = 0; v < 2 * C.n; v++) {
      if (!C.need[v]) continue;
      let unk = 0;
      for (const e of C.nodeEdges[v]!) if (st[e] === 0) unk++;
      if (unk > 0 && unk < bestUnk) {
        bestUnk = unk;
        best = v;
      }
    }
    if (best < 0) {
      const on = new Uint8Array(C.m);
      for (let e = 0; e < C.m; e++) on[e] = st[e] === ON ? 1 : 0;
      if (tracePaths(C, on)) sols.push(on);
      return;
    }
    const e = C.nodeEdges[best]!.find((x) => st[x] === 0)!;
    const a = st.slice();
    a[e] = ON;
    dfs(a);
    if (sols.length >= limit) return;
    const b = st.slice();
    b[e] = OFF;
    dfs(b);
  };
  dfs(initEdges(C));
  return { count: sols.length, sols, nodes };
}

/** 手筋の段（先読みの回数から）。0 = 先読みなし、1 = 1〜2 回、2 = 3〜5 回、3 = 6 回以上 */
export const gradeOf = (probes: number): number => (probes === 0 ? 0 : probes <= 2 ? 1 : probes <= 5 ? 2 : 3);

/** 論理（伝播 + 1 つ先読み）だけで 解けるか。解けなければ grade = -1（探索が要る） */
export function analyze(C: Compiled): { grade: number; probes: number; steps: Step[] } {
  const E = new Engine(C);
  const log: Step[] = [];
  const r = E.logic(initEdges(C), 1, log);
  if (r.res !== 'solved') return { grade: -1, probes: 0, steps: [] };
  const probes = log.filter((s) => s.rule === 'probe').length;
  return { grade: gradeOf(probes), probes, steps: log };
}
