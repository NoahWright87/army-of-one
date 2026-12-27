/**
 * (PHASE20, [D160]; laid out again in [D260]) The bottom row's corners.
 *
 * - Left, your soldier: a small silhouette in its stance, filled to your health (green, orange,
 *   red) with the number on it, and its rank and name underneath. Not a button: the stance is the
 *   move stick's tap, or Z.
 * - Right, what it carries: the gun in hand, muzzle up, with its rounds (tap: reload); smaller next
 *   to it the one that isn't (tap: swap, and the two trade places). After a shot the fill turns
 *   yellow and the black wipes down over it from the top. Then tools (the scope's eye) and, with
 *   a keyboard, the thrown gear and its keys.
 * DOM only; the state comes from `LoadoutView` (pure, from the sim).
 */
import { variantNameKey } from '../../content/loadouts';
import { str } from '../../content/strings';
import { stanceSvg, weaponSvg } from '../../content/ui-icons';
import type { LoadoutControls } from '../../render/input/loadout-controls';
import type { LoadoutView } from '../../sim/view';
import { el, injectStyle, setText } from '../dom';
import { controlGlyph } from '../control-glyph';
import { gearIcon } from '../gear-icon';

const CSS = `
.aoo-loadout { position: fixed; inset: 0; z-index: 25; pointer-events: none; user-select: none;
  -webkit-user-select: none; -webkit-touch-callout: none; color: #fff; font-family: system-ui, sans-serif; }
.aoo-loadout[hidden], .aoo-loadout [hidden] { display: none; }
.aoo-loadout .me { position: absolute; left: 10px; bottom: 8px; display: flex; flex-direction: column;
  align-items: center; gap: 2px; min-width: 60px; }
.aoo-loadout .stance { position: relative; width: 52px; height: 52px; }
.aoo-loadout .stance .layer { position: absolute; inset: 2px; }
.aoo-loadout .stance .layer svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.aoo-loadout .stance .outline.pulse { animation: aoo-pulse .7s ease-in-out infinite alternate; }
.aoo-loadout .stance .outline.settling { animation: aoo-pulse .25s ease-in-out infinite alternate; }
/* On touch the move stick says so. */
body.aoo-touch-mode .aoo-loadout .outline.pulse { animation: none; opacity: .4; }
@keyframes aoo-pulse { from { opacity: .75; } to { opacity: 1; } }
.aoo-loadout .hp { position: absolute; inset: 0; display: grid; place-items: center; font: 800 17px/1 system-ui, sans-serif;
  font-variant-numeric: tabular-nums; -webkit-text-stroke: 4px #000; paint-order: stroke fill; }
.aoo-loadout .name { font: 700 13px/1.1 system-ui, sans-serif; white-space: nowrap; text-shadow: 0 1px 2px #000, 0 0 3px #000; }
.aoo-loadout .arms { position: absolute; right: 12px; bottom: 12px; display: flex; align-items: flex-end; gap: 10px; }
.aoo-loadout .arms > * { pointer-events: auto; }
.aoo-loadout .gun { position: relative; padding: 0; border: 0; background: none; color: inherit; touch-action: none; cursor: pointer; }
.aoo-loadout .weapon { width: 48px; height: 88px; }
.aoo-loadout .weapon.fixed { pointer-events: none; }
.aoo-loadout .other { width: 44px; height: 60px; color: rgba(255,255,255,.75); }
.aoo-loadout .rounds { position: absolute; right: 0; bottom: 100%; font: 800 17px/1 system-ui, sans-serif;
  color: #fff; text-shadow: 0 1px 3px #000, 0 0 2px #000; font-variant-numeric: tabular-nums; pointer-events: none; }
.aoo-loadout .rounds.low { color: #ff9f0a; }
.aoo-loadout .rounds.reloading { color: #8fb4d8; animation: aoo-pulse .3s ease-in-out infinite alternate; }
.aoo-loadout .thrown { position: relative; width: 48px; height: 48px; overflow: hidden; border-radius: 10px; box-sizing: border-box;
  border: 2px solid rgba(255,255,255,.35); background: rgba(0,0,0,.45); pointer-events: none; }
.aoo-loadout .thrown .cool { position: absolute; inset: 0; background: rgba(0,0,0,.72); transform-origin: bottom; }
body:has(.aoo-touch.twin):not(:has(.aoo-touch[hidden])) .aoo-loadout .thrown { display: none; }
.aoo-loadout .wp { position: absolute; inset: 4px 6px; }
.aoo-loadout .wp > div { position: absolute; inset: 0; }
.aoo-loadout .wp svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.aoo-loadout .badge { position: absolute; top: -5px; right: -5px; width: 18px; height: 18px; border-radius: 50%;
  background: #ffd34d; color: #111; font: 800 11px/18px system-ui, sans-serif; text-align: center; }
.aoo-loadout .key { position: absolute; left: 2px; bottom: 0; font: 700 11px/1 system-ui, sans-serif;
  color: rgba(255,255,255,.7); text-shadow: 0 1px 2px #000; }
body.aoo-touch-mode .aoo-loadout .key { display: none; }
.aoo-loadout .pad-help { display: none; position: absolute; bottom: 86px; left: 14px;
  color: #fff; text-shadow: 0 1px 3px #000; font: 700 12px/1.7 system-ui; }
body.aoo-gamepad .aoo-loadout .pad-help { display: grid; }
body.aoo-gamepad .aoo-loadout .aoo-scope { display: none; }
.aoo-loadout .pad-scope { padding: 5px; text-shadow: 0 1px 3px #000; pointer-events: none; }
.aoo-loadout .pad-scope[hidden] { display: none; }
/* A narrow phone: tighter, clear of the chat bubble in the middle. */
@media (max-width: 520px) {
  .aoo-loadout .arms { gap: 4px; }
  .aoo-loadout .other { width: 38px; }
  .aoo-loadout .arms .aoo-scope { width: 44px; height: 44px; }
}
/* The plain-stick scheme's RUN button stacks above the weapons. */
body.aoo-loadout-on .aoo-touch .sprint { bottom: 134px; }
`;

