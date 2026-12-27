import type { Tuning } from '../../content/tuning';
import { baseRole } from '../../content/roles';
import { PRECISION_ROLES, throwablesOf, TWIN, type ThrowableDef } from '../../content/touch';
import type { EmoteId } from '../../contracts/mission';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import type { Vec2 } from '../../sim/core/vec';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { WorldView } from '../../sim/view';
import { autoAimRange } from './auto-aim';
import { PAD, type GamepadControls } from './gamepad';
import type { InputSource } from './input-source';
import { dragReticle, SprintFireOrder } from './twin-aim';

const CALLOUTS = [
  [PAD.up, 'countdown'],
  [PAD.right, 'cover'],
  [PAD.left, 'hold'],
] as const;

export class GamepadInput implements InputSource {
  private live: WorldView['soldiers'][number] | undefined;
  private position: Vec2 | null = null;
  private angle: number | undefined;
  private distance = 220;
  private scoped = false;
  private scopeStance = false;
  private scopeCursor: Vec2 | null = null;
  private sprinting = false;
  private enabled = true;
  private throwAim: { button: number; def: ThrowableDef; distance: number } | null = null;
  private pendingThrow: { def: ThrowableDef; distance: number; angle: number } | null = null;
  private readonly edges = new Set<number>();
  private readonly order = new SprintFireOrder();

  constructor(
    private readonly base: InputSource,
    private readonly controls: GamepadControls,
    private readonly tuning: Tuning,
    private readonly liveId: string,
  ) {}

  frame(enabled: boolean): void {
    this.enabled = enabled;
    const pad = this.controls;
    if (!enabled || !pad.active) {
      this.edges.clear();
      this.pendingThrow = null;
      this.throwAim = null;
      this.order.reset();
      this.sprinting = false;
      if (!pad.active) {
        this.angle = undefined;
        this.scopeCursor = null;
        this.scoped = this.scopeStance = false;
      }
      return;
    }
    for (const button of [
      PAD.a,
      PAD.b,
      PAD.x,
      PAD.y,
      PAD.rs,
      PAD.ls,
      PAD.rt,
      PAD.up,
      PAD.right,
      PAD.left,
    ]) {
      if (pad.pressed(button)) this.edges.add(button);
    }

    const aim = pad.aim;
    const tilt = Math.hypot(aim.x, aim.y);
    const move = pad.move;
    const settled =
      this.live?.loadout?.stance === 'braced' || this.live?.loadout?.stance === 'deployed';
    if (tilt && (!this.scoped || this.throwAim) && (!pad.held(PAD.lt) || this.throwAim)) {
      this.angle = Math.atan2(aim.y, aim.x);
    } else if (
      !tilt &&
      !this.scoped &&
      !this.throwAim &&
      !this.pendingThrow &&
      Math.hypot(move.x, move.y) > (settled ? TWIN.walkOffTilt : 0)
    ) {
      this.angle = Math.atan2(move.y, move.x);
    } else this.angle ??= this.live?.facing ?? -Math.PI / 2;
    if (this.throwAim && pad.released(this.throwAim.button)) {
      const { def, distance } = this.throwAim;
      this.pendingThrow = { def, distance, angle: this.angle };
      this.throwAim = null;
    } else if (this.throwAim && !pad.held(this.throwAim.button)) {
      this.throwAim = null;
    }

    if (!this.throwAim && !this.pendingThrow) {
      const def = throwablesOf(this.live?.roleId).find((item) => {
        const button = item.weapon === 'grenade' ? PAD.lb : PAD.rb;
        return pad.pressed(button) && (item.gear || this.live?.loadout?.weapon === item.weapon);
      });
      if (def) {
        if (tilt) this.angle = Math.atan2(aim.y, aim.x);
        this.throwAim = {
          button: def.weapon === 'grenade' ? PAD.lb : PAD.rb,
          def,
          distance: this.tuning[def.weapon].maxRange * TWIN.throwFacingShare,
        };
      }
    }
    if (this.throwAim && tilt) {
      this.throwAim.distance = tilt * this.tuning[this.throwAim.def.weapon].maxRange;
    }
  }

