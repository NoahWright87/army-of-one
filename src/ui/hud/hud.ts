/**
 * DOM HUD overlay: money, battle clock, objective, damage vignette, mission complete banner,
 * the bottom row (`LoadoutHud`), plus the debug overlay. All text comes from pure models (hud-model.ts,
 * debug-model.ts); this file only touches the DOM.
 */
import { str } from '../../content/strings';
import { helmetSvg } from '../../content/ui-icons';
import { el, injectStyle, setText } from '../dom';
import { formatDebugLines, type DebugStats } from './debug-model';
import { LoadoutHud } from './loadout-hud';
import type { HudModel } from './hud-model';

const HUD_CSS = `
.aoo-hud .helmets { display: inline-flex; align-items: center; gap: 2px; color: #e4d6b3; }
.aoo-hud .helmets svg { flex: none; filter: drop-shadow(0 1px 1px #000); }
.aoo-hud { position: fixed; inset: 0; pointer-events: none; z-index: 10; color: #f1f3f5;
  font: 600 14px/1.2 system-ui, sans-serif; text-shadow: 0 1px 2px #000, 0 0 4px #000; }
.aoo-hud .tl { position: absolute; top: 23px; left: 64px; }
.aoo-hud .money { font-variant-numeric: tabular-nums; color: #9ee59a; }
.aoo-hud .money.debt { color: #ff8a80; } .aoo-hud .money[hidden] { display: none; }
.aoo-hud .money .rate { opacity: .75; font-weight: 500; margin-left: 6px; }
.aoo-hud .tr { position: absolute; top: 12px; right: 12px; font-size: 22px; font-variant-numeric: tabular-nums; }
.aoo-hud .obj { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); font-size: 14px;
  background: rgba(0,0,0,.35); padding: 3px 10px; border-radius: 3px; white-space: nowrap; }
.aoo-hud .icons { position: absolute; top: 10px; left: 50%; transform: translateX(-50%);
  display: flex; gap: 10px; align-items: center; background: rgba(0,0,0,.35); padding: 3px 10px;
  border-radius: 6px; white-space: nowrap; }
.aoo-hud .icons .flags { display: flex; gap: 3px; }
.aoo-hud .icons .helmets { font-size: 16px; letter-spacing: -2px; }
.aoo-hud .icons .helmets.many { letter-spacing: 0; font-size: 15px; font-weight: 700; }
.aoo-hud .icons svg { display: block; }
/* A narrow phone: the objective goes under the money and the clock. */
.aoo-hud .countdown { position: absolute; top: 44px; left: 50%; transform: translateX(-50%); font-size: 17px;
  font-weight: 800; color: #ffd34d; background: rgba(0,0,0,.45); padding: 3px 10px; border-radius: 6px;
  white-space: nowrap; font-variant-numeric: tabular-nums; }
.aoo-hud .countdown.paused { color: #ff8a80; }
.aoo-hud .countdown[hidden] { display: none; }
@media (max-width: 520px) { .aoo-hud .obj, .aoo-hud .icons { top: 58px; } .aoo-hud .countdown { top: 92px; left: 12px;
  transform: none; font-size: 14px; } }
.aoo-hud .vignette { position: absolute; inset: 0; opacity: 0; transition: opacity .35s ease-out; will-change: opacity;
  box-shadow: inset 0 0 120px 40px rgba(255, 30, 30, .85); }
.aoo-hud .banner { position: absolute; top: 30%; left: 0; right: 0; text-align: center; font-size: 44px;
  color: #ffd34d; letter-spacing: .04em; }
.aoo-hud .banner[hidden] { display: none; }
.aoo-debug { position: fixed; left: 12px; bottom: 90px; z-index: 11; pointer-events: none;
  font: 12px/1.35 ui-monospace, monospace; color: #b8f5c8; background: rgba(0,0,0,.6);
  padding: 6px 8px; border-radius: 3px; white-space: pre; }
.aoo-debug[hidden] { display: none; }
`;

