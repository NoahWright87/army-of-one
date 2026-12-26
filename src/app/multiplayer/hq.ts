import type { HubExitId } from '../../content/hub';
import type { WorldView } from '../../sim/view';
import type { CampaignState } from '../../gen/campaign';
import { partyRoom } from './room';
import { autopilotCount, partyAutopilots } from './autopilot-room';
import { HQ_SAMPLE_TICKS, HqPlayback, hqSample } from './hq-playback';

export interface DoorChoice {
  id: string;
  door: HubExitId;
  mission?: string;
  label?: string;
  campaign?: 'continue' | 'new';
  autopilots?: number;
}

export function coordinatePartyHq(
  setWaiting: (waiting: boolean) => void,
  onDoor: (door: DoorChoice) => void,
  onLaunch: (choice: DoorChoice, campaign?: CampaignState) => void,
  prepareCampaign: (choice: DoorChoice) => CampaignState | undefined,
) {
  const room = partyRoom();
  let choice: DoorChoice | undefined;
  let atDoor = false;
  let teammateAtDoor = false;
  let launching = false;
  /** The host's truck countdown ran out with everyone in. */
  let countedDown = false;
  const playback = new HqPlayback();
  let lastSampleTick = -HQ_SAMPLE_TICKS;

  function launch() {
    if (room.seat !== 'host' || !choice || !atDoor || !teammateAtDoor || !room.paired || launching)
      return;
    if (!countedDown) return;
    launching = true;
    const campaign = prepareCampaign(choice);
    room.send('hq', 'launch', { choice, campaign });
    onLaunch(choice, campaign);
  }

  const unsubscribe = room.subscribe(({ scope, type, data }) => {
    if (scope !== 'hq') return;
    if (type === 'sample') {
      playback.receive(data, performance.now());
    } else if (room.seat === 'guest' && type === 'door') {
      const door = data as DoorChoice;
      if (door.id === choice?.id) return;
      choice = door;
      atDoor = false;
      teammateAtDoor = false;
      setWaiting(false);
      onDoor(door);
    } else if (type === 'atDoor' && choice && data === choice.id) {
      teammateAtDoor = true;
      launch();
    } else if (type === 'leftDoor' && choice && data === choice.id) {
      teammateAtDoor = false;
    } else if (room.seat === 'guest' && type === 'launch' && atDoor) {
      const next = data as { choice: DoorChoice; campaign?: CampaignState };
      if (choice?.id === next.choice.id) onLaunch(next.choice, next.campaign);
    } else if (room.seat === 'host' && type === 'hello' && choice) {
      room.send('hq', 'door', choice);
    }
  });
  const unwatch = room.watch(() => {
    if (room.paired) {
      if (room.seat === 'host' && choice) room.send('hq', 'door', choice);
      else if (room.seat === 'guest') room.send('hq', 'hello');
      if (atDoor && choice) room.send('hq', 'atDoor', choice.id);
      launch();
    }
    if (!room.paired) playback.clear();
  });
  window.addEventListener(
    'pagehide',
    () => {
      unsubscribe();
      unwatch();
    },
    { once: true },
  );
  room.connect();

  return {
    teammate(now: number) {
      return playback.step(now);
    },
    publish(view: WorldView, id: string) {
      if (!room.paired) return;
      const due = view.tick - lastSampleTick >= HQ_SAMPLE_TICKS;
      if (!due && !view.events.length) return;
      const own = view.soldiers.find((soldier) => soldier.id === id);
      if (!own) return;
      const sample = hqSample(view, own);
      if (!due && !sample.actions.length) return;
      lastSampleTick = view.tick;
      room.send('hq', 'sample', sample);
    },
    canArrive(door: HubExitId) {
      return !room.code || choice?.door === door;
    },
    get active() {
      return !!room.code;
    },
    get guest() {
      return room.seat === 'guest';
    },
    pick(door: Omit<DoorChoice, 'id'>) {
      if (room.seat !== 'host' || atDoor) return;
      choice = {
        ...door,
        id: crypto.randomUUID(),
        autopilots: autopilotCount(partyAutopilots().count, 2),
      };
      teammateAtDoor = false;
      room.send('hq', 'door', choice);
    },
    /** You climbed into (or out of) the truck's bed; your teammate hears about it. */
    inBed(door: HubExitId, on: boolean) {
      if (!room.code || choice?.door !== door || atDoor === on) return;
      atDoor = on;
      room.send('hq', on ? 'atDoor' : 'leftDoor', choice.id);
    },
    /** Teammates in the bed, out of how many (0/0 without a party). */
    teammates() {
      return { ready: room.code && teammateAtDoor ? 1 : 0, total: room.code ? 1 : 0 };
    },
    /**
     * The countdown ran out with everyone in. True if the party takes it from here: the host
     * launches for both, a guest waits for the host's launch.
     */
    arrive(door: HubExitId) {
      if (!room.code) return false;
      if (choice?.door !== door) return false;
      this.inBed(door, true); // the old HQ's doors have no countdown
      setWaiting(true);
      countedDown = true;
      launch();
      return true;
    },
  };
}
