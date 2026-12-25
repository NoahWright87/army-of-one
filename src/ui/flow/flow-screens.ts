import { controlGlyph } from '../control-glyph';
/**
 * Game-flow DOM overlays (PHASE04): title, mission complete, the death-beat caption, the
 * "Preparing…" spinner, the "History shifted" notice, plus dev-only widgets (dev bar, raw
 * timeline JSON panel). Placeholder look, same palette as the HUD and respawn screen. They know
 * nothing about the sim; app/main.ts wires them to the game controller.
 */
import { editFlag } from '../flags/editor';
import { str, strDynamic } from '../../content/strings';
import { formatBattleTime, type Tick } from '../../sim/core/time';
import { el, injectStyle, setText } from '../dom';
import { paintedPanelCss, tabletopBackground } from '../art-theme';

/** (PHASE17) Saved runs shown before "Show all". */
const LIBRARY_SHOWN = 3;

const CSS = `
.aoo-screen { position: fixed; inset: 0; z-index: 22; display: flex; align-items: flex-start; justify-content: center;
  overflow-y: auto; -webkit-overflow-scrolling: touch;
  background: radial-gradient(ellipse at center, rgba(20,26,32,.92), rgba(8,10,13,.98)); color: #e6e9ec;
  font: 15px/1.4 system-ui, sans-serif; }
.aoo-screen[hidden] { display: none; }
.aoo-screen .card { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 28px 32px;
  max-width: min(520px, calc(100% - 32px)); text-align: center; margin: auto 0; }
.aoo-screen h1 { margin: 0; font-size: 52px; letter-spacing: .04em; color: #ffd34d;
  text-shadow: 0 3px 0 #000, 0 0 24px rgba(255,211,77,.35); }
.aoo-screen .sub { color: #9fb3c8; margin: 0 0 8px; }
.aoo-screen button { min-width: 240px; min-height: 48px; font: 600 17px system-ui, sans-serif; color: #10140f;
  background: #ffd34d; border: 0; border-radius: 6px; cursor: pointer; padding: 0 18px; }
.aoo-screen button.secondary { background: #222a32; color: #e6e9ec; border: 1px solid #3c4650; }
.aoo-screen button:disabled { opacity: .35; cursor: default; }
.aoo-screen .library { width: min(460px, 86vw); display: flex; flex-direction: column; gap: 6px;
  margin-top: 6px; }
.aoo-screen .library[hidden] { display: none; }
.aoo-screen .lib-title { font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: #9fb3c8; }
.aoo-screen .lib-title.section { margin-top: 18px; }
.aoo-screen .lib-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; background: #1b2229;
  border: 1px solid #2f3842; border-radius: 6px; }
.aoo-screen .lib-label { flex: 1; font-size: 13px; color: #d8e0e8; text-align: left; }
.aoo-screen .lib-btns { display: flex; gap: 6px; }
.aoo-screen .card .lib-btn { padding: 6px 10px; min-width: 0; font-size: 13px; }
.aoo-screen .mission-pick select { font: 600 15px system-ui, sans-serif; margin-left: 6px; padding: 4px 6px;
  background: #222a32; color: #e6e9ec; border: 1px solid #3c4650; border-radius: 4px; }
.aoo-screen button.confirm { background: #ff6b5a; color: #fff; }
.aoo-screen .card button.link { min-width: 0; min-height: 0; margin-top: 10px; padding: 4px 8px;
  background: none; color: #9fb3c8; font: 500 14px system-ui, sans-serif; text-decoration: underline; }
.aoo-screen .card button.link:hover { color: #e6e9ec; }
.aoo-screen dl { display: grid; grid-template-columns: auto auto; gap: 6px 28px; margin: 4px 0 10px; text-align: left; }
.aoo-screen dt { color: #8a96a3; text-transform: uppercase; font-size: 12px; letter-spacing: .06em; align-self: center; }
.aoo-screen dd { margin: 0; font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.aoo-caption { position: fixed; inset: 0; z-index: 21; display: flex; align-items: center; justify-content: center;
  pointer-events: none; }
.aoo-caption[hidden] { display: none; }
.aoo-caption span { font: 900 120px/1 system-ui, sans-serif; color: #ff4b3a; letter-spacing: .08em;
  text-shadow: 0 5px 0 #000, 0 0 30px rgba(255,40,30,.6); animation: aoo-cap-in var(--aoo-transition, .15s) ease-out;
  will-change: transform, opacity; }
.aoo-caption.complete span { color: #ffd34d; font-size: 72px; text-shadow: 0 4px 0 #000, 0 0 30px rgba(255,211,77,.6); }
.aoo-caption.kia { background: radial-gradient(ellipse at center, rgba(60,0,0,0) 30%, rgba(60,0,0,.55)); }
@keyframes aoo-cap-in { from { transform: scale(1.6); opacity: 0; } to { transform: scale(1); opacity: 1; } }
.aoo-busy { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 26; display: flex;
  gap: 10px; align-items: center; background: rgba(10,13,16,.9); border: 1px solid #39424c; border-radius: 6px;
  padding: 12px 18px; color: #e6e9ec; font: 600 15px system-ui, sans-serif; }
.aoo-busy[hidden] { display: none; }
.aoo-busy { opacity: 0; animation: aoo-busy-in 1ms var(--aoo-busy-delay, 150ms) forwards; will-change: opacity; }
.aoo-busy.now { animation: none; opacity: 1; }
@keyframes aoo-busy-in { to { opacity: 1; } }
.aoo-busy i { width: 18px; height: 18px; border: 3px solid #3c4650; border-top-color: #ffd34d; border-radius: 50%;
  animation: aoo-spin .8s linear infinite; }
@keyframes aoo-spin { to { transform: rotate(360deg); } }
.aoo-notice { position: fixed; bottom: 72px; left: 50%; transform: translateX(-50%); z-index: 25; max-width: calc(100% - 32px);
  background: #3b1a12; border: 1px solid #ff8a5a; color: #ffe1d4; padding: 10px 16px; border-radius: 6px;
  font: 600 15px system-ui, sans-serif; box-shadow: 0 4px 16px rgba(0,0,0,.6); }
.aoo-notice[hidden] { display: none; }
.aoo-leadin-hint { position: fixed; left: 50%; top: calc(11vh + 136px); transform: translateX(-50%); z-index: 20;
  pointer-events: none; color: #c8f4ff; font: 600 15px system-ui, sans-serif; text-shadow: 0 1px 2px #000, 0 0 6px #000; }
.aoo-leadin-hint[hidden] { display: none; }
.aoo-quick-hint { position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%); z-index: 27;
  pointer-events: auto; cursor: pointer; touch-action: manipulation; background: rgba(10,13,16,.88); border: 1px solid #ffd34d; border-radius: 6px;
  padding: 8px 16px; color: #ffe9a8; font: 700 16px system-ui, sans-serif; white-space: nowrap;
  box-shadow: 0 4px 16px rgba(0,0,0,.6); }
.aoo-quick-hint[hidden] { display: none; }
/* (07-b) Touch: a big tap target on the death beat. */
.aoo-quick-hint.big:not(.docked) { bottom: 40%; padding: 18px 28px; font-size: 20px; }
.aoo-quick-hint.docked { position: static; transform: none; z-index: auto; font-size: 13px; padding: 5px 10px;
  text-align: center; white-space: normal; box-shadow: none; }
.aoo-quick-hint kbd { font: inherit; color: #ffd34d; }
.aoo-devbar { position: fixed; right: 96px; top: 4px; z-index: 29; display: flex; gap: 6px; align-items: center;
  background: rgba(16,20,24,.9); border: 1px solid #39424c; border-radius: 4px; padding: 4px 6px;
  font: 12px system-ui, sans-serif; color: #c8d0d8; }
.aoo-devbar button { font: inherit; background: #222a32; color: #e6e9ec; border: 1px solid #3c4650; border-radius: 3px;
  padding: 3px 8px; cursor: pointer; }
.aoo-devbar .tag { color: #ffd34d; font-weight: 700; }
.aoo-tljson { position: fixed; right: 8px; top: 40px; width: min(560px, calc(100% - 16px)); max-height: 55%; z-index: 28;
  overflow: auto; background: rgba(8,10,13,.92); border: 1px solid #39424c; border-radius: 4px; padding: 6px 8px;
  font: 11px/1.3 ui-monospace, monospace; color: #b8f5c8; white-space: pre; }
.aoo-tljson[hidden] { display: none; }
${paintedPanelCss('.aoo-screen .card')}
.aoo-screen.title { background: ${tabletopBackground('ui_title_background')}; }
.aoo-screen .card { box-sizing: border-box; width: min(560px,calc(100vw - 24px)); max-width: calc(100vw - 24px); padding: 24px; }
.aoo-screen h1 { font-size: clamp(34px,8vw,52px); }
.aoo-screen button { min-width: min(240px,100%); max-width: 100%; }
@media(max-width:480px) { .aoo-screen .card { padding: 18px 14px; } }
`;

