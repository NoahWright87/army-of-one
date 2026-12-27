import { TWIN } from '../../content/touch';
import type { Vec2 } from '../../sim/core/vec';

/** Indices for the browser Gamepad API's standard mapping. */
export const PAD = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  select: 8,
  menu: 9,
  ls: 10,
  rs: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const;

export const PAD_LABEL = {
  interact: 'A',
  stance: 'B',
  reload: 'X',
  swap: 'Y',
  frag: 'LB',
  molotov: 'RB',
  sprint: 'L3',
  scope: 'R3',
  move: 'LS',
  aim: 'RS',
  fire: 'RT',
  pause: '☰',
  stepOut: 'Select',
  fineAim: 'LT',
  callouts: '↓',
  countdown: '↑',
  ready: '→',
  cover: '→',
  hold: '←',
} as const;

export function stick(x = 0, y = 0): Vec2 {
  const length = Math.hypot(x, y);
  if (length <= TWIN.aimDeadZone) return { x: 0, y: 0 };
  const magnitude = (Math.min(1, length) - TWIN.aimDeadZone) / (1 - TWIN.aimDeadZone);
  return { x: (x / length) * magnitude, y: (y / length) * magnitude };
}

export class GamepadControls extends EventTarget {
  active = false;
  move: Vec2 = { x: 0, y: 0 };
  aim: Vec2 = { x: 0, y: 0 };
  private index: number | undefined;
  private buttons: readonly boolean[] = [];
  private previous: readonly boolean[] = [];
  private samePad = false;
  private menuDirection = 0;
  private nextMenuMove = 0;

  /** One navigation step, then repeat while the stick or D-pad stays deflected. */
  navigate(now: number): -1 | 0 | 1 {
    const axis = Math.abs(this.move.y) >= Math.abs(this.move.x) ? this.move.y : this.move.x;
    const direction =
      this.held(PAD.up) || this.held(PAD.left) || axis < -0.5
        ? -1
        : this.held(PAD.down) || this.held(PAD.right) || axis > 0.5
          ? 1
          : 0;
    const changed = direction !== this.menuDirection;
    this.menuDirection = direction;
    if (!direction || (!changed && now < this.nextMenuMove)) return 0;
    this.nextMenuMove = now + (changed ? 360 : 120);
    return direction;
  }

  constructor() {
    super();
    const keyboardOrPointer = (event: Event) => {
      if (event.isTrusted) this.setActive(false);
    };
    window.addEventListener('keydown', keyboardOrPointer, true);
    window.addEventListener('pointerdown', keyboardOrPointer, true);
    window.addEventListener('pointermove', keyboardOrPointer, true);
    window.addEventListener('blur', () => this.setActive(false));
  }

  poll(): void {
    const pads = document.hasFocus() && !document.hidden ? (navigator.getGamepads?.() ?? []) : [];
    const standard = Array.from(pads).filter((pad) => pad?.mapping === 'standard');
    const pad =
      standard.find((pad) => pad?.index === this.index) ??
      standard.find((pad) => pad?.buttons.some((button) => button.pressed)) ??
      standard[0];
    this.samePad = pad != null && pad.index === this.index;
    this.index = pad?.index;
    this.previous = this.samePad ? this.buttons : [];
    this.buttons = pad?.buttons.map((button) => button.pressed) ?? [];
    this.move = stick(pad?.axes[0], pad?.axes[1]);
    this.aim = stick(pad?.axes[2], pad?.axes[3]);
    if (!pad) this.setActive(false);
    else if (
      this.buttons.some((down, i) => down && !this.previous[i]) ||
      this.move.x ||
      this.move.y ||
      this.aim.x ||
      this.aim.y
    )
      this.setActive(true);
  }

  held(button: number): boolean {
    return this.active && !!this.buttons[button];
  }

  pressed(button: number): boolean {
    return this.held(button) && !this.previous[button];
  }

  released(button: number): boolean {
    return this.active && this.samePad && !this.buttons[button] && !!this.previous[button];
  }

  private setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    document.body.classList.toggle('aoo-gamepad', active);
    this.dispatchEvent(new Event('change'));
  }
}
