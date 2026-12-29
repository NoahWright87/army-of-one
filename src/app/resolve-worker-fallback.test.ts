import { expect, it, vi } from 'vitest';
import {
  createWorkerResolveRunner,
  type ResolveCallbacks,
  type ResolveRequest,
  type ResolveRunner,
} from './resolve-runner';

const setup = () => {
  const workers: Pick<Worker, 'onmessage' | 'onerror' | 'postMessage' | 'terminate'>[] = [];
  const cancel = vi.fn();
  const fallback = { kind: 'inline', start: vi.fn(() => ({ cancel })) } satisfies ResolveRunner;
  const runner = createWorkerResolveRunner(() => {
    const w = { onmessage: null, onerror: null, postMessage: vi.fn(), terminate: vi.fn() };
    workers.push(w);
    return w as unknown as Worker;
  }, fallback);
  const cb = { onProgress: vi.fn(), onDone: vi.fn(), onError: vi.fn() } satisfies ResolveCallbacks;
  const fail = (message?: string) =>
    workers.at(-1)!.onerror!.call(workers.at(-1) as Worker, { message } as ErrorEvent);
  return { workers, cancel, fallback, runner, cb, fail };
};
const req = {} as ResolveRequest;

it('resolves on the page when the worker file is gone (the site was updated under it)', () => {
  const { workers, cancel, fallback, runner, cb, fail } = setup();
  const job = runner.start(req, cb);
  fail();
  expect(fallback.start).toHaveBeenCalledWith(req, cb);
  expect(cb.onError).not.toHaveBeenCalled();
  job.cancel();
  expect(cancel).toHaveBeenCalledTimes(1);
  // It won't come back: don't ask again.
  runner.start(req, cb);
  expect(workers).toHaveLength(1);
  expect(fallback.start).toHaveBeenCalledTimes(2);
});

it('still reports a worker whose code fails', () => {
  const { fallback, runner, cb, fail } = setup();
  runner.start(req, cb);
  fail('boom');
  expect(cb.onError).toHaveBeenCalledWith('boom');
  expect(fallback.start).not.toHaveBeenCalled();
});

it('does not start over once cancelled', () => {
  const { fallback, runner, cb, fail } = setup();
  runner.start(req, cb).cancel();
  fail();
  expect(fallback.start).not.toHaveBeenCalled();
  expect(cb.onError).not.toHaveBeenCalled();
});
