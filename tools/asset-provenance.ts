import { suppliers } from '../src/content/suppliers';
import { recipes, source } from './prop-recipes';

const packs = {
  furniture: ['Furniture Bits', '96d5930a8dbdb363409bbc2d3341718b00e17c9c'],
  dungeon: ['Dungeon Remastered', 'b0ca9bd96a8072ab36a3a5464f00ed1e06a16d07'],
} as const;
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
    evidence: 'assets/models/quaternius/License.txt',
    files: ['mannequin', 'animations', 'gear'].map((n) => 'assets/models/quaternius/' + n + '.glb'),
    sprites: ['assets/soldiers/*.png'],
    uses: ['soldiers'],
    changes: 'Split, slimmed, fitted and baked. See docs/art/SOLDIER-LAB.md for mirror history.',
  },
  ...models.map((original) => {
    const file = source(original);
    const folder = file.startsWith('dungeon/') ? 'dungeon' : 'furniture';
    const [pack, sha] = packs[folder];
    const url =
      'https://github.com/KayKit-Game-Assets/KayKit-' +
      pack.replaceAll(' ', '-') +
      '-1.0/tree/' +
      sha;
    const uses = Object.keys(recipes).filter((k) =>
      recipes[k as keyof typeof recipes].some((p) => p.model === original),
    );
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
      uses,
      sprites: uses.map((k) => 'assets/props/prop_' + k + '.png'),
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
    '[Import and bake instructions](PROP-IMPORTS.md) · [Soldier sources and bake](SOLDIER-LAB.md)',
    '',
  ].join('\n');
}
