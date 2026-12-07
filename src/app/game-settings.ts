/**
 * Game-flow settings (F2 panel, group "Game flow"). Product owner: "when unsure about an option,
 * make it a setting". Gameplay numbers live in tuning.ts (spawn.*, deathBeatSeconds,
 * autosaveIntervalSeconds); these are presentation / convenience choices.
 */
import { ROLES } from '../content/roles';
import { str } from '../content/strings';
import type { RoleId } from '../contracts/mission';
import { TICKS_PER_SECOND } from '../sim/core/time';
import type { SettingDef, SettingsStore } from '../ui/settings/registry';

export const GAME_SETTING_IDS = {
  /**
   * How fast the respawn screen's scrubber sweeps ([D23]): 'fit' (06-c default: the whole
   * remaining battle in about `FIT_SWEEP_SECONDS`), 'max', or a battle-time multiple.
   */
  resolveSpeed: 'game.resolveSpeed',
  /** [D6]: a reload with a life in progress goes straight into its resume lead-in. */
  resumeOnReload: 'game.resumeOnReload',
  /** Lead-in: ghost arrow previewing held movement. */
  ghostArrow: 'game.ghostArrow',
  /** (06-c) A brand-new mission skips the empty respawn screen ([D28]). */
  skipEmptyRespawn: 'flow.skipEmptyRespawn',
  /** (06-c) R / Space redeploys at the last spawn point's next slot (death beat, respawn). */
  quickRedeploy: 'flow.quickRedeploy',
  /** (POC) Pick spawns inside the battle replay instead of on the respawn screen. */
  inWorldRespawn: 'flow.inWorldRespawn',
  /** (06-c) Ignore the quick-redeploy key this long after the death (a fire tap on Space). */
  quickRedeployGuardMs: 'flow.quickRedeployGuardMs',
  /** (06-c) Show the "Preparing…" spinner only for work longer than this. */
  spinnerThresholdMs: 'flow.spinnerThresholdMs',
  /** (06-c) Length of screen transitions / caption pop-ins. */
  transitionMs: 'flow.transitionMs',
  /** (07-a) Results screen: show the play-style radar ([D18], provisional axes). */
  resultsRadar: 'results.radar',
  /** (07-a) After-action replay: fast-forward stretches with no shots or deaths. */
  replaySkipQuiet: 'results.skipQuiet',
} as const;

/** (07-b) Controls ([D41]). 'auto' follows the device: touch → touch + auto-aim. */
export const INPUT_SETTING_IDS = {
  /** 'auto' | 'touch' | 'mouse' */
  mode: 'input.mode',
  /** 'auto' (on with touch, off with mouse) | 'on' | 'off' */
  autoAim: 'input.autoAim',
  /** Auto-aim fires by itself ('auto') or only while you hold fire ('hold'). */
  autoFire: 'input.autoFire',
  /** (PHASE12-d) Touch aiming without auto-aim: 'tap' (touch the field) or 'stick'. */
  touchAim: 'input.touchAim',
  /** Touch aiming: the reticle sits this many px above the finger, so it isn't hidden. */
  touchAimOffset: 'input.touchAimOffset',
  /** (aim test) Drag aim: reticle px moved per finger px. */
  dragGain: 'input.dragGain',
  /** (aim test) Drag aim: slow drags are finer, fast ones go further. */
  dragAccel: 'input.dragAccel',
} as const;

/** (aim test) Drag aim gain for a finger moving `speed` client px per ms. */
export function dragGainFor(gain: number, accel: boolean, speed: number): number {
  if (!accel) return gain;
  // ~0.1 px/ms is a careful nudge, ~1 px/ms a flick.
  return gain * Math.max(DRAG_ACCEL_MIN, Math.min(DRAG_ACCEL_MAX, speed / DRAG_ACCEL_REF));
}
const DRAG_ACCEL_REF = 0.5; // TUNE: px/ms at which the gain is exactly `gain`
const DRAG_ACCEL_MIN = 0.4; // TUNE
const DRAG_ACCEL_MAX = 2.5; // TUNE

