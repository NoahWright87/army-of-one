import type { Vec2 } from '../sim/core/vec';
import { el, injectStyle } from './dom';

/** A screen-space cursor for selecting existing map markers with the left stick. */
export class GamepadCursor {
  readonly root = el('span', 'aoo-pad-cursor');
  private point: Vec2 | null = null;

  constructor() {
    injectStyle(
      'aoo-pad-cursor-css',
      `
      .aoo-pad-cursor { position: fixed; z-index: 4; width: 20px; height: 20px;
        translate: -50% -50%; border: 2px solid white; border-radius: 50%;
        box-shadow: 0 0 0 2px #151718; pointer-events: none; }
      .aoo-pad-cursor[hidden], body:not(.aoo-gamepad) .aoo-pad-cursor { display: none; }
    `,
    );
    this.root.hidden = true;
    this.root.setAttribute('aria-hidden', 'true');
  }

  move(stick: Vec2, seconds: number): void {
    if (!stick.x && !stick.y) return;
    const p = this.point ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const speed = 650;
    this.point = {
      x: Math.max(10, Math.min(window.innerWidth - 10, p.x + stick.x * speed * seconds)),
      y: Math.max(10, Math.min(window.innerHeight - 10, p.y + stick.y * speed * seconds)),
    };
    this.root.hidden = false;
    this.root.style.left = `${this.point.x}px`;
    this.root.style.top = `${this.point.y}px`;
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  target(selector: string): Element | null {
    if (!this.point || !this.visible) return null;
    return document.elementFromPoint(this.point.x, this.point.y)?.closest(selector) ?? null;
  }

  hide(): void {
    this.root.hidden = true;
  }
}
