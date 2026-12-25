/**
 * (PHASE20, [D160]) The stance icon (bottom left) and the weapon icon (bottom right).
 *
 * - Weapon: a silhouette, muzzle up, along the right edge: a white outline with a black fill (the
 *   outline is lit only if it can swap, blue while swapping). After a shot the fill turns yellow
 *   and the black wipes down over it from the top over the reload. No box around it. A Sniper taps it
 *   to swap guns.
 * - Stance: a soldier silhouette, always shown: a white outline round a black fill that rises
 *   green (orange, red) to your health. The outline only lights up if the button can do
 *   something: blue and pulsing when cover is in reach to brace, blue while settling, cyan once
 *   settled (it can stand up), white for a class's own stance. Otherwise it's faint.
 * - Right-click or long-press either one for auto (an "A" in its corner).
 * DOM only; the state comes from `LoadoutView` (pure, from the sim).
 */
import { variantNameKey } from '../../content/loadouts';
import { str } from '../../content/strings';
import { stanceSvg, weaponSvg } from '../../content/ui-icons';
import type { LoadoutControls } from '../../render/input/loadout-controls';
import type { LoadoutView } from '../../sim/view';
import { el, injectStyle } from '../dom';
import { controlGlyph } from '../control-glyph';
import { gearIcon } from '../gear-icon';

const LONG_PRESS_MS = 450;

const CSS = `
.aoo-loadout { position: fixed; inset: 0; z-index: 25; pointer-events: none; user-select: none;
  -webkit-user-select: none; -webkit-touch-callout: none; }
.aoo-loadout[hidden] { display: none; }
.aoo-loadout button { position: absolute; bottom: 14px; padding: 0; border: 2px solid rgba(255,255,255,.35);
  background: rgba(0,0,0,.45); border-radius: 10px; pointer-events: auto; touch-action: none;
  color: #e8ecef; cursor: pointer; }
.aoo-loadout button[hidden] { display: none; }
.aoo-loadout button:disabled { opacity: .45; cursor: default; }
.aoo-loadout .stance { left: 14px; width: 64px; height: 64px; border-color: transparent; background: none; }
.aoo-loadout .stance .layer { position: absolute; inset: 4px; }
.aoo-loadout .stance .layer svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.aoo-loadout .stance .outline.pulse { animation: aoo-pulse .7s ease-in-out infinite alternate; }
.aoo-loadout .stance .outline.settling { animation: aoo-pulse .25s ease-in-out infinite alternate; }
@keyframes aoo-pulse { from { opacity: .75; } to { opacity: 1; } }
.aoo-loadout .weapon { right: 14px; width: 48px; height: 88px; border-color: transparent; background: none; }
.aoo-loadout .weapon.fixed { pointer-events: none; }
/* (PHASE27) Rounds left, and the thrown gear's buttons (twin-stick touch has its own). */
.aoo-loadout .rounds { position: absolute; right: 0; bottom: 100%; font: 800 17px/1 system-ui, sans-serif;
  color: #fff; text-shadow: 0 1px 3px #000, 0 0 2px #000; font-variant-numeric: tabular-nums; pointer-events: none; }
.aoo-loadout .rounds.low { color: #ff9f0a; }
.aoo-loadout .rounds.reloading { color: #8fb4d8; animation: aoo-pulse .3s ease-in-out infinite alternate; }
.aoo-loadout .thrown { width: 48px; height: 48px; font-size: 24px; overflow: hidden; }
.aoo-loadout .thrown.frag { right: 74px; }
.aoo-loadout .thrown.molotov { right: 130px; }
.aoo-loadout .thrown.first { right: 74px; }
.aoo-loadout .thrown .cool { position: absolute; inset: 0; background: rgba(0,0,0,.72); transform-origin: bottom; }
body:has(.aoo-touch.twin):not(:has(.aoo-touch[hidden])) .aoo-loadout .thrown { display: none; }
.aoo-loadout .weapon .wp { position: absolute; inset: 6px 8px; }
.aoo-loadout .weapon .wp > div { position: absolute; inset: 0; }
.aoo-loadout .weapon .wp svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.aoo-loadout .weapon.swapping .wp { animation: aoo-swap .35s ease-in-out infinite alternate; }
@keyframes aoo-swap { from { opacity: .55; } to { opacity: 1; } }
.aoo-loadout .ring { position: absolute; inset: -2px; border-radius: 10px; pointer-events: none;
  border: 3px solid transparent; }
.aoo-loadout .badge { position: absolute; top: -9px; right: -9px; width: 20px; height: 20px; border-radius: 50%;
  background: #ffd34d; color: #111; font: 800 12px/20px system-ui, sans-serif; text-align: center; }
.aoo-loadout .badge[hidden] { display: none; }
body:not(.aoo-gamepad) .aoo-loadout .pad-secondary { display: none; }
.aoo-loadout .key[hidden], .aoo-loadout .key > [hidden] { display: none; }
.aoo-loadout .weapon .key { display: flex; justify-content: center; width: 100%; left: 0; }
.aoo-loadout .pad-help { display: none; position: absolute; bottom: 86px; left: 14px;
  color: #fff; text-shadow: 0 1px 3px #000; font: 700 12px/1.7 system-ui; }
body.aoo-gamepad .aoo-loadout .pad-help { display: grid; }
.aoo-loadout .key { position: absolute; left: 4px; bottom: 2px; font: 700 11px/1 system-ui, sans-serif;
  color: rgba(255,255,255,.7); text-shadow: 0 1px 2px #000; }
body.aoo-touch-mode .aoo-loadout .key { display: none; }
/* The minimap shares the bottom-right corner on a desktop: it moves up while the weapon shows. */
body.aoo-loadout-on .aoo-minimap { bottom: 114px; }
body.aoo-touch-mode.aoo-loadout-on .aoo-minimap { bottom: auto; }
/* Touch: the USE / RUN buttons stack above the weapon icon. */
body.aoo-loadout-on .aoo-touch .interact { bottom: 118px; }
body.aoo-loadout-on .aoo-touch .sprint { bottom: 198px; }
`;