function screen(parent: HTMLElement): { root: HTMLDivElement; card: HTMLDivElement } {
  injectStyle('aoo-flow-css', CSS);
  const root = el('div', 'aoo-screen');
  root.hidden = true;
  const card = el('div', 'card');
  root.append(card);
  parent.append(root);
  return { root, card };
}

export interface TitleProps {
  canContinue: boolean;
  missionNameKey: string;
  onNew(): void;
  onContinue(): void;
  /** (05-a) Mission picker: every playable mission (id + name key) and the switch action. */
  missions?: readonly { id: string; nameKey: string }[];
  currentMissionId?: string;
  onPickMission?(id: string): void;
  /** (06-c) Label of the start button when there's no save (default 'title.new'). */
  freshLabelKey?: 'title.new' | 'title.deploy';
  /** (PHASE13-a) Opens the block editor ([D88]); a link at the bottom of the menu. */
  onOpenEditor?(): void;
  /** (PHASE13-b) Starts a new generated mission from a random seed. */
  onRandomMission?(): void;
  /** (PHASE13-c) Opens the world map generator viewer. */
  onOpenWorld?(): void;
  /** (PHASE17) The footer's Dev link: tools, including the arena ([D142]). */
  onOpenDev?(): void;
  /** (PHASE18) The footer's Text lab link: signposts, speech, chatter ([D147]). */
  onOpenTextLab?(): void;
  /**
   * (PHASE13-d) The random campaign ([D106]): the main button. The handmade missions move
   * below it.
   */
  campaign?: { inProgress: boolean; onOpen(): void; onNew(): void };
}

