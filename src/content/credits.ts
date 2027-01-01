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
    work: 'Universal Animation Library 2',
    by: 'Quaternius',
    license: 'CC0 1.0',
    url: 'https://quaternius.com/packs/universalanimationlibrary2.html',
    use: 'Soldiers climbing over cover and up cliffs',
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
  {
    work: 'Landing craft off Omaha Beach, 6 June 1944 (Omaha Beachhead, 1948)',
    by: 'US Coast Guard, US Army Center of Military History',
    license: 'Public domain (US government work)',
    url: 'https://www.ibiblio.org/hyperwar/USA/USA-A-Omaha/USA-A-Omaha-3.html',
    use: 'Omaha Beach briefing: omaha-landing.webp',
  },
  {
    work: 'Pillbox near Vierville draw (Omaha Beachhead, 1948)',
    by: 'US Army, US Army Center of Military History',
    license: 'Public domain (US government work)',
    url: 'https://www.ibiblio.org/hyperwar/USA/USA-A-Omaha/USA-A-Omaha-2.html',
    use: 'Omaha Beach briefing: omaha-pillbox.webp',
  },
  {
    work: 'Over the sea wall at Utah Beach (SC 190062)',
    by: 'US Army Signal Corps, US National Archives',
    license: 'Public domain (US government work)',
    url: 'https://www.history.navy.mil/content/history/nhhc/our-collections/photography/wars-and-events/world-war-ii/d-day/SC-190062.html',
    use: 'Normandy briefing: utah-sea-wall.webp',
  },
  {
    work: 'Eisenhower with paratroopers, 5 June 1944 (SC 194399)',
    by: 'US Army, Library of Congress',
    license: 'Public domain (US government work)',
    url: 'https://loc.gov/pictures/resource/cph.3a26521/',
    use: 'Normandy briefing: eisenhower-101st.webp',
  },
  {
    work: 'Pegasus Bridge, 9 June 1944 (B 5288)',
    by: 'Sgt Christie, British Army, Imperial War Museums',
    license: 'Public domain (expired Crown copyright)',
    url: 'https://commons.wikimedia.org/wiki/File:Pegasus_Bridge,_June_1944_B5288.jpg',
    use: 'Pegasus Bridge briefing: pegasus-bridge.webp',
  },
  {
    work: 'The British Army in Normandy 1944 (B 7035)',
    by: 'Sgt Johnson, British Army, Imperial War Museums',
    license: 'Public domain (expired Crown copyright)',
    url: 'https://commons.wikimedia.org/wiki/File:The_British_Army_in_Normandy_1944_B7035.jpg',
    use: 'Pegasus Bridge briefing: horsa-glider.webp',
  },
  {
    work: 'Natural Earth, 1:10m land',
    by: 'Natural Earth',
    license: 'Public domain',
    url: 'https://www.naturalearthdata.com',
    use: 'The coastline of the WW2 campaign map: coasts/normandy.json',
  },
];
