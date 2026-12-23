/**
 * Work by other people that ships with, or was used to make, the game. The in-game credits page
 * (not built yet) should read this list; add an entry in the same change that adds the work.
 */
export interface Credit {
  work: string;
  by: string;
  license: string;
  url: string;
  /** What we use it for. */
  use: string;
}

export const CREDITS: readonly Credit[] = [
  {
    work: 'Universal Animation Library',
    by: 'Quaternius',
    license: 'CC0 1.0',
    url: 'https://quaternius.com/packs/universalanimationlibrary.html',
    use: 'The 3D body and movements that soldier sprites are rendered from',
  },
  {
    work: 'Ultimate Gun Pack',
    by: 'Quaternius',
    license: 'CC0 1.0',
    url: 'https://quaternius.com/packs/ultimategun.html',
    use: 'The carbine, SMG and sniper rifle in the soldier lab',
  },
  {
    work: 'Ultimate Modular Men',
    by: 'Quaternius',
    license: 'CC0 1.0',
    url: 'https://poly.pizza/m/Btfn3G5Xv4',
    use: 'The riot helmet in the soldier lab',
  },
  {
    work: 'three.js',
    by: 'three.js authors',
    license: 'MIT',
    url: 'https://threejs.org',
    use: 'Renders 3D soldiers into sprites',
  },
  {
    work: 'Phaser',
    by: 'Phaser Studio Inc',
    license: 'MIT',
    url: 'https://phaser.io',
    use: 'The game engine',
  },
];
