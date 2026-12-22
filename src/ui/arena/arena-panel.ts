/**
 * (PHASE17) The dev arena's setup panel ([D142]): each side's preset and soldiers by role,
 * barriers switched on per half at fixed spots, GO / reset / speed, and a batch of headless fights for
 * win rates. Icons over words. Dev tool: placeholder look.
 */
import { ROLES } from '../../content/roles';
import { roleIconSvg } from '../../content/role-icons';
import { str } from '../../content/strings';
import {
  ARENA_MAX_PER_SIDE,
  ARENA_PRESETS,
  ARENA_TERRAINS,
  ARENA_WEATHER,
  type ArenaBatch,
  type ArenaConfig,
  type ArenaPiece,
  type ArenaPreset,
  type BarrierSides,
  BARRIER_SIDES,
  type ArenaState,
  type ArenaTerrain,
} from '../../gen/arena';
import type { BlockDef } from '../../gen/block';
import { ARENA_SCENARIOS, judgeScenario, type ArenaScenario } from '../../gen/arena-scenarios';
import type { RoleId } from '../../contracts/mission';
import { el, injectStyle } from '../dom';
import { autopilotTuningPanel } from '../autopilot-tuning';
import { CAMPAIGN_AUTOPILOT } from '../../content/tuning';
import { TUNING_CSS, TuningTab } from './tuning-tab';

/** (2026-12, [D202]) What the 🌡 draws: one side's danger, opportunity, or the edge between them. */
export type HeatMode = 'both' | 'danger' | 'opportunity' | 'edge';
export interface HeatView {
  side: 'left' | 'right';
  mode: HeatMode;
}
const HEAT_MODES: readonly HeatMode[] = ['both', 'danger', 'opportunity', 'edge'];

export interface ArenaPanelActions {
  change(cfg: ArenaConfig): void;
  go(): void;
  reset(): void;
  speed(x: number): void;
  /** Auto-repeat: after each fight, a fresh one starts by itself. */
  auto(on: boolean): void;
  batch(n: number): Promise<ArenaBatch>;
  /** (2026-12, [D202]) Debug: draw this side's battlefield field (danger, opportunity, spots). */
  heat(view: HeatView | null): void;
  /** (2026-12) The Tuning tab changed the AI's numbers: apply them to the running fight, save. */
  tune(cfg: ArenaConfig): void;
  /** (2026-12, [D209]) Arena maps to fight on: official ones and the owner's (from the editor). */
  maps(): { official: readonly BlockDef[]; mine: readonly BlockDef[] };
  /** (2026-12, [D209]) Opens the map in the editor: a built-in layout as a template, or a map. */
  editMap(what: { terrain: ArenaTerrain } | { map: BlockDef }): void;
}

/** Barrier buttons: an icon per kind ([D142]). */
const BARRIERS: readonly {
  kind: ArenaPiece['kind'];
  icon: string;
  key: Parameters<typeof str>[0];
}[] = [
  { kind: 'sandbags', icon: '🟫', key: 'arena.tool.sandbags' },
  { kind: 'crate', icon: '📦', key: 'arena.tool.crate' },
  { kind: 'fence', icon: '🚧', key: 'arena.tool.fence' },
  { kind: 'halfWall', icon: '🧱', key: 'arena.tool.halfWall' },
  { kind: 'rock', icon: '🪨', key: 'arena.tool.rock' },
  { kind: 'drum', icon: '🛢️', key: 'arena.tool.drum' },
];

/** What each side setting looks like on its button. */
const SIDE_MARK: Readonly<Record<BarrierSides, string>> = {
  none: '·',
  left: '◀',
  right: '▶',
  both: '◀▶',
};

