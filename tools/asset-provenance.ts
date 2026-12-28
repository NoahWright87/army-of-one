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
/** The models are in the 3d-to-2d repo, with the licenses they came with. */
const MODELS = 'https://github.com/NoahWright87/3d-to-2d/blob/main/public/models/';
const license = {
  license: 'CC0-1.0',
  terms: 'https://creativecommons.org/publicdomain/zero/1.0/',
  verified: '2026-12-24',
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
    pack: 'Universal Animation Library Standard, Ultimate Gun Pack, Ultimate Modular Men',
    url: 'https://quaternius.com/',
    evidence: 'quaternius/License.txt',
    files: ['mannequin', 'animations', 'gear'].map((n) => 'quaternius/' + n + '.glb'),
    sprites: ['assets/soldiers/*.png'],
    uses: ['soldiers'],
    changes:
      'Split, slimmed, fitted and baked. Mirror history: docs/ADDING-MODELS.md in the 3d-to-2d repo.',
  },
  ...models.map((original) => {
    const file = source(original);
    const uses = Object.keys(recipes).filter((k) =>
      recipes[k as keyof typeof recipes].some((p) => p.model === original),
    );
    const outputs = { uses, sprites: uses.map((k) => 'assets/props/prop_' + k + '.png') };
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
        evidence: folder + '/License.txt',
        files: [file, ...(kit === 'furniture' ? [] : [folder + '/Textures/colormap.png'])],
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
      evidence: folder + '/LICENSE.txt',
      files: [
        file,
        ...(folder === 'furniture'
          ? ['furniture/' + original + '.bin', 'furniture/furniturebits_texture.png']
          : []),
      ],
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
      `- [${m.creator.name}](${m.creator.url}) — [${m.pack}](${m.url}) · [${m.license}](${MODELS}${m.evidence})`,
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