const READY = '#ffffff';
/** Nothing to do right now: a faint outline, no highlight. */
const DIM = 'rgba(255,255,255,.4)';
const FIRED = '#ffd34d';
const BONUS = '#35e0ff';
const SWAP = '#8fb4d8';
/** Cover is in reach to brace against. */
const COVER = '#4da3ff';
const SWAP_MS = 260; // TUNE

/** Who the live soldier is and how it's doing. */
export interface SoldierCard {
  /** "Cpl. West". */
  name: string;
  hp: number;
  hpFraction: number;
}

export class LoadoutHud {
  readonly root = el('div', 'aoo-loadout');
  private readonly me = el('div', 'me');
  private readonly stance = el('div', 'stance');
  private readonly stanceBadge = el('span', 'badge', str('loadout.auto'));
  private readonly hp = el('div', 'hp');
  private readonly name = el('div', 'name');
  private readonly arms = el('div', 'arms');
  private readonly weaponBtn = el('button', 'gun weapon');
  private readonly weaponBadge = el('span', 'badge', str('loadout.auto'));
  private readonly wp = el('div', 'wp');
  private readonly base = el('div');
  private readonly fill = el('div', 'fill');
  private readonly rounds = el('span', 'rounds');
  private readonly otherBtn = el('button', 'gun other');
  private readonly otherWp = el('div', 'wp');
  private readonly otherKey = el('span', 'key');
  private readonly weaponKey = el('span', 'key');
  private readonly scopeHint = el('span', 'aoo-pad-text pad-scope');
  private readonly thrown = (['frag', 'molotov'] as const).map((gear) => ({
    gear,
    box: el('div', 'thrown'),
    cool: el('span', 'cool'),
  }));
  private controls: LoadoutControls | null = null;
  private key = '';
  private weaponKind = '';
  private otherKind = '';
  private stanceKind = '';
  private readonly stanceOutline = el('div', 'layer outline');
  private readonly stanceBlack = el('div', 'layer');
  private readonly stanceHealth = el('div', 'layer');
  private shown = false;
  private hasView = false;
  private allowed = true;

