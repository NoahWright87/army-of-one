import { isBreakableProp, wreckImage } from '../src/content/prop-destruction';
import { CREDITS } from '../src/content/credits';
import { suppliers } from '../src/content/suppliers';
import { recipes, source } from './prop-recipes';

const packs = {
  furniture: ['Furniture Bits', '96d5930a8dbdb363409bbc2d3341718b00e17c9c'],
  dungeon: ['Dungeon Remastered', 'b0ca9bd96a8072ab36a3a5464f00ed1e06a16d07'],
} as const;
const kenneyPacks: Record<string, string> = {
  'kenney/furniture': 'Furniture Kit 2.0',
  'kenney/car': 'Car Kit 3.1',
  'kenney/building': 'Building Kit 1.0',
};
const license = {
  license: 'CC0-1.0',
  terms: 'https://creativecommons.org/publicdomain/zero/1.0/',
  verified: '2026-12-24',
};
export const originalPropsCreator = {
  name: 'Army of One',
  url: 'https://github.com/NoahWright87/army-of-one',
};
const models = [
  ...new Set(
    Object.values(recipes)
      .flat()
      .map((p) => p.model),
  ),
];
export const manifest = [
  {
    ...license,
    id: 'quaternius-soldier',
    creator: suppliers.quaternius,
    original: 'Standard mannequin, animations, guns and SWAT helmet',
    pack: 'Universal Animation Library Standard, Universal Animation Library 2 Standard, Ultimate Gun Pack, Ultimate Modular Men',
    url: 'https://quaternius.com/',
    evidence: 'assets/models/quaternius/License.txt',
    files: ['mannequin', 'animations', 'climb', 'gear'].map(
      (n) => 'assets/models/quaternius/' + n + '.glb',
    ),
    sprites: ['assets/soldiers/*.png', 'assets/npcs/*.png'],
    uses: ['soldiers', 'HQ NPCs'],
    changes: 'Split, slimmed, fitted and baked. See docs/art/SOLDIER-LAB.md for mirror history.',
  },
  ...models.map((original) => {
    const file = source(original);
    const uses = (Object.keys(recipes) as (keyof typeof recipes)[]).filter((k) =>
      recipes[k].some((p) => p.model === original),
    );
    const outputs = {
      uses,
      sprites: [
        ...uses.map((k) => 'assets/props/prop_' + k + '.png'),
        ...uses
          .filter(isBreakableProp)
          .map((k) => 'assets/props-damaged/' + wreckImage(k) + '.png'),
      ],
    };
    if (original.startsWith('codex-generated/')) {
      return {
        ...license,
        ...outputs,
        id: original.replaceAll('/', '-'),
        original: original.split('/')[1]!,
        creator: originalPropsCreator,
        pack: 'Original prop models',
        url: originalPropsCreator.url + '/tree/main/assets/models/codex-generated',
        evidence: 'assets/models/codex-generated/LICENSE.txt',
        files: ['assets/models/' + file],
        changes: 'Original editable model, fitted and baked with the overhead prop renderer',
      };
    }
    if (original.startsWith('kenney/')) {
      const [, kit, name] = original.split('/');
      if (!kit || !name) throw new Error('Invalid model path ' + original);
      const folder = 'kenney/' + kit;
      const pack = kenneyPacks[folder];
      if (!pack) throw new Error('Unknown Kenney pack ' + folder);
      return {
        ...license,
        ...outputs,
        id: original.replaceAll('/', '-'),
        original: name,
        creator: suppliers.kenney,
        pack,
        url: 'https://kenney.nl/assets/' + kit + '-kit',
        evidence: 'assets/models/' + folder + '/License.txt',
        files: [
          'assets/models/' + file,
          ...(kit === 'furniture' ? [] : ['assets/models/' + folder + '/Textures/colormap.png']),
        ],
        changes: 'Fit, orient, tint, compose and ink per tools/prop-recipes.ts',
      };
    }
    const folder = file.startsWith('dungeon/') ? 'dungeon' : 'furniture';
    const [pack, sha] = packs[folder];
    const url =
      'https://github.com/KayKit-Game-Assets/KayKit-' +
      pack.replaceAll(' ', '-') +
      '-1.0/tree/' +
      sha;
    return {
      ...license,
      id: 'kaykit-' + folder + '-' + original,
      original,
      creator: suppliers.kaykit,
      pack,
      url,
      evidence: 'assets/models/' + folder + '/LICENSE.txt',
      files: [
        file,
        ...(folder === 'furniture'
          ? ['furniture/' + original + '.bin', 'furniture/furniturebits_texture.png']
          : []),
      ].map((f) => 'assets/models/' + f),
      ...outputs,
      changes:
        'Fit, compose and ink per tools/prop-recipes.ts' +
        (original.endsWith('_pillows') ? ', muted upholstery tint' : ''),
    };
  }),
];

export function creditList() {
  const entries = new Map<string, string>();
  for (const m of manifest) {
    entries.set(
      m.url,
      `- [${m.creator.name}](${m.creator.url}) — [${m.pack}](${m.url}) · [${m.license}](../../${m.evidence})`,
    );
  }
  return [
    '# Allied Suppliers',
    '',
    ...entries.values(),
    '',
    'Thank you to these artists. Please visit their collections and support their work.',
    'Credit implies no affiliation or endorsement. [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) requires no attribution.',
    '',
    '## Briefing photos',
    '',
    ...CREDITS.filter((c) => c.use.includes('briefing:')).map(
      (c) => `- [${c.work}](${c.url}) — ${c.by} · ${c.license}`,
    ),
    '',
    '[Import and bake instructions](PROP-IMPORTS.md) · [Soldier sources and bake](SOLDIER-LAB.md)',
    '',
  ].join('\n');
}
