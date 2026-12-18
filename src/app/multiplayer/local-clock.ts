import { IDLE_INPUT, type SoldierInput } from '../../sim/entities/soldier';
import type { LiveRun } from '../live-run';
import { BATTLE_SEATS, type BattleSeat } from './battle';

interface Participant {
  run: LiveRun;
  branch: number;
  seat: BattleSeat;
}

/** Local participants on a common battlefield publish every input before anyone advances.
 * Independent branches, and a joining participant's catch-up, keep their own clocks. */
export class LocalBattleClock {
  private participants = new Map<BattleSeat, Participant>();

  register(run: LiveRun, branch: number, seat: BattleSeat): void {
    this.participants.set(seat, { run, branch, seat });
  }

  unregister(seat: BattleSeat): void {
    this.participants.delete(seat);
  }

  step(run: LiveRun, input: SoldierInput): boolean {
    const own = [...this.participants.values()].find((participant) => participant.run === run);
    if (!own) return false;
    const branch = [...this.participants.values()].filter(
      (participant) => participant.branch === own.branch && !participant.run.ended,
    );
    const tick = Math.min(...branch.map((participant) => participant.run.tick));
    const group = branch
      .filter((participant) => participant.run.tick === tick)
      .sort((a, b) => BATTLE_SEATS.indexOf(a.seat) - BATTLE_SEATS.indexOf(b.seat));
    if (
      group[0]?.run !== run ||
      group.some(({ run: member }) => member.deployment?.canStart() === false)
    )
      return false;
    const holding = group.some(({ run: member }) => member.holding);
    const ready = group.filter(({ run: member }) => !holding || member.holding);
    // A joining lead-in may be waiting for this tick's first sample from an existing member.
    ready.sort((a, b) => Number(b.run.willHonorInput) - Number(a.run.willHonorInput));
    const prepared = ready.map(({ run: member }) => ({
      member,
      input: member.prepareStep(member === run ? input : IDLE_INPUT, branch.length > 1),
    }));
    let advanced = false;
    for (const { member, input: next } of prepared) {
      if (!next) continue;
      const stepped = member.advancePrepared(next);
      if (member === run) advanced = stepped;
    }
    return advanced;
  }
}
