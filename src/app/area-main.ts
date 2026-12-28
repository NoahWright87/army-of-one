/**
 * [D256] Starts an HQ area you walk around (`?scene=hub&area=command|records|lab`): its map is
 * an editor scenario, it runs on the battle scene like the PHASE18 HQ did, and its stations open
 * like signs. Mission Command's tables open the door to the truck; climbing in drives you off
 * north, then the mission or campaign loads. Records has the projector (replays), the records
 * desks and the stats desk (coming soon); the R&D Lab has the tools.
 */
import type Phaser from 'phaser';
import { HQ_DOCS, type HqDocId } from '../content/hq';
import { HQ_AREAS, hqWalkTarget, type HqArea } from '../content/hq-areas';
import { BLOCK_TUNING, HQ_WALK } from '../content/tuning';
import { stationDef, type StationId } from '../content/hq-stations';
import { MISSIONS } from '../content/maps';
import type { SignDef } from '../content/sign-styles';
import { str, strDynamic, type StringKey } from '../content/strings';
import type { Tuning } from '../content/tuning';
import { cloneWorldText } from '../content/world-text';
import { genMissionId, parseWorldMissionId } from '../gen/mission-id';
import { scenarioContent } from '../gen/scenario';
import { formatBattleTime } from '../sim/core/time';
import type { SoldierView, WorldView } from '../sim/view';
import type { MapDef } from '../sim/world/map';
import type { InputSource } from '../render/input/input-source';
import { DEPTH } from '../render/depth';
import type { BattleSession } from '../render/phaser/services';
import {
  SignpostLayer,
  type SignButton,
  type SignContent,
} from '../render/worldtext/signpost-layer';
import { parseBests } from '../ui/results/results-model';
import { AreaDriver, truckRect } from './area';
import { buildInfo, formatBuildTime, formatBuildUtc } from './build-info';
import { pageWindow } from './campaign-frame';
import { createCampaign, openCampaignMap, readCampaign, writeCampaign } from './campaign-storage';
import { coordinatePartyHq } from './multiplayer/hq';
import { readMissionRuns, type MissionRun } from './mission-runs';
import { multiplayerAvailable, partyRoom } from './multiplayer/room';
import { autopilotCount, partyAutopilots } from './multiplayer/autopilot-room';
import { HqLife } from './hq-life';
import { openSoldierKit } from './soldier-kit';
import { editFlag } from '../ui/flags/editor';
import { readAutopilotTuning, writeAutopilotTuning } from './autopilot-settings';
import { openAutopilotTuning } from '../ui/autopilot-tuning';
import { openLoadouts } from '../ui/loadout/loadout-screen';
import { readLoadouts, writeLoadouts } from './loadout-storage';
import { campaignLoadouts, loadoutsOpen, type CampaignState } from '../gen/campaign';
import type { SettingsStore } from '../ui/settings/registry';
import type { PartyMenu } from './multiplayer/menu';
import { readLibrary, type LibraryEntry } from './replay-library';

export interface AreaDeps {
  game: Phaser.Game;
  tuning: Tuning;
  uiRoot: HTMLElement;
  partyMenu?: PartyMenu;
  assetsReady: Promise<void>;
  makeInput(scene: Phaser.Scene, liveId: string, map: MapDef): InputSource;
  setHudVisible(on: boolean): void;
  missionNameKey(missionId: string): string | null;
  /** The loadout screen's settings (F2). */
  settings: SettingsStore;
  /** [D257] Walked off the map into a neighbouring area (crossing at `board`). */
  walkTo(area: HqArea, board: { x: number; y: number }): void;
  /** [D257] Walked in from a neighbour: where to start (world units). */
  start?: { x: number; y: number };
}

