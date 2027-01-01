/**
 * The campaign map: the battles on one board of their own tiles, the skirmishes listed beside it.
 * Pick one, see what it is, go. A page of its own that flies into the battle (app/war-map-main.ts);
 * in co-op it opens over the HQ instead.
 */
import type { CampaignDef } from '../../content/campaigns';
import { findMap } from '../../content/maps';
import { str } from '../../content/strings';
import { BLOCK_TUNING } from '../../content/tuning';
import type { MapDef } from '../../sim/world/map';
import { el, injectStyle } from '../dom';
import { campaignBoard, fitBox, paintBoard, soloBoard, type Board, type Box } from './board';
import type { MissionEntry, WarMapModel } from './war-map-model';

const TYPED = `"Courier New", Courier, monospace`;

const CSS = `
.aoo-war { position: fixed; inset: 0; z-index: 60; display: flex; background: #14110e; color: #2b2418;
  font-family: ${TYPED}; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
.aoo-war button { font: 700 16px ${TYPED}; color: inherit; cursor: pointer; min-height: 44px; border-radius: 6px; }
.aoo-war button:focus-visible { outline: 3px solid #1f4fa3; outline-offset: 2px; }
.aoo-war .chart { position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden; background: #2c5f8a; }
.aoo-war.page { z-index: 10; }
.aoo-war .chart canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.aoo-war .place { position: absolute; transform: translate(-50%, -50%); font-size: 16px; font-style: italic;
  letter-spacing: .12em; color: #cfe0ea; white-space: nowrap; pointer-events: none; }
.aoo-war .back { position: absolute; top: max(10px, env(safe-area-inset-top)); left: max(10px, env(safe-area-inset-left));
  border: 0; background: #2b2418; color: #f3ecd8; padding: 0 14px; }
.aoo-war .chart button.battle { position: absolute; padding: 0; border: 2px dashed rgba(255,255,255,.6); border-radius: 0;
  background: none; }
.aoo-war .battle:hover { background: rgba(255,255,255,.08); }
.aoo-war .battle.on { border: 4px solid #ffd34d; background: rgba(255,211,77,.12); }
.aoo-war .battle span { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); box-sizing: border-box;
  width: max-content; max-width: 108px; padding: 3px 5px; border-radius: 3px; background: #0d1014e8;
  color: #f3ecd8; font-size: 13px; line-height: 1.15; }
.aoo-war .battle.won span { background: #20682c; color: #fff; }
.aoo-war .battle.on span { background: #ffd34d; color: #111; }
.aoo-war .orders { flex: 0 0 min(340px, 42%); box-sizing: border-box; overflow: auto; background: #f3ecd8;
  display: flex; flex-direction: column; gap: 10px;
  padding: 16px max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) 16px; }
.aoo-war h1 { margin: 0; font-size: 15px; color: #6d5a38; text-transform: uppercase; letter-spacing: .08em; }
.aoo-war h2 { margin: 0; font-size: 26px; line-height: 1.05; text-transform: uppercase; }
.aoo-war p { margin: 0; font-size: 15px; font-weight: 700; }
.aoo-war p.best { color: #20682c; }
.aoo-war .go { display: flex; gap: 8px; }
.aoo-war .go button { flex: 1; border: 2px solid #2b2418; background: none; }
.aoo-war .go button.main { flex: 2; min-height: 52px; font-size: 20px; border-color: #b3261e; background: #b3261e; color: #fff; }
.aoo-war h3 { margin: auto 0 0; padding-top: 8px; font-size: 14px; color: #6d5a38; text-transform: uppercase; }
.aoo-war .skirmishes { display: flex; flex-wrap: wrap; gap: 8px; }
.aoo-war .skirmishes button { border: 2px solid #b8965a; background: none; padding: 0 10px; font-size: 15px; }
.aoo-war .skirmishes button.on { background: #2b2418; border-color: #2b2418; color: #ffd34d; }
.aoo-war button.restart { border: 0; background: none; color: #6d5a38; font-size: 14px; text-decoration: underline; }
.aoo-war button.restart[hidden] { display: none; }
@media (orientation: portrait) {
  .aoo-war { flex-direction: column; }
  .aoo-war .orders { flex: 0 0 auto; max-height: 60%; padding-left: 16px; }
}
@media (max-height: 480px) {
  .aoo-war .orders { gap: 6px; padding-top: 10px; }
  .aoo-war h2 { font-size: 21px; }
}
`;

