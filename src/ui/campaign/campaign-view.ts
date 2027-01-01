/**
 * The campaign map: the world board with the levels you hold, the ones you
 * can attack and the ones still locked. Pick a level, see what's in it, attack. Placeholder look.
 */
import { flagCanvas } from '../flags/flag';
import { BLOCK_CELLS } from '../../content/ground';
import { str, strDynamic } from '../../content/strings';
import type { WeatherKind } from '../../sim/world/map';
import { orientedSlot } from '../../gen/grow';
import type { orientBlock } from '../../gen/transform';
import { BLOCK_SETS, type BlockSet, type LevelTag, type RoleCounts } from '../../gen/campaign';
import type { GeneratedWorld, WorldLevel } from '../../gen/world';
import { rosterKey } from '../../content/loadouts';
import type { RosterKey } from '../../contracts/mission';
import { roleDef } from '../../content/roles';
import { roleIconSvg } from '../../content/role-icons';
import { DIFFICULTIES, DIFFICULTY, type Difficulty } from '../../content/difficulty';
import type { RoleId } from '../../contracts/mission';
import { el, injectStyle } from '../dom';
import { kitLine } from '../loadout/loadout-model';
import {
  drawBoardGround,
  displayOwner,
  levelAnchors,
  levelOverlay,
  type Rgba,
} from '../worldmap/map-draw';

const WEATHER_ICONS = {
  clear: '☀️',
  fog: '≋',
  rain: '🌧️',
  thunderstorm: '⛈️',
  snow: '🌨️',
} as const;

export interface CampaignViewModel {
  autopilot?: boolean;
  weather: readonly { kind?: WeatherKind; ice?: boolean }[];
  world: GeneratedWorld;
  taken: readonly number[];
  /** Taken levels that can be played again. */
  replayable: readonly number[];
  /** Co-op guest: what to play is the host's to pick. */
  guest: boolean;
  attackable: readonly number[];
  hq: number;
  won: boolean;
  /** How far the enemy's funds have grown toward full (0–1). */
  strength: number;
  /** The level being fought, or null. */
  active: number | null;
  /** Co-op guest before the first attack: the loadouts are the host's to pick. */
  loadoutsShut: boolean;
  /** What carries into the next level. */
  carry: { money: number; income: number; reserves: RoleCounts; roles: readonly RoleId[] };
  /** Each level's tags. */
  tags: readonly (readonly LevelTag[])[];
  /** The campaign's difficulty, and whether it can still change. */
  difficulty: Difficulty;
  difficultyOpen: boolean;
  /**
   * Which blocks the world is made from; `mine`: how many of your saved blocks
   * it could use; `warnings`: strings.ts keys for what the set lacks.
   */
  blocks: { set: BlockSet; mine: number; warnings: readonly string[] };
}

export interface CampaignViewActions {
  setAutopilot?(enabled: boolean): void;
  /** A level at this campaign's budget: the budget, its map and how many enemies it holds. */
  levelInfo(index: number): { budget: number; enemies: number };
  attack(index: number): void;
  /** A taken level as a skirmish: the campaign doesn't change. */
  replay(index: number): void;
  /** From the start, on the same map. */
  restartCampaign(): void;
  /** On a new random map. */
  newCampaign(): void;
  menu(): void;
  /** Before the first attack only. */
  setDifficulty(d: Difficulty): void;
  /** Before the first attack only: a new world from the same seed. */
  setBlockSet(set: BlockSet): void;
  /** Pick the classes' loadouts; only a look once the campaign has started. */
  /** `at`: the class or vehicle to show first. */
  openLoadouts(at?: RosterKey): void;
}