/** (PHASE12-e) One row of the title screen's replay list ([D79]). */
export interface TitleLibraryItem {
  label: string;
  actions: { label: string; run(): void; primary?: boolean }[];
}

export class TitleScreen {
  private readonly s;
  private readonly libraryEl = el('div', 'library');
  private libraryOpen = false;

  constructor(parent: HTMLElement) {
    this.s = screen(parent);
    this.s.root.classList.add('title');
  }

  /** (PHASE12-e) The saved replays and missions in progress (empty hides the list). */
  setLibrary(items: readonly TitleLibraryItem[]): void {
    this.libraryEl.replaceChildren();
    this.libraryEl.hidden = items.length === 0;
    if (items.length === 0) return;
    this.libraryEl.append(el('div', 'lib-title', str('library.title')));
    // (PHASE17) The newest few; the rest behind "Show all".
    const shown = this.libraryOpen ? items : items.slice(0, LIBRARY_SHOWN);
    for (const it of shown) {
      const row = el('div', 'lib-row');
      row.append(el('span', 'lib-label', it.label));
      const btns = el('span', 'lib-btns');
      for (const a of it.actions) {
        const b = el('button', a.primary ? 'lib-btn primary' : 'lib-btn', a.label);
        b.onclick = () => a.run();
        btns.append(b);
      }
      row.append(btns);
      this.libraryEl.append(row);
    }
    if (items.length > LIBRARY_SHOWN) {
      const more = el(
        'button',
        'link',
        this.libraryOpen
          ? str('library.fewer')
          : str('library.more', { n: items.length - LIBRARY_SHOWN }),
      );
      more.onclick = () => {
        this.libraryOpen = !this.libraryOpen;
        this.setLibrary(items);
      };
      this.libraryEl.append(more);
    }
  }

