import { distance, type Vec2 } from '../../sim/core/vec';
import { nextSoldierId, type Attempt, type LiveSpec } from '../../sim/attempt';
import type { LocalCompanions } from '../../sim/attempt/attempt';
import type { Tuning } from '../../content/tuning';
import type { MapDef } from '../../sim/world/map';
import type { WorldView } from '../../sim/view';
import { soldierMaxHp, type SoldierInput } from '../../sim/entities/soldier';
import type { MissionState, RoleId, SpawnOption } from '../../contracts/mission';
import {
  CampaignAutopilot,
  autopilotPerformance,
  chooseAutopilotRole,
} from '../campaign-autopilot';
import { AllyPlans } from '../ally-plans';
import { heavyTargets, rolesSent } from '../autopilot-roles';
import { casualtiesOf, fitAtEnd, fitToResume } from '../autopilot-teamwork';
import type { GameController } from '../game';
import type { PartyDeployment } from './battle';
import { getSoldier } from '../../sim/sim';
import { isSpawnPointOpen } from '../../sim/world/spawn-points';
import { cooldownOf } from '../../content/cooldowns';
import { canArriveAs } from '../../sim/world/arrivals';
import { cooldownLeft, type Sent } from '../../timeline/cooldowns';
import { nextEntryTick, spawnRules } from '../../timeline/spawn-options';

