import { DEFAULT_ROLE } from '../../content/roles';
import { distance, type Vec2 } from '../../sim/core/vec';
import { nextSoldierId, type LiveSpec } from '../../sim/attempt';
import type { LocalCompanions } from '../../sim/attempt/attempt';
import type { MapDef } from '../../sim/world/map';
import type { WorldView } from '../../sim/view';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { SpawnOption } from '../../contracts/mission';
import { CampaignAutopilot, chooseAutopilotRole, safeResume } from '../campaign-autopilot';
import type { GameController } from '../game';
import type { PartyDeployment } from './battle';

/** Picks teammates on the same timeline as the primary player and drives them in its world. */
export class LocalAutopilotSquad {
  private readonly pilots: CampaignAutopilot[];

  constructor(
    private readonly map: MapDef,
    count: number,
    report: (index: number, message: string) => void,
  ) {
    this.pilots = Array.from(
      { length: count },
      (_, index) => new CampaignAutopilot(map, (message) => report(index + 2, message)),
    );
  }

  plan(
    controller: GameController,
    primary: LiveSpec,
    deployment?: PartyDeployment,
  ): LocalCompanions {
    const tick = primary.mode === 'new' ? primary.entryTick : primary.controlFromTick;
    const viewAtTick = controller.tape.viewAt(tick);
    const position = (id: string): Vec2 | undefined =>
      viewAtTick?.soldiers.find((soldier) => soldier.id === id) ??
      controller.mission.soldiers
        .find((soldier) => soldier.id === id)
        ?.segments.at(-1)
        ?.waypoints.at(-1);
    const spawnPosition = (id: string) =>
      this.map.spawnPoints.find((point) => point.id === id)?.position;
    const near =
      primary.mode === 'new' ? spawnPosition(primary.spawnPointId) : position(primary.soldierId);
    const gap = (point: Vec2 | undefined) => (point && near ? distance(near, point) : Infinity);
    const options = controller.options();
    const resumes = options
      .filter((option): option is Extract<SpawnOption, { kind: 'resume' }> => {
        if (
          option.kind !== 'resume' ||
          option.soldierId === primary.soldierId ||
          option.resumeTick !== tick
        )
          return false;
        if (
          deployment &&
          !deployment.history.soldiers.some(
            (soldier) =>
              soldier.id === option.soldierId && soldier.segments.at(-1)?.endTick === tick,
          )
        )
          return false;
        const end = controller.mission.lanes.find(
          (lane) => lane.soldierId === option.soldierId,
        )?.end;
        return (
          end?.kind === 'open' &&
          ((end.hp ?? 0) > 0.5 || safeResume(controller.tape, option.soldierId, tick))
        );
      })
      .sort((a, b) => gap(position(a.soldierId)) - gap(position(b.soldierId)));
    const spawns = options
      .filter((option): option is Extract<SpawnOption, { kind: 'new' }> => option.kind === 'new')
      .sort(
        (a, b) =>
          Math.max(0, a.entryTick - tick) - Math.max(0, b.entryTick - tick) ||
          gap(spawnPosition(a.spawnPointId)) - gap(spawnPosition(b.spawnPointId)),
      );
    let nextId = Number(nextSoldierId(controller.mission.soldiers).slice(1));
    if (primary.mode === 'new') nextId++;
    const lives: LiveSpec[] = [];
    const owners = new Map<string, CampaignAutopilot>();
    const pending =
      primary.mode === 'new' ? [{ tick, roleId: primary.roleId ?? DEFAULT_ROLE }] : [];
    for (const [index, pilot] of this.pilots.entries()) {
      if (pilot.stopped) continue;
      const resume = resumes.shift();
      const spawn = spawns[0];
      let live: LiveSpec;
      if (resume) {
        live = { mode: 'resume', soldierId: resume.soldierId, controlFromTick: tick };
      } else if (spawn) {
        const entryTick = Math.max(tick, spawn.entryTick);
        const roleId = chooseAutopilotRole(
          `${this.map.id}:${controller.mission.attemptCount}:role${index + 2}`,
          (role) => controller.affordableRole(entryTick, role, pending) === role,
        );
        live = {
          mode: 'new',
          soldierId: deployment?.allocateCompanionId?.() ?? `S${nextId++}`,
          spawnPointId: spawn.spawnPointId,
          entryTick,
          roleId,
        };
        pending.push({ tick: entryTick, roleId });
      } else continue;
      lives.push(live);
      owners.set(live.soldierId, pilot);
    }
    const drivers = new Map<string, () => SoldierInput | null>();
    let currentView: WorldView;
    return {
      lives,
      input(world, id, view) {
        currentView = view;
        let drive = drivers.get(id);
        if (!drive) {
          const live = lives.find((life) => life.soldierId === id)!;
          drive = owners.get(id)!.companionDriver(world, id, live.mode, () => currentView);
          drivers.set(id, drive);
        }
        return drive();
      },
    };
  }
}