export class Hud {
  readonly root: HTMLDivElement;
  /** (PHASE20) The stance and weapon icons ([D160]). */
  readonly loadout: LoadoutHud;
  private readonly clock = el('div', 'tr');
  /** (PHASE11) Money ([D51]). */
  private readonly money = el('div', 'money');
  private readonly moneyNum = el('span', 'num');
  private readonly moneyRate = el('span', 'rate');
  private readonly obj = el('div', 'obj');
  /** [D256] No objective line (HQ areas and the range have none to give). */
  quiet = false;
  /** (PHASE17) Flags and helmets instead of words ([D140]). */
  private readonly icons = el('div', 'icons');
  private readonly flagsEl = el('div', 'flags');
  private readonly helmetsEl = el('div', 'helmets');
  private iconKey = '';
  /** ([D296]) "PARATROOPERS IN 1:23". */
  private readonly countdown = el('div', 'countdown');
  private readonly vignette = el('div', 'vignette');
  private readonly banner = el('div', 'banner');
  private vignetteTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(parent: HTMLElement) {
    injectStyle('aoo-hud-css', HUD_CSS);
    this.root = el('div', 'aoo-hud');
    const tl = el('div', 'tl');
    this.money.title = str('hud.moneyLabel');
    this.money.hidden = true;
    this.money.append(this.moneyNum, this.moneyRate);
    tl.append(this.money);
    this.clock.title = str('hud.clockLabel');
    this.banner.hidden = true;
    this.icons.append(this.flagsEl, this.helmetsEl);
    this.icons.hidden = true;
    this.countdown.hidden = true;
    this.root.append(
      this.vignette,
      tl,
      this.obj,
      this.icons,
      this.countdown,
      this.clock,
      this.banner,
    );
    parent.appendChild(this.root);
    this.loadout = new LoadoutHud(parent);
  }

  /** How far down the countdown reaches (CSS px), 0 when there is none. */
  countdownBottom(): number {
    return this.countdown.hidden ? 0 : this.countdown.getBoundingClientRect().bottom;
  }

  update(m: HudModel): void {
    const rootCls = `aoo-hud ${m.status}`;
    if (this.root.className !== rootCls) this.root.className = rootCls;
    setText(this.clock, m.clock);
    if (this.money.hidden !== (m.money === null)) this.money.hidden = m.money === null;
    if (m.money !== null) {
      setText(this.moneyNum, m.money);
      setText(this.moneyRate, m.moneyRate ?? '');
      const cls = m.moneyDebt ? 'money debt' : 'money';
      if (this.money.className !== cls) this.money.className = cls;
    }
    // (PHASE17) Icons when there are flags or enemies to count; the text otherwise ([D140]).
    const useIcons = (m.flags.length > 0 || m.enemiesLeft !== null) && !m.missionComplete;
    if (this.icons.hidden === useIcons) this.icons.hidden = !useIcons;
    if (this.obj.hidden !== (useIcons || this.quiet)) this.obj.hidden = useIcons || this.quiet;
    if (useIcons) this.renderIcons(m);
    else setText(this.obj, m.objective);
    if (this.countdown.hidden !== !m.countdown) this.countdown.hidden = !m.countdown;
    if (m.countdown) {
      setText(this.countdown, `${m.countdown.text} ${m.countdown.time}`);
      this.countdown.classList.toggle('paused', m.countdown.paused);
    }
    if (this.banner.hidden === m.missionComplete) this.banner.hidden = !m.missionComplete;
    if (m.missionComplete) setText(this.banner, str('mission.complete'));
  }

