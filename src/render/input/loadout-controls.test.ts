import { describe, expect, it } from 'vitest';
import { LoadoutControls } from './loadout-controls';

describe('loadout controls (PHASE20, [D260])', () => {
  it('is manual by default, and a press reads true for exactly one tick', () => {
    const c = new LoadoutControls();
    const idle = {
      stance: false,
      swap: false,
      interact: false,
      autoStance: false,
      autoWeapon: false,
      autoReload: false,
    };
    expect(c.read()).toEqual(idle);
    c.pressStance();
    c.pressSwap();
    c.pressSwap();
    c.pressReload();
    c.pressInteract();
    expect(c.read()).toEqual({ ...idle, stance: true, swap: true, reload: true, interact: true });
    expect(c.read()).toEqual(idle);
  });

  it('follows the settings for what is left to the game', () => {
    const auto = { stance: false, weapon: false };
    const c = new LoadoutControls(() => auto);
    auto.stance = true;
    expect(c.read()).toMatchObject({ autoStance: true, autoWeapon: false });
  });
});