const css = `
.aoo-cp .warn { color: #f0b37e; font-size: 12px; margin: 2px 0 6px; }
.aoo-cp { position: fixed; inset: 0; font: 14px/1.4 system-ui, sans-serif;
  color: #e7e9ec; background: #0d1014; }
.aoo-cp .stage { position: absolute; inset: 0; overflow: auto; }
.aoo-cp canvas.board { display: block; cursor: pointer; margin: 0 auto; }
.aoo-cp .campaign-toolbar { position: absolute; top: max(12px, env(safe-area-inset-top));
  right: 16px; display: flex; align-items: center; gap: 8px; }
.aoo-cp .level-actions { position: absolute; display: flex; align-items: center; gap: 6px;
  transform: translate(-50%, -100%); }
.aoo-cp .level-actions button, .aoo-cp .campaign-toolbar button { width: auto; margin: 0; }
.aoo-cp .level-actions button.info { min-width: 44px; min-height: 44px; font-size: 20px; }
.aoo-cp .autopilot { display: flex; align-items: center; gap: 5px; min-height: 44px;
  padding: 0 8px; border-radius: 6px; background: #161a1f; cursor: pointer; }
.aoo-cp aside { position: absolute; right: 16px; top: 68px; width: min(344px, calc(100% - 32px));
  max-height: calc(100% - 84px); overflow: auto; box-sizing: border-box; padding: 16px;
  background: #161a1f; border: 1px solid #39414a; border-radius: 10px;
  box-shadow: 0 8px 25px #0009; }
.aoo-cp aside h2 { margin-top: 0; }
.aoo-cp aside button.close { float: right; width: auto; margin: 0 0 6px 6px; }
.aoo-cp .legend { display: grid; grid-template-columns: auto 1fr; gap: 8px 10px;
  align-items: center; margin: 12px 0; }
.aoo-cp .legend dd { font-weight: normal; }
.aoo-cp .loading { position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%);
  background: #161a1f; padding: 8px 14px; border-radius: 6px; white-space: nowrap; }
.aoo-cp h1 { margin: 0 0 8px; font-size: 26px; color: #ffd34d; letter-spacing: .03em; }
.aoo-cp .diff { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin: 8px 0; }
.aoo-cp .diff .k { color: #9aa3ad; margin-right: 4px; }
.aoo-cp .diff button { padding: 4px 10px; border-radius: 6px; border: 1px solid #39414a;
  background: #20262d; color: #e7e9ec; cursor: pointer; font: inherit; }
.aoo-cp .diff button.on { border-color: #ffd34d; color: #ffd34d; }
.aoo-cp h2 { margin: 16px 0 6px; font-size: 17px; }
.aoo-cp .strip { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 10px; }
.aoo-cp .chip { background: #20262d; border: 1px solid #343c46; border-radius: 14px; padding: 2px 9px;
  font-weight: 700; font-size: 14px; white-space: nowrap; }
.aoo-cp .rolebar { display: flex; flex-wrap: wrap; gap: 5px; margin: 4px 0 10px; }
.aoo-cp .rolebar button.role { display: flex; width: auto; margin: 0; padding: 4px 6px; gap: 3px;
  align-items: center; font-size: 12px; color: inherit; }
.aoo-cp .rolebar .n { font-size: 11px; }
.aoo-cp p { margin: 6px 0; color: #b4c0cc; }
.aoo-cp .won { color: #8be28b; font-weight: 700; }
.aoo-cp dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 12px; margin: 6px 0 10px; }
.aoo-cp dt { color: #8b95a1; }
.aoo-cp dd { margin: 0; font-weight: 600; }
.aoo-cp .locked { color: #8b95a1; }
.aoo-cp .open { color: #ffd34d; }
.aoo-cp .done { color: #7fb6ff; }
.aoo-cp button { display: block; width: 100%; margin: 6px 0; font: 600 15px system-ui, sans-serif;
  color: #e7e9ec; background: #232930; border: 1px solid #343c46; border-radius: 6px; padding: 9px; cursor: pointer; }
.aoo-cp button:hover { background: #2c343d; }
.aoo-cp button.go { color: #10140f; background: #ffd34d; border: 0; font-size: 18px; padding: 10px 15px; }
.aoo-cp button.confirm { background: #a33a2c; }
.aoo-cp .foot { margin-top: 18px; border-top: 1px solid #262c33; padding-top: 10px; }
`;

export class CampaignView {
  private readonly root = el('div', 'aoo-cp');
  private readonly stage = el('div', 'stage');
  private readonly board = el('canvas', 'board');
  private readonly side = el('aside');
  private readonly actionsBar = el('div', 'level-actions');
  private readonly toolbar = el('div', 'campaign-toolbar');
  private readonly loading = el('div', 'loading', str('loading.level'));
  private readonly terrain = el('canvas');
  private panel: 'campaign' | 'level' | null = null;
  private anchors: [number, number][] = [];
  private m: CampaignViewModel | null = null;
  private oriented: ReturnType<typeof orientBlock>[][] = [];
  private selected: number | null = null;
  private disp: Int16Array = new Int16Array(0);
  private px = 4;
  private readonly pad = 12;