const SIGN_TEXT: Record<StationId, StringKey> = {
  campaign: 'hub.sign.campaignNew',
  missions: 'station.missions.text',
  armory: 'station.armory.text',
  replays: 'hub.sign.replays',
  records: 'hub.sign.trophies',
  stats: 'station.stats.soon',
  tools: 'station.tools.text',
  build: 'hub.sign.build',
  truck: 'station.truck',
  flag: 'station.flag.text',
  comms: 'station.comms.text',
  banner: 'station.banner',
  editor: 'station.editor.text',
  weapons: 'station.weapons.text',
  arena: 'station.arena.text',
  soldierLab: 'station.soldierLab.text',
};

/** [D259] R&D stations that each open one tool. */
const TOOL_SCENE: Partial<Record<StationId, string>> = {
  editor: 'editor',
  weapons: 'weapons',
  arena: 'arena',
};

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

export function isAreaId(id: string | null): id is HqDocId {
  return id === 'command' || id === 'records' || id === 'lab';
}

export function areaMapDef(id: HqDocId): MapDef {
  return scenarioContent(HQ_DOCS[id], `hq-${id}`, `hq.area.${id}`);
}

/**
 * [D257] An area's road entrances that lead somewhere: where they are (world units), which way is
 * out, and where they go.
 */
export function hqCrossings(id: HqDocId): {
  x: number;
  y: number;
  out: { x: number; y: number };
  area: HqArea;
  board: { x: number; y: number };
}[] {
  const doc = HQ_DOCS[id];
  const here = HQ_AREAS.find((a) => a.id === id)!;
  const cs = doc.cellSize ?? BLOCK_TUNING.cellSize;
  const W = doc.ground[0]!.length;
  const H = doc.ground.length;
  return doc.items.flatMap((i) => {
    if (i.kind !== 'entrance') return [];
    const over = hqWalkTarget(here, i.at);
    if (!over) return [];
    const [x, y] = i.at;
    const out = { x: x <= 0 ? -1 : x >= W ? 1 : 0, y: y <= 0 ? -1 : y >= H ? 1 : 0 };
    return [{ x: x * cs, y: y * cs, out, ...over }];
  });
}

/** Anywhere across a road's mouth at the map edge counts, not just its middle. */
export function atRoadMouth(
  r: { x: number; y: number; out: { x: number; y: number } },
  me: { x: number; y: number },
): boolean {
  const dx = Math.abs(me.x - r.x);
  const dy = Math.abs(me.y - r.y);
  const [across, along] = r.out.x !== 0 ? [dx, dy] : [dy, dx];
  return across <= HQ_WALK.triggerRadius && along <= HQ_WALK.roadHalfWidth;
}

const SIGN_IMAGES = new Set(['sign_post_wood', 'sign_post_plain', 'sign_plate']);

/**
 * [D260] Every signpost near a road exit says where it goes: "Records 🔽", "◀ Basic training".
 * One line per exit within `HQ_WALK.signReach`, nearest first.
 */
export function exitSigns(id: HqDocId, map: MapDef): { x: number; y: number; text: string }[] {
  const doc = HQ_DOCS[id];
  const here = HQ_AREAS.find((a) => a.id === id)!;
  const cs = doc.cellSize ?? BLOCK_TUNING.cellSize;
  const W = doc.ground[0]!.length;
  const H = doc.ground.length;
  const exits = doc.items.flatMap((i) => {
    if (i.kind !== 'entrance') return [];
    const over = hqWalkTarget(here, i.at);
    if (!over) return [];
    const [x, y] = i.at;
    const side = x <= 0 ? 'left' : x >= W ? 'right' : y <= 0 ? 'up' : y >= H ? 'down' : null;
    if (!side) return [];
    return [{ x: x * cs, y: y * cs, side, name: str(over.area.nameKey) }];
  });
  return (map.scenery ?? []).flatMap((d) => {
    if (!SIGN_IMAGES.has(d.image)) return [];
    const at = { x: d.rect.x + d.rect.w / 2, y: d.rect.y + d.rect.h / 2 };
    const lines = exits
      .map((e) => ({ e, d: Math.hypot(e.x - at.x, e.y - at.y) }))
      .filter((e) => e.d <= HQ_WALK.signReach)
      .sort((a, b) => a.d - b.d)
      .map(({ e }) => str(`hq.exit.${e.side}` as StringKey, { name: e.name }))
      .filter((t, i, all) => all.indexOf(t) === i);
    return lines.length ? [{ ...at, text: lines.join('\n') }] : [];
  });
}