  show(p: TitleProps): void {
    const { root, card } = this.s;
    card.replaceChildren();
    const camp = p.campaign;
    const cont = el('button', camp ? 'secondary' : '', str('title.continue'));
    cont.disabled = !p.canContinue;
    cont.onclick = () => p.onContinue();
    // (06-c) No save: one click deploys (the empty respawn screen is skipped).
    const fresh = el(
      'button',
      p.canContinue || camp ? 'secondary' : '',
      str(p.canContinue ? 'title.new' : (p.freshLabelKey ?? 'title.new')),
    );
    let armed = false;
    fresh.onclick = () => {
      // Starting over wipes the save: ask once.
      if (p.canContinue && !armed) {
        armed = true;
        fresh.className = 'confirm';
        fresh.textContent = str('title.newConfirm');
        return;
      }
      p.onNew();
    };
    card.append(el('h1', '', str('title.name')), el('p', 'sub', str('title.tagline')));
    let first: HTMLButtonElement | null = null;
    if (camp) {
      const open = el('button', '', str(camp.inProgress ? 'campaign.continue' : 'campaign.start'));
      open.onclick = () => camp.onOpen();
      const flag = el('button', 'secondary', str('flag.title'));
      flag.onclick = editFlag;
      card.append(open, flag);
      first = open;
      if (camp.inProgress) {
        const again = el('button', 'secondary', str('campaign.new'));
        let sure = false;
        again.onclick = () => {
          if (!sure) {
            sure = true;
            again.className = 'confirm';
            again.textContent = str('campaign.newConfirm');
            return;
          }
          camp.onNew();
        };
        card.append(again);
      }
      card.append(el('div', 'lib-title section', str('title.handmade')));
    }
    card.append(
      ...(p.missions && p.missions.length > 1 && p.onPickMission
        ? [missionPicker(p.missions, p.currentMissionId ?? '', p.onPickMission)]
        : [el('p', 'sub', str('title.mission', { name: strDynamic(p.missionNameKey) }))]),
      ...(p.canContinue ? [cont, fresh] : [fresh]),
      this.libraryEl,
    );
    if (p.onRandomMission) {
      const random = el('button', 'link', str('title.random'));
      random.onclick = () => p.onRandomMission?.();
      card.append(random);
    }
    if (p.onOpenWorld) {
      const world = el('button', 'link', str('title.world'));
      world.onclick = () => p.onOpenWorld?.();
      card.append(world);
    }
    if (p.onOpenEditor) {
      const editor = el('button', 'link', str('title.editor'));
      editor.onclick = () => p.onOpenEditor?.();
      card.append(editor);
    }
    if (p.onOpenDev) {
      const dev = el('button', 'link dev', str('dev.link'));
      dev.onclick = () => p.onOpenDev?.();
      card.append(dev);
    }
    if (p.onOpenTextLab) {
      const lab = el('button', 'link dev', str('title.textlab'));
      lab.onclick = () => p.onOpenTextLab?.();
      card.append(lab);
    }
    root.hidden = false;
    (first ?? (p.canContinue ? cont : fresh)).focus();
  }

  hide(): void {
    this.s.root.hidden = true;
  }
}

function missionPicker(
  missions: readonly { id: string; nameKey: string }[],
  current: string,
  pick: (id: string) => void,
): HTMLElement {
  const wrap = el('label', 'sub mission-pick', `${str('title.pickMission')} `);
  const sel = el('select');
  for (const m of missions) {
    const o = el('option', '', strDynamic(m.nameKey));
    o.value = m.id;
    o.selected = m.id === current;
    sel.append(o);
  }
  sel.onchange = () => pick(sel.value);
  wrap.append(sel);
  return wrap;
}

export interface CompleteStats {
  battleTicks: Tick;
  soldiersUsed: number;
  rescues: number;
  attempts: number;
}

export class CompleteScreen {
  private readonly s;

  constructor(parent: HTMLElement) {
    this.s = screen(parent);
  }

