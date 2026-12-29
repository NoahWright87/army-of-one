import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { keepScreenOn } from './keep-screen-on';

beforeEach(() => {
  vi.stubGlobal('document', { visibilityState: 'visible' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('holds the screen on while wanted, asks again when the browser drops it, and lets go', async () => {
  vi.useFakeTimers();
  const locks: { released: boolean; release: () => Promise<void> }[] = [];
  const request = vi.fn(async () => {
    const lock = {
      released: false,
      release: async () => {
        lock.released = true;
      },
    };
    locks.push(lock);
    return lock;
  });
  vi.stubGlobal('navigator', { wakeLock: { request } });
  let wanted = true;
  const stop = keepScreenOn(() => wanted);
  await vi.advanceTimersByTimeAsync(5000);
  expect(request).toHaveBeenCalledTimes(1);
  locks[0]!.released = true; // the page was hidden
  await vi.advanceTimersByTimeAsync(1000);
  expect(request).toHaveBeenCalledTimes(2);
  wanted = false;
  await vi.advanceTimersByTimeAsync(1000);
  expect(locks[1]!.released).toBe(true);
  stop();
});

it('keeps asking when refused, and does nothing where it is not supported', async () => {
  vi.useFakeTimers();
  const request = vi.fn(async () => Promise.reject(new Error('low battery')));
  vi.stubGlobal('navigator', { wakeLock: { request } });
  const stop = keepScreenOn(() => true);
  await vi.advanceTimersByTimeAsync(3000);
  expect(request.mock.calls.length).toBeGreaterThan(1);
  stop();
  vi.stubGlobal('navigator', {});
  keepScreenOn(() => true)();
  await vi.advanceTimersByTimeAsync(1000);
});
