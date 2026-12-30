import { describe, expect, it, vi } from 'vitest';
import { BT_SENT_KEY, firstVisitTraining } from './basic-training-route';

describe('first visit routing', () => {
  it('keeps query parameters and sends a new player to training only once', () => {
    const state = new Map<string, string>();
    const storage = () => ({
      getItem: (key: string) => state.get(key) ?? null,
      setItem: (key: string, value: string) => state.set(key, value),
    });
    const home = new URL('https://example.test/game/?dev=1');
    const training = firstVisitTraining(home, storage);
    expect(training?.search).toBe('?dev=1&mission=boot-camp&go=1');
    expect(state.get(BT_SENT_KEY)).toBe('1');
    expect(firstVisitTraining(home, storage)).toBeNull();
  });

  it('a link straight to boot camp counts as the first visit', () => {
    const state = new Map<string, string>();
    const storage = () => ({
      getItem: (key: string) => state.get(key) ?? null,
      setItem: (key: string, value: string) => state.set(key, value),
    });
    const link = new URL('https://example.test/game/?mission=boot-camp&go=1');
    expect(firstVisitTraining(link, storage)).toBeNull();
    expect(firstVisitTraining(new URL('https://example.test/game/'), storage)).toBeNull();
  });

  it.each(['?scene=hub', '?mission=mission-03', '?autoplay=1', '?stress=1', '#replay=abc'])(
    'preserves deep link %s without marking the first visit',
    (suffix) => {
      const storage = vi.fn();
      expect(firstVisitTraining(new URL(`https://example.test/${suffix}`), storage)).toBeNull();
      expect(storage).not.toHaveBeenCalled();
    },
  );
});