const READY = '#ffffff';
/** A button that can't do anything right now: a faint outline, no highlight. */
const DIM = 'rgba(255,255,255,.4)';
const FIRED = '#ffd34d';
const BONUS = '#35e0ff';
const SWAP = '#8fb4d8';
/** Cover is in reach to brace against. */
const COVER = '#4da3ff';

export class LoadoutHud {
  readonly root = el('div', 'aoo-loadout');
  private readonly stanceBtn = el('button', 'stance');
  private readonly stanceBadge = el('span', 'badge', str('loadout.auto'));
  private readonly weaponBtn = el('button', 'weapon');
  private readonly weaponBadge = el('span', 'badge', str('loadout.auto'));
  private readonly weaponKey = el('span', 'key');
  private readonly swapKey = controlGlyph('swap', 'Q');
  private readonly reloadKey = controlGlyph('reload', 'R');
  private readonly weaponThrowKey = el('span');
  private readonly scopeHint = el('span');
  private readonly wp = el('div', 'wp');
  private readonly base = el('div');
  private readonly fill = el('div', 'fill');
  private readonly rounds = el('span', 'rounds');
  private readonly thrown = (['frag', 'molotov'] as const).map((gear) => ({
    gear,
    btn: el('button', `thrown ${gear}`),
    cool: el('span', 'cool'),
  }));
  private canSwap = false;
  private controls: LoadoutControls | null = null;
  private key = '';
  private weaponKind = '';
  private stanceKind = '';
  private readonly stanceOutline = el('div', 'layer outline');
  private readonly stanceBlack = el('div', 'layer');
  private readonly stanceHealth = el('div', 'layer');
  private shown = false;
  private hasView = false;
  private allowed = true;

