import { getLevel, nextLevelId, worldIndexOf } from '../../levels.ts';
import { K_BRIDGE, K_END, K_SH, K_SV, K_WALL, WORLD_CONF, compile } from '../../logic.ts';
import { Play, lineCells, type MoveResult } from '../../play.ts';
import { hint as getHint, solEdges, type Hint } from '../../human.ts';
import { CAT_COLORS, YARN_DASH, bridgeMark, catSvg, straightMark, wallSvg } from '../art.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';

const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const MAX_T = 84; // 1 マスの最大（px）
const MIN_T = 30; // 1 マスの最小
const DRAG_PX = 7; // これ以上 動いたら ドラッグ
const SVGNS = 'http://www.w3.org/2000/svg';

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const C = compile(level);
  const { rows, cols, n, k: K } = C;
  const wi = worldIndexOf(level.id);
  const next = nextLevelId(level.id);
  const noMotion = reduced();
  const solOn = solEdges(C, level);
  const play = new Play(C);

  // ---- 状態 ----
  let undoStack: number[][][] = [];
  let stash: { paths: number[][]; undo: number[][][] } | null = null; // やりなおしを 取り消す用
  let cleared = false;
  let disposed = false;
  let hintsUsed = 0;
  let curHint: Hint | null = null;
  let hintTimer = 0;
  let noteTimer = 0;
  let overlayTimer = 0;
  const timers = new Set<number>();
  let t = 60;
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  // ---- DOM ----
  root.innerHTML = `
    <div class="app game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="もどる">${iconBack()}</button></div>
          <h1 class="title">ステージ ${level.id}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">つながった</span><span class="stat-num joined">0</span><span class="stat-label">/ ${K} 組</span></span>
          <span class="stat"><span class="stat-label">うめた</span><span class="stat-num filled">0</span><span class="stat-label">/ ${play.totalVisits()}</span></span>
        </div>
      </header>
      <div class="board-wrap"><div class="stage"><svg class="board" xmlns="${SVGNS}" role="img" aria-label="盤。同じ猫を 毛糸の道で つなぐ。猫から ゆびで なぞって 道を のばす"></svg></div></div>
      <p class="msg" aria-live="polite"></p>
      <p class="sr-only" aria-live="polite"></p>
      <footer class="footer tools">
        <button class="tool undo-btn" type="button" aria-label="ひとつもどす" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やりなおし">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">ぜんぶ つながった！</p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">つぎへ</button>
            <button class="sheet-btn quiet again-btn" type="button">もういちど</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(s: string): T => root.querySelector<T>(s)!;
  const wrap = q('.board-wrap');
  const stage = q('.stage');
  const board = root.querySelector<SVGSVGElement>('.board')!;
  const msgEl = q('.msg');
  const srEl = q('.sr-only');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  if (!next) q('.next-btn').setAttribute('hidden', '');

  const mk = (tag: string, attrs: Record<string, string | number>, parent?: Element): SVGElement => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, String(v));
    parent?.appendChild(e);
    return e;
  };
  // レイヤー: 床 → 道 → 猫 → ヒント
  const gBg = mk('g', { class: 'l-bg' }, board);
  const gPath = mk('g', { class: 'l-path' }, board);
  const gHintBg = mk('g', { class: 'l-hintbg', 'pointer-events': 'none' }, board);
  const gCat = mk('g', { class: 'l-cat' }, board);
  const gHint = mk('g', { class: 'l-hint', 'pointer-events': 'none' }, board);
  const catEls: { el: SVGElement; k: number }[] = [];
  const cx = (i: number): number => ((i % cols) + 0.5) * t;
  const cy = (i: number): number => (Math.floor(i / cols) + 0.5) * t;
  const place = (html: string, i: number, parent: Element, cls = ''): SVGElement => {
    const holder = mk('g', { class: cls }, parent);
    holder.innerHTML = html.replace('<svg ', `<svg x="${(i % cols) * t}" y="${Math.floor(i / cols) * t}" width="${t}" height="${t}" `);
    return holder;
  };

  const buildStatic = (): void => {
    gBg.replaceChildren();
    gCat.replaceChildren();
    catEls.length = 0;
    for (let i = 0; i < n; i++) {
      const kd = C.kind[i]!;
      const r = Math.floor(i / cols);
      const c = i % cols;
      if (kd === K_WALL) {
        place(wallSvg(), i, gBg);
        continue;
      }
      mk('rect', { x: c * t + 1, y: r * t + 1, width: t - 2, height: t - 2, rx: Math.max(4, t * 0.16), fill: (r + c) % 2 ? '#f0e6cf' : '#f7f0de' }, gBg);
      if (kd === K_BRIDGE) place(bridgeMark(), i, gBg, 'mark');
      else if (kd === K_SH) place(straightMark('h'), i, gBg, 'mark');
      else if (kd === K_SV) place(straightMark('v'), i, gBg, 'mark');
    }
    for (let i = 0; i < n; i++) {
      if (C.kind[i] !== K_END) continue;
      const k = C.color[i]!;
      const g = place(catSvg(k), i, gCat, 'catg');
      g.setAttribute('data-cell', String(i));
      catEls.push({ el: g, k });
    }
  };
  const catCell = (el: SVGElement): number => Number(el.getAttribute('data-cell'));
  const setHappy = (k: number, happy: boolean): void => {
    for (const ce of catEls) {
      if (ce.k !== k) continue;
      const i = catCell(ce.el);
      ce.el.innerHTML = catSvg(k, happy).replace('<svg ', `<svg x="${(i % cols) * t}" y="${Math.floor(i / cols) * t}" width="${t}" height="${t}" `);
      ce.el.classList.toggle('happy', happy);
    }
  };

  // ---- 道の描画 ----
  let activeK = 0;
  const renderPaths = (): void => {
    const yw = t * 0.36;
    let tint = '';
    let lines = '';
    let over = '';
    let heads = '';
    const dashScale = t / 60;
    for (let k = 1; k <= K; k++) {
      const p = play.paths[k]!;
      if (!p.length) continue;
      const col = CAT_COLORS[k]!;
      const seen = new Set<number>();
      for (const i of p) {
        if (seen.has(i)) continue;
        seen.add(i);
        tint += `<rect x="${(i % cols) * t + 1}" y="${Math.floor(i / cols) * t + 1}" width="${t - 2}" height="${t - 2}" rx="${Math.max(4, t * 0.16)}" fill="${col}" fill-opacity=".2" />`;
      }
      if (p.length >= 2) {
        const d = p.map((i, j) => `${j ? 'L' : 'M'}${cx(i).toFixed(1)} ${cy(i).toFixed(1)}`).join(' ');
        const dash = YARN_DASH[k]!.split(' ').filter(Boolean).map((x) => (Number(x) * dashScale).toFixed(1)).join(' ');
        lines += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${yw}" stroke-linecap="round" stroke-linejoin="round" />`;
        if (dash) lines += `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="${(yw * 0.26).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${dash}" />`;
        // はしを よこに とおる道は たての道の 上に かさねる
        p.forEach((i, j) => {
          if (C.kind[i] !== K_BRIDGE) return;
          if (play.visitAxis(p, j) !== 1) return;
          const x0 = (i % cols) * t;
          const y = cy(i);
          over += `<line x1="${x0}" y1="${y}" x2="${x0 + t}" y2="${y}" stroke="#5a4636" stroke-width="${yw + 5}" stroke-linecap="butt" />` +
            `<line x1="${x0 - 0.5}" y1="${y}" x2="${x0 + t + 0.5}" y2="${y}" stroke="${col}" stroke-width="${yw}" stroke-linecap="butt" />`;
          if (dash) over += `<line x1="${x0}" y1="${y}" x2="${x0 + t}" y2="${y}" stroke="#fff" stroke-opacity=".6" stroke-width="${(yw * 0.26).toFixed(1)}" stroke-dasharray="${dash}" stroke-linecap="round" />`;
        });
        if (!play.isDone(k)) {
          const h = p[p.length - 1]!;
          heads += `<circle cx="${cx(h)}" cy="${cy(h)}" r="${(yw * 0.78).toFixed(1)}" fill="${col}" stroke="#fff" stroke-width="3" class="head${activeK === k ? ' active' : ''}" />`;
        }
      }
    }
    gPath.innerHTML = tint + lines + over + heads;
  };

  // ---- レイアウト（盤の大きさは JS が決める。操作では 1px も動かない）----
  const layout = (): void => {
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    t = Math.max(MIN_T, Math.min(MAX_T, Math.floor(Math.min(w / cols, h / rows))));
    stage.style.width = `${cols * t}px`;
    stage.style.height = `${rows * t}px`;
    board.setAttribute('width', String(cols * t));
    board.setAttribute('height', String(rows * t));
    board.setAttribute('viewBox', `0 0 ${cols * t} ${rows * t}`);
    buildStatic();
    for (let k = 1; k <= K; k++) if (play.isDone(k)) setHappy(k, true);
    renderPaths();
    drawHint();
  };

  // ---- ヒントの表示 ----
  const clearHint = (): void => {
    window.clearTimeout(hintTimer);
    curHint = null;
    gHint.replaceChildren();
    gHintBg.replaceChildren();
  };
  function drawHint(): void {
    gHint.replaceChildren();
    gHintBg.replaceChildren();
    const h = curHint;
    if (!h || h.kind === 'done') return;
    const col = h.kind === 'wrong' ? '#e0526a' : '#ff9d2e';
    for (const i of h.cells) {
      mk('rect', { x: (i % cols) * t + 2, y: Math.floor(i / cols) * t + 2, width: t - 4, height: t - 4, rx: Math.max(5, t * 0.18), fill: col, 'fill-opacity': 0.18, stroke: col, 'stroke-width': 3, class: 'hint-ring' }, gHintBg);
    }
    if (h.kind === 'edge') {
      const x0 = cx(h.from);
      const y0 = cy(h.from);
      const x1 = cx(h.to);
      const y1 = cy(h.to);
      mk('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: col, 'stroke-width': Math.max(5, t * 0.16), 'stroke-linecap': 'round', 'stroke-dasharray': `${t * 0.16} ${t * 0.2}`, class: 'hint-arrow' }, gHint);
      const ux = (x1 - x0) / t;
      const uy = (y1 - y0) / t;
      const ax = x1 - ux * t * 0.14;
      const ay = y1 - uy * t * 0.14;
      mk('polygon', { points: `${ax + ux * t * 0.16},${ay + uy * t * 0.16} ${ax - ux * t * 0.06 - uy * t * 0.17},${ay - uy * t * 0.06 + ux * t * 0.17} ${ax - ux * t * 0.06 + uy * t * 0.17},${ay - uy * t * 0.06 - ux * t * 0.17}`, fill: col }, gHint);
      if (h.why >= 0 && h.why !== h.from && h.why !== h.to) {
        mk('rect', { x: (h.why % cols) * t + 2, y: Math.floor(h.why / cols) * t + 2, width: t - 4, height: t - 4, rx: Math.max(5, t * 0.18), fill: 'none', stroke: col, 'stroke-width': 3, 'stroke-dasharray': '5 4' }, gHint);
      }
    }
  }

  // ---- 表示 ----
  const baseMsg = (): string => (level.id.endsWith('-1') ? WORLD_CONF[wi]!.teach : '');
  const setMsg = (text: string, note = false, ms = 0): void => {
    window.clearTimeout(noteTimer);
    msgEl.textContent = text;
    msgEl.classList.toggle('note', note);
    if (ms) noteTimer = window.setTimeout(() => setMsg(baseMsg()), ms);
  };
  const doneSet = new Set<number>();
  const refresh = (): void => {
    q('.joined').textContent = String(play.doneCount());
    q('.filled').textContent = String(play.visits());
    undoBtn.disabled = (undoStack.length === 0 && !stash) || cleared;
  };
  const syncCats = (announce: boolean): void => {
    for (let k = 1; k <= K; k++) {
      const d = play.isDone(k);
      if (d && !doneSet.has(k)) {
        doneSet.add(k);
        setHappy(k, true);
        if (announce) {
          sfx.connect();
          srEl.textContent = `${play.doneCount()} 組 つながった`;
        }
      } else if (!d && doneSet.has(k)) {
        doneSet.delete(k);
        setHappy(k, false);
      }
    }
  };
  const persist = (): void => {
    if (cleared) return;
    if (play.visits() === 0 && hintsUsed === 0) deps.store.dropSave(level.id);
    else deps.store.setProgress(level.id, { p: play.snapshot(), h: hintsUsed });
  };

  // ---- クリア ----
  const win = (): void => {
    cleared = true;
    clearHint();
    activeK = 0;
    renderPaths();
    window.clearTimeout(noteTimer);
    setMsg('');
    const s = deps.store.record(level.id, hintsUsed);
    refresh();
    board.classList.add('solved');
    root.classList.add('is-cleared');
    later(() => sfx.clear(), noMotion ? 0 : 400);
    if (!noMotion) {
      for (let i = 0; i < 14; i++) {
        const sp = document.createElement('i');
        sp.className = 'spark';
        sp.style.left = `${6 + Math.random() * 88}%`;
        sp.style.top = `${6 + Math.random() * 88}%`;
        sp.style.animationDelay = `${0.35 + Math.random() * 0.5}s`;
        sp.textContent = '✦';
        stage.appendChild(sp);
      }
    }
    srEl.textContent = 'ぜんぶ つながった！';
    overlayTimer = window.setTimeout(() => {
      if (disposed) return;
      q('.message-stars').innerHTML = stars(s);
      q('.message-sub').textContent = hintsUsed ? `ヒント ${hintsUsed} 回` : 'ヒントなし';
      q('.game-message').hidden = false;
    }, noMotion ? 300 : 1200);
  };

  // ---- ドラッグ ----
  interface Drag {
    id: number;
    sx: number;
    sy: number;
    cell: number;
    k: number;
    started: boolean;
    last: number; // 直前の ゆびの マス（盤の外 = -1）
    before: string;
    snap: number[][];
    moved: boolean;
  }
  let drag: Drag | null = null;
  const cellAt = (ev: PointerEvent): number => {
    const r = board.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const y = ev.clientY - r.top;
    const c = Math.floor(x / t);
    const rr = Math.floor(y / t);
    if (c < 0 || c >= cols || rr < 0 || rr >= rows) return -1;
    return rr * cols + c;
  };
  const applyMove = (k: number, cell: number): MoveResult => {
    const before = play.paths[k]!.length;
    const r = play.moveTo(k, cell);
    if (r.kind === 'advance' || r.kind === 'complete') {
      if (r.kind === 'advance') sfx.step(before);
      if (r.cut.length) {
        sfx.cut();
        for (const j of r.cut) if (doneSet.has(j)) syncCats(false);
      }
      drag!.moved = true;
    } else if (r.kind === 'rewind') {
      sfx.back();
      drag!.moved = true;
    } else if (r.kind === 'blocked') sfx.miss();
    return r;
  };
  const feed = (to: number): void => {
    const d = drag!;
    if (to < 0) {
      d.last = -1;
      return;
    }
    if (d.last < 0) {
      d.last = to;
      applyMove(d.k, to);
      return;
    }
    if (to === d.last) return;
    const head = (): number => {
      const p = play.paths[d.k]!;
      return p[p.length - 1]!;
    };
    const prefer = (corner: number): boolean => play.dir(head(), corner) >= 0 && C.kind[corner] !== K_WALL;
    for (const cell of lineCells(C, d.last, to, prefer)) {
      const r = applyMove(d.k, cell);
      if (r.kind === 'blocked') break;
    }
    d.last = to;
  };
  const afterMove = (): void => {
    renderPaths();
    syncCats(true);
    refresh();
    if (!cleared && play.solved()) win();
  };
  const onDown = (ev: PointerEvent): void => {
    if (cleared || drag || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    const cell = cellAt(ev);
    if (cell < 0) return;
    clearHint();
    if (!msgEl.classList.contains('note')) setMsg(baseMsg());
    const k = play.canPick(cell);
    if (!k) return;
    ev.preventDefault();
    try {
      board.setPointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
    drag = { id: ev.pointerId, sx: ev.clientX, sy: ev.clientY, cell, k, started: false, last: cell, before: JSON.stringify(play.paths), snap: play.snapshot(), moved: false };
    sfx.pick();
  };
  const onMove = (ev: PointerEvent): void => {
    const d = drag;
    if (!d || ev.pointerId !== d.id) return;
    if (!d.started) {
      if (Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) < DRAG_PX) return;
      d.started = true;
      play.pick(d.cell);
      activeK = d.k;
      d.moved = true;
      if (doneSet.has(d.k)) syncCats(false);
    }
    const evs = (ev as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] }).getCoalescedEvents?.() ?? [];
    for (const e of evs.length ? evs : [ev]) feed(cellAt(e));
    afterMove();
  };
  const onUp = (ev: PointerEvent): void => {
    const d = drag;
    if (!d || ev.pointerId !== d.id) return;
    drag = null;
    activeK = 0;
    try {
      board.releasePointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
    if (!d.started) {
      // タップ: 猫なら その猫の道を 消す
      if (C.kind[d.cell] === K_END && play.paths[d.k]!.length > 1) {
        undoStack.push(d.snap);
        play.paths[d.k] = [];
        sfx.back();
        stash = null;
        afterMove();
        persist();
      }
      return;
    }
    const nowStr = JSON.stringify(play.paths);
    if (nowStr !== d.before) {
      undoStack.push(d.snap);
      if (undoStack.length > 300) undoStack.shift();
      stash = null;
    }
    afterMove();
    persist();
  };
  const onCancel = (ev: PointerEvent): void => {
    onUp(ev);
  };

  const undo = (): void => {
    if (cleared) return;
    clearHint();
    if (undoStack.length) {
      play.restoreRaw(undoStack.pop()!);
    } else if (stash) {
      play.restoreRaw(stash.paths);
      undoStack = stash.undo;
      stash = null;
    } else return;
    sfx.back();
    syncCats(false);
    renderPaths();
    refresh();
    persist();
  };
  const retry = (): void => {
    if (cleared) return;
    clearHint();
    if (play.visits() === 0) return;
    stash = { paths: play.snapshot(), undo: undoStack };
    undoStack = [];
    play.clear();
    sfx.back();
    syncCats(false);
    renderPaths();
    refresh();
    persist();
  };
  const doHint = (): void => {
    if (cleared) return;
    clearHint();
    const h = getHint(C, level, play.paths, solOn);
    if (h.kind === 'done') {
      setMsg('もう ぜんぶ つながっているよ', true, 3000);
      return;
    }
    sfx.hint();
    hintsUsed++;
    curHint = h;
    drawHint();
    setMsg(`${h.name} ― ${h.text}`, true);
    persist();
    hintTimer = window.setTimeout(() => {
      clearHint();
      setMsg(baseMsg());
    }, 9000);
  };

  const onClick = (ev: Event): void => {
    const el = ev.target as HTMLElement;
    if (el.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (el.closest('.help-btn')) openHelpSheet();
    else if (el.closest('.settings-btn')) openSettingsSheet();
    else if (el.closest('.undo-btn')) undo();
    else if (el.closest('.retry-btn')) retry();
    else if (el.closest('.hint-btn')) doHint();
    else if (el.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (el.closest('.again-btn')) deps.go({ screen: 'play', levelId: level.id });
    else if (el.closest('.select-btn')) deps.go({ screen: 'select' });
  };
  const noCtx = (ev: Event): void => ev.preventDefault();
  root.addEventListener('click', onClick);
  board.addEventListener('pointerdown', onDown);
  board.addEventListener('pointermove', onMove);
  board.addEventListener('pointerup', onUp);
  board.addEventListener('pointercancel', onCancel);
  board.addEventListener('contextmenu', noCtx);
  document.addEventListener('gesturestart', noCtx);
  const ro = new ResizeObserver(() => layout());
  ro.observe(wrap);
  window.addEventListener('orientationchange', layout);

  // ---- 開始 ----
  const saved = deps.store.progress(level.id);
  if (saved) {
    play.restore(saved.p);
    hintsUsed = saved.h;
    if (play.solved()) play.clear(); // 解けた状態で 保存されることは ないが 念のため
  }
  layout();
  for (let k = 1; k <= K; k++) if (play.isDone(k)) doneSet.add(k);
  refresh();
  setMsg(baseMsg());

  return () => {
    disposed = true;
    window.clearTimeout(hintTimer);
    window.clearTimeout(noteTimer);
    window.clearTimeout(overlayTimer);
    for (const id of timers) window.clearTimeout(id);
    ro.disconnect();
    window.removeEventListener('orientationchange', layout);
    document.removeEventListener('gesturestart', noCtx);
    root.removeEventListener('click', onClick);
  };
}
