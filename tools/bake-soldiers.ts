/**
 * Bake the 3D soldier into the sprites the game uses (assets/soldiers/), with the 3d-to-2d tool.
 * Run it after changing src/content/soldier-pack.ts, or moving to a new version of the tool.
 *
 *   npm run bake:soldiers [-- --only arms_medium_rifle,wear_medium] [--preview dir]
 *
 * `--points` renders nothing: it only updates where muzzles and joints are, in seconds.
 *
 * Takes minutes without a graphics card. `--preview` also writes each sheet in color, for looking
 * at. Needs Chrome (set CHROME_PATH if it isn't found).
 */
import { bakeList } from './soldier-bake-list';
import { spriteTool, withJson } from './sprite-tool';

withJson(bakeList(), (list) =>
  spriteTool(
    'soldier',
    'bake',
    '--config',
    list,
    '--out',
    'assets/soldiers',
    ...process.argv.slice(2),
  ),
);