  constructor(
    host: HTMLElement,
    private readonly actions: CampaignViewActions,
  ) {
    injectStyle('aoo-campaign-css', css);
    this.stage.append(this.board);
    this.loading.hidden = true;
    this.loading.setAttribute('role', 'status');
    this.side.hidden = true;
    this.root.append(this.stage, this.actionsBar, this.toolbar, this.side, this.loading);
    this.stage.addEventListener('scroll', () => this.positionActions(), { passive: true });
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.root.inert) this.togglePanel(null);
    });
    host.append(this.root);
    this.board.addEventListener('click', (e) => {
      const lv = this.levelAt(e);
      if (lv) this.select(lv.index);
    });
    window.addEventListener('resize', () => {
      this.draw();
      this.positionActions();
    });
  }

  setInteractive(enabled: boolean): void {
    this.root.inert = !enabled;
    if (!enabled && this.panel) this.togglePanel(null);
  }

  setLoading(loading: boolean): void {
    this.loading.hidden = !loading;
  }

  /** Snapshot the board in viewport coordinates, including its current scroll position. */
  captureBoard(): {
    annotated: HTMLCanvasElement;
    terrain: HTMLCanvasElement;
    rect: DOMRect;
    px: number;
    pad: number;
  } {
    const copy = (source: HTMLCanvasElement) => {
      const image = el('canvas');
      image.width = source.width;
      image.height = source.height;
      image.getContext('2d')!.drawImage(source, 0, 0);
      return image;
    };
    return {
      terrain: copy(this.terrain),
      annotated: copy(this.board),
      rect: this.board.getBoundingClientRect(),
      px: this.px,
      pad: this.pad,
    };
  }

  show(m: CampaignViewModel, keepScroll = false): void {
    this.m = m;
    this.oriented = m.world.grid.map((row) => row.map(orientedSlot));
    this.disp = displayOwner(m.world.owner, m.world.tiles.w, m.world.tiles.h);
    this.anchors = levelAnchors(m.world.owner, m.world.tiles.w, m.world.levels.length);
    this.selected = m.active ?? m.attackable[0] ?? m.taken[m.taken.length - 1] ?? null;
    this.draw();
    this.renderControls();
    if (!keepScroll) this.scrollToSelected();
    this.positionActions();
  }

  private select(index: number): void {
    this.selected = index;
    this.draw();
    this.renderControls();
    this.positionActions();
  }

  private scrollToSelected(): void {
    const lv = this.selected !== null ? this.m?.world.levels[this.selected] : undefined;
    if (!lv) return;
    const mid = this.pad + (this.anchors[lv.index]![0] + 0.5) * this.px;
    this.stage.scrollTop = Math.max(0, mid - this.stage.clientHeight / 2);
  }

  private levelAt(e: MouseEvent): WorldLevel | undefined {
    const m = this.m;
    if (!m) return undefined;
    const w = m.world;
    const r = this.board.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left - this.pad) / this.px);
    const y = Math.floor((e.clientY - r.top - this.pad) / this.px);
    if (x < 0 || y < 0 || x >= w.tiles.w || y >= w.tiles.h) return undefined;
    const lv = this.disp[y * w.tiles.w + x]!;
    return lv >= 0 ? w.levels[lv] : undefined;
  }

  private draw(): void {
    const m = this.m;
    if (!m || !this.stage.clientWidth) return;
    const w = m.world;
    const cells = { x: w.cols * BLOCK_CELLS, y: w.rows * BLOCK_CELLS };
    // Fit the width on phones and show a front of levels at a time on wide screens.
    const band = 9 * BLOCK_CELLS;
    const fitW = Math.floor((this.stage.clientWidth - 2 * this.pad - 14) / cells.x);
    const fitH = Math.floor(this.stage.clientHeight / band);
    this.px = Math.max(2, Math.min(fitW, fitH));
    const p = this.px;
    const width = cells.x * p + 2 * this.pad;
    const height = cells.y * p + 2 * this.pad;
    const c = this.board;
    c.style.width = `${width}px`;
    c.style.height = `${height}px`;
    // The board extends far beyond the viewport, and the zoom temporarily copies it.
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(3_000_000 / (width * height)));
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.translate(this.pad, this.pad);
    drawBoardGround(ctx, this.oriented, p);
    this.terrain.width = c.width;
    this.terrain.height = c.height;
    this.terrain.getContext('2d')!.drawImage(c, 0, 0);
    // Levels: taken tinted blue, attackable outlined yellow, locked dimmed, the HQ red.
    const overlay = levelOverlay(this.disp, w.tiles.w, w.tiles.h, (lv) => {
      const taken = m.taken.includes(lv);
      const open = m.attackable.includes(lv);
      const sel = lv === this.selected;
      const fill: Rgba | null = taken
        ? [70, 150, 255, 80]
        : open
          ? sel
            ? [255, 211, 77, 60]
            : null
          : [6, 8, 11, 140];
      const edge: Rgba = sel
        ? [255, 255, 255, 255]
        : open
          ? [255, 211, 77, 255]
          : lv === m.hq
            ? [255, 90, 74, 255]
            : [0, 0, 0, 160];
      return { fill, edge };
    });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(overlay, 0, 0, w.tiles.w * p, w.tiles.h * p);
    // Ways in: crossings from ground you hold into levels you can attack.
    const held = (lv: number) => lv === -1 || m.taken.includes(lv);
    for (const c of w.crossings) {
      const into =
        held(c.a) && m.attackable.includes(c.b)
          ? c.b
          : held(c.b) && m.attackable.includes(c.a)
            ? c.a
            : -2;
      if (into === -2) continue;
      const x = ((c.atA[1] + c.atB[1]) / 2 + 0.5) * p;
      const y = ((c.atA[0] + c.atB[0]) / 2 + 0.5) * p;
      ctx.fillStyle = '#5be37d';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(4, 1.6 * p), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (const lv of w.levels) {
      const [ay, ax] = this.anchors[lv.index]!;
      const markers = this.markers(lv)
        .map(({ icon }) => icon)
        .join(' ');
      const label = `${lv.index + 1}  ${markers}`;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      const width = ctx.measureText(label).width + 14;
      const x = (ax + 0.5) * p;
      const y = (ay + 0.5) * p;
      ctx.fillStyle = '#0d1014e8';
      ctx.fillRect(x - width / 2, y - 12, width, 24);
      ctx.fillStyle = lv.index === this.selected ? '#ffd34d' : '#e7e9ec';
      ctx.fillText(label, x, y);
      if (m.taken.includes(lv.index)) ctx.drawImage(this.banner, x - 15, y - 33, 30, 20);
    }
  }

  private readonly banner = flagCanvas();
  private markers(lv: WorldLevel): { icon: string; label: string }[] {
    const m = this.m!;
    const taken = m.taken.includes(lv.index);
    const active = m.active === lv.index;
    const open = m.attackable.includes(lv.index);
    const icon = taken ? '✓' : active ? '⏳' : open ? '⚔' : '🔒';
    const status =
      m.active !== null && !active && !taken
        ? str('campaign.status.busy', { n: m.active + 1 })
        : str(
            taken
              ? 'campaign.status.taken'
              : active
                ? 'campaign.status.active'
                : open
                  ? 'campaign.status.open'
                  : 'campaign.status.locked',
          );
    const markers = [{ icon, label: status }];
    if (lv.index === m.hq) markers.push({ icon: '⚑', label: str('campaign.label.hq') });
    const conditions = m.weather[lv.index];
    const weather = conditions?.kind ?? 'clear';
    markers.push({ icon: WEATHER_ICONS[weather], label: str(`campaign.${weather}`) });
    if (conditions?.ice) markers.push({ icon: '🧊', label: str('campaign.ice') });
    for (const tag of m.tags[lv.index] ?? []) {
      if (tag.kind === 'tech') continue; // they buy nothing yet: don't promise anything
      markers.push({ icon: tagIcon(tag), label: tagText(tag) });
    }
    return markers;
  }

  private togglePanel(panel: typeof this.panel): void {
    this.panel = this.panel === panel ? null : panel;
    this.renderControls();
    this.positionActions();
  }

  private positionActions(): void {
    if (this.selected === null) return;
    const [y, x] = this.anchors[this.selected]!;
    const rect = this.board.getBoundingClientRect();
    const anchorX = rect.left + this.pad + (x + 0.5) * this.px;
    const anchorY = rect.top + this.pad + (y + 0.5) * this.px;
    const inView = anchorY >= 0 && anchorY <= this.stage.clientHeight;
    this.actionsBar.style.visibility = inView ? 'visible' : 'hidden';
    const half = this.actionsBar.offsetWidth / 2 + 8;
    this.actionsBar.style.left = `${Math.max(half, Math.min(this.stage.clientWidth - half, anchorX))}px`;
    this.actionsBar.style.top = `${Math.max(52, anchorY - 17)}px`;
  }

  private renderControls(): void {
    const m = this.m;
    if (!m) return;
    this.toolbar.replaceChildren();
    this.actionsBar.replaceChildren();
    this.side.replaceChildren();
    this.side.hidden = !this.panel;
    if (m.won) this.toolbar.append(el('span', 'chip won', str('campaign.won')));
    const settings = el('button', '', str('campaign.optionsButton'));
    settings.setAttribute('aria-label', str('campaign.options'));
    settings.setAttribute('aria-expanded', String(this.panel === 'campaign'));
    settings.onclick = () => {
      this.togglePanel('campaign');
      this.toolbar.querySelector('button')?.focus({ preventScroll: true });
    };
    this.toolbar.append(settings);
    const kits = el('button', '', str('campaign.loadouts'));
    kits.dataset['action'] = 'loadouts';
    kits.disabled = m.loadoutsShut;
    kits.onclick = () => this.actions.openLoadouts();
    this.toolbar.append(kits);

    const lv = this.selected !== null ? m.world.levels[this.selected] : undefined;
    if (lv) {
      if (m.attackable.includes(lv.index)) {
        const go = el(
          'button',
          'go',
          str(
            m.autopilot
              ? 'campaign.startAutopilot'
              : m.active === lv.index
                ? 'campaign.resume'
                : 'campaign.attack',
          ),
        );
        go.onclick = () => this.actions.attack(lv.index);
        this.actionsBar.append(go);
        if (m.autopilot !== undefined) {
          const label = el('label', 'autopilot');
          const checkbox = el('input');
          checkbox.type = 'checkbox';
          checkbox.checked = m.autopilot;
          checkbox.onchange = () => {
            this.actions.setAutopilot?.(checkbox.checked);
            this.actionsBar.querySelector('input')?.focus({ preventScroll: true });
          };
          label.append(checkbox, str('campaign.autopilot'));
          this.actionsBar.append(label);
        }
      }
      if (m.replayable.includes(lv.index) && !m.guest) {
        const again = el('button', '', str('campaign.replay'));
        again.onclick = () => this.actions.replay(lv.index);
        this.actionsBar.append(again);
      }
      const info = el('button', 'info', 'ℹ');
      info.setAttribute('aria-label', str('campaign.levelInfo'));
      info.setAttribute('aria-expanded', String(this.panel === 'level'));
      info.onclick = () => {
        this.togglePanel('level');
        this.actionsBar.querySelector<HTMLButtonElement>('.info')?.focus({ preventScroll: true });
      };
      this.actionsBar.append(info);
    }

    if (this.panel) {
      const close = el('button', 'close', '×');
      close.setAttribute('aria-label', str('campaign.close'));
      close.onclick = () => {
        const panel = this.panel;
        this.togglePanel(null);
        const opener =
          panel === 'level'
            ? this.actionsBar.querySelector<HTMLButtonElement>('.info')
            : this.toolbar.querySelector('button');
        opener?.focus({ preventScroll: true });
      };
      this.side.append(close);
    }
    if (this.panel === 'campaign') this.renderCampaign(m);
    else if (this.panel === 'level' && lv) this.renderLevel(lv);
  }

  private renderLevel(lv: WorldLevel): void {
    this.side.append(el('h2', '', str('campaign.level', { n: lv.index + 1 })));
    const legend = el('dl', 'legend');
    for (const { icon, label } of this.markers(lv))
      legend.append(el('dt', '', icon), el('dd', '', label));
    this.side.append(legend);
    const climate = el('dl');
    climate.append(
      el('dt', '', str('campaign.climate')),
      el('dd', '', str(`campaign.climate.${lv.climate}`)),
    );
    this.side.append(climate);
    if (this.m!.taken.includes(lv.index)) return;
    const info = this.actions.levelInfo(lv.index);
    const facts = el('dl');
    for (const [label, value] of [
      [str('campaign.enemies'), String(info.enemies)],
      [str('campaign.budget'), String(info.budget)],
      [str('campaign.size'), str('campaign.sizeValue', { blocks: lv.blocks })],
    ])
      facts.append(el('dt', '', label), el('dd', '', value));
    this.side.append(facts);
  }

  private renderCampaign(m: CampaignViewModel): void {
    const box = this.side;
    box.append(el('h1', '', str('campaign.title')));
    if (m.won) box.append(el('p', 'won', str('campaign.won')));
    // Icons over words: hover for what each means.
    const strip = el('div', 'strip');
    const chip = (icon: string, v: string, tip: string) => {
      const c = el('span', 'chip', `${icon} ${v}`);
      c.title = tip;
      strip.append(c);
    };
    chip('🏴', String(m.taken.length), str('campaign.taken'));
    chip('💰', `$${m.carry.money}`, str('campaign.money'));
    chip('📈', `$${m.carry.income}/s`, str('campaign.income'));
    chip('⚔️', `${Math.round(m.strength * 100)}%`, str('campaign.strength'));
    box.append(strip);

    // Who you can deploy, and how many wait in reserve. Tap for the loadouts.
    const roles = el('div', 'rolebar');
    for (const id of m.carry.roles) {
      const n = m.carry.reserves[rosterKey(id)];
      const b = el('button', 'role');
      b.innerHTML = roleIconSvg(id, 26) + (n ? `<span class="n">×${n}</span>` : '');
      b.title = [str(roleDef(id).nameKey), kitLine(id)].filter(Boolean).join(' · ');
      b.disabled = m.loadoutsShut;
      b.onclick = () => this.actions.openLoadouts(rosterKey(id));
      roles.append(b);
    }
    box.append(roles);

    // Difficulty: picked before the first attack, then fixed.
    const diff = el('div', 'diff');
    diff.append(el('span', 'k', str('campaign.difficulty')));
    if (m.difficultyOpen) {
      for (const d of DIFFICULTIES) {
        const b = el('button', d === m.difficulty ? 'on' : '', str(DIFFICULTY[d].nameKey));
        b.title = str(DIFFICULTY[d].blurbKey);
        b.onclick = () => this.actions.setDifficulty(d);
        diff.append(b);
      }
    } else {
      diff.append(el('span', 'v', str(DIFFICULTY[m.difficulty].nameKey)));
    }
    box.append(diff);

    // Which blocks: picked before the first attack, like the difficulty.
    const sets = el('div', 'diff');
    sets.append(el('span', 'k', str('campaign.blocks')));
    if (m.difficultyOpen) {
      for (const s of BLOCK_SETS) {
        const b = el('button', s === m.blocks.set ? 'on' : '', str(`campaign.blocks.${s}`));
        b.disabled = s !== 'official' && m.blocks.mine === 0;
        b.title = b.disabled ? str('campaign.blocks.noneSaved') : str(`campaign.blocks.${s}Hint`);
        b.onclick = () => this.actions.setBlockSet(s);
        sets.append(b);
      }
    } else {
      sets.append(el('span', 'v', str(`campaign.blocks.${m.blocks.set}`)));
    }
    box.append(sets);
    for (const w of m.blocks.warnings) box.append(el('div', 'warn', strDynamic(w)));

    const foot = el('div', 'foot');
    const started = m.taken.length > 0 || m.active !== null;
    /** Asks once if there's a campaign to lose. */
    const startOver = (label: string, run: () => void) => {
      const b = el('button', '', label);
      let armed = m.won || !started;
      b.onclick = () => {
        if (armed) return run();
        armed = true;
        b.className = 'confirm';
        b.textContent = str('campaign.newConfirm');
      };
      foot.append(b);
    };
    if (!m.guest) {
      if (started) startOver(str('campaign.restart'), () => this.actions.restartCampaign());
      startOver(str('campaign.reroll'), () => this.actions.newCampaign());
    }
    const menu = el('button', '', str('campaign.menu'));
    menu.onclick = () => this.actions.menu();
    foot.append(menu);
    box.append(foot);
  }
}

type ShownTag = Exclude<LevelTag, { kind: 'tech' }>;

/** A level tag's words (tooltips). */
function tagText(t: ShownTag): string {
  return str(t.kind === 'elite' ? 'campaign.tag.elite' : 'campaign.tag.income');
}

/** A level tag as an icon. */
function tagIcon(t: ShownTag): string {
  return t.kind === 'elite' ? '💀' : '💰';
}
