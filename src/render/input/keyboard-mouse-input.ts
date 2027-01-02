import Phaser from 'phaser';
import type { Vec2 } from '../../sim/core/vec';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { WorldView } from '../../sim/view';
import { aimAngle, moveFromKeys, PressLatch } from './input-math';
import type { CameraHint, InputSource } from './input-source';
import { lobBox, lobReticle } from './twin-aim';

/** The eye button: a mounted 88's scope. */
export interface ScopeToggle {
  scopeLatch: PressLatch;
  setScopeAvailable(on: boolean): void;
  setScopeMode(on: boolean): void;
}

/**
 * Keyboard + mouse: WASD/arrows move, mouse aims, LMB/Space fire (hold for auto), E interact,
 * Shift sprint. Hold G (frag) or T (Molotov) to see where it lands, release to
 * throw, right-click to call it off. On an 88, Z (or the eye button) looks through its scope.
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

  private scoped = false;
  private readonly toggleScope = () => this.eye?.scopeLatch.press();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly eye?: ScopeToggle,
  ) {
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
        const lo = this.live()?.loadout;
        if (lo?.[gear] === 0 && !this.holding) this.holding = gear;
      });
      key.on('up', () => {
        if (this.holding !== gear) return;
        this.holding = null;
        this.release = gear;
      });
    }
    kb.on('keydown-Z', this.toggleScope);
    scene.input.on('pointerdown', this.onPointerDown);
    scene.input.mouse?.disableContextMenu();
  }

  pointerWorld(): Vec2 {
    const pointer = this.scene.input.activePointer;
    const cam = this.scene.cameras.main;
    const p = cam.getWorldPoint(pointer.x, pointer.y);
    return lobReticle(this.live(), { x: p.x, y: p.y });
  }

  private live() {
    return this.view?.soldiers.find((s) => s.role === 'live' && s.alive);
  }

  /** A mortar's view follows the cursor on screen, so the reticle stays right under it. */
  cameraHint(): CameraHint | null {
    const live = this.live();
    const box = live && lobBox(live);
    if (!box) return null;
    const { x, y } = this.scene.input.activePointer;
    const { width, height } = this.scene.cameras.main;
    const at = { x: (2 * x) / width - 1, y: (2 * y) / height - 1 };
    return { pan: { box, at, near: live.lob!.min } };
  }

  get scope(): boolean {
    return this.scoped;
  }

  observe(view: WorldView): void {
    this.view = view;
    if (!this.eye) return;
    const has = this.live()?.mountedGun?.kind === 'at';
    this.eye.setScopeAvailable(has);
    const pressed = this.eye.scopeLatch.consume();
    const on = has && this.scoped !== pressed;
    if (on !== this.scoped) this.eye.setScopeMode(on);
    this.scoped = on;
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
      // The Grenadier throws to the cursor.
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
    this.eye?.setScopeAvailable(false);
    this.scene.input.keyboard?.off('keydown-Z', this.toggleScope);
    this.scene.input.off('pointerdown', this.onPointerDown);
    this.keys.e.removeAllListeners();
    for (const key of [this.keys.space, this.keys.g, this.keys.t]) key.removeAllListeners();
    this.scene.input.keyboard?.removeAllKeys();
  }
}
