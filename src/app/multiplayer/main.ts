import type Phaser from 'phaser';
import { str, strDynamic } from '../../content/strings';
import { DEFAULT_TUNING } from '../../content/tuning';
import type { BattleScene } from '../../render/phaser/battle-scene';
import type { BattleSession } from '../../render/phaser/services';
import { formatBattleTime, TICKS_PER_SECOND } from '../../sim/core/time';
import { IDLE_INPUT, type SoldierInput } from '../../sim/entities/soldier';
import type { SimEvent } from '../../sim/events';
import { createWorld } from '../../sim/sim';
import { el, injectStyle, setText } from '../../ui/dom';
import { BATTLE_MAP } from '../battle-setup';
import { LIFE_LIMIT, SharedBattle, type Frame, type Seat } from './battle';

const STEP_MS = 1000 / TICKS_PER_SECOND;
const FRAME_INTERVAL = 3;
type Message =
  Frame | { kind: 'deploy'; spawn: string } | { kind: 'input'; id: string; input: SoldierInput };

export function startMultiplayer(
  game: Phaser.Game,
  root: HTMLElement,
  assetsReady: Promise<void>,
  makeInput: (scene: Phaser.Scene, id: string) => ReturnType<BattleSession['makeInput']>,
) {
  const page = new URL(location.href);
  const room = page.searchParams.get('room');
  const home = new URL('./', page).href;
  const seat: Seat = room ? 'guest' : 'host';

  injectStyle(
    'duo',
    `
    .duo { position: absolute; top: max(8px, env(safe-area-inset-top)); left: 8px;
      z-index: 25; width: min(340px, calc(100% - 16px)); box-sizing: border-box;
      background: #172022f5; color: #fff; padding: 8px; border: 1px solid #829394;
      border-radius: 8px; font: 14px/1.4 system-ui, sans-serif; pointer-events: auto; }
    .duo header, .duo-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }
    .duo header strong { flex: 1; }
    .duo a, .duo button { color: inherit; font: inherit; background: #354749; padding: 5px 8px;
      border: 1px solid #829394; border-radius: 4px; cursor: pointer; }
    .duo input { box-sizing: border-box; width: 100%; margin: 4px 0; }
    .duo p { margin: 4px 0; }
    .duo [hidden] { display: none; }
    .duo-lane { height: 6px; position: relative; background: #354749; margin-bottom: 4px; }
    .duo-lane span { position: absolute; height: 100%; min-width: 2px; background: #e7bf68; }
    .duo-lane.ally span { background: #a0d7e5; }
    .duo-lane span[data-lost] { opacity: .6; border-right: 2px solid #ff9683; }
  `,
  );
  const panel = el('section', 'duo');
  const header = el('header');
  const back = el('a', undefined, str('hub.back'));
  back.href = home;
  header.append(el('strong', undefined, str('duo.title')), back);
  const status = el('p');
  status.setAttribute('role', 'status');
  const host = el('button', undefined, str('duo.host'));
  const invite = el('input');
  invite.readOnly = true;
  invite.setAttribute('aria-label', str('duo.invite'));
  const share = el('button', undefined, str('duo.share'));
  share.onclick = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ url: invite.value });
        return;
      } catch {
        // The link can still be selected and copied.
      }
    }
    invite.select();
    try {
      await navigator.clipboard.writeText(invite.value);
      setText(share, str('duo.copied'));
    } catch {
      invite.focus();
    }
  };
  const actions = el('div', 'duo-actions');
  const timeline = el('div');
  const captions = [el('div'), el('div')];
  const lanes = [el('div', 'duo-lane'), el('div', 'duo-lane ally')];
  timeline.append(captions[0]!, lanes[0]!, captions[1]!, lanes[1]!);
  const bars = new Map<string, HTMLElement>();
  const spawns = BATTLE_MAP.spawnPoints.map((spawn) => {
    const button = el('button', undefined, strDynamic(spawn.nameKey));
    button.onclick = () => deploy(spawn.id);
    actions.append(button);
    return { button, spawn };
  });
  const restart = el('a', undefined, str('duo.lobby'));
  restart.href = home + '?scene=multiplayer';
  invite.hidden = share.hidden = actions.hidden = timeline.hidden = restart.hidden = true;
  panel.append(header, status, host, invite, share, timeline, actions, restart);
  root.append(panel);

  let socket: WebSocket | undefined;
  let paired = false;
  let ended = false;
  let latest: Frame | undefined;
  let shown: Frame | undefined;
  let consumed: Frame | undefined;
  let pending: SimEvent[] = [];
  let liveId: string | undefined;
  let timer: number | undefined;
  let deadline: number | undefined;
  let previous = 0;
  let accumulator = 0;
  const battle = seat === 'host' ? new SharedBattle() : null;
  const world = battle?.world ?? createWorld(BATTLE_MAP, DEFAULT_TUNING);
  const scene = () => game.scene.getScene('battle') as BattleScene;

  function send(message: Message) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    if (socket.bufferedAmount > 256_000) {
      end(str('duo.disconnected'));
      return false;
    }
    socket.send(JSON.stringify(message));
    return true;
  }

  function end(message: string) {
    if (ended) return;
    ended = true;
    window.clearInterval(timer);
    window.clearTimeout(deadline);
    socket?.close();
    invite.hidden = share.hidden = actions.hidden = host.hidden = true;
    restart.hidden = false;
    setText(status, message);
  }

  function show(frame: Frame) {
    latest = frame;
    pending = pending.concat(frame.view.events).slice(-512);
    const own = frame.lives.filter((life) => life.seat === seat);
    const life = own.at(-1);
    const alive = life && life.death === undefined;
    const complete = frame.view.missionComplete;
    timeline.hidden = false;
    actions.hidden = Boolean(alive || complete || own.length >= LIFE_LIMIT);
    setText(
      status,
      str(
        complete
          ? 'duo.complete'
          : alive
            ? 'duo.battle'
            : own.length >= LIFE_LIMIT
              ? 'duo.exhausted'
              : 'duo.deploy',
      ),
    );
    for (const { button, spawn } of spawns) {
      button.hidden =
        spawn.kind !== 'initial' &&
        !frame.view.capturePoints.some(
          (point) => point.id === spawn.capturePointId && point.stage === 'ours',
        );
    }

    const tick = frame.view.tick;
    const scale = Math.max(tick, TICKS_PER_SECOND * 10);
    for (const entry of frame.lives) {
      const lane = entry.seat === seat ? 0 : 1;
      let bar = bars.get(entry.id);
      if (!bar) {
        bar = el('span');
        lanes[lane]!.append(bar);
        bars.set(entry.id, bar);
      }
      bar.style.left = `${(100 * entry.start) / scale}%`;
      bar.style.width = `${(100 * ((entry.death ?? tick) - entry.start)) / scale}%`;
      bar.toggleAttribute('data-lost', entry.death !== undefined);
      const spawn = BATTLE_MAP.spawnPoints.find((point) => point.id === entry.spawnId);
      if (spawn)
        setText(
          captions[lane]!,
          str(lane === 0 ? 'duo.you' : 'duo.ally', {
            time: formatBattleTime(entry.start),
            place: strDynamic(spawn.nameKey),
            state: str(entry.death === undefined ? 'duo.active' : 'duo.lost'),
          }),
        );
    }
    if (!life || life.id === liveId) return;

    const id = life.id;
    liveId = id;
    shown = { ...frame, view: { ...frame.view, events: [] } };
    consumed = frame;
    const session: BattleSession = {
      world,
      liveId: id,
      sharedClock: true,
      makeInput: (phaserScene) => makeInput(phaserScene, id),
      driver: {
        step(input) {
          if (
            document.visibilityState === 'visible' &&
            document.hasFocus() &&
            this.willHonorInput
          ) {
            submit(id, input);
          }
          if (!latest || consumed === latest) return false;
          consumed = latest;
          shown = { ...latest, view: { ...latest.view, events: pending } };
          pending = [];
          return true;
        },
        view: () => shown!.view,
        countdown: () => null,
        get willHonorInput() {
          return (
            !ended &&
            !latest?.view.missionComplete &&
            latest?.view.soldiers.some((soldier) => soldier.id === id && soldier.alive) === true
          );
        },
        get ended() {
          return ended;
        },
        cameraHome: BATTLE_MAP.spawnPoints[0]!.position,
      },
    };
    if (game.scene.isActive('battle')) scene().adopt(session);
    else game.scene.start('battle', { session });
  }

  function submit(id: string, input: SoldierInput) {
    if (ended) return;
    if (battle) battle.input(seat, id, input);
    else send({ kind: 'input', id, input });
  }

  function publish() {
    if (!battle || ended) return;
    const remote = battle.frame('guest');
    const local = battle.frame('host');
    if (!send(remote)) return;
    show(local);
    battle.clearEvents();
    if (remote.view.missionComplete) window.clearInterval(timer);
  }

  function tick() {
    if (!battle || ended) return;
    const now = performance.now();
    accumulator = Math.min(accumulator + now - previous, STEP_MS * 8);
    previous = now;
    while (accumulator >= STEP_MS) {
      accumulator -= STEP_MS;
      if (!battle.step()) {
        accumulator = 0;
        break;
      }
      if (battle.world.state.tick % FRAME_INTERVAL === 0 || battle.world.state.missionComplete)
        publish();
    }
  }

  function deploy(spawn: string) {
    if (battle) {
      if (battle.deploy('host', spawn)) publish();
    } else send({ kind: 'deploy', spawn });
  }

  async function connect(code: string) {
    host.hidden = true;
    setText(status, str('duo.loading'));
    await assetsReady;
    if (ended) return;
    const url = new URL(`/api/rooms/${code}`, location.origin);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('seat', seat);
    socket = new WebSocket(url);
    deadline = window.setTimeout(() => end(str('duo.failed')), 5 * 60_000);
    socket.onopen = () => {
      setText(status, str(seat === 'host' ? 'duo.waiting' : 'duo.joining'));
      if (seat === 'host') {
        page.searchParams.set('room', code);
        invite.value = page.href;
        invite.hidden = share.hidden = false;
      }
    };
    socket.onclose = () => end(str(paired ? 'duo.disconnected' : 'duo.failed'));
    socket.onerror = () => end(str(paired ? 'duo.disconnected' : 'duo.failed'));
    socket.onmessage = ({ data }) => {
      if (ended) return;
      if (data === 'paired' && !paired) {
        paired = true;
        window.clearTimeout(deadline);
        invite.hidden = share.hidden = true;
        setText(status, str('duo.connected'));
        if (battle) {
          previous = performance.now();
          timer = window.setInterval(tick, STEP_MS);
          publish();
        }
        return;
      }
      if (!paired || typeof data !== 'string') return;
      try {
        const message = JSON.parse(data) as Message;
        if (battle && message.kind === 'deploy' && typeof message.spawn === 'string') {
          if (battle.deploy('guest', message.spawn)) publish();
        } else if (battle && message.kind === 'input' && typeof message.id === 'string') {
          battle.input('guest', message.id, message.input);
          // Foreground guest traffic also wakes a host tab whose interval has been throttled.
          tick();
        } else if (!battle && message.kind === 'frame') {
          show(message);
        }
      } catch {
        end(str('duo.failed'));
      }
    };
  }

  function idle() {
    if (!liveId) return;
    const soldier = latest?.view.soldiers.find((item) => item.id === liveId);
    submit(liveId, { ...IDLE_INPUT, aim: soldier?.facing ?? 0 });
  }
  window.addEventListener('blur', idle);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) idle();
  });
  window.addEventListener('pagehide', () => end(str('duo.disconnected')), { once: true });
  const join = (code: string) => void connect(code).catch(() => end(str('duo.failed')));
  if (import.meta.env.VITE_MULTIPLAYER_PREVIEW !== '1') {
    host.hidden = true;
    setText(status, str('duo.unavailable'));
  } else if (room) {
    if (/^[a-f0-9]{32}$/.test(room)) join(room);
    else end(str('duo.failed'));
  } else {
    setText(status, str('duo.inviteFriend'));
    host.onclick = () => join(crypto.randomUUID().replaceAll('-', ''));
  }
}