  constructor(parent: HTMLElement) {
    injectStyle('aoo-loadout-css', CSS);
    const stanceKey = el('span', 'key');
    stanceKey.append(controlGlyph('stance', 'Z'));
    this.stanceBtn.append(
      this.stanceOutline,
      this.stanceBlack,
      this.stanceHealth,
      this.stanceBadge,
      stanceKey,
    );
    this.stanceBadge.textContent = 'A';
    this.weaponBadge.textContent = 'A';
    this.wp.append(this.base, this.fill);
    this.weaponKey.append(this.swapKey, this.reloadKey, this.weaponThrowKey);
    this.weaponBtn.append(this.wp, this.weaponBadge, this.weaponKey, this.rounds);
    for (const { gear, btn, cool } of this.thrown) {
      const key = el('span', 'key');
      key.append(controlGlyph(gear, gear === 'frag' ? 'G' : 'T'));
      btn.append(gearIcon(gear, 36), cool, key);
      btn.type = 'button';
      btn.title = str(`loadout.${gear}`);
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        this.controls?.pressGear(gear);
      });
    }
    this.stanceBtn.type = 'button';
    this.weaponBtn.type = 'button';
    const help = el('div', 'pad-help');
    const hint = (action: Parameters<typeof controlGlyph>[0], label: string) => {
      const node = el('span');
      node.append(controlGlyph(action), ' ', label);
      return node;
    };
    this.scopeHint.append(hint('scope', str('touch.scope')));
    help.append(
      hint('move', str('gamepad.move')),
      hint('aim', str('gamepad.aim')),
      hint('fire', str('gamepad.fire')),
      hint('sprint', str('gamepad.sprint')),
      this.scopeHint,
    );
    this.root.append(this.stanceBtn, this.weaponBtn, help, ...this.thrown.map((t) => t.btn));
    this.root.hidden = true;
    this.bindButton(this.stanceBtn, 'stance');
    this.bindButton(this.weaponBtn, 'weapon');
    parent.append(this.root);
  }

  /** Taps press; right-click and long-press toggle auto. */
  private bindButton(btn: HTMLButtonElement, which: 'stance' | 'weapon'): void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let long = false;
    const cancel = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      long = false;
      cancel();
      timer = setTimeout(() => {
        long = true;
        if (which === 'weapon' && !this.canSwap) return;
        this.controls?.toggleAuto(which);
      }, LONG_PRESS_MS);
    });
    btn.addEventListener('pointerup', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      cancel();
      if (long) return;
      if (which === 'stance') this.controls?.pressStance();
      else if (this.canSwap) this.controls?.pressSwap();
      else this.controls?.pressReload();
    });
    btn.addEventListener('pointercancel', cancel);
    btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      cancel();
      if (which === 'weapon' && !this.canSwap) return;
      this.controls?.toggleAuto(which);
    });
  }

  bind(controls: LoadoutControls): void {
    this.controls = controls;
  }

  /** The HUD as a whole is shown or hidden (menus, the respawn view). */
  setAllowed(on: boolean): void {
    this.allowed = on;
    this.show();
  }

  private show(): void {
    const on = this.allowed && this.hasView && !!this.controls;
    if (on === this.shown) return;
    this.shown = on;
    this.root.hidden = !on;
    document.body.classList.toggle('aoo-loadout-on', on);
  }

  /** `undefined`: no live soldier (hidden). */
  update(v: LoadoutView | undefined, hpFraction = 1): void {
    this.hasView = !!v;
    this.show();
    if (!v || !this.controls) return;
    const c = this.controls;
    const key = [
      v.stance,
      v.settling !== undefined ? Math.round(v.settling * 20) : '',
      v.canStance,
      v.coverNear,
      v.stanceEnabled,
      v.weapon,
      v.cooldown !== undefined ? Math.round(v.cooldown * 50) : '',
      v.swapping !== undefined ? 's' : '',
      v.canSwap,
      v.rounds?.left ?? '',
      v.reloading !== undefined ? Math.round(v.reloading * 50) : '',
      v.frag !== undefined ? Math.round(v.frag * 50) : '',
      v.molotov !== undefined ? Math.round(v.molotov * 50) : '',
      v.variant ?? '',
      v.bonus,
      c.autoStance,
      c.autoWeapon,
      Math.round(hpFraction * 50),
    ].join('|');
    if (key === this.key) return;
    this.key = key;

    // Stance: always there. White outline, black fill that rises with your health.
    this.stanceBtn.disabled = !v.stanceEnabled;
    const settling = v.settling !== undefined;
    const steady = v.stance === 'braced' || v.stance === 'prone' || v.stance === 'deployed';
    this.stanceBtn.className = `stance ${v.stance}`;
    if (this.stanceKind !== v.stance) {
      this.stanceKind = v.stance;
      this.stanceOutline.innerHTML = stanceSvg(v.stance, 'currentColor', 7.5);
      this.stanceBlack.innerHTML = stanceSvg(v.stance, '#000', 3.5);
      this.stanceHealth.innerHTML = stanceSvg(v.stance, 'currentColor', 3.5);
    }
    // The outline only lights up if the button can do something: stand up (settled), brace on
    // the cover in reach (blue, pulsing), or take the class's own stance. Otherwise it's faint.
    const own = v.canStance && !v.coverNear;
    const pulse = v.coverNear && v.stance === 'standing' && v.stanceEnabled;
    const outline = settling
      ? SWAP
      : steady
        ? BONUS
        : pulse
          ? COVER
          : v.stanceEnabled && v.stance === 'standing' && own
            ? READY
            : DIM;
    this.stanceOutline.style.color = outline;
    this.stanceOutline.className = `layer outline${settling ? ' settling' : pulse ? ' pulse' : ''}`;
    // The health fill rises from the figure's feet.
    const hp = Math.max(0, Math.min(1, hpFraction));
    this.stanceHealth.style.clipPath = `inset(${Math.round((1 - hp) * 100)}% -20% -20% -20%)`;
    this.stanceHealth.style.color = hp <= 0.25 ? '#ff3b30' : hp <= 0.5 ? '#ff9f0a' : '#4cd964';
    this.stanceBtn.title =
      `${str(`loadout.stance.${v.stance}`)} · ${str('loadout.stance.hintKey')} · ` +
      str(c.autoStance ? 'loadout.autoOn' : 'loadout.autoOff');
    this.stanceBadge.hidden = !c.autoStance;

    // Weapon: a white outline round a black fill; a shot turns the fill yellow and the black
    // wipes down over it from the top as it reloads. Only a swappable weapon (the Sniper's)
    // has a lit outline; the stance bonus is the reticle's job, not this icon's.
    if (this.weaponKind !== v.weapon) {
      this.weaponKind = v.weapon;
      const weaponThrow =
        v.weapon === 'grenade' ? 'frag' : v.weapon === 'molotov' ? 'molotov' : null;
      this.weaponThrowKey.replaceChildren(...(weaponThrow ? [controlGlyph(weaponThrow)] : []));
      this.base.innerHTML = weaponSvg(v.weapon, '#000', 'currentColor');
      this.fill.innerHTML = weaponSvg(v.weapon, FIRED);
    }
    this.base.style.color = v.swapping !== undefined ? SWAP : v.canSwap ? READY : DIM;
    // (PHASE27) A reload wipes the same way, from top to bottom; it outlasts the gun's cooldown.
    const busy = v.reloading !== undefined ? 1 - v.reloading : v.cooldown;
    if (busy === undefined) {
      this.fill.style.visibility = 'hidden';
    } else {
      this.fill.style.visibility = 'visible';
      this.fill.style.clipPath = `inset(${Math.round((1 - busy) * 100)}% 0 0 0)`;
    }
    this.weaponBtn.className = `weapon${v.swapping !== undefined ? ' swapping' : ''}${v.canSwap || v.rounds ? '' : ' fixed'}`;
    this.canSwap = v.canSwap;
    this.swapKey.hidden = !v.canSwap;
    this.reloadKey.hidden = !v.rounds;
    this.reloadKey.classList.toggle('pad-secondary', v.canSwap);
    this.scopeHint.hidden = v.weapon !== 'sniper' && v.weapon !== 'mortar';
    this.rounds.textContent = v.rounds ? String(v.rounds.left) : '';
    this.rounds.className = `rounds${v.reloading !== undefined ? ' reloading' : v.rounds && v.rounds.left <= v.rounds.size * 0.25 ? ' low' : ''}`;
    let first = true;
    for (const { gear, btn, cool } of this.thrown) {
      const left = v[gear];
      btn.hidden = left === undefined;
      btn.disabled = !!left;
      cool.style.transform = `scaleY(${left ?? 0})`;
      // One button sits next to the weapon, whichever it is.
      btn.classList.toggle('first', left !== undefined && first);
      if (left !== undefined) first = false;
    }
    const name = v.variant ? str(variantNameKey(v.variant)) : str(`loadout.weapon.${v.weapon}`);
    this.weaponBtn.title = v.canSwap
      ? `${name} · ${str('loadout.weapon.swapKey')} · ` +
        str(c.autoWeapon ? 'loadout.autoOn' : 'loadout.autoOff')
      : name + (v.rounds ? ` · ${str('loadout.weapon.reloadKey')}` : '');
    this.weaponBadge.hidden = !(v.canSwap && c.autoWeapon);
  }
}
