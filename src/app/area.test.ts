import { describe, expect, it } from 'vitest';
import { HQ_DOCS } from '../content/hq';
import { HQ_AREAS, hqWalkTarget } from '../content/hq-areas';
import { MISSION_DOOR_ID } from '../content/hq-stations';
import { DEFAULT_TUNING } from '../content/tuning';
import { blockToJson, parseBlockObject } from '../gen/block';
import { scenarioContent } from '../gen/scenario';
import { IDLE_INPUT } from '../sim/entities/soldier';
import { getSoldier, resetSoldier } from '../sim/sim';
import { AreaDriver, TRUCK_BOARD_S, truckRect } from './area';

const commandMap = () => scenarioContent(HQ_DOCS.command, 'hq-command');

/** Walk toward a point (straight line, the obvious thing). */
function walkTo(d: AreaDriver, x: number, y: number, maxTicks = 60 * 30): boolean {
  for (let t = 0; t < maxTicks && !d.boarded; t++) {
    const me = getSoldier(d.world, d.liveId)!;
    const dx = x - me.x;
    const dy = y - me.y;
    const len = Math.hypot(dx, dy);
    if (len < 8) return true;
    d.step({ ...IDLE_INPUT, move: { x: dx / len, y: dy / len } });
  }
  return d.boarded;
}

describe('HQ areas', () => {
  it('every area map loads, has a spawn and its stations survive a save', () => {
    for (const doc of Object.values(HQ_DOCS)) {
      const map = scenarioContent(doc, doc.id);
      expect(map.spawnPoints.length, doc.id).toBeGreaterThan(0);
      const again = parseBlockObject(JSON.parse(blockToJson(doc)));
      expect(again.ok && again.block.items.filter((i) => i.kind === 'station').length).toBe(
        doc.items.filter((i) => i.kind === 'station').length,
      );
    }
    const range = scenarioContent(HQ_DOCS.range, 'hq-range');
    expect(range.spawnPoints.map((s) => s.nameKey)).toContain('hq.spawn.indoor');
    const outdoor = scenarioContent(HQ_DOCS.vehicles, 'hq-vehicles');
    expect(outdoor.spawnPoints.map((s) => s.nameKey)).toEqual(
      expect.arrayContaining(['hq.spawn.longGuns', 'hq.spawn.vehicles']),
    );
  });

  it('every ladder in the HQ climbs all the way up', () => {
    for (const doc of Object.values(HQ_DOCS)) {
      const map = scenarioContent(doc, doc.id);
      for (const l of map.ladders ?? []) {
        const d = new AreaDriver(map, DEFAULT_TUNING, () => {});
        resetSoldier(d.world, d.liveId, { position: { ...l.bottom } });
        const up = { x: l.top.x - l.bottom.x, y: l.top.y - l.bottom.y };
        const len = Math.hypot(up.x, up.y);
        let climbed = false;
        for (let t = 0; t < 60 * 10; t++) {
          d.step({ ...IDLE_INPUT, move: { x: up.x / len, y: up.y / len } });
          const on = !!getSoldier(d.world, d.liveId)!.ladderClimb;
          if (climbed && !on) break;
          climbed ||= on;
        }
        expect(climbed, `${doc.id} ${l.id}`).toBe(true);
        const me = getSoldier(d.world, d.liveId)!;
        expect(me.ladderClimb, `${doc.id} ${l.id}`).toBeUndefined();
        expect(Math.hypot(me.x - l.top.x, me.y - l.top.y), `${doc.id} ${l.id}`).toBeLessThan(8);
      }
    }
  });

  it('you start as a Rifleman at the spawn', () => {
    const d = new AreaDriver(commandMap(), DEFAULT_TUNING, () => {});
    expect(getSoldier(d.world, d.liveId)?.roleId ?? 'rifleman').toBe('rifleman');
  });

  it("the truck won't take you until something is picked", () => {
    const map = commandMap();
    const d = new AreaDriver(map, DEFAULT_TUNING, () => {});
    const bed = truckRect(map)!;
    walkTo(d, bed.x + bed.w / 2, bed.y + bed.h / 2, 60 * 8);
    expect(d.boarded).toBe(false);
  });

  it('naive player: pick a mission, walk out the door into the truck', () => {
    const map = commandMap();
    let boarded = 0;
    const d = new AreaDriver(map, DEFAULT_TUNING, () => boarded++);
    d.openDoor();
    const door = (map.gates ?? []).find((g) => g.id === MISSION_DOOR_ID)!;
    const bed = truckRect(map)!;
    // Up to the door, through it, into the truck's bed.
    walkTo(d, door.rect.x + door.rect.w / 2, door.rect.y + 60);
    walkTo(d, door.rect.x + door.rect.w / 2, door.rect.y - 60);
    walkTo(d, bed.x + bed.w / 2, bed.y + bed.h / 2);
    // In the bed: a countdown, then you're on board.
    expect(d.truckStatus()).toMatchObject({ ready: 1, total: 1, seconds: TRUCK_BOARD_S });
    for (let t = 0; t < 60 * (TRUCK_BOARD_S + 1) && !d.boarded; t++) d.step(IDLE_INPUT);
    expect(d.boarded).toBe(true);
    expect(boarded).toBe(1);
    // The truck drives off north with you in it.
    let gone = false;
    d.drive(() => (gone = true));
    const y0 = getSoldier(d.world, d.liveId)!.y;
    for (let t = 0; t < 60 * 5 && !gone; t++) d.step(IDLE_INPUT);
    expect(gone).toBe(true);
    expect(getSoldier(d.world, d.liveId)!.y).toBeLessThan(y0 - 1000);
  });

  it('stepping out of the truck resets the countdown', () => {
    const map = commandMap();
    const d = new AreaDriver(map, DEFAULT_TUNING, () => {});
    d.openDoor();
    const bed = truckRect(map)!;
    resetSoldier(d.world, d.liveId, { position: { x: bed.x + bed.w / 2, y: bed.y + bed.h / 2 } });
    for (let t = 0; t < 60 * 3; t++) d.step(IDLE_INPUT);
    expect(d.truckStatus()?.seconds).toBe(TRUCK_BOARD_S - 3);
    resetSoldier(d.world, d.liveId, { position: { x: bed.x + bed.w / 2, y: bed.y + bed.h + 80 } });
    d.step(IDLE_INPUT);
    expect(d.truckStatus()).toBeNull();
    resetSoldier(d.world, d.liveId, { position: { x: bed.x + bed.w / 2, y: bed.y + bed.h / 2 } });
    d.step(IDLE_INPUT);
    expect(d.truckStatus()?.seconds).toBe(TRUCK_BOARD_S);
  });

  it("in a party the truck waits for everyone, and says who's in", () => {
    const map = commandMap();
    let mateIn = false;
    const told: boolean[] = [];
    const d = new AreaDriver(
      map,
      DEFAULT_TUNING,
      () => {},
      () => true,
      { inBed: (on) => told.push(on), teammates: () => ({ ready: mateIn ? 1 : 0, total: 1 }) },
    );
    d.openDoor();
    const bed = truckRect(map)!;
    resetSoldier(d.world, d.liveId, { position: { x: bed.x + bed.w / 2, y: bed.y + bed.h / 2 } });
    for (let t = 0; t < 60 * (TRUCK_BOARD_S + 1); t++) d.step(IDLE_INPUT);
    expect(told).toEqual([true]);
    expect(d.boarded).toBe(false);
    expect(d.truckStatus()).toEqual({ ready: 1, total: 2, seconds: null });
    mateIn = true;
    for (let t = 0; t < 60 * (TRUCK_BOARD_S + 1) && !d.boarded; t++) d.step(IDLE_INPUT);
    expect(d.boarded).toBe(true);
  });
});

