import Phaser from 'phaser';
import type { Vec2 } from '../../sim/core/vec';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { WorldView } from '../../sim/view';
import { aimAngle, moveFromKeys, PressLatch } from './input-math';
import type { InputSource } from './input-source';

/**
 * Keyboard + mouse: WASD/arrows move, mouse aims, LMB/Space fire (hold for auto), E interact,
 * Shift sprint (07-e). ([D261]) Hold G (frag) or T (Molotov) to see where it lands, release to
 * throw, right-click to call it off.
 * Presses shorter than a tick are latched so they still register once.
 */
export class KeyboardMouseInput implements InputSource {
  private readonly keys: Record<
    'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd' | 'e' | 'space' | 'shift' | 'g' | 't',
    Phaser.Input.Keyboard.Key
  >;
  private readonly interactLatch = new PressLatch();
  private readonly fireLatch = new PressLatch();
  /** The throw being aimed, and one to make on the next tick. */
  private holding: 'frag' | 'molotov' | null = null;
  private release: 'frag' | 'molotov' | null = null;
  private manual = false;
  private view: WorldView | null = null;
  private readonly onPointerDown = (p: Phaser.Input.Pointer) => {
    if (p.rightButtonDown()) this.cancelThrow();
    if (p.leftButtonDown()) this.fireLatch.press();
  };

  constructor(private readonly scene: Phaser.Scene) {
    const kb = scene.input.keyboard!;
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = kb.addKeys(
      {
        up: K.UP,
        down: K.DOWN,
        left: K.LEFT,
        right: K.RIGHT,
        w: K.W,
        a: K.A,
        s: K.S,
        d: K.D,
        e: K.E,
        space: K.SPACE,
        shift: K.SHIFT,
        g: K.G,
        t: K.T,
      },
      true,
    ) as KeyboardMouseInput['keys'];
    this.keys.e.on('down', () => this.interactLatch.press());
    this.keys.space.on('down', () => this.fireLatch.press());
    for (const [key, gear] of [
      [this.keys.g, 'frag'],
      [this.keys.t, 'molotov'],
    ] as const) {
      key.on('down', () => {
        // Only what it carries, and once it's ready.
        const lo = this.view?.soldiers.find((s) => s.role === 'live' && s.alive)?.loadout;
        if (lo?.[gear] === 0 && !this.holding) this.holding = gear;
      });
      key.on('up', () => {
        if (this.holding !== gear) return;
        this.holding = null;
        this.release = gear;
      });
    }
    scene.input.on('pointerdown', this.onPointerDown);
    scene.input.mouse?.disableContextMenu();
  }

  pointerWorld(): Vec2 {
    const pointer = this.scene.input.activePointer;
    const cam = this.scene.cameras.main;
    const p = cam.getWorldPoint(pointer.x, pointer.y);
    return { x: p.x, y: p.y };
  }

  observe(view: WorldView): void {
    this.view = view;
  }

  /** Aiming a throw is by hand, whatever auto-aim is set to. */
  manualAim(): boolean {
    return this.manual;
  }

  aimingThrow(): 'grenade' | 'molotov' | null {
    return this.holding && (this.holding === 'frag' ? 'grenade' : 'molotov');
  }

  cancelThrow(): void {
    this.holding = this.release = null;
  }

  read(soldierPos: Vec2): SoldierInput {
    const k = this.keys;
    this.manual = this.holding !== null || this.release !== null;
    const thrown = this.release;
    this.release = null;
    const move = moveFromKeys({
      up: k.up.isDown || k.w.isDown,
      down: k.down.isDown || k.s.isDown,
      left: k.left.isDown || k.a.isDown,
      right: k.right.isDown || k.d.isDown,
    });
    const tapped = this.fireLatch.consume();
    const held = this.scene.input.activePointer.leftButtonDown() || k.space.isDown;
    const pointer = this.pointerWorld();
    return {
      move,
      aim: aimAngle(soldierPos, pointer),
      // (07-c) The Grenadier throws to the cursor ([D37]).
      aimDistance: Math.hypot(pointer.x - soldierPos.x, pointer.y - soldierPos.y),
      fire: held || tapped,
      // Interact is edge-triggered in the sim: true on exactly one tick per press.
      interact: this.interactLatch.consume(),
      ...(k.shift.isDown ? { sprint: true } : {}),
      ...(thrown ? { [thrown]: true } : {}),
      ...(this.holding ? { aimingThrow: true } : {}),
    };
  }

  destroy(): void {
    this.scene.input.off('pointerdown', this.onPointerDown);
    this.keys.e.removeAllListeners();
    for (const key of [this.keys.space, this.keys.g, this.keys.t]) key.removeAllListeners();
    this.scene.input.keyboard?.removeAllKeys();
  }
}