const css = `
.aoo-arena { position: fixed; top: 0; right: 0; bottom: 0; width: 320px; overflow-y: auto;
  background: #161a1f; color: #e7e9ec; font: 13px/1.35 system-ui, sans-serif; padding: 10px;
  border-left: 1px solid #262c33; box-sizing: border-box; z-index: 20; }
@media (max-width: 719px) { .aoo-arena { top: auto; left: 0; width: auto; height: 45%;
  border-left: 0; border-top: 1px solid #262c33; } }
.aoo-arena nav { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-bottom: 8px; font-size: 12px; }
.aoo-arena nav a { color: #9cc7ff; text-decoration: none; }
.aoo-arena nav b { color: #ffd34d; }
.aoo-arena .side { border: 1px solid #2c333b; border-radius: 8px; padding: 6px; margin-bottom: 8px; }
.aoo-arena .side.left { border-color: #3b6fb6; }
.aoo-arena .side.right { border-color: #b64a3b; }
.aoo-arena .side header { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; }
.aoo-arena .side header { gap: 4px; }
.aoo-arena .side header button { white-space: nowrap; padding-left: 4px; padding-right: 4px; }
.aoo-arena .side header select { flex: none; }
.aoo-arena select { background: #20262d; color: inherit; border: 1px solid #39414a; border-radius: 6px;
  padding: 3px 6px; font: inherit; }
.aoo-arena .roles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
.aoo-arena .role { display: flex; align-items: center; gap: 2px; background: #1d2228; border-radius: 6px;
  padding: 2px 3px; }
.aoo-arena .role .n { min-width: 16px; text-align: center; font-weight: 700; }
.aoo-arena .role.zero { opacity: .45; }
.aoo-arena button { background: #20262d; color: inherit; border: 1px solid #39414a; border-radius: 6px;
  cursor: pointer; font: inherit; padding: 2px 6px; }
.aoo-arena .role button { padding: 0 5px; }
.aoo-arena .tools { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 8px; }
.aoo-arena .tools button { font-size: 18px; padding: 2px 6px; min-width: 52px; }
.aoo-arena .tools small { font-size: 11px; margin-left: 2px; }
.aoo-arena .tools button.on { border-color: #ffd34d; background: #2b2a1d; }
.aoo-arena .row { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; align-items: center; }
.aoo-arena .side header button.on { border-color: #ffd34d; background: #2b2a1d; }
.aoo-arena .row button.on { border-color: #ffd34d; background: #2b2a1d; }
.aoo-arena .go { background: #2f6b34; border-color: #4fa356; font-weight: 700; font-size: 15px; padding: 4px 14px; }
.aoo-arena .score { font-size: 18px; font-weight: 700; margin: 4px 0 8px; }
.aoo-arena .score .w { color: #ffd34d; }
.aoo-arena .batch { font-size: 13px; color: #c9d1d9; }
`;

export class ArenaPanel {
  private readonly root = el('div', 'aoo-arena');
  private cfg: ArenaConfig;
  private scoreEl = el('div', 'score');
  private tallyEl = el('div', 'batch');
  private autoOn = false;
  private batchEl = el('div', 'batch');
  /** The scenario last loaded (cleared once the setup is changed by hand). */
  private scenario: ArenaScenario | null = null;
  /** Whose battlefield field is drawn (a view setting, not part of the fight). */
  private heatView: HeatView | null = null;
  /** (2026-12) Setup (sides, ground, GO) or the Tuning tab (the AI's numbers, live). */
  private page: 'setup' | 'tuning' | 'autopilot' = 'setup';
  private readonly tuning = new TuningTab(
    () => this.cfg,
    (tune) => {
      if (tune) this.cfg.tune = tune;
      else delete this.cfg.tune;
      this.actions.tune(this.cfg);
      this.render();
    },
  );

  constructor(
    host: HTMLElement,
    initial: ArenaConfig,
    private readonly actions: ArenaPanelActions,
    private readonly links: readonly { label: string; href: string; here?: boolean }[],
  ) {
    injectStyle('aoo-arena', css + TUNING_CSS);
    this.cfg = structuredClone(initial);
    host.append(this.root);
    this.render();
  }

  get config(): ArenaConfig {
    return this.cfg;
  }

  /** The auto-repeat's running score (empty clears it). */
  showTally(t: { left: number; right: number; draws: number } | null): void {
    this.tallyEl.textContent = t
      ? str('arena.tally', { left: t.left, right: t.right, draws: t.draws })
      : '';
  }

  showState(s: ArenaState): void {
    const secs = (s.tick / 60).toFixed(1);
    const w =
      s.winner === 'left'
        ? ' <span class="w">🟦🏆</span>'
        : s.winner === 'right'
          ? ' <span class="w">🟥🏆</span>'
          : s.winner === 'draw'
            ? ' <span class="w">🤝</span>'
            : '';
    this.scoreEl.innerHTML = `🟦 ${s.left} : ${s.right} 🟥 · ${secs}s${w}`;
  }