  private renderIcons(m: HudModel): void {
    const key =
      m.flags.map((f) => `${f.state}${Math.round(f.progress * 8)}`).join(',') + `|${m.enemiesLeft}`;
    if (key === this.iconKey) return;
    this.iconKey = key;
    this.flagsEl.innerHTML = m.flags
      .map((f) =>
        f.target === 'vehicle'
          ? tankSvg(f.state === 'ours')
          : f.destroy
            ? gunSvg(f.state === 'ours')
            : flagSvg(f.state, f.progress),
      )
      .join('');
    const n = m.enemiesLeft;
    this.helmetsEl.hidden = n === null;
    if (n === null) return;
    const many = n > HELMETS_SHOWN;
    this.helmetsEl.className = many ? 'helmets many' : 'helmets';
    this.helmetsEl.innerHTML = many
      ? `${helmetSvg()}<span>×${n}</span>`
      : n === 0
        ? ''
        : helmetSvg().repeat(n);
    this.helmetsEl.title = str('hud.enemiesLeft', { n });
  }

  /** Red edge flash when the live soldier is hit (intensity 0..1). */
  flashDamage(intensity = 1): void {
    this.vignette.style.transition = 'none';
    this.vignette.style.opacity = String(Math.max(0.25, Math.min(1, intensity)));
    if (this.vignetteTimer) clearTimeout(this.vignetteTimer);
    this.vignetteTimer = setTimeout(() => {
      this.vignette.style.transition = '';
      this.vignette.style.opacity = '0';
    }, 60);
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? '' : 'none';
    this.loadout.setAllowed(v);
  }
}

export class DebugOverlay {
  readonly root: HTMLDivElement;

  constructor(parent: HTMLElement) {
    injectStyle('aoo-hud-css', HUD_CSS);
    this.root = el('div', 'aoo-debug');
    this.root.hidden = true;
    parent.appendChild(this.root);
  }

  setVisible(v: boolean): void {
    this.root.hidden = !v;
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  update(stats: DebugStats): void {
    if (this.root.hidden) return;
    setText(this.root, formatDebugLines(stats).join('\n'));
  }
}

/** (PHASE17) Below this many enemies left, each is its own helmet ([D140]). */
const HELMETS_SHOWN = 10;

/** ([D272]) A tank to stop: red while it's coming, then green and crossed out. */
function tankSvg(done: boolean): string {
  const fill = done ? '#4fd15a' : '#ff5a4a';
  const cross = done ? '<path d="M2 3 L20 17" stroke="#4fd15a" stroke-width="2.5"/>' : '';
  return (
    `<svg width="24" height="20" viewBox="0 0 24 20" aria-hidden="true">` +
    `<rect x="1" y="11" width="20" height="6" rx="3" fill="${fill}"/>` +
    `<rect x="5" y="6" width="10" height="5" rx="1.5" fill="${fill}"/>` +
    `<rect x="14" y="7" width="9" height="2" fill="${fill}"/>${cross}</svg>`
  );
}

/** ([D255]) A small gun to destroy: white, then green and crossed out. */
function gunSvg(done: boolean): string {
  const fill = done ? '#4fd15a' : '#e9edf1';
  const cross = done ? '<path d="M2 3 L14 17" stroke="#4fd15a" stroke-width="2.5"/>' : '';
  return (
    `<svg width="16" height="20" viewBox="0 0 16 20" aria-hidden="true">` +
    `<g transform="rotate(-35 7 12)"><rect x="6" y="8.5" width="11" height="3" fill="${fill}"/></g>` +
    `<circle cx="6" cy="14" r="3.5" fill="none" stroke="${fill}" stroke-width="2"/>${cross}</svg>`
  );
}

/** (PHASE17) A small flag: green when ours, white when theirs, filling green while taken. */
function flagSvg(state: 'ours' | 'taking' | 'theirs', progress: number): string {
  const fill = state === 'ours' ? '#4fd15a' : '#e9edf1';
  const h = Math.round(10 * progress);
  const taking =
    state === 'taking'
      ? `<rect x="5" y="${3 + 10 - h}" width="11" height="${h}" fill="#4fd15a"/>`
      : '';
  return (
    `<svg width="18" height="20" viewBox="0 0 18 20" aria-hidden="true">` +
    `<rect x="3" y="2" width="2" height="17" fill="#c9ced4"/>` +
    `<rect x="5" y="3" width="11" height="10" fill="${fill}"/>${taking}</svg>`
  );
}
