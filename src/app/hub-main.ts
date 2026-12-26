/**
 * (PHASE18) Starts the HQ ([D153]): the hub world runs on the battle scene (same walking,
 * shooting, touch controls and camera as a battle) with a HubDriver, and its signs say what
 * there is to do. Signs with choices carry buttons; picking a skirmish or a campaign opens a gate
 * you walk out of.
 */
import { editFlag } from '../ui/flags/editor';
import { readAutopilotTuning, writeAutopilotTuning } from './autopilot-settings';
import { openAutopilotTuning } from '../ui/autopilot-tuning';
import { buildInfo, formatBuildTime, formatBuildUtc } from './build-info';
import type Phaser from 'phaser';
import { fitPx } from '../content/assets';
import {
  HUB_DECOR,
  HUB_DRILL_FRAME,
  HUB_LABELS,
  HUB_SIGNS,
  type HubExitId,
  type HubSignId,
} from '../content/hub';
import { MISSIONS } from '../content/maps';
import { rosterKey } from '../content/loadouts';
import { isRoleId, roleDef, rosterOf } from '../content/roles';
import { openLoadouts } from '../ui/loadout/loadout-screen';
import { readLoadouts, writeLoadouts } from './loadout-storage';
import { photoSources, suppliers } from '../content/suppliers';
import type { SignDef } from '../content/sign-styles';
import { str, strDynamic } from '../content/strings';
import type { Tuning } from '../content/tuning';
import { cloneWorldText } from '../content/world-text';
import { campaignLoadouts, loadoutsOpen, type CampaignState } from '../gen/campaign';
import { GENERATED_MAP_REV } from '../gen/assemble';
import { genMissionId, parseGenMissionId, parseWorldMissionId } from '../gen/mission-id';
import { formatBattleTime } from '../sim/core/time';
import type { SoldierView, WorldView } from '../sim/view';
import type { InputSource } from '../render/input/input-source';
import { DEPTH } from '../render/depth';
import { loadWorldTextFonts } from '../render/worldtext/fonts';
import type { BattleSession } from '../render/phaser/services';
import {
  SignpostLayer,
  type SignButton,
  type SignContent,
} from '../render/worldtext/signpost-layer';
import type { StatChanges } from '../ui/weapon-lab/weapon-lab-model';
import type { SettingsStore } from '../ui/settings/registry';
import { WeaponLab } from '../ui/weapon-lab/weapon-lab-panel';
import { parseBests } from '../ui/results/results-model';
import { createCampaign, openCampaignMap, readCampaign, writeCampaign } from './campaign-storage';
import { missionsInProgress } from '../persistence/mission-store';
import { coordinatePartyHq } from './multiplayer/hq';
import { partyCode } from './multiplayer/room';
import { openBestStore } from './storage/indexeddb-store';
import type { PartyMenu } from './multiplayer/menu';
import { HubDriver } from './hub';
import { readLibrary, type LibraryEntry } from './replay-library';

export interface HubDeps {
  game: Phaser.Game;
  settings: SettingsStore;
  tuning: Tuning;
  uiRoot: HTMLElement;
  partyMenu?: PartyMenu;
  assetsReady: Promise<void>;
  makeInput(scene: Phaser.Scene, liveId: string): InputSource;
  /** The HUD (and the stance and weapon icons) is shown, except while a sign is open. */
  setHudVisible(on: boolean): void;
  /** ([D238]) The weapon lab's changed numbers: keeps them and gives back what to run on. */
  tuneWeapons(changes: StatChanges): Tuning;
  /** Opens the weapon lab at once (`?scene=weapons`). */
  openLab?: boolean;
  /** Mission name key for a library entry (null: unknown mission). */
  missionNameKey(missionId: string): string | null;
}

const ROLE_KEY = 'army-of-one.hub.role';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** A URL on this page with only these params (keeps `dev`). */
function pageUrl(params: Record<string, string>, hash = ''): string {
  const u = new URL(window.location.href);
  const dev = u.searchParams.get('dev');
  u.search = '';
  if (dev) u.searchParams.set('dev', dev);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.hash = hash;
  return u.toString();
}