  private render(): void {
    const r = this.root;
    r.replaceChildren();
    const nav = el('nav');
    for (const l of this.links) {
      if (l.here) nav.append(el('b', '', l.label));
      else {
        const a = el('a', '', l.label);
        a.href = l.href;
        nav.append(a);
      }
    }
    r.append(nav);
    const pages = el('div', 'tabs top');
    for (const pg of ['setup', 'tuning', 'autopilot'] as const) {
      const b = el('button', pg === this.page ? 'on' : '', str(`arena.page.${pg}`));
      b.onclick = () => {
        this.page = pg;
        this.render();
      };
      pages.append(b);
    }
    r.append(pages);
    if (this.page === 'autopilot') {
      r.append(
        this.heatRow(),
        autopilotTuningPanel(
          this.cfg.autopilot ?? CAMPAIGN_AUTOPILOT,
          (tuning) => {
            this.cfg.autopilot = tuning;
            this.actions.tune(this.cfg);
          },
          true,
        ),
        this.playRow(),
        this.scoreEl,
        this.tallyEl,
      );
      this.batchRow(r);
      return;
    }
    if (this.page === 'tuning') {
      // The fight keeps running and drawing (🌡 too): GO, speed and the score stay at hand.
      r.append(this.heatRow(), this.tuning.render(), this.playRow(), this.scoreEl, this.tallyEl);
      this.batchRow(r);
      return;
    }
    r.append(this.scenarioRow(), this.side('left'), this.side('right'));

    // Barriers ([D142]): each kind at its fixed spots, off / left / right / both halves.
    const tools = el('div', 'tools');
    const sideButton = (
      icon: string,
      label: string,
      cur: BarrierSides,
      set: (next: BarrierSides) => void,
    ) => {
      const btn = el('button', cur === 'none' ? '' : 'on');
      btn.innerHTML = `${icon}<small>${SIDE_MARK[cur]}</small>`;
      btn.title = `${label}: ${str(`arena.sides.${cur}`)}`;
      btn.setAttribute('aria-label', btn.title);
      btn.onclick = () => {
        const next = BARRIER_SIDES[(BARRIER_SIDES.indexOf(cur) + 1) % BARRIER_SIDES.length]!;
        set(next);
        this.changed();
        this.render();
      };
      tools.append(btn);
    };
    for (const b of BARRIERS) {
      sideButton(b.icon, str(b.key), this.cfg.barriers[b.kind] ?? 'none', (next) => {
        if (next === 'none') delete this.cfg.barriers[b.kind];
        else this.cfg.barriers[b.kind] = next;
      });
    }
    sideButton('🏠', str('arena.weather.roof'), this.cfg.roof ?? 'none', (next) => {
      this.cfg.roof = next;
    });
    sideButton('💣', str('arena.mines'), this.cfg.mines ?? 'none', (next) => {
      if (next === 'none') delete this.cfg.mines;
      else this.cfg.mines = next;
    });
    // (2026-12, [D209]) Built-in layouts, then arena maps: official ones, yours, or the one the
    // editor's Play sent here (not saved).
    const terrain = el('select');
    const opt = (value: string, label: string, into: HTMLElement = terrain) => {
      const option = el('option', '', label);
      option.value = value;
      into.append(option);
    };
    for (const kind of ARENA_TERRAINS) opt(kind, str(`arena.terrain.${kind}`));
    const { official, mine } = this.actions.maps();
    const docs = new Map<string, BlockDef>();
    const group = (label: string, list: readonly BlockDef[], prefix: string) => {
      if (!list.length) return;
      const g = el('optgroup');
      g.label = label;
      for (const d of list) {
        docs.set(prefix + d.id, d);
        opt(prefix + d.id, d.name || d.id, g);
      }
      terrain.append(g);
    };
    group(str('arena.maps.official'), official, 'official:');
    group(str('arena.maps.mine'), mine, 'mine:');
    const cur = this.cfg.map;
    const same = (d: BlockDef) =>
      !!cur && d.id === cur.id && JSON.stringify(d) === JSON.stringify(cur);
    let value: string = this.cfg.terrain ?? 'open';
    if (cur) {
      const found = [...docs].find(([, d]) => same(d));
      if (found) value = found[0];
      else {
        value = 'draft';
        docs.set('draft', cur);
        opt('draft', str('arena.maps.draft', { name: cur.name || cur.id }));
      }
    }
    terrain.value = value;
    terrain.onchange = () => {
      const doc = docs.get(terrain.value);
      if (doc) {
        this.cfg.map = structuredClone(doc);
        delete this.cfg.terrain;
      } else {
        delete this.cfg.map;
        const kind = ARENA_TERRAINS.find((k) => k === terrain.value);
        if (!kind || kind === 'open') delete this.cfg.terrain;
        else this.cfg.terrain = kind;
      }
      this.changed();
    };
    const edit = el('button', 'edit-map', '✏️');
    edit.title = str('arena.maps.edit');
    edit.onclick = () =>
      this.actions.editMap(
        this.cfg.map ? { map: this.cfg.map } : { terrain: this.cfg.terrain ?? 'open' },
      );
    const size = el('select');
    for (const kind of ['small', 'large'] as const) {
      const option = el('option', '', str(`arena.size.${kind}`));
      option.value = kind;
      size.append(option);
    }
    size.value = this.cfg.size ?? 'small';
    size.onchange = () => {
      if (size.value === 'large') this.cfg.size = 'large';
      else delete this.cfg.size;
      this.changed();
    };
    size.disabled = !!this.cfg.map; // a drawn map has its own size
    const groundRow = el('div', 'row ground');
    groundRow.append(terrain, size, edit);
    const weather = el('select');
    for (const kind of ARENA_WEATHER) {
      const option = el('option', '', str(`arena.weather.${kind}`));
      option.value = kind;
      weather.append(option);
    }
    weather.value = this.cfg.weather ?? 'clear';
    weather.onchange = () => {
      this.cfg.weather = ARENA_WEATHER.find((kind) => kind === weather.value);
      this.changed();
    };
    const weatherRow = el('label', 'row', str('arena.weather'));
    weatherRow.append(weather);
    r.append(tools, groundRow, weatherRow);
    const groundOptions = el('div', 'row');
    const water = el('select');
    for (const kind of ['none', 'liquid', 'frozen'] as const) {
      const option = el('option', '', str(`arena.water.${kind}`));
      option.value = kind;
      water.append(option);
    }
    water.value = this.cfg.water ?? 'none';
    water.onchange = () => {
      this.cfg.water =
        water.value === 'liquid' || water.value === 'frozen' ? water.value : undefined;
      this.changed();
    };
    const waterLabel = el('label');
    waterLabel.append(str('arena.water'), ' ', water);
    groundOptions.append(waterLabel);
    r.append(groundOptions);

    r.append(this.playRow(), this.scoreEl, this.tallyEl);
    this.batchRow(r);
  }