  show(stats: CompleteStats, onPlayAgain: () => void): void {
    const { root, card } = this.s;
    card.replaceChildren();
    const dl = el('dl');
    const row = (label: string, value: string) =>
      dl.append(el('dt', '', label), el('dd', '', value));
    row(str('complete.battleTime'), formatBattleTime(stats.battleTicks));
    row(str('complete.soldiers'), String(stats.soldiersUsed));
    row(str('complete.rescues'), String(stats.rescues));
    row(str('complete.attempts'), String(stats.attempts));
    const again = el('button', '', str('complete.playAgain'));
    again.prepend(controlGlyph('interact'));
    again.onclick = () => onPlayAgain();
    card.append(el('h1', '', str('complete.title')), dl, again);
    root.hidden = false;
    again.focus();
  }

  hide(): void {
    this.s.root.hidden = true;
  }
}

/** Big centered caption over the battlefield (death beat). */
export class Caption {
  private readonly root = el('div', 'aoo-caption');
  private readonly text = el('span');

  constructor(parent: HTMLElement) {
    injectStyle('aoo-flow-css', CSS);
    this.root.hidden = true;
    this.root.append(this.text);
    parent.append(this.root);
  }

  show(kind: 'kia' | 'complete' | null): void {
    if (!kind) {
      this.root.hidden = true;
      return;
    }
    this.root.className = `aoo-caption ${kind}`;
    setText(this.text, str(kind === 'kia' ? 'caption.kia' : 'caption.complete'));
    // Restart the pop-in animation.
    this.text.style.animation = 'none';
    void this.text.offsetWidth;
    this.text.style.animation = '';
    this.root.hidden = false;
  }
}

/**
 * "Preparing…" spinner. (06-c) It fades in only after `delayMs` (a compositor animation, so it
 * still appears while the main thread is busy): short work never flashes it.
 */
export class Busy {
  private readonly root = el('div', 'aoo-busy');
  private readonly label = el('span', '', str('busy.preparing'));

  constructor(parent: HTMLElement) {
    injectStyle('aoo-flow-css', CSS);
    this.root.hidden = true;
    this.root.append(el('i'), this.label);
    parent.append(this.root);
  }

  setDelay(ms: number): void {
    this.root.style.setProperty('--aoo-busy-delay', `${Math.max(0, ms)}ms`);
  }

  /** `text` replaces "Preparing…" while shown (e.g. stress-mode progress, shown at once). */
  set(on: boolean, text?: string): void {
    if (on && this.root.hidden) this.root.classList.toggle('now', text !== undefined);
    this.root.hidden = !on;
    setText(this.label, text ?? str('busy.preparing'));
  }

  get visible(): boolean {
    return !this.root.hidden;
  }
}

/**
 * (06-c) "R / Space: redeploy at Road (0:04)" on the death beat (bottom centre) and the respawn
 * screen (docked into a host element there, e.g. under the Deploy button, so it covers nothing).
 */
export class QuickRedeployHint {
  private readonly root = el('div', 'aoo-quick-hint');
  private host: HTMLElement | null = null;
  private text = '';
  private padText: string | undefined;

  /** (07-b) Tapping/clicking the hint redeploys (set by the app). */
  onTap: (() => void) | null = null;

  constructor(private readonly parent: HTMLElement) {
    injectStyle('aoo-flow-css', CSS);
    this.root.addEventListener('click', () => this.onTap?.());
    this.root.hidden = true;
    this.root.setAttribute('role', 'status');
    parent.append(this.root);
  }

  /** (07-b) Big tap target (touch controls). */
  setBig(on: boolean): void {
    this.root.classList.toggle('big', on);
  }

  /** `text` null hides it. */
  set(text: string | null, padText?: string): void {
    if (text === null) {
      if (!this.root.hidden) this.root.hidden = true;
      return;
    }
    this.place();
    if (this.text !== text || this.padText !== padText) {
      this.text = text;
      this.padText = padText;
      this.root.replaceChildren(
        controlGlyph('interact', text),
        ...(padText ? [el('span', 'aoo-pad-text', padText)] : []),
      );
    }
    if (this.root.hidden) this.root.hidden = false;
  }