export function startHub(deps: HubDeps): void {
  let skirmish: { id: string; label: string; fresh: boolean } | null = null;
  /** ([D269]) Missions you can carry on, the last one you played first. */
  let inProgress: { id: string; label: string }[] = [];
  /** The one of them you're asked about: continue, or start over? */
  let asking: { id: string; label: string } | null = null;
  let campaign: 'continue' | 'new' | null = null;
  const savedRole = storage()?.getItem(ROLE_KEY);
  /** (PHASE27) The class (or vehicle) you were, with the loadout it has now. */
  const asNow = (id: unknown) => {
    const key = rosterKey(isRoleId(id) ? id : undefined);
    return rosterOf(readLoadouts()).find((r) => rosterKey(r) === key)!;
  };
  const role = asNow(savedRole);

  const leave = (id: HubExitId) => {
    if (party?.arrive(id)) return;
    if (id === 'skirmish' && skirmish) {
      try {
        storage()?.setItem('army-of-one.mission', skirmish.id);
      } catch {
        // just this visit
      }
      window.location.assign(
        pageUrl({ mission: skirmish.id, go: '1', ...(skirmish.fresh ? { new: '1' } : {}) }),
      );
    }
    if (id === 'campaign' && campaign) {
      if (campaign === 'new') createCampaign();
      openCampaignMap();
    }
  };
  const driver = new HubDriver(deps.tuning, leave, role, (id) => party?.canArrive(id) ?? true);
  let signs: SignpostLayer | null = null;
  const party = deps.partyMenu
    ? coordinatePartyHq(
        (waiting) => deps.partyMenu?.setDoorWaiting(waiting),
        (choice) => {
          if (choice.mission) pickSkirmish(choice.mission, choice.label ?? choice.mission);
          else if (choice.campaign) pickCampaign(choice.campaign);
        },
        (choice, state) => {
          if (choice.mission) {
            go({
              mission: choice.mission,
              go: '1',
              partyBattle: choice.id,
              partyBots: String(choice.autopilots ?? 0),
            });
          } else {
            if (state) writeCampaign(state);
            openCampaignMap();
          }
        },
        (choice) =>
          choice.door === 'campaign'
            ? choice.campaign === 'new'
              ? createCampaign()
              : (readCampaign() ?? createCampaign())
            : undefined,
      )
    : null;
  let hudShown = true;

  const watchButtons = (entries: LibraryEntry[]): SignButton[] =>
    entries.flatMap((e) => {
      const key = deps.missionNameKey(e.missionId);
      if (!key) return [];
      const label = str('library.won', {
        mission: strDynamic(key),
        soldiers: e.soldiers,
        time: formatBattleTime(e.battleTicks),
      });
      return [
        {
          label: str('hub.btn.watch', { label }),
          run: () => window.location.assign(pageUrl({ scene: 'title' }, `#replay=${e.packed}`)),
        },
      ];
    });

  /** ([D238]) The weapon lab, on the range. */
  let lab: WeaponLab | null = null;
  let labTuning = deps.tuning;
  const openLab = () => {
    if (lab) return;
    driver.goToLab();
    const b = buildInfo();
    lab = new WeaponLab(deps.uiRoot, {
      tuning: () => labTuning,
      apply: (changes) => {
        labTuning = deps.tuneWeapons(changes);
        driver.retune(labTuning);
      },
      take: (item) => driver.tryWeapon(item.roleId, item.sidearm),
      targets: (kind) => driver.setTargets(kind),
      build: `${b.version} ${b.sha}`,
      onClose: () => {
        lab = null;
        driver.setTargets('soldier');
      },
    });
  };

  /** ([D236]) The loadout screen: your own six, or a look at a started campaign's locked ones. */
  const loadoutsButton = (campaignState: CampaignState | null = null): SignButton => {
    const locked = campaignState !== null && !loadoutsOpen(campaignState);
    return {
      label: str('hub.btn.loadouts'),
      run: () =>
        openLoadouts(deps.uiRoot, {
          set: locked ? campaignLoadouts(campaignState) : readLoadouts(),
          locked,
          settings: deps.settings,
          tuning: labTuning,
          onChange: writeLoadouts,
          onClose: () => {
            if (locked) return;
            driver.setRole(asNow(driver.roleId));
            setTimeout(() => signs?.rebuild(), 50);
          },
        }),
    };
  };
  const content = (def: SignDef): SignContent | null => {
    const id = def.id as HubSignId;
    const library = readLibrary(storage());
    switch (id) {
      case 'suppliers': {
        const artists = [...Object.values(suppliers), ...Object.values(photoSources)];
        return {
          text: [
            '[gold]' + str('hub.sign.suppliers') + '[/]',
            '[small]' +
              artists.map((a) => a.name + ' · ' + a.work).join('\n') +
              '\n' +
              str('hub.sign.support') +
              '[/]',
          ].join('\n'),
          buttons: artists.map((a) => ({
            label: a.name,
            run: () => {
              window.open(a.url, '_blank', 'noopener,noreferrer');
            },
          })),
        };
      }
      case 'skirmish': {
        // A co-op battle always starts fresh and leaves your own runs alone.
        const saved = partyCode() ? [] : inProgress;
        if (asking && saved.length) {
          const { id: mission, label } = asking;
          return {
            text: str('hub.sign.skirmishSaved', { mission: label }),
            buttons: [
              {
                label: str('title.continue'),
                run: () => pickSkirmish(mission, label, false),
              },
              {
                label: str('hub.btn.startOver'),
                run: () => {
                  if (!window.confirm(str('hub.newMissionConfirm', { mission: label }))) return;
                  pickSkirmish(mission, label);
                },
              },
              { label: str('hub.btn.otherMissions'), run: () => ask(null) },
            ],
          };
        }
        return {
          text: skirmish
            ? str('hub.sign.skirmishPicked', { mission: skirmish.label })
            : str('hub.sign.skirmish'),
          buttons: party?.guest
            ? []
            : [
                ...saved.slice(0, 1).map((m) => ({
                  // "Mission 3: Breach" doesn't fit after "Continue": just "Breach".
                  label: str('hub.btn.continueMission', { mission: m.label.replace(/^.*: /, '') }),
                  run: () => pickSkirmish(m.id, m.label, false),
                })),
                ...MISSIONS.map((m) => ({
                  label: strDynamic(m.nameKey),
                  run: () => {
                    const run = saved.find((s) => s.id === m.id);
                    if (run) ask(run);
                    else pickSkirmish(m.id, strDynamic(m.nameKey));
                  },
                })),
                {
                  label: str('hub.btn.random'),
                  run: () =>
                    pickSkirmish(
                      genMissionId(Math.floor(Math.random() * 1e9)),
                      str('hub.btn.random'),
                    ),
                },
                loadoutsButton(),
              ],
        };
      }
      case 'skirmishTv':
      case 'campaignTv': {
        const want = id === 'campaignTv';
        const list = library.filter((e) => !!parseWorldMissionId(e.missionId) === want);
        const buttons = watchButtons(list);
        return {
          text: str(buttons.length ? 'hub.sign.replays' : 'hub.sign.replaysNone'),
          buttons,
        };
      }
      case 'campaign': {
        const flagButton = { label: str('flag.title'), run: editFlag };
        const on = readCampaign() !== null;
        if (campaign) {
          return {
            text: str('hub.sign.campaignPicked', {
              what: str(campaign === 'new' ? 'hub.btn.new' : 'hub.btn.continue'),
            }),
            buttons: party?.guest
              ? [flagButton]
              : [loadoutsButton(campaign === 'new' ? null : readCampaign()), flagButton],
          };
        }
        return {
          text: str(on ? 'hub.sign.campaignOn' : 'hub.sign.campaignNew'),
          buttons: party?.guest
            ? [flagButton]
            : [
                ...(on
                  ? [{ label: str('hub.btn.continue'), run: () => pickCampaign('continue') }]
                  : []),
                {
                  label: str('hub.btn.new'),
                  run: () => {
                    if (on && !window.confirm(str('title.newConfirm'))) return;
                    pickCampaign('new');
                  },
                },
                loadoutsButton(readCampaign()),
                flagButton,
                {
                  label: str('autopilot.tune.title'),
                  run: () =>
                    openAutopilotTuning(deps.uiRoot, readAutopilotTuning(), writeAutopilotTuning),
                },
              ],
        };
      }
      case 'trophies': {
        const lines: string[] = [];
        for (const m of MISSIONS) {
          // storage() already caught a blocked localStorage.
          const b = parseBests(storage()?.getItem(`aoo:bests:${m.id}`) ?? null);
          if (b.fastestTicks === undefined) continue;
          lines.push(
            str('hub.sign.trophyLine', {
              mission: strDynamic(m.nameKey),
              time: formatBattleTime(b.fastestTicks),
              soldiers: b.fewestSoldiers ?? '?',
            }),
          );
        }
        return {
          text: lines.length
            ? `${str('hub.sign.trophies')}\n[small]${lines.join('\n')}[/]`
            : str('hub.sign.trophiesNone'),
        };
      }
      case 'guns':
        return {
          text: `${str('hub.sign.guns')}\n[small][gold]${strDynamic(
            roleDef(driver.roleId).nameKey,
          )}[/][/]`,
          buttons: [
            loadoutsButton(),
            ...rosterOf(readLoadouts()).map((id) => ({
              label: strDynamic(roleDef(id).nameKey),
              run: () => {
                driver.setRole(id);
                try {
                  storage()?.setItem(ROLE_KEY, id);
                } catch {
                  // just this visit
                }
                setTimeout(() => signs?.rebuild(), 50);
              },
            })),
          ],
        };
      case 'arrivals':
        return {
          text: str('hub.sign.arrivals'),
          buttons: [
            { label: str('hub.btn.arrivals'), run: () => driver.launchArrivals() },
            { label: str('hub.btn.arrivalsFew'), run: () => driver.launchArrivals('few') },
            { label: str('hub.btn.arrivalsMany'), run: () => driver.launchArrivals('many') },
          ],
        };
      case 'training':
        return {
          text: str('hub.sign.training'),
          buttons: [
            {
              label: str('hub.btn.training'),
              run: () => go({ mission: 'basic-training', go: '1', new: '1' }),
            },
          ],
        };
      case 'dev':
        return {
          text: str('hub.sign.dev'),
          buttons: [
            { label: str('hub.btn.weapons'), run: () => openLab() },
            { label: str('hub.btn.arena'), run: () => go({ scene: 'arena' }) },
            { label: str('hub.btn.soldierlab'), run: () => go({ scene: 'soldier-lab' }) },
            { label: str('hub.btn.textlab'), run: () => go({ scene: 'textlab' }) },
            { label: str('hub.btn.editor'), run: () => go({ scene: 'editor' }) },
            { label: str('hub.btn.world'), run: () => go({ scene: 'world' }) },
            { label: str('hub.btn.gallery'), run: () => go({ scene: 'gallery' }) },
            { label: str('hub.btn.oldMenu'), run: () => go({ scene: 'title' }) },
          ],
        };
      case 'build': {
        const b = buildInfo();
        return {
          text: str('hub.sign.build', {
            version: b.version,
            sha: b.sha,
            branch: b.branch,
            time: formatBuildTime(b.time),
            utc: formatBuildUtc(b.time),
          }),
        };
      }
      default:
        return null;
    }
  };
  const go = (p: Record<string, string>) => window.location.assign(pageUrl(p));
  const ask = (mission: typeof asking) => {
    asking = mission;
    signs?.rebuild();
  };
  const pickSkirmish = (id: string, label: string, fresh = true) => {
    skirmish = { id, label, fresh };
    asking = null;
    party?.pick({ door: 'skirmish', mission: id, label });
    driver.openExit('skirmish');
    signs?.rebuild();
  };
  const pickCampaign = (what: 'continue' | 'new') => {
    campaign = what;
    party?.pick({ door: 'campaign', campaign: what });
    driver.openExit('campaign');
    signs?.rebuild();
  };

  void openBestStore()
    .then(missionsInProgress)
    .then((saves) => {
      const last = storage()?.getItem('army-of-one.mission');
      const own = (id: string, rev: number) =>
        saves.some((s) => s.missionId === id && s.mapRev === rev);
      inProgress = MISSIONS.filter((m) => own(m.id, m.rev ?? 0)).map((m) => ({
        id: m.id,
        label: strDynamic(m.nameKey),
      }));
      // A random mission isn't on the list, so only the latest one can be carried on.
      if (last && parseGenMissionId(last) && own(last, GENERATED_MAP_REV)) {
        inProgress.push({ id: last, label: str('hub.btn.random') });
      }
      inProgress.sort((a, b) => Number(b.id === last) - Number(a.id === last));
      signs?.rebuild();
    });

  void deps.assetsReady.then(() => {
    let teammate: SoldierView | null = null;
    const session: BattleSession = {
      world: driver.world,
      partyMenu: true,
      noPause: true,
      liveId: driver.liveId,
      driver: party
        ? {
            step: (input) => {
              const playback = party.teammate(performance.now());
              teammate = playback.soldier;
              const advanced = driver.step(input, playback.actions);
              if (advanced) party.publish(driver.view(), driver.liveId);
              return advanced;
            },
            view: () => {
              const view = driver.view();
              return teammate ? { ...view, soldiers: [...view.soldiers, teammate] } : view;
            },
            countdown: () => driver.countdown(),
            get ended() {
              return driver.ended;
            },
            get willHonorInput() {
              return driver.willHonorInput;
            },
            cameraHome: driver.cameraHome,
            arrivals: () => driver.arrivals(),
          }
        : driver,
      // No firing while pressing a sign's button (the game hears clicks anywhere on the page).
      makeInput: (scene: Phaser.Scene) => {
        const base = deps.makeInput(scene, driver.liveId);
        return {
          ...base,
          read: (pos) => {
            const input = base.read(pos);
            return signs?.blocksFire() || lab?.blocksFire() ? { ...input, fire: false } : input;
          },
          pointerWorld: () => base.pointerWorld(),
          destroy: () => base.destroy(),
          ...(base.observe ? { observe: (v: WorldView) => base.observe!(v) } : {}),
          ...(base.manualAim ? { manualAim: () => base.manualAim!() } : {}),
          ...(base.aimTarget ? { aimTarget: () => base.aimTarget!() } : {}),
        };
      },
      holdLookAhead: () => signs?.anyOpen() ?? false,
      cameraFrame: () => {
        const live = driver.view().soldiers.find((s) => s.id === driver.liveId);
        return live && Math.abs(live.x - HUB_DRILL_FRAME.x) < 155 && live.y > 1920 && live.y < 2120
          ? HUB_DRILL_FRAME
          : null;
      },
      overlay: {
        create: (scene: Phaser.Scene) => {
          for (const d of HUB_DECOR) {
            scene.add
              .image(d.x, d.y, d.image)
              .setScale(d.w / fitPx(d.image))
              .setDepth(DEPTH.decals);
          }
          const labels: Phaser.GameObjects.Text[] = [];
          for (const l of HUB_LABELS) {
            const t = scene.add
              .text(l.x, l.y, str(l.key), {
                fontFamily: '"Black Ops One", "Arial Black", sans-serif',
                fontSize: l.big ? '44px' : '22px',
                color: l.big ? '#f4efe0' : '#e8dfbd',
                stroke: '#1d2212',
                strokeThickness: l.big ? 6 : 4,
              })
              .setOrigin(0.5)
              .setAlpha(l.big ? 1 : 0.85)
              .setDepth(DEPTH.decals + 0.5)
              .setResolution(2);
            labels.push(t);
          }
          // Drawn before the font arrived: redraw once it has.
          loadWorldTextFonts();
          const redraw = () => labels.forEach((t) => t.updateText());
          document.fonts?.addEventListener('loadingdone', redraw);
          scene.events.once('shutdown', () =>
            document.fonts?.removeEventListener('loadingdone', redraw),
          );
          signs = new SignpostLayer(scene, HUB_SIGNS, cloneWorldText(), {
            content,
            domRoot: deps.uiRoot,
          });
          if (deps.openLab) openLab();
        },
        onStep: (view) => {
          if (!lab) return;
          for (const e of view.events) {
            if (e.kind !== 'damaged' || e.by !== driver.liveId) continue;
            if (driver.targets.some((t) => t.id === e.target)) lab.hit(e.amount, e.tick);
          }
        },
        update: (nowMs, live, input) => {
          signs?.update(nowMs, live, input.fire);
          const hud = !(signs?.anyOpen() ?? false);
          if (hud !== hudShown) {
            hudShown = hud;
            deps.setHudVisible(hud);
          }
        },
      },
    };
    deps.game.scene.start('battle', { session });
  });
}