  /** (2026-12) On the Tuning tab: each side's 🌡, to see what the numbers do. */
  private heatRow(): HTMLElement {
    const row = el('div', 'row');
    for (const which of ['left', 'right'] as const) row.append(this.heatButton(which, true));
    return row;
  }

  private playRow(): HTMLElement {
    const row = el('div', 'row');
    const go = el('button', 'go', '▶ GO');
    go.onclick = () => this.actions.go();
    const reset = el('button', '', '↺');
    reset.title = str('arena.reset');
    reset.onclick = () => this.actions.reset();
    const auto = el('button', this.autoOn ? 'on' : '', '🔁');
    auto.title = str('arena.auto');
    auto.onclick = () => {
      this.autoOn = !this.autoOn;
      this.actions.auto(this.autoOn);
      this.render();
    };
    row.append(go, reset, auto);
    for (const x of [1, 2, 4]) {
      const b = el('button', '', `×${x}`);
      b.onclick = () => this.actions.speed(x);
      row.append(b);
    }
    return row;
  }

  private batchRow(r: HTMLElement): void {
    const brow = el('div', 'row');
    const batch = el('button', '', `🎲 ×20`);
    batch.title = str('arena.batch');
    batch.onclick = async () => {
      this.batchEl.textContent = '…';
      const b = await this.actions.batch(20);
      const sc = this.scenario;
      const ok = sc ? judgeScenario(sc, b.left / b.runs, b.right / b.runs, new Map()) : null;
      this.batchEl.textContent =
        str('arena.batchResult', {
          left: b.left,
          right: b.right,
          draws: b.draws,
          secs: b.meanSeconds.toFixed(1),
          left2: b.meanSurvivors.toFixed(1),
        }) + (ok === null ? '' : ok ? ' ✓' : ' ✗');
    };
    brow.append(batch, this.batchEl);
    r.append(brow);
  }

  /** A hand-made change: the setup is no longer the scenario it was loaded from. */
  private changed(): void {
    this.scenario = null;
    this.actions.change(this.cfg);
  }

