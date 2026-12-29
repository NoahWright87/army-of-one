import { describe, expect, it } from 'vitest';
import { MODULE_RETRY_WAITS_MS, loadModule } from './load-module';

const failed = () => new TypeError('Failed to fetch dynamically imported module: /main.js');
const run = (failures: number, canReload = true, error: () => Error = failed) => {
  const log: (number | 'reload')[] = [];
  let calls = 0;
  const result = loadModule(
    async () => {
      if (calls++ < failures) throw error();
      return 'screen';
    },
    {
      wait: async (ms) => void log.push(ms),
      reload: () => {
        if (canReload) log.push('reload');
        return canReload;
      },
    },
  );
  return { log, result, calls: () => calls };
};

describe('loading a script', () => {
  it('tries again when the download fails', async () => {
    const r = run(2);
    expect(await r.result).toBe('screen');
    expect(r.log).toEqual(MODULE_RETRY_WAITS_MS.slice(0, 2));
  });

  it('reloads the page when that is no use, without showing an error', async () => {
    const r = run(Infinity);
    const first = await Promise.race([
      r.result,
      new Promise((done) => setTimeout(() => done('still waiting'), 20)),
    ]);
    expect(first).toBe('still waiting');
    expect(r.log).toEqual([...MODULE_RETRY_WAITS_MS, 'reload']);
  });

  it('shows the error after enough reloads', async () => {
    await expect(run(Infinity, false).result).rejects.toThrow('Failed to fetch');
  });

  it('does not repeat a bug in the script', async () => {
    const r = run(Infinity, true, () => new Error('x is undefined'));
    await expect(r.result).rejects.toThrow('x is undefined');
    expect(r.calls()).toBe(1);
  });
});
