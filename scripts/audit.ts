// 全面の監査。  npm test   （--quick で ランダム試行の数を減らす）
//
//  A 構造      40 面（8 ワールド × 5）・盤 4×4〜9×9・使える文字だけ・猫は 1 組ずつ 2 匹・はしは 4 方が通れる内側・まっすぐは 軸の両どなりが通れる
//  B 解の存在  記録した解が 規則どおり（実装 1 の判定 tracePaths と、この中の別の書き方 refCheck の 両方で OK）
//  C 唯一      実装 1（辺の伝播 + 探索）で 解が 1 つ、実装 2（フロンティア DP）でも 1 つ、小さい盤（25 マス以下）は 総当たりでも 1 つ。
//              A と B が でたらめな 非唯一の盤でも 解の数（2 で打ち切り）が 一致する
//  D 操作      指でのばす規則（src/play.ts）で 解の道を 順番・向きを変えて 描くと かならず そろう。でたらめな操作 3000 手でも 不変条件が 保たれる
//  E 手筋      論理（伝播 + 先読み 1 回）だけで 解ける。決める辺が すべて 正解と 一致する（まちがった推論をしない）。記録した段・先読み回数が 実測と合う
//  F ヒント    何もない盤から ヒントどおりに のばすと 最後までそろう（毎回 手筋の名前と理由つき・正解の辺）。途中から・まちがった道からも
//  G 単調      ワールドの中で 盤のマス数・猫の数・手筋の段が 減らない
//  H 新要素    各ワールドの 1 面目に そのワールドの しかけが ある（W2〜W4 の 1 面目は そのしかけだけ）
//  I でたらめ  でたらめにのばした 成功率（正解の道をたどる確率を 厳密に出す）が ワールド順に 下がる。実測（モンテカルロ）と 厳密値が 合う
//  J 再現      面の seed から 同じ盤・同じ解が 作り直せる
//  K 補間      指の移動の補間（lineCells）が つながっている
//  L 狙い      ゆびの位置 → マス（src/aim.ts）。中心線を なぞれば 全 40 面の解が そろう。境目の ぶれでは となりへ 入らない。斜めの かどぎわは 直前の行・列に そろう
import { readFileSync } from 'node:fs';
import { K_BRIDGE, K_END, K_SH, K_SV, K_WALL, DR, DC, compile, isSolution, tracePaths, type Compiled, type LevelDef } from '../src/logic.ts';
import { Play, lineCells } from '../src/play.ts';
import { Stroke, aimCell, snapStart } from '../src/aim.ts';
import { analyze, solve } from '../src/solver.ts';
import { hint, solEdges } from '../src/human.ts';
import { mulberry32 } from '../src/rng.ts';
import { countDP } from './dp.ts';
import { candidate, SLOTS } from './gen-levels.ts';
import { exactSuccess, monteCarlo } from './random-agent.ts';

const quick = process.argv.includes('--quick');
type LV = LevelDef;
const data = JSON.parse(readFileSync(new URL('../src/levels.json', import.meta.url), 'utf8')) as { name: string; levels: LV[] }[];
let fails = 0;
const fail = (m: string): void => {
  fails++;
  console.log('  NG:', m);
};
const check = (c: boolean, m: string): void => {
  if (!c) fail(m);
};
const levels = data.flatMap((w) => w.levels);
const section = (s: string): void => console.log(`\n${s}`);
const t0 = Date.now();

