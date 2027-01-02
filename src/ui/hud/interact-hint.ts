/**
 * The hint over a switch you can use right now: the only sign of it, and on touch it's the
 * button too. It sits above the switch in the world, over the sticks' zones.
 */
import type { Vec2 } from '../../sim/core/vec';
import { str } from '../../content/strings';
import { el, injectStyle } from '../dom';

const CSS = `
.aoo-interact { position: fixed; left: 0; top: 0; z-index: 25; display: flex; align-items: center; gap: 6px;
  min-width: 56px; min-height: 48px; padding: 0 14px; justify-content: center; border: 2px solid #fff; border-radius: 24px;
  background: rgba(20,25,31,.85); color: #fff; font: 700 16px system-ui, sans-serif; touch-action: none;
  user-select: none; -webkit-user-select: none; cursor: pointer; animation: aoo-hint .8s ease-in-out infinite alternate; }
.aoo-interact[hidden] { display: none; }
.aoo-interact .key { border: 2px solid #ffd34d; color: #ffd34d; border-radius: 5px; padding: 1px 6px; font-size: 14px; }
body.aoo-touch-mode .aoo-interact .key { display: none; }
body:not(.aoo-touch-mode) .aoo-interact { min-height: 32px; min-width: 0; padding: 0 10px; pointer-events: none; font-size: 14px; }
@keyframes aoo-hint { from { box-shadow: 0 0 0 0 rgba(255,211,77,.6); } to { box-shadow: 0 0 0 7px rgba(255,211,77,.1); } }
`;

/** The nearest of `things` within `reach`: the one the sim would use (ties by id). */
export function nearestInReach<T extends Vec2 & { id: string }>(
  me: Vec2,
  things: readonly T[],
  reach: number,
): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (const t of things) {
    const d = (t.x - me.x) ** 2 + (t.y - me.y) ** 2;
    if (d > reach ** 2 || d > bestD || (d === bestD && best && t.id > best.id)) continue;
    best = t;
    bestD = d;
  }
  return best;
}

export class InteractHint {
  onUse: () => void = () => {};
  private readonly root = el('button', 'aoo-interact');
  private readonly text = el('span', '', str('prompt.interact'));

  constructor(parent: HTMLElement) {
    injectStyle('aoo-interact-css', CSS);
    this.root.type = 'button';
    this.root.append(el('span', 'key', 'E'), this.text);
    this.root.hidden = true;
    this.root.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onUse();
    });
    parent.append(this.root);
  }

  /** `at`: the switch on screen (px), or null when there's nothing to use; `say`: what it does. */
  update(at: Vec2 | null, say = str('prompt.interact')): void {
    this.root.hidden = !at;
    if (!at) return;
    if (this.text.textContent !== say) this.text.textContent = say;
    // Kept on screen: a switch at the edge can still be used.
    const x = Math.min(Math.max(at.x, 44), window.innerWidth - 44);
    const y = Math.max(at.y - 24, 56);
    this.root.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
  }
}
