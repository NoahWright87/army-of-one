import { roleDef } from '../../content/roles';
import { str, strDynamic } from '../../content/strings';
import { meters } from '../../content/units';
import type { SoldierPerformance } from '../../sim/tape/soldier-performance';
import { el, injectStyle } from '../dom';

const CSS = `
.aoo-performance { background: #151c23; border: 1px solid #64717b; border-radius: 10px;
  padding: 16px; color: #e7e9ec; width: min(1000px, 94vw); max-height: 86vh;
  overflow: auto; font: 14px system-ui, sans-serif; }
.aoo-performance::backdrop { background: #0008; }
.aoo-performance header { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.aoo-performance h2 { margin: 0; font-size: 18px; }
.aoo-performance button { border: 0; border-radius: 6px; padding: 10px; background: #ffd34d; cursor: pointer; }
.aoo-performance p { color: #b2bdc7; max-width: 75ch; }
.aoo-performance table { border-collapse: collapse; width: 100%; white-space: nowrap; font-variant-numeric: tabular-nums; }
.aoo-performance th, .aoo-performance td { padding: 7px 9px; text-align: right; border-bottom: 1px solid #35424d; }
.aoo-performance th:first-child, .aoo-performance td:first-child { text-align: left; position: sticky; left: 0; background: #151c23; }
.aoo-performance tr.group { background: #26333e; font-weight: bold; }
.aoo-performance .table-scroll { overflow-x: auto; }
`;

function values(row: SoldierPerformance): string[] {
  return [
    row.damageDone.toFixed(0),
    row.damageTaken.toFixed(0),
    String(row.shots),
    row.resolvedShots ? `${Math.round((row.hits / row.resolvedShots) * 100)}%` : '—',
    (row.distance / meters(1)).toFixed(1),
    String(row.kills),
    String(row.interactions),
  ];
}

export function showSoldierPerformance(
  parent: HTMLElement,
  rows: readonly SoldierPerformance[],
): void {
  injectStyle('aoo-performance-css', CSS);
  const dialog = el('dialog', 'aoo-performance');
  const header = el('header');
  const close = el('button', undefined, str('performance.close'));
  close.onclick = () => dialog.close();
  header.append(el('h2', '', str('performance.title')), close);
  dialog.append(header, el('p', '', str('performance.note')));
  const wrap = el('div', 'table-scroll');
  const table = el('table');
  const heading = el('tr');
  heading.append(
    ...[
      'soldier',
      'count',
      'damageDone',
      'damageTaken',
      'shots',
      'accuracy',
      'distance',
      'kills',
      'interactions',
    ].map((key) => el('th', '', strDynamic(`performance.${key}`))),
  );
  table.append(heading);
  const groups = new Map<string, SoldierPerformance[]>();
  for (const row of rows) {
    const key = `${row.team}:${row.role}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const log: object[] = [];
  function add(label: string, count: string, row: SoldierPerformance, group = false): void {
    const tr = el('tr', group ? 'group' : '');
    tr.append(...[label, count, ...values(row)].map((value) => el('td', '', value)));
    table.append(tr);
    log.push({
      soldier: label,
      count,
      ...row,
      accuracy: row.resolvedShots ? row.hits / row.resolvedShots : null,
      distanceMetres: row.distance / meters(1),
    });
  }
  for (const [, group] of [...groups].sort(([a], [b]) => b.localeCompare(a))) {
    const first = group[0]!;
    const total = { ...first, id: '' };
    for (const key of [
      'damageDone',
      'damageTaken',
      'shots',
      'resolvedShots',
      'hits',
      'distance',
      'kills',
      'interactions',
    ] as const) {
      total[key] = group.reduce((sum, row) => sum + row[key], 0);
    }
    add(
      `${str(first.team === 'player' ? 'performance.allies' : 'performance.enemies')} · ${strDynamic(roleDef(first.role).nameKey)}`,
      String(group.length),
      total,
      true,
    );
    for (const row of group) add(row.id, '', row);
  }
  console.table(log);
  wrap.append(table);
  dialog.append(wrap);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  parent.append(dialog);
  dialog.showModal();
}