// ---------------------------------------------------------------- A 構造
section('A 構造');
check(data.length === 8 && data.every((w) => w.levels.length === 5), '8 ワールド × 5 面');
check(levels.length === 40, '全 40 面');
const sizes = new Set<string>();
for (const l of levels) {
  check(l.rows === l.cols && l.rows >= 4 && l.rows <= 9, `${l.id} 盤の大きさ ${l.rows}×${l.cols}`);
  sizes.add(`${l.rows}×${l.cols}`);
  check(l.grid.length === l.rows && l.grid.every((r) => r.length === l.cols && /^[.#1-9+\-|]+$/.test(r)), `${l.id} 文字`);
  const C = compile(l);
  check(C.k === l.k && l.k >= 2 && l.k <= 9, `${l.id} 猫の組 ${C.k}`);
  for (let k = 1; k <= C.k; k++) check(C.ends[k]![0] >= 0 && C.ends[k]![1] >= 0, `${l.id} 猫 ${k} は 2 匹`);
  const cnt = new Map<number, number>();
  for (let i = 0; i < C.n; i++) if (C.kind[i] === K_END) cnt.set(C.color[i]!, (cnt.get(C.color[i]!) ?? 0) + 1);
  for (let k = 1; k <= C.k; k++) check(cnt.get(k) === 2, `${l.id} 猫 ${k} が ちょうど 2 匹`);
  for (let i = 0; i < C.n; i++) {
    const kd = C.kind[i]!;
    const r = Math.floor(i / C.cols);
    const c = i % C.cols;
    const open = (d: number): boolean => C.nbr[i * 4 + d]! >= 0;
    if (kd === K_BRIDGE) check(r > 0 && c > 0 && r < C.rows - 1 && c < C.cols - 1 && [0, 1, 2, 3].every(open), `${l.id} はし ${i} は 4 方が通れる内側`);
    if (kd === K_SH) check(open(1) && open(3), `${l.id} まっすぐ(よこ) ${i}`);
    if (kd === K_SV) check(open(0) && open(2), `${l.id} まっすぐ(たて) ${i}`);
  }
  check(l.sol.length === C.k + 1, `${l.id} 解の本数`);
}
console.log(`  40 面・盤 ${[...sizes].sort().join(' ')}`);

// ---------------------------------------------------------------- B 解の存在
section('B 解の存在（2 つの判定）');
/** 実装 2 の判定: マスの種類と 道の列だけから 規則を 1 つずつ見る */
function refCheck(def: LV): string | null {
  const { rows, cols } = def;
  const ch = (i: number): string => def.grid[Math.floor(i / cols)]![i % cols]!;
  const rc = (i: number): [number, number] => [Math.floor(i / cols), i % cols];
  const visits = new Map<number, ('h' | 'v')[]>();
  for (let k = 1; k <= def.k; k++) {
    const p = def.sol[k]!;
    if (p.length < 2) return `猫 ${k} の道が短い`;
    if (ch(p[0]!) !== String(k) || ch(p[p.length - 1]!) !== String(k) || p[0] === p[p.length - 1]) return `猫 ${k} の はしっこ`;
    for (let i = 0; i < p.length; i++) {
      const [r, c] = rc(p[i]!);
      const cc = ch(p[i]!);
      if (cc === '#') return 'かべを通る';
      if (i > 0 && i < p.length - 1 && /[1-9]/.test(cc)) return '猫を通りぬける';
      if (i + 1 < p.length) {
        const [r2, c2] = rc(p[i + 1]!);
        if (Math.abs(r - r2) + Math.abs(c - c2) !== 1) return 'となり合わない';
      }
      if (/[1-9]/.test(cc)) {
        visits.set(p[i]!, [...(visits.get(p[i]!) ?? []), 'h']);
        continue;
      }
      const [pr, pc] = rc(p[i - 1]!);
      const [nr, nc] = rc(p[i + 1]!);
      const horiz = pr === r && nr === r;
      const vert = pc === c && nc === c;
      const straight = (horiz || vert) && (horiz ? pc !== nc : pr !== nr);
      if (cc === '-' && !horiz) return 'まっすぐ(よこ)でない';
      if (cc === '|' && !vert) return 'まっすぐ(たて)でない';
      if (cc === '+' && !straight) return 'はしで 曲がった';
      visits.set(p[i]!, [...(visits.get(p[i]!) ?? []), horiz ? 'h' : 'v']);
    }
  }
  for (let i = 0; i < rows * cols; i++) {
    const v = visits.get(i) ?? [];
    const cc = ch(i);
    if (cc === '#') {
      if (v.length) return 'かべ';
    } else if (cc === '+') {
      if (!(v.length === 2 && v.includes('h') && v.includes('v'))) return `はし ${i} が 2 本でない`;
    } else if (v.length !== 1) return `マス ${i} が ${v.length} 回`;
  }
  return null;
}
for (const l of levels) {
  const C = compile(l);
  check(isSolution(C, l.sol), `${l.id} tracePaths で解でない`);
  const r = refCheck(l);
  check(r === null, `${l.id} refCheck: ${r}`);
}
console.log('  40 面とも 両方の判定で 解');

// ---------------------------------------------------------------- C 唯一
section('C 唯一（実装 1 / 実装 2 / 総当たり）');
/** 総当たり: 行ごとに 辺を決めて 次数が 合わない枝を 切る。25 マス以下だけ */
function brute(def: LV, limit = 2): number {
  const { rows, cols } = def;
  const n = rows * cols;
  const ch = (r: number, c: number): string => (r < 0 || c < 0 || r >= rows || c >= cols ? '#' : def.grid[r]![c]!);
  const need = (r: number, c: number): number => {
    const x = ch(r, c);
    return x === '#' ? 0 : /[1-9]/.test(x) ? 1 : x === '+' ? 4 : 2;
  };
  const right = new Uint8Array(n);
  const down = new Uint8Array(n);
  let count = 0;
  const trace = (): boolean => {
    // 辺の集合から 猫ごとに たどる
    const has = (r: number, c: number, d: number): boolean => {
      if (d === 1) return c + 1 < cols && right[r * cols + c] === 1;
      if (d === 3) return c > 0 && right[r * cols + c - 1] === 1;
      if (d === 2) return r + 1 < rows && down[r * cols + c] === 1;
      return r > 0 && down[(r - 1) * cols + c] === 1;
    };
    let edges = 0;
    for (let i = 0; i < n; i++) edges += right[i]! + down[i]!;
    let used = 0;
    const done = new Set<string>();
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const x = ch(r, c);
        if (!/[1-9]/.test(x) || done.has(`${r},${c}`)) continue;
        let cr = r;
        let cc = c;
        let from = -1;
        let first = true;
        for (let g = 0; g < 400; g++) {
          let d = -1;
          if (first) {
            for (let e = 0; e < 4; e++) if (has(cr, cc, e)) d = e;
          } else if (ch(cr, cc) === '+') d = from; // 直進
          else {
            for (let e = 0; e < 4; e++) if (e !== ((from + 2) & 3) && has(cr, cc, e)) d = e;
          }
          if (d < 0) return false;
          first = false;
          cr += DR[d]!;
          cc += DC[d]!;
          from = d;
          used++;
          const y = ch(cr, cc);
          if (/[1-9]/.test(y)) {
            if (y !== x) return false;
            done.add(`${cr},${cc}`);
            break;
          }
        }
      }
    return used === edges;
  };
  const rec = (i: number): void => {
    if (count >= limit) return;
    if (i === n) {
      if (trace()) count++;
      return;
    }
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = ch(r, c);
    if (x === '#') return rec(i + 1);
    const left = c > 0 && right[i - 1] === 1 ? 1 : 0;
    const up = r > 0 && down[i - cols] === 1 ? 1 : 0;
    for (const a of [0, 1]) {
      if (a && (ch(r, c + 1) === '#' || x === '|' || ch(r, c + 1) === '|')) continue;
      for (const b of [0, 1]) {
        if (b && (ch(r + 1, c) === '#' || x === '-' || ch(r + 1, c) === '-')) continue;
        const deg = left + up + a + b;
        if (deg !== need(r, c)) continue;
        if (x === '-' && !(left && a)) continue;
        if (x === '|' && !(up && b)) continue;
        right[i] = a;
        down[i] = b;
        rec(i + 1);
        right[i] = 0;
        down[i] = 0;
      }
    }
  };
  rec(0);
  return count;
}
let dpMs = 0;
let nBrute = 0;
for (const l of levels) {
  const C = compile(l);
  const a = solve(C, 2);
  check(a.count === 1, `${l.id} 実装 1 の解の数 ${a.count}`);
  const t = Date.now();
  const b = countDP(l.rows, l.cols, l.grid);
  dpMs += Date.now() - t;
  check(b === 1, `${l.id} 実装 2（DP）の解の数 ${b}`);
  if (l.rows * l.cols <= 25) {
    nBrute++;
    const c = brute(l);
    check(c === 1, `${l.id} 総当たりの解の数 ${c}`);
  }
}
console.log(`  40 面とも 解 1 つ（実装 1 / DP）。総当たり ${nBrute} 面（25 マス以下）も 1 つ。DP の時間 ${dpMs} ms`);
{
  // 非唯一の盤でも A と B が 一致する
  let same = 0;
  let multi = 0;
  const n = quick ? 150 : 600;
  const specs = SLOTS.flat();
  for (let s = 0; s < n; s++) {
    const spec = specs[s % specs.length]!;
    const r = candidate(spec, 424242 + s, 9, false);
    if (!r) continue;
    const a = solve(compile(r.def), 2).count;
    const b = countDP(r.def.rows, r.def.cols, r.def.grid);
    check(a === b, `非唯一の盤で 解の数が 食い違う（A ${a} / B ${b}） ${r.def.grid.join('/')}`);
    same++;
    if (a >= 2) multi++;
  }
  console.log(`  でたらめな盤 ${same} 個（うち 解が 2 つ以上 ${multi}）で 実装 1 と DP の 解の数（2 で打ち切り）が 一致`);
}

// ---------------------------------------------------------------- D 操作
section('D 操作（src/play.ts）');
{
  let drawn = 0;
  for (const l of levels) {
    const C = compile(l);
    for (let trial = 0; trial < 4; trial++) {
      const rnd = mulberry32(l.seed + trial);
      const play = new Play(C);
      const order = Array.from({ length: C.k }, (_, i) => i + 1).sort(() => rnd() - 0.5);
      for (const k of order) {
        const p = rnd() < 0.5 ? l.sol[k]!.slice() : l.sol[k]!.slice().reverse();
        const picked = play.pick(p[0]!);
        check(picked === k, `${l.id} 猫 ${k} をつかめない`);
        for (let i = 1; i < p.length; i++) {
          const r = play.moveTo(k, p[i]!);
          if (r.kind !== 'advance' && r.kind !== 'complete') {
            fail(`${l.id} 解の道が 描けない（猫 ${k} の ${i} 歩目 ${r.kind}）`);
            break;
          }
          if (r.cut.length) fail(`${l.id} 解の道を描くと ほかの道が 切れた`);
        }
        check(play.isDone(k), `${l.id} 猫 ${k} が つながらない`);
      }
      check(play.solved(), `${l.id} 解を描いても そろわない`);
      drawn++;
    }
  }
  console.log(`  ${drawn} 通り（面 × 順番・向き）で 解の道を 指の操作の規則で 描くと そろう`);

  /** 不変条件: 道は つながっている・かべを通らない・猫は 自分の色・マスは 1 回（はしだけ 縦横 1 回ずつ）・まっすぐ */
  const invariants = (C: Compiled, play: Play, id: string): void => {
    const seen = new Map<number, ('h' | 'v')[]>();
    for (let k = 1; k <= C.k; k++) {
      const p = play.paths[k]!;
      if (!p.length) continue;
      if (C.kind[p[0]!] !== K_END || C.color[p[0]!] !== k) return fail(`${id} 道の はじめが 猫でない`);
      for (let i = 0; i < p.length; i++) {
        const a = p[i]!;
        if (C.kind[a] === K_WALL) return fail(`${id} かべ`);
        if (i > 0 && play.dir(p[i - 1]!, a) < 0) return fail(`${id} つながっていない`);
        if (C.kind[a] === K_END && i > 0 && !(i === p.length - 1 && C.color[a] === k && a !== p[0])) return fail(`${id} 猫のマスを 通りぬけ`);
        if (i > 0 && i + 1 < p.length) {
          const d1 = play.dir(p[i - 1]!, a);
          const d2 = play.dir(a, p[i + 1]!);
          if ((C.kind[a] === K_BRIDGE && d1 !== d2) || (C.kind[a] === K_SH && (d1 & 1) !== 1) || (C.kind[a] === K_SV && (d1 & 1) !== 0)) return fail(`${id} まっすぐ・はしで 曲がった`);
          if ((C.kind[a] === K_SH && (d2 & 1) !== 1) || (C.kind[a] === K_SV && (d2 & 1) !== 0)) return fail(`${id} まっすぐ・はしで 曲がった`);
        }
        const axis = i > 0 ? play.dir(p[i - 1]!, a) & 1 : i + 1 < p.length ? play.dir(a, p[i + 1]!) & 1 : 1;
        seen.set(a, [...(seen.get(a) ?? []), axis ? 'h' : 'v']);
      }
    }
    for (const [cell, v] of seen) {
      if (C.kind[cell] === K_BRIDGE) {
        if (v.length > 2 || (v.length === 2 && v[0] === v[1])) return fail(`${id} はし ${cell} の かさなり`);
      } else if (v.length > 1) return fail(`${id} マス ${cell} の かさなり`);
    }
  };
  let ops = 0;
  for (const l of levels) {
    const C = compile(l);
    const rnd = mulberry32(l.seed ^ 0xabcdef);
    const play = new Play(C);
    const N = quick ? 800 : 3000;
    let k = 0;
    for (let s = 0; s < N; s++) {
      const roll = rnd();
      if (roll < 0.08 || !k) {
        const cell = Math.floor(rnd() * C.n);
        k = play.pick(cell);
      } else if (roll < 0.1) {
        play.clear();
        k = 0;
      } else {
        const p = play.paths[k]!;
        if (!p.length) {
          k = 0;
          continue;
        }
        const h = p[p.length - 1]!;
        // 解の続きを やや 多めに（そろう状態まで 行きやすくする）
        const sp = l.sol[k]!;
        const at = sp.indexOf(h);
        const t = rnd() < 0.55 && at >= 0 && at + 1 < sp.length ? sp[at + 1]! : C.nbr[h * 4 + Math.floor(rnd() * 4)]!;
        if (t >= 0) play.moveTo(k, t);
      }
      invariants(C, play, l.id);
      ops++;
    }
    // 保存と復元
    const snap = play.snapshot();
    const p2 = new Play(C);
    p2.restore(snap);
    check(JSON.stringify(p2.paths) === JSON.stringify(snap), `${l.id} 保存した道が 復元で 変わる`);
  }
  console.log(`  でたらめな操作 ${ops} 手で 不変条件（つながり・かべ・猫・かさなり・まっすぐ・はし）が 保たれ、保存 → 復元で 同じ`);
}

// ---------------------------------------------------------------- E 手筋
section('E 手筋（人が使える論理だけで 解く）');
const tierCount = [0, 0, 0, 0];
const worldTier: number[][] = data.map(() => [0, 0, 0, 0]);
data.forEach((w, wi) =>
  w.levels.forEach((l) => {
    const C = compile(l);
    const an = analyze(C);
    check(an.grade >= 0, `${l.id} 論理だけでは 解けない`);
    check(an.grade === l.tier && an.probes === l.probes, `${l.id} 記録した段 ${l.tier}（先読み ${l.probes}）と 実測 ${an.grade}（${an.probes}）が 違う`);
    const on = solEdges(C, l);
    for (const s of an.steps) check((s.v === 1) === (on[s.e] === 1), `${l.id} まちがった推論（辺 ${s.e}）`);
    tierCount[an.grade]!++;
    worldTier[wi]![an.grade]!++;
  }),
);
console.log(`  40 面とも 論理だけで 解ける。推論は すべて 正解と 一致。段 0 / 1 / 2 / 3 の面数 = ${tierCount.join(' / ')}`);

// ---------------------------------------------------------------- F ヒント
section('F ヒント');
{
  const names = new Set<string>();
  let steps = 0;
  let wrongs = 0;
  let partial = 0;
  for (const l of levels) {
    const C = compile(l);
    const on = solEdges(C, l);
    const rnd = mulberry32(l.seed ^ 0x1234);
    // 何もない盤から
    const run = (play: Play, label: string): void => {
      for (let g = 0; g < 400 && !play.solved(); g++) {
        const h = hint(C, l, play.paths, on);
        if (h.kind === 'done') return fail(`${l.id} ${label}: そろっていないのに ヒントが 出ない`);
        if (h.kind === 'wrong') return fail(`${l.id} ${label}: 正しい道なのに まちがいと言われた`);
        check(on[h.e] === 1, `${l.id} ${label}: ヒントの辺が 正解でない`);
        check(h.name.length > 0 && h.text.length > 0, `${l.id} ${label}: 手筋の名前か理由が 空`);
        names.add(h.name);
        steps++;
        // 頭から のばす
        let k = 0;
        for (let c = 1; c <= C.k; c++) {
          const p = play.paths[c]!;
          if (!p.length ? C.ends[c]!.includes(h.from) : p[p.length - 1] === h.from) k = c;
        }
        if (!k) return fail(`${l.id} ${label}: ヒントの頭が どの猫でもない`);
        if (!play.paths[k]!.length) play.pick(h.from);
        const r = play.moveTo(k, h.to);
        if (r.kind !== 'advance' && r.kind !== 'complete') return fail(`${l.id} ${label}: ヒントの手が 描けない（${r.kind}）`);
      }
      check(play.solved(), `${l.id} ${label}: ヒントだけでは そろわない`);
    };
    run(new Play(C), 'はじめから');
    // 途中から: 解の道を 途中まで（ランダムな猫・ランダムな長さ）
    for (let rep = 0; rep < (quick ? 1 : 2); rep++) {
      const play = new Play(C);
      for (let k = 1; k <= C.k; k++) {
        if (rnd() < 0.5) continue;
        const sp = rnd() < 0.5 ? l.sol[k]!.slice() : l.sol[k]!.slice().reverse();
        const len = 1 + Math.floor(rnd() * sp.length);
        play.pick(sp[0]!);
        for (let i = 1; i < len; i++) if (play.moveTo(k, sp[i]!).kind === 'blocked') break;
      }
      if (!play.solved()) run(play, '途中から');
      partial++;
    }
    // まちがった道: 解にない 1 歩 → 'wrong' → 戻して 続ける
    const play = new Play(C);
    const k = 1;
    const sp = l.sol[k]!;
    play.pick(sp[0]!);
    const h0 = sp[0]!;
    let wrongMade = false;
    for (let d = 0; d < 4 && !wrongMade; d++) {
      const t = C.nbr[h0 * 4 + d]!;
      if (t < 0 || t === sp[1]) continue;
      const r = play.moveTo(k, t);
      if (r.kind === 'advance') wrongMade = true;
    }
    if (wrongMade) {
      const h = hint(C, l, play.paths, on);
      check(h.kind === 'wrong', `${l.id} まちがった道に 気づかない`);
      wrongs++;
      play.clear();
      run(play, 'まちがい後');
    }
  }
  console.log(`  ヒントの連続で 全 40 面が 最後までそろう（のべ ${steps} 手・手筋の名前 ${names.size} 種）。途中から ${partial} 通り、まちがった道の指摘 ${wrongs} 回`);
  console.log(`  手筋: ${[...names].join(' / ')}`);
}

// ---------------------------------------------------------------- G 単調
section('G 単調（ワールドの中で 盤・猫・手筋の段）');
data.forEach((w) => {
  for (let i = 1; i < w.levels.length; i++) {
    const a = w.levels[i - 1]!;
    const b = w.levels[i]!;
    check(b.rows * b.cols >= a.rows * a.cols, `${b.id} 盤が 小さくなる`);
    check(b.k >= a.k, `${b.id} 猫の組が 減る`);
    check(b.tier >= a.tier, `${b.id} 手筋の段が 下がる`);
  }
});
const hi = data.map((w) => w.levels.filter((l) => l.tier >= 2).length);
check(hi.reduce((x, y) => x + y, 0) >= 16, `段 2 以上の面が 少ない（${hi.reduce((x, y) => x + y, 0)} / 40）`);
for (let i = 2; i < 8; i++) check(hi[i]! >= hi[i - 1]!, `W${i + 1} の 段 2 以上の面（${hi[i]}）が W${i} より 減る`);
console.log(`  盤のマス数・猫の組・手筋の段が ワールド内で 減らない。段 2 以上の面 ${hi.join(' / ')}（計 ${hi.reduce((x, y) => x + y, 0)}）`);

// ---------------------------------------------------------------- H 新要素
section('H 新要素');
const feat = (l: LV): { wall: number; bridge: number; straight: number } => {
  const s = l.grid.join('');
  return { wall: (s.match(/#/g) ?? []).length, bridge: (s.match(/\+/g) ?? []).length, straight: (s.match(/[-|]/g) ?? []).length };
};
{
  const f = data.map((w) => feat(w.levels[0]!));
  check(f[1]!.wall > 0 && f[1]!.bridge === 0 && f[1]!.straight === 0, 'W2-1 は かべだけ');
  check(f[2]!.bridge > 0 && f[2]!.wall === 0 && f[2]!.straight === 0, 'W3-1 は はしだけ');
  check(f[3]!.straight > 0 && f[3]!.wall === 0 && f[3]!.bridge === 0, 'W4-1 は まっすぐだけ');
  check(f[0]!.wall + f[0]!.bridge + f[0]!.straight === 0, 'W1-1 は しかけなし');
  check(data[4]!.levels[0]!.k >= 5 && f[4]!.wall + f[4]!.bridge + f[4]!.straight === 0, 'W5-1 は 猫が 5 組以上（しかけなし）');
  check(f[5]!.wall > 0 && f[5]!.bridge > 0, 'W6-1 は かべ + はし');
  check(f[6]!.bridge > 0 && f[6]!.straight > 0, 'W7-1 は はし + まっすぐ');
  check(f[7]!.wall > 0 && f[7]!.bridge > 0 && f[7]!.straight > 0, 'W8-1 は ぜんぶ');
  // 新しいしかけは 解の中で ちゃんと 効いている: かべ = 道のとなり、はし = 2 本が交わる、まっすぐ = 実際に曲がらない
  for (const l of levels) {
    const C = compile(l);
    const fe = feat(l);
    if (fe.bridge) {
      const cross = C.bridges.every((b) => l.sol.flat().filter((x) => x === b).length === 2);
      check(cross, `${l.id} はしが 2 回 とおられていない`);
    }
  }
  console.log('  W2〜W4 の 1 面目は そのしかけだけ・W5 は 猫 5 組以上・W6〜W8 は しかけが まざる。はしは かならず 2 本とおる');
}

// ---------------------------------------------------------------- I でたらめ
section('I でたらめ操作の成功率');
const rates: number[] = [];
{
  const wr: number[] = [];
  for (const w of data) {
    let sum = 0;
    for (const l of w.levels) {
      const C = compile(l);
      const p = exactSuccess(C, l);
      check(p > 0, `${l.id} 正解の道を たどる確率が 0`);
      sum += Math.log10(p);
      rates.push(p);
    }
    wr.push(sum / w.levels.length);
  }
  for (let i = 1; i < 8; i++) check(wr[i]! < wr[i - 1]!, `W${i + 1} のでたらめ成功率（10^${wr[i]!.toFixed(2)}）が W${i} より下がらない`);
  console.log(`  ワールド別 成功率 10^x（面の平均）: ${wr.map((x, i) => `W${i + 1} ${x.toFixed(2)}`).join(' / ')}`);
  // 厳密値と 実測の 照合（猫 3 組以下の面は 順番・出発の全部の組を 数え上げるので 実測と ちょうど合う）
  const trials = quick ? 60000 : 250000;
  for (const l of levels.filter((x) => x.k <= 3)) {
    const C = compile(l);
    const exact = exactSuccess(C, l);
    const mc = monteCarlo(C, trials, l.seed);
    const sd = Math.sqrt((exact * (1 - exact)) / trials);
    check(Math.abs(mc - exact) < 5 * sd + 1e-9, `${l.id} 実測 ${mc} と 厳密 ${exact} が 合わない`);
    console.log(`  ${l.id}: 厳密 ${exact.toExponential(3)} / 実測 ${mc.toExponential(3)}（${trials} 回）`);
  }
}

// ---------------------------------------------------------------- J 再現
section('J 再現');
data.forEach((w, wi) =>
  w.levels.forEach((l, li) => {
    const r = candidate(SLOTS[wi]![li]!, l.seed, SLOTS[wi]![li]!.k);
    check(!!r && JSON.stringify(r.def.grid) === JSON.stringify(l.grid) && JSON.stringify(r.def.sol) === JSON.stringify(l.sol), `${l.id} seed から 同じ盤が 作れない`);
  }),
);
console.log('  40 面とも seed から 同じ盤・同じ解を 作り直せる');

// ---------------------------------------------------------------- K 補間
section('K 補間');
{
  const C = compile({ rows: 9, cols: 9, grid: Array(9).fill('.........') });
  const rnd = mulberry32(5);
  let bad = 0;
  for (let s = 0; s < 4000; s++) {
    const a = Math.floor(rnd() * 81);
    const b = Math.floor(rnd() * 81);
    const cells = lineCells(C, a, b);
    let prev = a;
    for (const c of cells) {
      const d = Math.abs(Math.floor(c / 9) - Math.floor(prev / 9)) + Math.abs((c % 9) - (prev % 9));
      if (d !== 1) bad++;
      prev = c;
    }
    if (a !== b && prev !== b) bad++;
  }
  check(bad === 0, `補間が つながっていない ${bad}`);
  console.log('  ランダムな 2 点 4000 組で 補間した マス列が 1 マスずつ つながり 終点に着く（ななめは かどを はさむ）');
}

// ---------------------------------------------------------------- L 狙い
section('L 狙い');
{
  let bad = 0;
  for (const l of levels) {
    const C = compile(l);
    const t = Math.floor(306 / l.cols);
    const play = new Play(C);
    const ctr = (c: number): [number, number] => [((c % C.cols) + 0.5) * t, (Math.floor(c / C.cols) + 0.5) * t];
    for (let k = 1; k <= C.k; k++) {
      const sol = l.sol[k]!;
      const [x0, y0] = ctr(sol[0]!);
      const st = new Stroke(play, C, k, snapStart(x0, y0, t, C.rows, C.cols, (c) => play.canPick(c) > 0));
      st.origin(x0, y0);
      play.pick(sol[0]!);
      for (let i = 1; i < sol.length; i++) {
        const [x, y] = ctr(sol[i]!);
        st.pointer(x, y, t, C.rows, C.cols);
      }
      if (JSON.stringify(play.paths[k]) !== JSON.stringify(sol)) bad++;
    }
    if (!play.solved()) bad++;
  }
  check(bad === 0, `中心線を なぞっても そろわない ${bad}`);
  const t = 34;
  const at = (r: number, c: number, dx: number, dy: number): [number, number] => [c * t + dx, r * t + dy];
  // 境目を 3px だけ こえても、となりへは 入らない（9×9 の 中ほど (4,4) にいる）
  const from = 4 * 9 + 4;
  check(aimCell(...at(4, 5, 3, 17), t, 9, 9, from) === from, '境目を 3px こえて 動いた');
  check(aimCell(...at(4, 5, 6, 17), t, 9, 9, from) === 4 * 9 + 5, '境目を 6px こえても 動かない');
  // 角ぎわ: 横へ 出たとき 縦の 3px のずれは 行を 変えない
  check(aimCell(...at(5, 5, 8, 2), t, 9, 9, from) === 4 * 9 + 5 || Math.floor(aimCell(...at(5, 5, 8, 2), t, 9, 9, from) / 9) === 4, '角ぎわの 斜めとび');
  // つかめない マスを 押しても、枠のすぐ外に つかめる マスが あれば そこへ 吸着
  const pick = (c: number): boolean => c === 4 * 9 + 5;
  check(snapStart(...at(4, 4, 32, 17), t, 9, 9, pick) === 4 * 9 + 5, '吸着しない');
  check(snapStart(...at(4, 4, 20, 17), t, 9, 9, pick) === 4 * 9 + 4, '遠くても 吸着した');
  console.log('  なぞれば 全 40 面が そろう。境目 3px は 無視・6px で 入る。角ぎわの 斜めは 行を そろえる。吸着は 枠の外 5px まで');
}

// ---------------------------------------------------------------- まとめ
section('まとめ');
const rows: string[] = ['  W   名前              盤        猫      段0 段1 段2 段3'];
data.forEach((w, wi) => {
  const ks = w.levels.map((l) => l.k);
  const sz = [...new Set(w.levels.map((l) => `${l.rows}×${l.cols}`))].join('・');
  rows.push(`  W${wi + 1}  ${w.name.padEnd(14, '　')}  ${sz.padEnd(8)}  ${Math.min(...ks)}〜${Math.max(...ks)}組  ${worldTier[wi]!.map((x) => String(x).padStart(3)).join(' ')}`);
});
console.log(rows.join('\n'));
console.log(`\n所要 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
if (fails) {
  console.log(`\n失敗 ${fails} 件`);
  process.exit(1);
}
console.log('\nすべて OK');