  constructor(parent: HTMLElement) {
    injectStyle('aoo-loadout-css', CSS);
    this.stanceBadge.textContent = this.weaponBadge.textContent = 'A';
    const stanceKey = el('span', 'key');
    stanceKey.append(controlGlyph('stance', 'Z'));
    this.stance.append(
      this.stanceOutline,
      this.stanceBlack,
      this.stanceHealth,
      this.hp,
      this.stanceBadge,
      stanceKey,
    );
    this.me.append(this.stance, this.name);
    this.wp.append(this.base, this.fill);
    this.weaponBtn.append(this.wp, this.weaponBadge, this.weaponKey, this.rounds);
    this.otherBtn.append(this.otherWp, this.otherKey);
    for (const { gear, box, cool } of this.thrown) {
      const key = el('span', 'key');
      key.append(controlGlyph(gear));
      box.append(gearIcon(gear, 36), cool, key);
      box.title = str(`loadout.${gear}`);
    }
    this.arms.append(...this.thrown.map((t) => t.box), this.otherBtn, this.weaponBtn);
    const help = el('div', 'pad-help');
    const hint = (action: Parameters<typeof controlGlyph>[0], label: string) => {
      const node = el('span');
      node.append(controlGlyph(action), ' ', label);
      return node;
    };
    this.scopeHint.title = str('touch.scope');
    this.scopeHint.append('👁️ ', controlGlyph('scope'));
    this.arms.prepend(this.scopeHint);
    help.append(
      hint('move', str('gamepad.move')),
      hint('aim', str('gamepad.aim')),
      hint('fire', str('gamepad.fire')),
      hint('sprint', str('gamepad.sprint')),
      hint('fineAim', str('gamepad.fineAim')),
    );
    this.root.append(this.me, this.arms, help);
    this.root.hidden = true;
    this.bindButton(this.weaponBtn, () => this.controls?.pressReload());
    this.bindButton(this.otherBtn, () => this.controls?.pressSwap());
    parent.append(this.root);
  }