/** (PHASE12-d) Auto-aim per role (on by default for every role). */
export const autoAimRoleSetting = (roleId: RoleId) => `input.autoAim.${roleId}`;

export function inputSettingDefs(): SettingDef[] {
  const G = 'settings.group.input';
  return [
    {
      id: INPUT_SETTING_IDS.mode,
      group: G,
      label: str('settings.input.mode'),
      type: 'choice',
      default: 'auto',
      options: [
        { value: 'auto', label: str('settings.input.auto') },
        { value: 'touch', label: str('settings.input.mode.touch') },
        { value: 'mouse', label: str('settings.input.mode.mouse') },
      ],
    },
    {
      id: INPUT_SETTING_IDS.autoAim,
      group: G,
      label: str('settings.input.autoAim'),
      type: 'choice',
      default: 'auto',
      options: [
        { value: 'auto', label: str('settings.input.autoAim.auto') },
        { value: 'on', label: str('settings.input.on') },
        { value: 'off', label: str('settings.input.off') },
      ],
    },
    {
      id: INPUT_SETTING_IDS.autoFire,
      group: G,
      label: str('settings.input.autoFire'),
      type: 'choice',
      default: 'auto',
      options: [
        { value: 'auto', label: str('settings.input.autoFire.auto') },
        { value: 'hold', label: str('settings.input.autoFire.hold') },
      ],
    },
    {
      id: INPUT_SETTING_IDS.touchAim,
      group: G,
      label: str('settings.input.touchAim'),
      type: 'choice',
      default: 'tap',
      options: [
        { value: 'tap', label: str('settings.input.touchAim.tap') },
        { value: 'drag', label: str('settings.input.touchAim.drag') },
        { value: 'stick', label: str('settings.input.touchAim.stick') },
      ],
    },
    {
      id: INPUT_SETTING_IDS.touchAimOffset,
      group: G,
      label: str('settings.input.touchAimOffset'),
      type: 'number',
      default: 50,
      min: 0,
      max: 120,
      step: 1,
    },
    {
      id: INPUT_SETTING_IDS.dragGain,
      group: G,
      label: str('settings.input.dragGain'),
      type: 'number',
      default: 1.5,
      min: 0.25,
      max: 4,
      step: 0.25,
    },
    {
      id: INPUT_SETTING_IDS.dragAccel,
      group: G,
      label: str('settings.input.dragAccel'),
      type: 'boolean',
      default: true,
    },
    // (PHASE12-d) Auto-aim per role: turn it off for, say, the Bazooka and aim by hand.
    ...ROLES.map((r): SettingDef => ({
      id: autoAimRoleSetting(r.id),
      group: G,
      label: str('settings.input.autoAimRole', { role: str(r.nameKey) }),
      type: 'boolean',
      default: true,
    })),
  ];
}

/** (07-b) Resolved control scheme for this device and these settings ([D41]). */
export function controlScheme(
  mode: string,
  autoAim: string,
  touchDevice: boolean,
): { touch: boolean; autoAim: boolean } {
  const touch = mode === 'touch' || (mode === 'auto' && touchDevice);
  const aim = autoAim === 'on' || (autoAim === 'auto' && touch);
  return { touch, autoAim: aim };
}

const SPEEDS = ['fit', 'max', '40', '20', '10', '5'];
/** (06-c) 'fit': the scrubber sweeps whatever is left in about this long. */
export const FIT_SWEEP_SECONDS = 1;
/** (06-c) 'fit' never sweeps slower than this many × battle time (short remainders). */
const FIT_MIN_MULTIPLE = 20;