export function startArea(id: HqDocId, map: MapDef, deps: AreaDeps): void {
  const stationOf = new Map((map.stations ?? []).map((s) => [s.id, s.station as StationId]));
  /** What was picked at a table: where the truck goes. */
  let picked: { door: 'skirmish' | 'campaign'; label: string; go: () => void } | null = null;
  const go = (p: Record<string, string>) => pageWindow().location.assign(pageUrl(p));

  const leave = () => {
    if (!picked) return;
    if (party?.arrive(picked.door)) {
      truckWaiting = true;
      return;
    }
    drive(picked.go);
  };
  const driver = new AreaDriver(
    map,
    deps.tuning,
    () => leave(),
    () => (picked ? (party?.canArrive(picked.door) ?? true) : false),
    {
      inBed: (on) => {
        if (picked) party?.inBed(picked.door, on);
      },
      teammates: () => party?.teammates() ?? { ready: 0, total: 0 },
    },
    deps.start,
  );
  // [D257] Road entrances: walk into one and you cross to the area on the other side.
  const crossings = hqCrossings(id);
  let crossing = false;
  const checkCrossing = () => {
    if (crossing || driver.boarded || signs?.anyOpen()) return;
    const me = driver.view().soldiers.find((s) => s.id === driver.liveId);
    if (!me?.alive) return;
    const c = crossings.find((e) => atRoadMouth(e, me));
    if (!c) return;
    crossing = true;
    deps.walkTo(c.area, c.board);
  };
  let signs: SignpostLayer | null = null;
  let truck: Phaser.GameObjects.Image | null = null;
  let truckLabel: Phaser.GameObjects.Text | null = null;
  let truckWaiting = false;
  const life = new HqLife(map, readLoadouts(), exitSigns(id, map));
  const drive = (then: () => void) => {
    life.seeOff(performance.now());
    driver.drive(then);
  };
  /** [D258] The one table: missions or the campaign, a tab each. */
  let tableTab: 'missions' | 'campaign' = readCampaign() ? 'campaign' : 'missions';

  /** ([D269]) Missions with a run you could carry on with, the last one played first. */
  let inProgress: MissionRun[] = [];
  /** The one just picked that has a run: Continue or Start over? */
  let asking: MissionRun | null = null;
  const ask = (run: MissionRun | null) => {
    asking = run;
    signs?.rebuild();
  };
  void readMissionRuns(storage()).then((runs) => {
    inProgress = runs;
    signs?.rebuild();
  });

  const pickMission = (missionId: string, label: string, fresh = true) => {
    asking = null;
    picked = {
      door: 'skirmish',
      label,
      go: () => {
        try {
          storage()?.setItem('army-of-one.mission', missionId);
        } catch {
          // just this visit
        }
        go({ mission: missionId, go: '1', ...(fresh ? { new: '1' } : {}) });
      },
    };
    party?.pick({ door: 'skirmish', mission: missionId, label });
    driver.openDoor();
    signs?.rebuild();
  };
  const pickCampaign = (what: 'continue' | 'new') => {
    picked = {
      door: 'campaign',
      label: str(what === 'new' ? 'hub.btn.new' : 'hub.btn.continue'),
      go: () => {
        if (what === 'new') createCampaign();
        openCampaignMap();
      },
    };
    party?.pick({ door: 'campaign', campaign: what });
    driver.openDoor();
    signs?.rebuild();
  };

  const party =
    deps.partyMenu && id === 'command'
      ? coordinatePartyHq(
          (waiting) => deps.partyMenu?.setDoorWaiting(waiting),
          (choice) => {
            if (choice.mission) pickMission(choice.mission, choice.label ?? choice.mission);
            else if (choice.campaign) pickCampaign(choice.campaign);
          },
          (choice, state) => {
            truckWaiting = false;
            drive(() => {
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
            });
          },
          (choice) =>
            choice.door === 'campaign'
              ? choice.campaign === 'new'
                ? createCampaign()
                : (readCampaign() ?? createCampaign())
              : undefined,
        )
      : null;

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
          run: () =>
            pageWindow().location.assign(pageUrl({ scene: 'title' }, `#replay=${e.packed}`)),
        },
      ];
    });

  /** ([D236]) The loadout screen: your own, or a look at a started campaign's locked ones. */
  const loadoutsButton = (campaignState: CampaignState | null = null): SignButton => {
    const locked = campaignState !== null && !loadoutsOpen(campaignState);
    return {
      label: str('hub.btn.loadouts'),
      run: () =>
        openLoadouts(deps.uiRoot, {
          set: locked ? campaignLoadouts(campaignState) : readLoadouts(),
          locked,
          settings: deps.settings,
          tuning: deps.tuning,
          onChange: (set) => {
            writeLoadouts(set);
            if (!locked) life.setLoadouts(set);
          },
          onClose: () => setTimeout(() => signs?.rebuild(), 50),
        }),
    };
  };
  const flagButton: SignButton = { label: str('flag.title'), run: editFlag };
  const autopilotButton: SignButton = {
    label: str('autopilot.tune.title'),
    run: () => openAutopilotTuning(deps.uiRoot, readAutopilotTuning(), writeAutopilotTuning),
  };

  /** [D258] The orders board: where the truck goes, and the room if there is one. */
  const bannerText = (): string => {
    if (id === 'records') {
      const best = MISSIONS.flatMap((m) => {
        const b = parseBests(storage()?.getItem(`aoo:bests:${m.id}`) ?? null);
        return b.fastestTicks === undefined
          ? []
          : [
              str('hq.banner.recordLine', {
                mission: strDynamic(m.nameKey),
                time: formatBattleTime(b.fastestTicks),
              }),
            ];
      });
      return best.length
        ? [str('hq.banner.records'), ...best.slice(0, 3)].join('\n')
        : str('hq.banner.noRecords');
    }
    if (id === 'lab') return str('hq.banner.lab', { version: buildInfo().version });
    const lines = [picked ? str('hq.banner.next', { what: picked.label }) : str('hq.banner.none')];
    const room = multiplayerAvailable() ? partyRoom() : null;
    if (room?.code) {
      const humans = room.paired ? 2 : 1;
      const n = humans + autopilotCount(partyAutopilots().count, humans);
      lines.push(str('hq.banner.room', { code: room.code, n }));
    }
    return lines.join('\n');
  };
  const pickedText = () => (picked ? str('station.picked', { what: picked.label }) : null);

  const content = (def: SignDef): SignContent | null => {
    const station = stationOf.get(def.id);
    switch (station) {
      case 'campaign':
      case 'missions': {
        const done = pickedText();
        if (done) return { text: done };
        const tabs = (['missions', 'campaign'] as const).map((t) => {
          return {
            label: str(t === 'missions' ? 'hq.tab.missions' : 'hq.tab.campaign'),
            on: t === tableTab,
            run: () => {
              tableTab = t;
              signs?.rebuild();
            },
          };
        });
        if (party?.guest) return { text: str('station.table.missions'), buttons: [] };
        if (tableTab === 'missions') {
          // A co-op battle always starts fresh and leaves your own runs alone.
          const saved = partyRoom().code ? [] : inProgress;
          if (asking && saved.length) {
            const { id: mission, label } = asking;
            return {
              text: str('hub.sign.skirmishSaved', { mission: label }),
              tabs,
              buttons: [
                { label: str('title.continue'), run: () => pickMission(mission, label, false) },
                {
                  label: str('hub.btn.startOver'),
                  run: () => {
                    if (!window.confirm(str('hub.newMissionConfirm', { mission: label }))) return;
                    pickMission(mission, label);
                  },
                },
                { label: str('hub.btn.otherMissions'), run: () => ask(null) },
              ],
            };
          }
          return {
            text: str('station.table.missions'),
            tabs,
            buttons: [
              ...saved.slice(0, 1).map((m) => ({
                // "Mission 3: Breach" doesn't fit after "Continue": just "Breach".
                label: str('hub.btn.continueMission', { mission: m.label.replace(/^.*: /, '') }),
                run: () => pickMission(m.id, m.label, false),
              })),
              ...MISSIONS.map((m) => ({
                label: strDynamic(m.nameKey),
                run: () => {
                  const run = saved.find((s) => s.id === m.id);
                  if (run) ask(run);
                  else pickMission(m.id, strDynamic(m.nameKey));
                },
              })),
              {
                label: str('hub.btn.random'),
                run: () =>
                  pickMission(genMissionId(Math.floor(Math.random() * 1e9)), str('hub.btn.random')),
              },
            ],
          };
        }
        const on = readCampaign() !== null;
        return {
          text: str(on ? 'hub.sign.campaignOn' : 'hub.sign.campaignNew'),
          tabs,
          buttons: [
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
            autopilotButton,
          ],
        };
      }
      case 'editor':
      case 'weapons':
      case 'arena':
        return {
          text: str(SIGN_TEXT[station]),
          buttons: [{ label: str('hq.btn.open'), run: () => go({ scene: TOOL_SCENE[station]! }) }],
        };
      case 'soldierLab':
        return {
          text: str(SIGN_TEXT[station]),
          buttons: [{ label: str('hq.btn.open'), run: openSoldierKit }],
        };
      case 'flag':
        return { text: str('station.flag.text'), buttons: [flagButton] };
      case 'comms': {
        if (!multiplayerAvailable()) return { text: str('station.comms.offline') };
        const room = partyRoom();
        return {
          text: room.code
            ? str('station.comms.room', { code: room.code, n: room.paired ? 2 : 1 })
            : str('station.comms.text'),
          buttons: deps.partyMenu
            ? [{ label: str('hq.btn.comms'), run: () => deps.partyMenu?.show() }]
            : [],
        };
      }
      case 'armory':
        return {
          text: str('station.armory.text'),
          buttons: [loadoutsButton(), flagButton],
        };
      case 'replays': {
        const library = readLibrary(storage());
        const buttons = watchButtons(library);
        return {
          text: str(buttons.length ? 'hub.sign.replays' : 'hub.sign.replaysNone'),
          buttons,
        };
      }
      case 'records': {
        const lines: string[] = [];
        for (const m of MISSIONS) {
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
        // Campaign replays live here too.
        const campaignWins = readLibrary(storage()).filter((e) => parseWorldMissionId(e.missionId));
        return {
          text: lines.length
            ? `${str('hub.sign.trophies')}\n[small]${lines.join('\n')}[/]`
            : str('hub.sign.trophiesNone'),
          buttons: watchButtons(campaignWins),
        };
      }
      case 'stats':
        return { text: str('station.stats.soon') };
      case 'tools':
        return {
          text: str('station.tools.text'),
          buttons: [
            // The rest of the toolbox (tools with their own station on this map are there).
            ...(
              [
                ['editor', 'hub.btn.editor'],
                ['weapons', 'hub.btn.weapons'],
                ['arena', 'hub.btn.arena'],
              ] as const
            )
              .filter(([st]) => ![...stationOf.values()].includes(st))
              .map(([st, key]) => ({ label: str(key), run: () => go({ scene: TOOL_SCENE[st]! }) })),
            ...([...stationOf.values()].includes('soldierLab')
              ? []
              : [{ label: str('hub.btn.soldierlab'), run: openSoldierKit }]),
            { label: str('hub.btn.world'), run: () => go({ scene: 'world' }) },
            { label: str('hub.btn.textlab'), run: () => go({ scene: 'textlab' }) },
            { label: str('hub.btn.sarge'), run: () => go({ scene: 'sarge' }) },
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

  /** Each station read like a sign, its picture as the post. */
  const signDefs: SignDef[] = (map.stations ?? []).flatMap((s) => {
    const def = stationDef(s.station as StationId);
    if (!def.sign) return [];
    return [
      {
        id: s.id,
        x: s.rect.x + s.rect.w / 2,
        y: s.rect.y + s.rect.h / 2,
        kind: def.sign,
        textKey: SIGN_TEXT[def.id],
        // Posts scale by their picture's width; a tall desk reads from along its length.
        size: s.rect.w,
        ...(s.rect.h > s.rect.w ? { radius: s.rect.h / 2 + 64 } : {}),
      },
    ];
  });

  let hudShown = true;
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
          }
        : driver,
      makeInput: (scene: Phaser.Scene) => {
        const base = deps.makeInput(scene, driver.liveId, map);
        return {
          ...base,
          read: (pos) => {
            const input = base.read(pos);
            return signs?.blocksFire() ? { ...input, fire: false } : input;
          },
          pointerWorld: () => base.pointerWorld(),
          destroy: () => base.destroy(),
          ...(base.observe ? { observe: (v: WorldView) => base.observe!(v) } : {}),
          ...(base.manualAim ? { manualAim: () => base.manualAim!() } : {}),
          ...(base.aimTarget ? { aimTarget: () => base.aimTarget!() } : {}),
        };
      },
      holdLookAhead: () => signs?.anyOpen() ?? false,
      overlay: {
        create: (scene: Phaser.Scene) => {
          const bed = truckRect(map);
          if (bed) {
            truck = scene.add
              .image(bed.x + bed.w / 2, bed.y + bed.h / 2, 'hq_truck')
              .setDisplaySize(bed.w, bed.h)
              .setDepth(DEPTH.decals + 1);
            truckLabel = scene.add
              .text(bed.x + bed.w / 2, bed.y + bed.h + 12, '', {
                fontFamily: 'system-ui, sans-serif',
                fontSize: '22px',
                fontStyle: 'bold',
                color: '#ffd34d',
                align: 'center',
                backgroundColor: '#0d1014d0',
                padding: { x: 8, y: 4 },
              })
              .setOrigin(0.5, 0)
              .setDepth(DEPTH.labels)
              .setVisible(false);
          }
          life.create(scene);
          signs = new SignpostLayer(scene, signDefs, cloneWorldText(), {
            content,
            domRoot: deps.uiRoot,
          });
        },
        update: (nowMs, live, input) => {
          checkCrossing();
          const me = driver.view().soldiers.find((x) => x.id === driver.liveId);
          life.update(nowMs, me?.alive && !driver.boarded ? me : null, bannerText());
          const bed = truckRect(map);
          if (truck && bed) truck.y = bed.y + bed.h / 2 - driver.truckOffset;
          if (truckLabel) {
            const st = driver.truckStatus();
            const lines = st
              ? [
                  ...(st.total > 1
                    ? [str('station.truck.ready', { ready: st.ready, total: st.total })]
                    : []),
                  ...(st.seconds !== null ? [str('station.truck.leaving', { n: st.seconds })] : []),
                ]
              : [];
            const text = lines.join('\n');
            if (truckLabel.text !== text) truckLabel.setText(text);
            truckLabel.setVisible(lines.length > 0);
          }
          signs?.update(nowMs, live, input.fire);
          const hud = !(signs?.anyOpen() ?? false) && !driver.boarded;
          if (hud !== hudShown) {
            hudShown = hud;
            deps.setHudVisible(hud);
          }
          if (truckWaiting) deps.partyMenu?.setDoorWaiting(true);
        },
      },
    };
    deps.game.scene.start('battle', { session });
    // Debug/e2e hook, added to the app's (set after this module starts).
    const aoo = (window as unknown as { __aoo?: Record<string, unknown> }).__aoo;
    if (aoo) aoo.area = { driver, pickMission, pickCampaign, map };
  });
}
