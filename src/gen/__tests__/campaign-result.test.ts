import { describe, expect, it } from 'vitest';
import type { LaneTruth, MissionState, RoleId, SoldierRecord } from '../../contracts/mission';
import { levelResult } from '../campaign-result';

const S = 60;
function soldier(n: number, spawnTick: number, roleId?: RoleId): SoldierRecord {
  return {
    id: `S${n}`,
    ordinal: n,
    spawnPointId: 'beach',
    spawnTick,
    ...(roleId ? { roleId } : {}),
    segments: [],
  };
}
const lane = (id: string, end: LaneTruth['end']): LaneTruth => ({
  soldierId: id,
  recordedFrom: 0,
  recordedTo: 0,
  spans: [],
  end,
  markers: [],
});

describe('levelResult', () => {
  it('counts losses and survivors (O’s too) up to the win', () => {
    const win = 100 * S;
    const mission: MissionState = {
      schemaVersion: 1,
      missionId: 'r',
      attemptCount: 5,
      soldiers: [
        soldier(1, 0, 'gunner'), // dies
        soldier(2, 10 * S, 'gunner'), // an O
        soldier(3, 20 * S), // alive at the win
        soldier(4, 30 * S, 'grenadier'), // never spawned
        soldier(5, 40 * S, 'grenadier'), // dies after the win: survives
      ],
      lanes: [
        lane('S1', { kind: 'death', tick: 5 * S }),
        lane('S2', { kind: 'open', tick: 50 * S }),
        lane('S3', { kind: 'complete', tick: win }),
        lane('S4', { kind: 'neverSpawned' }),
        lane('S5', { kind: 'death', tick: win + 60 }),
      ],
      completed: { attempt: 5, tick: win, bySoldierId: 'S3' },
    };
    const r = levelResult({ level: 4, mission })!;
    expect(r).toEqual({
      level: 4,
      battleTicks: win,
      spawned: 4,
      lost: 1,
      survivors: { heavy: 1, infantry: 2 },
    });
  });

  it('is null for a mission not won', () => {
    const mission: MissionState = {
      schemaVersion: 1,
      missionId: 'r',
      attemptCount: 0,
      soldiers: [],
      lanes: [],
    };
    expect(levelResult({ level: 0, mission })).toBeNull();
  });
});
