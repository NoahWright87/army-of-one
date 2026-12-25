/**
 * (PHASE20, [D160]) The stance, weapon and switch presses that don't come from the sticks: keys
 * Z / 1 / 2 / R, the weapon silhouettes and a switch's hint. Presses are latched, so one shorter
 * than a tick still counts once. `read()` is merged into the soldier's input every tick.
 * Stance and gun choice are the player's own unless the settings leave them to the game (auto).
 */
import type { SoldierInput } from '../../sim/entities/soldier';
import { PressLatch } from './input-math';

export interface AutoChoices {
  stance: boolean;
  weapon: boolean;
}

export class LoadoutControls {
  private readonly stanceLatch = new PressLatch();
  private readonly swapLatch = new PressLatch();
  private readonly reloadLatch = new PressLatch();
  private readonly interactLatch = new PressLatch();

  constructor(
    private readonly auto: () => AutoChoices = () => ({ stance: false, weapon: false }),
  ) {}

  get autoStance(): boolean {
    return this.auto().stance;
  }

  get autoWeapon(): boolean {
    return this.auto().weapon;
  }

  pressStance(): void {
    this.stanceLatch.press();
  }

  pressSwap(): void {
    this.swapLatch.press();
  }

  /** (PHASE27) R, or a tap on the gun in hand. */
  pressReload(): void {
    this.reloadLatch.press();
  }

  /** ([D262]) A tap on a switch's hint. */
  pressInteract(): void {
    this.interactLatch.press();
  }

  /** This tick's share of the soldier's input. */
  read(): Pick<
    SoldierInput,
    'stance' | 'swap' | 'autoStance' | 'autoWeapon' | 'autoReload' | 'reload' | 'interact'
  > {
    const reload = this.reloadLatch.consume();
    return {
      ...(reload ? { reload } : {}),
      stance: this.stanceLatch.consume(),
      swap: this.swapLatch.consume(),
      interact: this.interactLatch.consume(),
      autoStance: this.autoStance,
      autoWeapon: this.autoWeapon,
      autoReload: false, // ([D260]) a player reloads when they say so
    };
  }
}