  /** Shows the hint inside `host` (null: floating at the bottom of the screen). */
  dock(host: HTMLElement | null): void {
    this.host = host;
    this.place();
  }

  private place(): void {
    // A host that left the page (its screen closed) means floating again.
    if (this.host && !this.host.isConnected) this.host = null;
    const target = this.host ?? this.parent;
    if (this.root.parentElement !== target) target.append(this.root);
    this.root.classList.toggle('docked', this.host !== null);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }
}

/** (06-c) Length of screen transitions / caption pop-ins (CSS variable on the document). */
export function setTransitionMs(ms: number): void {
  document.documentElement.style.setProperty('--aoo-transition', `${Math.max(0, ms)}ms`);
}

/** A short toast ("History shifted"); hides by itself. */
export class Notice {
  private readonly root = el('div', 'aoo-notice');
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(parent: HTMLElement) {
    injectStyle('aoo-flow-css', CSS);
    this.root.hidden = true;
    this.root.setAttribute('role', 'status');
    parent.append(this.root);
  }

  show(text: string | null, ms = 5000): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!text) {
      this.root.hidden = true;
      return;
    }
    setText(this.root, text);
    this.root.hidden = false;
    this.timer = setTimeout(() => {
      this.root.hidden = true;
      this.timer = null;
    }, ms);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }
}

/** "Get ready" line under the countdown. */
export class LeadInHint {
  private readonly root = el('div', 'aoo-leadin-hint', str('leadIn.hint'));

  constructor(parent: HTMLElement) {
    injectStyle('aoo-flow-css', CSS);
    this.root.hidden = true;
    parent.append(this.root);
  }

  set(on: boolean): void {
    if (this.root.hidden === on) this.root.hidden = !on;
  }
}

export interface DevBarActions {
  reset(): void;
  kill(): void;
  toggleTimeline?(): void;
}

/** Dev-only strip: speed readout, Reset mission, Kill, timeline JSON toggle. */
export class DevBar {
  private readonly root = el('div', 'aoo-devbar');
  private readonly tag = el('span', 'tag', 'DEV');
  private readonly speed = el('span');
  private readonly auto = el('span');

  constructor(parent: HTMLElement, actions: DevBarActions) {
    injectStyle('aoo-flow-css', CSS);
    const reset = el('button', '', str('dev.reset'));
    reset.onclick = () => actions.reset();
    const kill = el('button', '', str('dev.kill'));
    kill.onclick = () => actions.kill();
    this.root.append(this.tag, this.speed, this.auto, kill, reset);
    if (actions.toggleTimeline) {
      const tl = el('button', '', str('dev.timeline'));
      tl.onclick = () => actions.toggleTimeline!();
      this.root.append(tl);
    }
    parent.append(this.root);
  }

  setSpeed(x: string): void {
    setText(this.speed, str('dev.speed', { x }));
  }

  setAutoplay(left: number | null): void {
    setText(this.auto, left === null ? '' : str('dev.autoplay', { left }));
  }
}

/** `?debugTimeline=1`: raw lanes / last observation as JSON. */
export class TimelineJsonPanel {
  private readonly root = el('pre', 'aoo-tljson');
  private last = '';

  constructor(parent: HTMLElement, visible: boolean) {
    injectStyle('aoo-flow-css', CSS);
    this.root.hidden = !visible;
    parent.append(this.root);
  }

  toggle(): void {
    this.root.hidden = !this.root.hidden;
    this.last = '';
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Top-level fields one per line; arrays one element per line (compact but still raw JSON). */
  update(data: Record<string, unknown>): void {
    if (this.root.hidden) return;
    const lines: string[] = [];
    for (const [k, v] of Object.entries(data)) {
      if (Array.isArray(v)) {
        lines.push(`"${k}": [`, ...v.map((x) => `  ${JSON.stringify(x)},`), ']');
      } else lines.push(`"${k}": ${JSON.stringify(v)}`);
    }
    const text = lines.join('\n');
    if (text !== this.last) {
      this.last = text;
      this.root.textContent = text;
    }
  }
}
