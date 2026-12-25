import { parseFlag, type Flag } from '../../ui/flags/design';
import { armyFlag, flagCanvas } from '../../ui/flags/flag';
import { str } from '../../content/strings';
import { el, injectStyle, setText } from '../../ui/dom';
import { multiplayerAvailable, partyRoom } from './room';
import {
  autopilotCount,
  partyAutopilots,
  PARTY_MAX_PLAYERS,
  setPartyAutopilots,
} from './autopilot-room';

const CSS = `
.aoo-party { position: fixed; top: 44px; right: 112px; z-index: 25;
  font: 700 15px system-ui; color: #fff; cursor: auto; pointer-events: auto; }
/* Behind an open deploy card, unless the co-op form itself is open. */
body.aoo-spawn-card .aoo-party:has(form[hidden]) { z-index: 23; }
.aoo-party-toggle { width: 44px; height: 44px; border: 0; border-radius: 8px;
  background: rgba(255,255,255,.25); color: inherit; font-size: 18px; cursor: pointer; }
.aoo-party-toggle[data-in-room] { box-shadow: inset 0 -3px #90e3ef; }
.aoo-party .banners {display:flex;gap:14px}
.aoo-party .banners canvas{width:42px;height:28px;vertical-align:middle;margin-right:6px}
.aoo-party form { max-height:calc(100dvh - 125px);overflow:auto;position: absolute; top: 50px; right: -100px; width: min(280px, calc(100vw - 24px));
  box-sizing: border-box; display: grid; gap: 6px; padding: 10px; border: 1px solid #67717c;
  border-radius: 8px; background: #20252c; }
/* A phone's respawn view: next to the way back, clear of the minimap. */
@media (pointer: coarse) {
  .aoo-party { right: auto; left: 128px; top: 10px; }
  .aoo-party form { right: auto; left: 0; }
}
/* ([D263]) In a battle or the HQ it opens from the pause menu, over it. */
.aoo-party.in-menu { z-index: 31; }
.aoo-party.in-menu .aoo-party-toggle { display: none; }
.aoo-party.in-menu form { position: fixed; top: 50%; left: 50%; right: auto; transform: translate(-50%, -50%);
  max-height: calc(100dvh - 24px); }
.aoo-party [hidden], .aoo-party[hidden] { display: none; }
.aoo-party form button, .aoo-party input { min-width: 0; min-height: 44px; width: 100%;
  box-sizing: border-box; padding: 0 10px; border-radius: 5px; border: 1px solid #67717c;
  font: inherit; }
.aoo-party form button { background: #34484a; color: inherit; cursor: pointer; }
.aoo-party input { text-transform: uppercase; font-size: 16px; }
.aoo-party p { margin: 0; }
.aoo-party .bot-row { display: flex; gap: 6px; align-items: center; }
.aoo-party .bot-row button { width: 44px; padding: 0; flex: none; }
.aoo-party .bot-primary { display: flex; align-items: center; gap: 8px; }
.aoo-party .bot-primary input { width: 22px; min-height: 22px; }
.aoo-party .room-code { font: 700 20px ui-monospace, monospace; user-select: all; }
.aoo-party .door-status { position: fixed; top: 102px; left: 50%; transform: translateX(-50%);
  padding: 8px 12px; border-radius: 6px; background: #20252c; text-align: center; pointer-events: none; }
body.aoo-touch-mode .aoo-party .door-status { top: 118px; }
`;

/** Room controls: a button in the respawn view, else on the pause menu. Doors are managed by the HQ. */
export class PartyMenu {
  private readonly room = partyRoom();
  private readonly root = el('div', 'aoo-party');
  private readonly toggle = el('button', 'aoo-party-toggle', '👥');
  private readonly form = el('form');
  private readonly code = el('input');
  private readonly create = el('button', '', str('duo.createRoom'));
  private readonly join = el('button', '', str('duo.joinRoom'));
  private readonly leave = el('button', '', str('duo.leaveRoom'));
  private readonly hq = el('button', '', str('hub.back'));
  private readonly roomCode = el('p', 'room-code');
  private readonly banners = el('div', 'banners');
  private ally: Flag | null = null;
  private readonly status = el('p');
  private readonly doorStatus = el('p', 'door-status', str('duo.waitDoor'));
  private readonly bots = el('div', 'bot-row');
  private readonly botCount = el('p');
  private readonly addBot = el('button', '', '+');
  private readonly removeBot = el('button', '', '−');
  private readonly primary = el('input');
  private readonly botLabel = el('label', 'bot-primary');
  private readonly botHint = el('p', '', str('duo.autopilotsNextMission'));
  private doorWaiting = false;
  private goToHq = false;

