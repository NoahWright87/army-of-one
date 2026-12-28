/**
 * Runs the 3d-to-2d tool (https://github.com/NoahWright87/3d-to-2d), which makes our sprites from 3D
 * models. npx fetches it the first time. To try a change to the tool, point `SPRITE_TOOL` at a
 * checkout of it.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The version our sprites are made with. Move it on purpose, and bake again. */
export const SPRITE_TOOL_VERSION = '8d2be13631fd8f13207466157e009b2700b3a887';
/** npm 12 wants to be told it may run something that isn't in its registry. */
const PACKAGE = `https://github.com/NoahWright87/3d-to-2d/archive/${SPRITE_TOOL_VERSION}.tar.gz`;

export function spriteTool(...args: string[]): void {
  const checkout = process.env.SPRITE_TOOL;
  const [command, first] = checkout
    ? [process.execPath, [join(checkout, 'cli/3d-to-2d.mjs')]]
    : ['npx', ['--yes', '--allow-remote=all', PACKAGE]];
  const { status, error } = spawnSync(command, [...first, ...args], {
    stdio: 'inherit',
    shell: command === 'npx' && process.platform === 'win32',
  });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

/** Hand the tool a list, as a file that is gone afterwards. */
export function withJson(data: unknown, use: (path: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'sprites-'));
  const clean = (): void => rmSync(dir, { recursive: true, force: true });
  process.once('exit', clean);
  const path = join(dir, 'list.json');
  writeFileSync(path, JSON.stringify(data, null, 2));
  use(path);
  clean();
}