describe('[D260] road exits line up', () => {
  it('every road exit lands on a road or path of the area next door', () => {
    const cs = 64;
    const tileAt = (id: string, x: number, y: number) => {
      const a = HQ_AREAS.find((b) => b.id === id)!;
      const doc = HQ_DOCS[a.id as keyof typeof HQ_DOCS];
      const row = doc.ground[Math.floor((y - a.rect.y) / cs)];
      return row?.[Math.floor((x - a.rect.x) / cs)];
    };
    for (const a of HQ_AREAS) {
      if (a.id === 'training') continue;
      const doc = HQ_DOCS[a.id as keyof typeof HQ_DOCS];
      for (const e of doc.items) {
        if (e.kind !== 'entrance') continue;
        const over = hqWalkTarget(a, e.at);
        if (!over || over.area.id === 'training') continue;
        const x = a.rect.x + e.at[0] * cs;
        const y = a.rect.y + e.at[1] * cs;
        const W = doc.ground[0]!.length;
        const H = doc.ground.length;
        const dx = e.at[0] <= 0 ? -32 : e.at[0] >= W ? 32 : 0;
        const dy = e.at[1] <= 0 ? -32 : e.at[1] >= H ? 32 : 0;
        const ox = dx === 0 ? (e.at[0] % 1 === 0 ? -32 : 0) : dx;
        const oy = dy === 0 ? (e.at[1] % 1 === 0 ? -32 : 0) : dy;
        expect('RD', `${a.id} ${e.id} -> ${over.area.id}`).toContain(
          tileAt(over.area.id, x + ox, y + oy) ?? '?',
        );
      }
    }
  });
});