export interface WarMapOptions {
  campaign: CampaignDef;
  model: WarMapModel;
  /** A page of its own: battles fly in over it. */
  page?: boolean;
  onBack(): void;
  /** `fresh`: from the start, dropping any saved run. The map stays open; close it if you stay. */
  onPlay(mission: MissionEntry, fresh: boolean): void;
  /** A new random mission to offer, registered so its map can be found. */
  rollRandom(): MissionEntry;
  /** Clears the campaign's wins and runs; without it there's no such button. */
  onRestart?(): void;
}

export interface WarMap {
  close(): void;
  /** After a battle: what's won and what's running has changed. */
  setModel(model: WarMapModel): void;
  /** Shows a mission; a random one is passed whole. */
  pick(mission: string | MissionEntry): void;
  setInteractive(on: boolean): void;
  /** The picture as the camera flight needs it, and where the picked mission lies on it. */
  flightBoard(): {
    terrain: HTMLCanvasElement;
    annotated: HTMLCanvasElement;
    rect: DOMRect;
    /** Of the mission's top left corner, CSS pixels from the picture's. */
    origin: { x: number; y: number };
    /** CSS pixels per world unit. */
    scale: number;
  };
}

/** Opens the map over `host`. */
export function openWarMap(host: HTMLElement, opts: WarMapOptions): WarMap {
  injectStyle('aoo-war-css', CSS);
  const { campaign } = opts;
  let model = opts.model;
  let picked = entryOf(model.first)!;
  const wide = campaignBoard(campaign);
  let board: Board = wide;
  let box: Box = wide.view;

  function entryOf(id: string): MissionEntry | undefined {
    return [...model.battles, ...model.skirmishes].find((e) => e.id === id);
  }
  const mapOf = (id: string): MapDef => findMap(id)!;
  const inCampaign = (id: string) => campaign.missions.some((m) => m.id === id);

  const button = (label: string, className: string, run: () => void) => {
    const b = el('button', className, label);
    b.type = 'button';
    b.onclick = run;
    return b;
  };

  const root = el('div', `aoo-war${opts.page ? ' page' : ''}`);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', str(campaign.nameKey));
  const chart = el('div', 'chart');
  const canvas = el('canvas');
  const marks = el('div');
  const back = el('button', 'back');
  back.type = 'button';
  const goBack = () => {
    // From a skirmish's own map, first back to the campaign's.
    if (board === wide) opts.onBack();
    else pick((model.battles.find((b) => !b.won) ?? model.battles[0]!).id);
  };
  back.onclick = goBack;
  chart.append(canvas, marks, back);

  const orders = el('div', 'orders');
  const restart = button(str('warmap.restart'), 'restart', () => {
    if (window.confirm(str('warmap.restartConfirm'))) opts.onRestart?.();
  });
  const details = el('div');
  details.style.cssText = 'display:contents';
  const skirmishes = el('div', 'skirmishes');
  orders.append(
    el('h1', '', str(campaign.nameKey)),
    details,
    el('h3', '', str('warmap.skirmishes')),
    skirmishes,
    restart,
  );
  root.append(chart, orders);

  function pick(mission: string | MissionEntry): void {
    picked = typeof mission === 'string' ? (entryOf(mission) ?? picked) : mission;
    const next = inCampaign(picked.id) ? wide : soloBoard(mapOf(picked.id));
    const changed = next !== board;
    board = next;
    render();
    if (changed) draw();
  }

  function render(): void {
    const m = picked;
    back.textContent = str(board === wide ? 'hub.back' : 'warmap.back');
    skirmishes.replaceChildren(
      ...model.skirmishes.map((s) => {
        const b = button(s.won ? `${s.name} ✓` : s.name, s.id === m.id ? 'on' : '', () =>
          pick(s.id),
        );
        b.setAttribute('aria-pressed', String(s.id === m.id));
        return b;
      }),
      // Press again for another one.
      button(str('hub.btn.random'), entryOf(m.id) ? '' : 'on', () => pick(opts.rollRandom())),
    );
    const go = el('div', 'go');
    if (m.running) {
      go.append(
        button(str('title.continue'), 'main', () => opts.onPlay(m, false)),
        button(str('hub.btn.startOver'), '', () => {
          if (window.confirm(str('hub.newMissionConfirm', { mission: m.name })))
            opts.onPlay(m, true);
        }),
      );
    } else {
      const again = m.won && inCampaign(m.id);
      const label = str(again ? 'campaign.replay' : 'title.deploy');
      go.append(button(label, 'main', () => opts.onPlay(m, true)));
    }
    details.replaceChildren(
      el('h2', '', m.name),
      ...(m.date ? [el('p', '', m.date)] : []),
      ...(m.won && inCampaign(m.id) ? [el('p', 'best', str('warmap.won'))] : []),
      ...(m.best ? [el('p', '', str('warmap.best', { time: m.best }))] : []),
      go,
    );
    restart.hidden = !opts.onRestart || !model.battles.some((b) => b.won || b.running);
    renderMarks();
  }

  /** Names and outlines over the picture. */
  function renderMarks(): void {
    if (board !== wide) {
      marks.replaceChildren();
      return;
    }
    const px = chart.clientWidth / box.w;
    marks.replaceChildren(
      ...model.battles.map((m, i) => {
        const p = wide.patches[i]!;
        const on = m.id === picked.id;
        const b = button('', `battle${m.won ? ' won' : ''}${on ? ' on' : ''}`, () => pick(m.id));
        b.append(el('span', '', m.won ? `${m.name} ✓` : m.name));
        b.setAttribute('aria-pressed', String(on));
        b.style.left = `${(p.x - box.x) * px}px`;
        b.style.top = `${(p.y - box.y) * px}px`;
        b.style.width = `${p.w * px}px`;
        b.style.height = `${p.h * px}px`;
        return b;
      }),
      ...campaign.labels.map((l) => {
        const e = el('span', 'place', str(l.nameKey));
        e.style.left = `${(l.at[0] - box.x) * px}px`;
        e.style.top = `${(l.at[1] - box.y) * px}px`;
        return e;
      }),
    );
  }

  function draw(): void {
    const w = chart.clientWidth;
    const h = chart.clientHeight;
    if (!w || !h) return;
    box = fitBox(board.view, w / h);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    paintBoard(canvas, board, box);
    renderMarks();
  }

  // The HQ underneath mustn't hear any of it.
  for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchmove', 'touchend'] as const)
    root.addEventListener(type, (e) => e.stopPropagation());
  const onKey = (e: KeyboardEvent) => {
    if (root.inert) return;
    e.stopPropagation();
    if (e.key === 'Escape') goBack();
  };
  window.addEventListener('keydown', onKey, true);
  host.append(root);
  pick(picked.id);
  // Also draws the first time, and when the panel beside the map grows or shrinks.
  let drawn = '';
  const resized = new ResizeObserver(() => {
    const size = `${chart.clientWidth}x${chart.clientHeight}`;
    if (size === drawn) return;
    drawn = size;
    draw();
  });
  resized.observe(chart);

  return {
    close: () => {
      window.removeEventListener('keydown', onKey, true);
      resized.disconnect();
      root.remove();
    },
    setModel: (next) => {
      model = next;
      picked = entryOf(picked.id) ?? picked;
      render();
    },
    pick,
    setInteractive: (on) => {
      root.inert = !on;
    },
    flightBoard: () => {
      const size = `${chart.clientWidth}x${chart.clientHeight}`;
      if (size !== drawn) {
        drawn = size;
        draw();
      }
      const copy = () => {
        const c = el('canvas');
        c.width = canvas.width;
        c.height = canvas.height;
        c.getContext('2d')!.drawImage(canvas, 0, 0);
        return c;
      };
      const px = chart.clientWidth / box.w;
      const p = board.patches.find((x) => x.map.id === picked.id)!;
      return {
        terrain: copy(),
        annotated: copy(),
        rect: canvas.getBoundingClientRect(),
        origin: { x: (p.x - box.x) * px, y: (p.y - box.y) * px },
        scale: px / BLOCK_TUNING.cellSize,
      };
    },
  };
}