  read(pos: Vec2): SoldierInput {
    if (!this.controls.active) return this.base.read(pos);
    if (!this.enabled) {
      return {
        move: { x: 0, y: 0 },
        aim: this.angle ?? this.live?.facing ?? 0,
        fire: false,
        interact: false,
      };
    }
    this.position = pos;
    const lo = this.live?.loadout;
    const role = baseRole(this.live?.roleId);
    const canScope =
      !!lo && PRECISION_ROLES.includes(role) && (role !== 'sniper' || lo.weapon === 'sniper');
    let stance = this.edges.has(PAD.b);
    if (stance) this.scoped = this.scopeStance = false;
    else if (canScope && this.edges.has(PAD.rs)) {
      this.scoped = !this.scoped;
      this.scopeCursor = null;
      stance = this.scoped
        ? lo.stance === 'standing' || lo.stance === 'sprinting'
        : this.scopeStance;
      this.scopeStance = this.scoped && stance;
    }
    const thrown = this.pendingThrow;
    this.pendingThrow = null;
    const tilt = Math.hypot(this.controls.aim.x, this.controls.aim.y);
    const move = this.controls.move;
    const steady = lo?.stance === 'braced' || lo?.stance === 'deployed';
    const stopped = this.scoped || (steady && Math.hypot(move.x, move.y) < TWIN.walkOffTilt);
    const aiming = this.throwAim;
    const weapon = lo?.weapon;
    const weaponRange =
      weapon === 'mortar' || weapon === 'grenade' || weapon === 'molotov'
        ? this.tuning[weapon].maxRange
        : this.live
          ? autoAimRange(this.tuning, this.live.roleId, this.live.gun)
          : 520;
    const priorDistance = this.distance;
    this.distance =
      thrown?.distance ??
      aiming?.distance ??
      (tilt ? Math.max(30, tilt * weaponRange) : weaponRange * TWIN.throwFacingShare);
    if ((!this.scoped && !this.controls.held(PAD.lt)) || aiming || thrown) this.scopeCursor = null;
    if ((this.scoped || this.controls.held(PAD.lt)) && !thrown && !aiming) {
      const angle = this.angle ?? this.live?.facing ?? -Math.PI / 2;
      this.scopeCursor ??= {
        x: pos.x + Math.cos(angle) * priorDistance,
        y: pos.y + Math.sin(angle) * priorDistance,
      };
      const stride = (weaponRange * (this.controls.held(PAD.lt) ? 0.28 : 0.85)) / TICKS_PER_SECOND;
      const aim = this.controls.aim;
      this.scopeCursor = dragReticle(
        this.scopeCursor,
        pos,
        { x: aim.x * stride, y: aim.y * stride },
        weaponRange,
      );
      const dx = this.scopeCursor.x - pos.x;
      const dy = this.scopeCursor.y - pos.y;
      if (dx || dy) this.angle = Math.atan2(dy, dx);
      this.distance = Math.hypot(dx, dy);
    }
    if (this.edges.has(PAD.ls)) this.sprinting = !this.sprinting;
    else if (Math.hypot(move.x, move.y) < 0.18 || this.scoped) this.sprinting = false;
    const fire = thrown
      ? !thrown.def.gear
      : !aiming && (this.controls.held(PAD.rt) || this.edges.has(PAD.rt));
    const sf = this.order.resolve(!stopped && this.sprinting, fire);
    const emote: EmoteId | undefined = CALLOUTS.find(([button]) => this.edges.has(button))?.[1];
    const input: SoldierInput = {
      move: stopped ? { x: 0, y: 0 } : move,
      aim: thrown?.angle ?? this.angle ?? this.live?.facing ?? 0,
      aimDistance: this.distance,
      interact: this.edges.has(PAD.a),
      ...(aiming ? { aimingThrow: true } : {}),
      fire: thrown ? fire : sf.fire,
      sprint: !thrown && sf.sprint,
      stance,
      reload: this.edges.has(PAD.x),
      swap: this.edges.has(PAD.y),
      ...(thrown?.def.gear ? { [thrown.def.gear]: true } : {}),
      ...(emote ? { emote } : {}),
    };
    this.edges.clear();
    return input;
  }

  observe(view: WorldView): void {
    const prior = this.live;
    this.live = view.soldiers.find((s) => s.id === this.liveId);
    if (
      this.live?.steady &&
      !this.scoped &&
      !prior?.steady &&
      this.live.braceAim !== undefined &&
      !this.controls.aim.x &&
      !this.controls.aim.y
    )
      this.angle = this.live.braceAim;
    if (prior?.loadout?.weapon !== this.live?.loadout?.weapon) {
      this.scoped = this.scopeStance = false;
      this.scopeCursor = null;
      if (this.throwAim && !this.throwAim.def.gear) this.throwAim = null;
    }
    this.base.observe?.(view);
  }

  get scope(): boolean {
    return this.controls.active ? this.scoped : !!this.base.scope;
  }

  get scopeOverride(): boolean | undefined {
    const weapon = this.live?.loadout?.weapon;
    return this.controls.active && (weapon === 'sniper' || weapon === 'mortar')
      ? this.scoped
      : undefined;
  }

  aimTarget(): Vec2 | null {
    return this.controls.active ? null : (this.base.aimTarget?.() ?? null);
  }

  pointerWorld(): Vec2 | null {
    if (!this.controls.active) return this.base.pointerWorld();
    if (!this.position || this.angle === undefined) return null;
    return {
      x: this.position.x + Math.cos(this.angle) * this.distance,
      y: this.position.y + Math.sin(this.angle) * this.distance,
    };
  }

  aimingThrow() {
    return this.controls.active
      ? (this.throwAim?.def.weapon ?? null)
      : (this.base.aimingThrow?.() ?? null);
  }

  cancelThrow(): void {
    this.throwAim = this.pendingThrow = null;
    this.base.cancelThrow?.();
  }

  cameraHint() {
    if (!this.controls.active) return this.base.cameraHint?.() ?? null;
    return this.throwAim
      ? { fitRange: this.tuning[this.throwAim.def.weapon].maxRange * TWIN.throwViewShare }
      : null;
  }

  destroy(): void {
    this.base.destroy();
  }
}
