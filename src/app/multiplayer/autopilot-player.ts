import { CAMPAIGN_AUTOPILOT } from '../../content/tuning';
import type { MissionState } from '../../contracts/mission';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import { IDLE_INPUT } from '../../sim/entities/soldier';
import type { TapeFrame } from '../../sim/tape/tape';
import { MemoryStore } from '../../persistence/storage';
import { CampaignAutopilot } from '../campaign-autopilot';
import { GameController, type GameAdapters, type GameUi } from '../game';
import type { LiveRun } from '../live-run';
import type { BattleParty } from './battle';

const hiddenUi: GameUi = {
  showTitle() {},
  showRespawn: () => ({ update() {}, destroy() {} }),
  showComplete() {},
  hideScreens() {},
  showCaption() {},
  showBusy() {},
};

/** A full multiplayer participant, with no canvas, input devices or separate browser tab. */
export class AutopilotPlayer {
  readonly controller: GameController;
  private readonly pilot: CampaignAutopilot;
  private active: LiveRun | null = null;
  private nextDeploy = 0;
  private last = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private disposed = false;

  constructor(
    private readonly party: BattleParty,
    adapters: Pick<GameAdapters, 'map' | 'tuning' | 'clock' | 'resolver'>,
    private readonly paused: () => boolean,
    report: (detail: string) => void,
  ) {
    this.pilot = new CampaignAutopilot(adapters.map, report);
    this.controller = new GameController({
      ...adapters,
      party,
      store: new MemoryStore(),
      ui: hiddenUi,
      battle: {
        start: (run) => {
          this.active = run;
          this.last = performance.now();
          this.pilot.attach(run);
        },
        stop: () => {
          this.active = null;
        },
      },
      options: { resumeOnReload: false, resolvePace: () => null },
      onEvent: (event) => {
        if (event.type === 'respawnShown')
          this.nextDeploy = performance.now() + CAMPAIGN_AUTOPILOT.respawnMs;
        if (event.type === 'resolveFailed') this.pilot.stop(event.message);
      },
    });
  }

  async start(): Promise<void> {
    await this.controller.newMission({ deploy: false });
    if (this.disposed) return;
    this.party.attach({
      deploy: (plan) =>
        void this.controller.deployWithParty(plan).catch((error) => this.pilot.stop(String(error))),
      history: (state, frames) => this.history(state, frames),
    });
    this.last = performance.now();
    this.timer = setInterval(() => this.advance(performance.now()), 16);
  }

  history(state: MissionState, frames?: TapeFrame[]): void {
    if (!this.disposed) this.controller.applyPartyHistory(state, frames);
  }

  private advance(now: number): void {
    if (this.disposed || this.paused() || this.pilot.stopped) {
      this.last = now;
      return;
    }
    const run = this.active;
    if (run && !run.ended) {
      const stepMs = 1000 / TICKS_PER_SECOND;
      const ticks = Math.min(TICKS_PER_SECOND, Math.floor((now - this.last) / stepMs));
      this.last += ticks * stepMs;
      for (let i = 0; i < ticks && !run.ended && this.active === run; i++) run.step(IDLE_INPUT);
    } else {
      this.last = now;
      if (now >= this.nextDeploy && this.controller.canAutopilotDeploy) {
        this.nextDeploy = now + CAMPAIGN_AUTOPILOT.respawnMs;
        void this.pilot.deploy(this.controller).catch((error) => this.pilot.stop(String(error)));
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.timer);
    this.party.dispose();
    this.controller.dispose();
  }
}
