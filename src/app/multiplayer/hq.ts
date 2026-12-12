import type { HubExitId } from '../../content/hub';
import { str } from '../../content/strings';
import type { SoldierView } from '../../sim/view';
import type { CampaignState } from '../../gen/campaign';
import { el, injectStyle, setText } from '../../ui/dom';
import { partyRoom } from './room';

export interface DoorChoice {
  id: string;
  door: HubExitId;
  mission?: string;
  label?: string;
  campaign?: 'continue' | 'new';
}

export function mountPartyHq(
  root: HTMLElement,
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

  injectStyle(
    'party-hq',
    `
    .party-hq { position: fixed; top: max(10px, env(safe-area-inset-top)); right: 10px;
      z-index: 27; pointer-events: auto; color: #f3f0e4; font: 14px/1.4 system-ui,sans-serif;
      text-align: right; max-width: calc(100% - 20px); }
    .party-hq form, .party-hq p { background: #171e20; border: 1px solid #6a797b;
      border-radius: 6px; padding: 7px; margin: 4px 0; }
    .party-hq [hidden] { display: none; }
    .party-hq button, .party-hq input { margin: 2px; padding: 6px; border: 1px solid #6a797b;
      border-radius: 4px; font: inherit; min-height: 36px; box-sizing: border-box; }
    .party-hq button { color: inherit; background: #34484a; cursor: pointer; }
    .party-hq input { width: 105px; text-transform: uppercase; }
  `,
  );
  const panel = el('aside', 'party-hq');
  const toggle = el('button', '', str('duo.title'));
  const form = el('form');
  const code = el('input');
  code.maxLength = 7;
  code.autocapitalize = 'characters';
  code.autocomplete = 'off';
  code.placeholder = str('duo.code');
  code.setAttribute('aria-label', str('duo.code'));
  const create = el('button', '', str('duo.createRoom'));
  const join = el('button', '', str('duo.joinRoom'));
  const leave = el('button', '', str('duo.leaveRoom'));
  const status = el('p');
  status.setAttribute('role', 'status');
  create.type = leave.type = 'button';
  create.onclick = () => room.host();
  leave.onclick = () => {
    const wasWaiting = atDoor;
    room.leave();
    if (wasWaiting) location.reload();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    room.join(code.value);
  };
  form.append(create, code, join, leave);
  form.hidden = true;
  status.hidden = true;
  toggle.onclick = () => {
    form.hidden = !form.hidden;
  };
  panel.append(toggle, form, status);
  root.append(panel);

  function render() {
    create.hidden = join.hidden = code.hidden = !!room.code;
    leave.hidden = !room.code;
    setText(toggle, room.code ? str('duo.room', { code: room.code }) : str('duo.title'));
    status.hidden = !room.code && !room.error;
    setText(
      status,
      room.error
        ? str('duo.roomError')
        : atDoor
          ? str('duo.waitDoor')
          : room.paired
            ? str(room.seat === 'host' ? 'duo.hqHost' : 'duo.hqGuest')
            : room.connected
              ? str('duo.waitGuest')
              : str('duo.joining'),
    );
  }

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
    render();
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
      render();
      launch();
      return true;
    },
  };
}
