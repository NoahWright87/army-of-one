import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countGraphicsReload,
  GRAPHICS_RELOAD_WINDOW_MS,
  graphicsRecovery,
} from './graphics-recovery';

const hooks = (reloads: boolean) => ({
  lost: vi.fn(),
  restored: vi.fn(),
  reload: vi.fn(() => reloads),
  fail: vi.fn(),
});

describe('lost graphics', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('holds, then carries on when they come back, every time', () => {
    const h = hooks(true);
    const r = graphicsRecovery(h, 1000);
    for (let i = 1; i <= 3; i++) {
      r.lost();
      r.lost();
      vi.advanceTimersByTime(900);
      r.restored();
      vi.advanceTimersByTime(5000);
      expect(h.lost).toHaveBeenCalledTimes(i);
      expect(h.restored).toHaveBeenCalledTimes(i);
    }
    expect(h.reload).not.toHaveBeenCalled();
  });

  it('reloads when they stay away, and gives up only when it may not', () => {
    const h = hooks(true);
    graphicsRecovery(h, 1000).lost();
    vi.advanceTimersByTime(1000);
    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.fail).not.toHaveBeenCalled();
    const stuck = hooks(false);
    graphicsRecovery(stuck, 1000).lost();
    vi.advanceTimersByTime(1000);
    expect(stuck.fail).toHaveBeenCalledTimes(1);
  });

  it('counts only recent reloads', () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    } as Storage;
    const at = (t: number) => countGraphicsReload(() => store, t);
    expect([at(0), at(1000), at(2000)]).toEqual([true, true, false]);
    expect(at(GRAPHICS_RELOAD_WINDOW_MS + 500)).toBe(true);
    expect(
      countGraphicsReload(() => {
        throw new Error('blocked');
      }, 0),
    ).toBe(false);
  });
});
