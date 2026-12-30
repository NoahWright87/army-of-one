/**
 * Scripts that fail to download. First the import is tried again a few times. A browser may
 * remember the failure, and after an update the file may be gone for good, so then the page
 * reloads itself (what a player would do), at most twice. Only for loading a screen: nothing is
 * lost there. `index.html` does the same for the entry script, sharing the counter.
 */
export const MODULE_RETRY_WAITS_MS: readonly number[] = [500, 1500, 4000];
export const MAX_RELOADS = 2;
export const RELOADS_KEY = 'aoo:reloads';

export interface PageControl {
  wait(ms: number): Promise<void>;
  /** Counts this reload and starts it; false: enough of them already, or no way to count. */
  reload(): boolean;
}

const page: PageControl = {
  wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  reload() {
    try {
      const n = Number(sessionStorage.getItem(RELOADS_KEY) ?? 0);
      if (n >= MAX_RELOADS) return false;
      sessionStorage.setItem(RELOADS_KEY, String(n + 1));
    } catch {
      return false; // can't count them: never risk reloading for ever
    }
    location.reload();
    return true;
  },
};

/** A download that failed, not a bug in the script: only that is worth another try. */
export function isDownloadError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /dynamically imported module|importing a module script failed|module script|preload CSS/i.test(
      error.message,
    )
  );
}

export async function loadModule<T>(load: () => Promise<T>, ctl: PageControl = page): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (error) {
      if (!isDownloadError(error)) throw error;
      const ms = MODULE_RETRY_WAITS_MS[attempt];
      if (ms !== undefined) await ctl.wait(ms);
      else if (ctl.reload())
        return new Promise<T>(() => {}); // the page is going away
      else throw error;
    }
  }
}

/** The screen is up: the next failure gets its reloads again. */
export function loadedFine(): void {
  try {
    sessionStorage.removeItem(RELOADS_KEY);
  } catch {
    // Nothing was counted.
  }
}
