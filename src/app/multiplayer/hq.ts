import type { HubExitId } from '../../content/hub';
import type { SoldierView } from '../../sim/view';
import type { CampaignState } from '../../gen/campaign';
import { partyRoom } from './room';

export interface DoorChoice {
  id: string;
  door: HubExitId;
  mission?: string;
  label?: string;
  campaign?: 'continue' | 'new';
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
  let teammate: Pick<SoldierView, 'x' | 'y' | 'facing' | 'roleId'> | null = null;
  let lastPose = 0;

  function launch() {
    if (room.seat !== 'host' || !choice || !atDoor || !teammateAtDoor || !room.paired || launching)
      return;
    launching = true;
    const campaign = prepareCampaign(choice);
    room.send('hq', 'launch', { choice, campaign });
    onLaunch(choice, campaign);
  }

  const unsubscribe = room.subscribe(({ scope, type, data }) => {
    if (scope !== 'hq') return;
    if (type === 'pose') {
      const pose = data as typeof teammate;
      if (
        pose &&
        Number.isFinite(pose.x) &&
        Number.isFinite(pose.y) &&
        Number.isFinite(pose.facing)
      )
        teammate = pose;
    } else if (room.seat === 'guest' && type === 'door') {
      const door = data as DoorChoice;
      if (door.id === choice?.id) return;
      choice = door;
      atDoor = false;
      setWaiting(false);
      onDoor(door);
    } else if (room.seat === 'host' && type === 'atDoor' && choice && data === choice.id) {
      teammateAtDoor = true;
      launch();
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
      else if (room.seat === 'guest') {
        room.send('hq', 'hello');
        if (atDoor && choice) room.send('hq', 'atDoor', choice.id);
      }
      launch();
    }
    if (!room.paired) teammate = null;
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
    pose(now: number, soldier: SoldierView) {
      if (!room.paired) return null;
      if (now - lastPose >= 100) {
        lastPose = now;
        const { x, y, facing, roleId } = soldier;
        room.send('hq', 'pose', { x, y, facing, roleId });
      }
      return teammate
        ? {
            ...soldier,
            ...teammate,
            alive: true,
            leadIn: false,
            id: 'party-hq-teammate',
            role: 'echo' as const,
            teammate: true,
          }
        : null;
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
      choice = { ...door, id: crypto.randomUUID() };
      teammateAtDoor = false;
      room.send('hq', 'door', choice);
    },
    arrive(door: HubExitId) {
      if (!room.code) return false;
      if (choice?.door !== door) return false;
      atDoor = true;
      if (room.seat === 'guest') room.send('hq', 'atDoor', choice.id);
      setWaiting(true);
      launch();
      return true;
    },
  };
}