  /** Load a ready-made test ([D142]): what should happen, and the setup for it. */
  private scenarioRow(): HTMLElement {
    const box = el('div', 'row');
    const sel = el('select');
    const none = el('option', '', str('arena.scenario'));
    none.value = '';
    sel.append(none);
    for (const sc of ARENA_SCENARIOS) {
      const o = el('option', '', sc.title);
      o.value = sc.id;
      sel.append(o);
    }
    sel.value = this.scenario?.id ?? '';
    sel.style.maxWidth = '100%';
    sel.onchange = () => {
      const sc = ARENA_SCENARIOS.find((x) => x.id === sel.value);
      if (!sc) return;
      const autopilot = this.cfg.autopilot;
      this.cfg = { ...structuredClone(sc.cfg), autopilot };
      this.actions.change(this.cfg);
      this.scenario = sc;
      this.batchEl.textContent = '';
      this.render();
    };
    box.append(sel);
    return box;
  }

  private side(which: 'left' | 'right'): HTMLElement {
    const s = this.cfg[which];
    const box = el('div', `side ${which}`);
    const head = el('header');
    head.append(el('span', '', which === 'left' ? '🟦' : '🟥'));
    const sel = el('select');
    for (const p of ARENA_PRESETS) {
      const o = el('option', '', str(`arena.preset.${p}` as Parameters<typeof str>[0]));
      o.value = p;
      if (p === s.preset) o.selected = true;
      sel.append(o);
    }
    sel.onchange = () => {
      s.preset = sel.value as ArenaPreset;
      this.changed();
    };
    head.append(sel);
    // (Prototype) Squad tactics on for this side ([Q73]).
    const tacOn = s.tactics ?? true;
    const tac = el('button', tacOn ? 'on' : '', tacOn ? '🧠 tactics' : '🧠 old AI');
    tac.title = str('arena.tactics');
    tac.onclick = () => {
      s.tactics = !tacOn;
      this.changed();
      this.render();
    };
    head.append(tac);
    const dug = el('button', s.dugIn ? 'on' : '', '⛺');
    dug.title = str('arena.dugIn');
    dug.onclick = () => {
      s.dugIn = !s.dugIn;
      this.changed();
      this.render();
    };
    head.append(dug);
    head.append(this.heatButton(which));
    if (which === 'right') {
      // Mirror match-ups in one tap: Red gets Blue's troops (its own preset and brain stay).
      const copy = el('button', '', '=🟦');
      copy.title = str('arena.copyBlue');
      copy.onclick = () => {
        s.units = { ...this.cfg.left.units };
        this.changed();
        this.render();
      };
      head.append(copy);
    }
    box.append(head);
    const grid = el('div', 'roles');
    const total = () => ROLES.reduce((n, x) => n + (s.units[x.id] ?? 0), 0);
    for (const role of ROLES) {
      const n = s.units[role.id] ?? 0;
      const cell = el('div', `role${n ? '' : ' zero'}`);
      cell.title = str(role.nameKey);
      const icon = el('span');
      icon.innerHTML = roleIconSvg(role.id, 20);
      const minus = el('button', '', '−');
      const plus = el('button', '', '+');
      const set = (v: number) => {
        const id: RoleId = role.id;
        const next = Math.max(0, Math.min(v, n + ARENA_MAX_PER_SIDE - total()));
        if (next === 0) delete s.units[id];
        else s.units[id] = next;
        this.changed();
        this.render();
      };
      minus.onclick = () => set(n - 1);
      plus.onclick = () => set(n + 1);
      cell.append(icon, minus, el('span', 'n', String(n)), plus);
      grid.append(cell);
    }
    box.append(grid);
    return box;
  }

  /**
   * (2026-12, [D202]) A side's field: red and blue stripes (danger, opportunity), rings on spots.
   * Each tap: both → danger → opportunity → edge → off.
   */
  private heatButton(which: 'left' | 'right', tagged = false): HTMLElement {
    const shown = this.heatView?.side === which ? this.heatView.mode : null;
    const heat = el(
      'button',
      shown ? 'on' : '',
      `${tagged ? (which === 'left' ? '🟦' : '🟥') : ''}🌡 ${str(shown ? `arena.heat.${shown}` : 'arena.heat.off')}`,
    );
    heat.title = str('arena.heat');
    heat.onclick = () => {
      const next = shown ? HEAT_MODES[HEAT_MODES.indexOf(shown) + 1] : 'both';
      this.heatView = next ? { side: which, mode: next } : null;
      this.actions.heat(this.heatView);
      this.render();
    };
    return heat;
  }

  destroy(): void {
    this.root.remove();
  }
}
