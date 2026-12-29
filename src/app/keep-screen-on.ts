/**
 * Keeps a phone's screen from dimming while `wanted()` (Screen Wake Lock). The browser drops the
 * lock whenever the page is hidden, and may refuse it (low battery, an old browser): it just asks
 * again at the next look.
 */
export function keepScreenOn(wanted: () => boolean, everyMs = 1000): () => void {
  let lock: WakeLockSentinel | null = null;
  let asking = false;
  let stopped = false;
  const want = () => !stopped && document.visibilityState === 'visible' && wanted();
  const look = async () => {
    if (asking) return;
    if (!want()) {
      const old = lock;
      lock = null;
      await old?.release().catch(() => {});
      return;
    }
    if ((lock && !lock.released) || !('wakeLock' in navigator)) return;
    asking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
    } catch {
      lock = null;
    } finally {
      asking = false;
    }
    if (!want()) void look();
  };
  const timer = setInterval(() => void look(), everyMs);
  void look();
  return () => {
    stopped = true;
    clearInterval(timer);
    void look();
  };
}
