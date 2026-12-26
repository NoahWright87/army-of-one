import bakedProps from '../src/content/baked-props.json';
/**
 * `npm run gen:placeholders` also writes `docs/art/PROPS.md` ([D251]): the shopping list of props
 * to find in asset packs, from `src/content/props.ts`.
 */
import { PROPS, PROP_KEYS, propImage, propPixels, type PropDef } from '../src/content/props';

const PLACES: Record<PropDef['where'], string> = {
  house: 'Inside houses',
  garage: 'Garages',
  yard: 'Yards and streets',
  office: 'Offices',
  depot: 'Warehouses and workshops',
  base: 'Around the HQ base',
  battlefield: 'WW2 battlefields',
};

export function propsMarkdown(): string {
  const out = [
    '# Props to find',
    '',
    'Generated from `src/content/props.ts` by `npm run gen:placeholders`; edit that file, not this one.',
    '',
    'Each picture is seen from straight above with the **front at the bottom edge** (the pale stripe',
    'on the placeholder). Sizes are real feet, width × depth. "Repeats" means copies are laid end to',
    'end, so both ends should be plain. The placeholder is `assets/placeholder/PLACEHOLDER__<key>.png`.',
    '',
    "Before committing a sprite, check that its pack's license allows it. This repo is public: most",
    'packs allow baked pictures in a game but not passing on the models, so models stay out of it.',
    '',
  ];
  for (const [where, title] of Object.entries(PLACES)) {
    out.push(`## ${title}`, '', '| | Prop | Size (ft) | Pixels | What to look for | Key |');
    out.push('|---|---|---|---|---|---|');
    for (const k of PROP_KEYS) {
      const p: PropDef = PROPS[k];
      if (p.where !== where) continue;
      const px = propPixels(k);
      out.push(
        `| [${bakedProps.includes(k) ? 'x' : ' '}] | ${p.label} | ${p.size[0]} × ${p.size[1]}${p.repeats ? ', repeats' : ''} | ${px.w} × ${px.h} | ${p.brief} | \`${propImage(k)}\` |`,
      );
    }
    out.push('');
  }
  return out.join('\n');
}
