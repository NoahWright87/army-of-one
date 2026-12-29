/**
 * The browser can take the graphics away at any time (a driver hiccup, the computer sleeping, too
 * little memory), and usually hands them back within a second or two; Phaser then uploads
 * everything again. So: hold the battle, save, wait. If they don't come back, reload the page (what
 * a player would do; the battle goes on from the save), but not over and over.
 */
import { watchForStall } from './runtime-errors';

/** How long the browser gets, with the page in view, before the page reloads itself. */
export const GRAPHICS_WAIT_MS = 5000;
export const MAX_GRAPHICS_RELOADS = 2;
/** Reloads longer ago than this don't count. */
export const GRAPHICS_RELOAD_WINDOW_MS = 10 * 60_000;
export const GRAPHICS_RELOADS_KEY = 'aoo:graphics-reloads';

export interface GraphicsHooks {
  /** Gone: stop the battle and save. */
  lost(): void;
  /** Back, and drawn again. */
  restored(): void;
  /** They stay away: reloads the page. False: not (again). */
  reload(): boolean;
  /** Nothing left to try. */
  fail(): void;
}

export function graphicsRecovery(
  hooks: GraphicsHooks,
  waitMs = GRAPHICS_WAIT_MS,
): { lost(): void; restored(): void } {
  let waiting: ReturnType<typeof watchForStall> | null = null;
  return {
    lost() {
      if (waiting) return;
      waiting = watchForStall('graphics', waitMs, () => {
        if (!hooks.reload()) hooks.fail();
      });
      hooks.lost();
    },
    restored() {
      if (!waiting) return;
      waiting.stop();
      waiting = null;
      hooks.restored();
    },
  };
}

/** Counts a reload; false: there were enough lately, or no way to count them. */
export function countGraphicsReload(storage: () => Storage, now: number): boolean {
  try {
    const store = storage();
    const saved: unknown = JSON.parse(store.getItem(GRAPHICS_RELOADS_KEY) ?? '[]');
    const recent = (Array.isArray(saved) ? saved : []).filter(
      (t) => typeof t === 'number' && now - t < GRAPHICS_RELOAD_WINDOW_MS,
    );
    if (recent.length >= MAX_GRAPHICS_RELOADS) return false;
    store.setItem(GRAPHICS_RELOADS_KEY, JSON.stringify([...recent, now]));
    return true;
  } catch {
    return false;
  }
}