  /** On the press, not the release: this is a fight. */
  private bindButton(btn: HTMLButtonElement, press: () => void): void {
    btn.type = 'button';
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      press();
    });
  }

  bind(controls: LoadoutControls): void {
    this.controls = controls;
  }

  /** Something else that belongs with the weapons (the scope toggle). */
  addTool(tool: HTMLElement): void {
    this.arms.insertBefore(tool, this.otherBtn);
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
  update(v: LoadoutView | undefined, card?: SoldierCard): void {
    this.hasView = !!v;
    this.show();
    if (!v || !this.controls) return;
    const c = this.controls;
    const key = [
      v.stance,
      v.settling !== undefined,
      v.canStance,
      v.coverNear,
      v.stanceEnabled,
      v.weapon,
      v.other ?? '',
      v.slot ?? '',
      v.cooldown !== undefined ? Math.round(v.cooldown * 50) : '',
      v.swapping !== undefined ? 's' : '',
      v.canSwap,
      v.rounds?.left ?? '',
      v.reloading !== undefined ? Math.round(v.reloading * 50) : '',
      v.frag !== undefined ? Math.round(v.frag * 50) : '',
      v.molotov !== undefined ? Math.round(v.molotov * 50) : '',
      v.variant ?? '',
      c.autoStance,
      c.autoWeapon,
      card ? `${card.name}|${Math.ceil(card.hp)}|${Math.round(card.hpFraction * 50)}` : '',
    ].join('|');
    if (key === this.key) return;
    this.key = key;
    this.drawSoldier(v, card, c.autoStance);
    this.drawArms(v, c.autoWeapon);
  }

  private drawSoldier(v: LoadoutView, card: SoldierCard | undefined, auto: boolean): void {
    const settling = v.settling !== undefined;
    const steady = v.stance === 'braced' || v.stance === 'prone' || v.stance === 'deployed';
    if (this.stanceKind !== v.stance) {
      this.stanceKind = v.stance;
      this.stanceOutline.innerHTML = stanceSvg(v.stance, 'currentColor', 7.5);
      this.stanceBlack.innerHTML = stanceSvg(v.stance, '#000', 3.5);
      this.stanceHealth.innerHTML = stanceSvg(v.stance, 'currentColor', 3.5);
    }
    // The outline only lights up if there's something to do: stand up (settled), brace on the
    // cover in reach (blue, pulsing), or take the class's own stance. Otherwise it's faint.
    const own = v.canStance && !v.coverNear;
    const pulse = v.coverNear && v.stance === 'standing' && v.stanceEnabled;
    this.stanceOutline.style.color = settling
      ? SWAP
      : steady
        ? BONUS
        : pulse
          ? COVER
          : v.stanceEnabled && v.stance === 'standing' && own
            ? READY
            : DIM;
    this.stanceOutline.className = `layer outline${settling ? ' settling' : pulse ? ' pulse' : ''}`;
    // The health fill rises from the figure's feet.
    const hp = Math.max(0, Math.min(1, card?.hpFraction ?? 1));
    this.stanceHealth.style.clipPath = `inset(${Math.round((1 - hp) * 100)}% -20% -20% -20%)`;
    this.stanceHealth.style.color = hp <= 0.25 ? '#ff3b30' : hp <= 0.5 ? '#ff9f0a' : '#4cd964';
    setText(this.hp, card ? String(Math.max(0, Math.ceil(card.hp))) : '');
    setText(this.name, card?.name ?? '');
    this.stance.title = `${str(`loadout.stance.${v.stance}`)} · ${str('loadout.stance.hintKey')}`;
    this.stanceBadge.hidden = !auto;
  }

  private drawArms(v: LoadoutView, auto: boolean): void {
    // In hand: a white outline round a black fill; a shot turns the fill yellow and the black
    // wipes down over it from the top as it reloads.
    const swapped = this.otherKind !== '' && v.weapon === this.otherKind && !!v.other;
    if (this.weaponKind !== v.weapon) {
      this.weaponKind = v.weapon;
      this.base.innerHTML = weaponSvg(v.weapon, '#000', 'currentColor');
      this.fill.innerHTML = weaponSvg(v.weapon, FIRED);
      const throwable = v.weapon === 'grenade' ? 'frag' : v.weapon === 'molotov' ? 'molotov' : null;
      this.weaponKey.replaceChildren(
        throwable ? controlGlyph(throwable) : controlGlyph('reload', 'R'),
      );
    }
    if (this.otherKind !== (v.other ?? '')) {
      this.otherKind = v.other ?? '';
      this.otherWp.innerHTML = v.other ? weaponSvg(v.other, '#000', 'currentColor') : '';
    }
    this.otherBtn.hidden = !v.canSwap;
    if (swapped) this.tradePlaces();
    this.base.style.color = v.swapping !== undefined ? SWAP : READY;
    // (PHASE27) A reload wipes the same way, from top to bottom; it outlasts the gun's cooldown.
    const busy = v.reloading !== undefined ? 1 - v.reloading : v.cooldown;
    this.fill.style.visibility = busy === undefined ? 'hidden' : 'visible';
    if (busy !== undefined) {
      this.fill.style.clipPath = `inset(${Math.round((1 - busy) * 100)}% 0 0 0)`;
    }
    this.weaponBtn.classList.toggle('fixed', !v.rounds);
    this.weaponKey.hidden = !v.rounds && v.weapon !== 'grenade' && v.weapon !== 'molotov';
    this.scopeHint.hidden = v.weapon !== 'sniper' && v.weapon !== 'mortar';
    this.otherKey.replaceChildren(controlGlyph('swap', v.slot === 2 ? '1' : '2'));
    this.rounds.textContent = v.rounds ? String(v.rounds.left) : '';
    this.rounds.className = `rounds${v.reloading !== undefined ? ' reloading' : v.rounds && v.rounds.left <= v.rounds.size * 0.25 ? ' low' : ''}`;
    for (const { gear, box, cool } of this.thrown) {
      box.hidden = v[gear] === undefined;
      cool.style.transform = `scaleY(${v[gear] ?? 0})`;
    }
    const name = v.variant ? str(variantNameKey(v.variant)) : str(`loadout.weapon.${v.weapon}`);
    this.weaponBtn.title = name + (v.rounds ? ` · ${str('loadout.weapon.reloadKey')}` : '');
    if (v.other) {
      this.otherBtn.title = `${str(`loadout.weapon.${v.other}`)} · ${str('loadout.weapon.swapKey')}`;
    }
    this.weaponBadge.hidden = !(v.canSwap && auto);
  }

  /** ([D260]) A swap: each silhouette grows or shrinks over from the other's spot. */
  private tradePlaces(): void {
    const a = this.wp.getBoundingClientRect();
    const b = this.otherWp.getBoundingClientRect();
    if (!a.width || !b.width || !this.wp.animate) return;
    const from = (r: DOMRect, to: DOMRect) => {
      const dx = r.left + r.width / 2 - (to.left + to.width / 2);
      const dy = r.top + r.height / 2 - (to.top + to.height / 2);
      return `translate(${dx}px, ${dy}px) scale(${r.height / to.height})`;
    };
    const opts = { duration: SWAP_MS, easing: 'ease-in-out' };
    this.wp.animate([{ transform: from(b, a) }, { transform: 'none' }], opts);
    this.otherWp.animate([{ transform: from(a, b) }, { transform: 'none' }], opts);
  }
}