/** A life being played, as the cooldowns and the next arrivals see it. */
const arrivedAs = (life: Extract<LiveSpec, { mode: 'new' }>): Sent & { spawnTick: number } => ({
  id: life.soldierId,
  spawnPointId: life.spawnPointId,
  spawnTick: life.entryTick,
  ...(life.roleId ? { roleId: life.roleId } : {}),
});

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
          fitAtEnd(
            controller.tape,
            option.soldierId,
            tick,
            end.hp ?? 0,
            controller.tuning.autopilot,
          )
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
    const pending = primary.mode === 'new' ? [arrivedAs(primary)] : [];
    const casualties = casualtiesOf(controller.tape, controller.mission.lanes);
    const plans = new AllyPlans(controller.mission.soldiers, controller.mission.lanes);
    for (const pilot of this.pilots) {
      pilot.casualties = casualties;
      pilot.plans = plans;
    }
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
          this.readyAt(
            spawn.spawnPointId,
            [...controller.sent(), ...pending],
            controller.tuning,
            controller.mission.takenAfter,
          ),
          autopilotPerformance(controller),
          this.cooldownAt(spawn.spawnPointId, controller.tuning),
          controller.tuning.autopilot,
          this.map.roles,
          { map: this.map, tuning: controller.tuning },
          rolesSent([...controller.mission.soldiers, ...pending]),
          heavyTargets(this.map, controller.tape, entryTick),
        );
        live = {
          mode: 'new',
          soldierId: deployment?.allocateCompanionId?.() ?? `S${nextId++}`,
          spawnPointId: spawn.spawnPointId,
          entryTick,
          roleId,
        };
        pending.push(arrivedAs(live));
      } else continue;
      lives.push(live);
      owners.set(live.soldierId, pilot);
    }
    const drivers = new Map<string, () => SoldierInput | null>();
    let currentView: WorldView;
    const release = (id: string) => {
      owners.delete(id);
      drivers.delete(id);
      const index = lives.findIndex((live) => live.soldierId === id);
      if (index >= 0) lives.splice(index, 1);
    };
    const replenish = (attempt: Attempt): readonly LiveSpec[] => {
      const world = attempt.world;
      const at = attempt.tick;
      const player = attempt.liveSoldier();
      if (!player?.alive) return [];
      for (const live of [...lives]) {
        const entry = live.mode === 'new' ? live.entryTick : live.controlFromTick;
        if (
          entry >= at ||
          attempt.localLives.some((activated) => activated.soldierId === live.soldierId)
        )
          continue;
        release(live.soldierId);
        deployment?.companionEnd?.(live.soldierId, at);
      }
      const available = this.pilots.filter(
        (pilot) => !pilot.stopped && ![...owners.values()].includes(pilot),
      );
      if (!available.length) return [];
      const history = deployment?.history ?? controller.mission;
      const rules = spawnRules(world.tuning);
      const notice = deployment ? rules.leadInTicks : 0;
      const earliest = at + notice;
      const already = new Set([
        primary.soldierId,
        ...attempt.localLives.map((live) => live.soldierId),
        ...lives.map((live) => live.soldierId),
      ]);
      const sent = new Map(
        [primary, ...attempt.localLives, ...lives]
          .filter((life): life is Extract<LiveSpec, { mode: 'new' }> => life.mode === 'new')
          .map((life) => [life.soldierId, life]),
      );
      const respawnCandidates = [...attempt.echoes.schedules.values()]
        .flatMap((schedule) => {
          if (
            already.has(schedule.id) ||
            schedule.endTick < earliest ||
            schedule.endTick > earliest + rules.leadInTicks
          )
            return [];
          const soldier = getSoldier(world, schedule.id);
          const echo = attempt.echoes.echo(schedule.id);
          if (!soldier?.alive || (echo?.mode !== 'following' && echo?.mode !== 'offSchedule'))
            return [];
          const hp = soldier.hp / soldierMaxHp(world.tuning, soldier.roleId);
          if (
            hp < (rules.minResumeHp ?? 0) ||
            !fitToResume(attempt.view(), schedule.id, hp, world.tuning.autopilot)
          )
            return [];
          return [{ id: soldier.id, tick: schedule.endTick, gap: distance(player, soldier) }];
        })
        .sort((a, b) => a.tick - b.tick || a.gap - b.gap);
      const added: LiveSpec[] = [];
      for (const pilot of available) {
        const records = [...history.soldiers, ...[...sent.values()].map(arrivedAs)];
        const spawn = this.map.spawnPoints
          .flatMap((point) => {
            if (!isSpawnPointOpen(world, point.id, at)) return [];
            const capture = this.map.capturePoints?.find((cp) => cp.id === point.capturePointId);
            const open =
              point.kind === 'initial'
                ? 0
                : (world.state.capturePoints.find((cp) => cp.id === point.capturePointId)
                    ?.capturedTick ?? at);
            const staging =
              point.kind === 'capture' && (point.transport || capture?.antiAirTurrets)
                ? rules.leadInTicks
                : 0;
            return [
              {
                point,
                entryTick: Math.max(
                  earliest,
                  nextEntryTick(open + staging, point.id, records, rules),
                ),
                gap: distance(player, point.position),
              },
            ];
          })
          .sort((a, b) => a.entryTick - b.entryTick || a.gap - b.gap)[0];
        const resume = respawnCandidates[0];
        let live: LiveSpec;
        if (resume && (!spawn || resume.tick <= spawn.entryTick)) {
          respawnCandidates.shift();
          live = { mode: 'resume', soldierId: resume.id, controlFromTick: resume.tick };
        } else if (spawn) {
          const roleId = chooseAutopilotRole(
            `${this.map.id}:${controller.mission.attemptCount}:reinforce:${at}:${nextId}`,
            this.readyAt(
              spawn.point.id,
              [...new Map([...controller.sent(), ...records].map((s) => [s.id, s])).values()],
              world.tuning,
              controller.mission.takenAfter,
            ),
            autopilotPerformance(controller),
            this.cooldownAt(spawn.point.id, world.tuning),
            world.tuning.autopilot,
            this.map.roles,
            { map: this.map, tuning: world.tuning },
            rolesSent([...history.soldiers, ...sent.values()]),
            heavyTargets(this.map, controller.tape, spawn.entryTick),
          );
          live = {
            mode: 'new',
            soldierId: deployment?.allocateCompanionId?.() ?? `S${nextId++}`,
            spawnPointId: spawn.point.id,
            entryTick: spawn.entryTick,
            roleId,
          };
          sent.set(live.soldierId, live);
        } else continue;
        lives.push(live);
        added.push(live);
        owners.set(live.soldierId, pilot);
      }
      return added;
    };
    return {
      lives,
      replenish,
      end: release,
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

  /** Who could come to this spawn point now, given everyone sent. */
  private readyAt(
    spawnPointId: string,
    sent: readonly Sent[],
    tuning: Tuning,
    taken: MissionState['takenAfter'],
  ): (role: RoleId) => boolean {
    const point = this.map.spawnPoints.find((p) => p.id === spawnPointId);
    return (role) =>
      (!this.map.roles || this.map.roles.includes(role)) &&
      !!point &&
      canArriveAs(point, role) &&
      cooldownLeft(this.map, spawnPointId, sent, tuning.cooldowns, role, taken) === 0;
  }

  private cooldownAt(spawnPointId: string, tuning: Tuning): (role: RoleId) => number {
    const point = this.map.spawnPoints.find((p) => p.id === spawnPointId);
    return (role) => cooldownOf(role, tuning.cooldowns, this.map, point);
  }
}