  constructor(
    parent: HTMLElement,
    private readonly inHq: boolean,
    private readonly openHq: () => void,
    openInitially: boolean,
  ) {
    injectStyle('aoo-party-css', CSS);
    this.root.hidden = this.doorStatus.hidden = true;
    this.form.id = 'aoo-party-options';
    this.toggle.type = this.create.type = this.leave.type = this.hq.type = 'button';
    this.addBot.type = this.removeBot.type = 'button';
    this.addBot.setAttribute('aria-label', str('duo.addAutopilot'));
    this.removeBot.setAttribute('aria-label', str('duo.removeAutopilot'));
    this.primary.type = 'checkbox';
    this.botLabel.append(this.primary, document.createTextNode(str('duo.primaryAutopilot')));
    this.bots.append(this.botCount, this.removeBot, this.addBot);
    const change = (delta: number) => {
      const settings = partyAutopilots();
      setPartyAutopilots({
        ...settings,
        count: autopilotCount(settings.count + delta, this.room.code ? 2 : 1),
      });
      this.render();
    };
    this.addBot.onclick = () => change(1);
    this.removeBot.onclick = () => change(-1);
    this.primary.onchange = () =>
      setPartyAutopilots({ ...partyAutopilots(), primary: this.primary.checked });
    this.toggle.setAttribute('aria-label', str('duo.title'));
    this.toggle.title = str('duo.title');
    this.toggle.setAttribute('aria-controls', this.form.id);
    this.code.maxLength = 7;
    this.code.autocapitalize = 'characters';
    this.code.autocomplete = 'off';
    this.code.spellcheck = false;
    this.code.placeholder = str('duo.code');
    this.code.setAttribute('aria-label', str('duo.code'));
    this.status.setAttribute('role', 'status');
    this.doorStatus.setAttribute('role', 'status');
    this.setOpen(openInitially);
    this.toggle.onclick = () => this.setOpen(this.form.hasAttribute('hidden'));
    this.create.onclick = () => {
      this.goToHq = !this.inHq;
      this.room.host();
    };
    this.form.onsubmit = (event) => {
      event.preventDefault();
      this.goToHq = !this.inHq;
      this.room.join(this.code.value);
    };
    this.leave.onclick = () => {
      this.goToHq = false;
      this.room.leave();
      if (this.doorWaiting || !this.inHq) this.openHq();
    };
    this.hq.onclick = () => this.openHq();
    for (const event of ['pointerdown', 'mousedown', 'touchstart'] as const) {
      this.root.addEventListener(event, (e) => e.stopPropagation());
    }
    this.root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || this.form.hidden) return;
      event.stopPropagation();
      this.setOpen(false);
      this.toggle.focus({ preventScroll: true });
    });
    const dismiss = (event: PointerEvent) => {
      if (!this.form.hidden && !event.composedPath().includes(this.root)) this.setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    this.form.append(
      this.roomCode,
      this.status,
      this.banners,
      this.bots,
      this.botLabel,
      this.botHint,
      this.create,
      this.code,
      this.join,
      this.hq,
      this.leave,
    );
    this.root.append(this.toggle, this.form, this.doorStatus);
    parent.append(this.root);

    const share = () => {
      if (this.room.paired) this.room.send('flags', 'show', armyFlag());
      this.renderBanners();
    };
    window.addEventListener('army-flag-change', share);
    const unsubscribe = this.room.subscribe(({ scope, type, data }) => {
      if (scope !== 'flags' || !this.room.paired) return;
      if (type === 'hello') share();
      if (type === 'show') {
        this.ally = parseFlag(data);
        this.renderBanners();
      }
    });
    let paired = false;
    const unwatch = this.room.watch(() => {
      if (!this.room.paired) this.ally = null;
      if (this.room.paired && !paired) {
        this.room.send('flags', 'hello');
        share();
      }
      paired = this.room.paired;
      this.render();
    });
    window.addEventListener(
      'pagehide',
      () => {
        unwatch();
        unsubscribe();
        window.removeEventListener('army-flag-change', share);
        document.removeEventListener('pointerdown', dismiss);
      },
      { once: true },
    );
  }

  /** `inMenu`: no button of its own, the pause menu opens it. */
  setAvailable(on: boolean, inMenu = false): void {
    this.root.classList.toggle('in-menu', inMenu);
    if (this.root.hidden === !on) return;
    this.root.hidden = !on;
    if (!on) this.setOpen(false);
  }

  get available(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.setOpen(true);
  }

  setDoorWaiting(waiting: boolean): void {
    this.doorWaiting = waiting;
    this.doorStatus.hidden = !waiting;
    this.render();
  }

  private setOpen(open: boolean): void {
    this.form.hidden = !open;
    this.toggle.setAttribute('aria-expanded', String(open));
  }

  private renderBanners() {
    this.banners.hidden = !this.room.code;
    this.banners.replaceChildren();
    if (!this.room.code) return;
    const add = (flag: Flag, label: string) => {
      const item = el('span');
      item.append(flagCanvas(flag), label);
      this.banners.append(item);
    };
    add(armyFlag(), str('flag.you'));
    if (this.room.paired && this.ally) add(this.ally, str('flag.ally'));
  }
  private render(): void {
    this.renderBanners();
    const { code, error, connected, paired, seat } = this.room;
    if (this.goToHq && connected) {
      this.goToHq = false;
      this.openHq();
      return;
    }
    this.create.hidden = this.join.hidden = this.code.hidden = !!code || !multiplayerAvailable();
    this.leave.hidden = this.roomCode.hidden = !code;
    const bots = partyAutopilots();
    this.hq.hidden = this.inHq || (!code && !bots.count);
    this.toggle.toggleAttribute('data-in-room', !!code || bots.count > 0);
    const humans = code ? 2 : 1;
    const count = autopilotCount(bots.count, humans);
    this.bots.hidden = this.botHint.hidden = seat === 'guest';
    this.botCount.textContent = str('duo.autopilots', {
      count,
      total: humans + count,
      max: PARTY_MAX_PLAYERS,
    });
    this.removeBot.disabled = count === 0;
    this.addBot.disabled = humans + count >= PARTY_MAX_PLAYERS;
    this.primary.checked = bots.primary;
    setText(this.roomCode, code ? str('duo.room', { code }) : '');
    this.status.hidden = !error && !code && (this.inHq || !multiplayerAvailable());
    setText(
      this.status,
      error
        ? str('duo.roomError')
        : !code
          ? str('duo.fromBattle')
          : this.doorWaiting
            ? str('duo.waitDoor')
            : paired
              ? str(seat === 'host' ? 'duo.hqHost' : 'duo.hqGuest')
              : connected
                ? str('duo.waitGuest')
                : str('duo.joining'),
    );
  }
}