export function gameSettingDefs(): SettingDef[] {
  const G = 'settings.group.game';
  return [
    {
      id: GAME_SETTING_IDS.resolveSpeed,
      group: G,
      label: str('settings.game.resolveSpeed'),
      type: 'choice',
      default: 'fit',
      options: SPEEDS.map((v) => ({
        value: v,
        label:
          v === 'max'
            ? str('settings.game.resolveSpeed.max')
            : v === 'fit'
              ? str('settings.game.resolveSpeed.fit', { s: FIT_SWEEP_SECONDS })
              : str('settings.game.resolveSpeed.x', { x: v }),
      })),
    },
    {
      id: GAME_SETTING_IDS.resumeOnReload,
      group: G,
      label: str('settings.game.resumeOnReload'),
      type: 'boolean',
      default: true,
    },
    {
      id: GAME_SETTING_IDS.ghostArrow,
      group: G,
      label: str('settings.game.ghostArrow'),
      type: 'boolean',
      default: true,
    },
    {
      id: GAME_SETTING_IDS.skipEmptyRespawn,
      group: G,
      label: str('settings.game.skipEmptyRespawn'),
      type: 'boolean',
      // (PHASE13-d) Off: you choose your first soldier too (role and spawn) ([D115]).
      default: false,
    },
    {
      id: GAME_SETTING_IDS.inWorldRespawn,
      group: G,
      label: str('settings.game.inWorldRespawn'),
      type: 'boolean',
      default: true,
    },
    {
      id: GAME_SETTING_IDS.quickRedeploy,
      group: G,
      label: str('settings.game.quickRedeploy'),
      type: 'boolean',
      default: true,
    },
    {
      id: GAME_SETTING_IDS.quickRedeployGuardMs,
      group: G,
      label: str('settings.game.quickRedeployGuardMs'),
      type: 'number',
      default: 300,
      min: 0,
      max: 2000,
      step: 50,
    },
    {
      id: GAME_SETTING_IDS.spinnerThresholdMs,
      group: G,
      label: str('settings.game.spinnerThresholdMs'),
      type: 'number',
      default: 150,
      min: 0,
      max: 2000,
      step: 50,
    },
    {
      id: GAME_SETTING_IDS.resultsRadar,
      group: G,
      label: str('settings.results.radar'),
      type: 'boolean',
      default: true,
    },
    {
      id: GAME_SETTING_IDS.replaySkipQuiet,
      group: G,
      label: str('settings.results.skipQuiet'),
      type: 'boolean',
      default: true,
    },
    {
      id: GAME_SETTING_IDS.transitionMs,
      group: G,
      label: str('settings.game.transitionMs'),
      type: 'number',
      default: 150,
      min: 0,
      max: 1000,
      step: 25,
    },
  ];
}

/**
 * Scrubber pace in battle ticks per real second (null = flat out). `spanTicks` is how much battle
 * time the pass will sweep; 'fit' paces it to take about `FIT_SWEEP_SECONDS`.
 */
export function resolvePace(store: SettingsStore, spanTicks = 0): number | null {
  return paceFor(store.getString(GAME_SETTING_IDS.resolveSpeed), spanTicks);
}

/** Pure part of `resolvePace`. */
export function paceFor(choice: string, spanTicks: number): number | null {
  if (choice === 'fit') {
    return Math.max(FIT_MIN_MULTIPLE * TICKS_PER_SECOND, Math.ceil(spanTicks / FIT_SWEEP_SECONDS));
  }
  const x = Number(choice);
  return choice === 'max' || !Number.isFinite(x) || x <= 0 ? null : x * TICKS_PER_SECOND;
}

/** `[` / `]`: the next sim speed choice down / up. */
export function cycleSpeed(current: string, dir: -1 | 1, choices: readonly string[]): string {
  const i = choices.indexOf(current);
  const j = Math.max(0, Math.min(choices.length - 1, (i < 0 ? choices.indexOf('1') : i) + dir));
  return choices[j] ?? current;
}
