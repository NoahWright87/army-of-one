import { str } from '../../content/strings';
import { el, injectStyle, setText } from '../../ui/dom';
import { partyRoom } from './room';

const CSS = `
.aoo-party { position: fixed; top: 44px; right: 112px; z-index: 25;
  font: 700 15px system-ui; color: #fff; cursor: auto; pointer-events: auto; }
body.aoo-touch-mode .aoo-party { right: auto; left: 158px; top: 62px; }
.aoo-party-toggle { width: 44px; height: 44px; border: 0; border-radius: 8px;
  background: rgba(255,255,255,.25); color: inherit; font-size: 18px; cursor: pointer; }
.aoo-party-toggle[data-in-room] { box-shadow: inset 0 -3px #90e3ef; }
.aoo-party form { position: absolute; top: 50px; right: -100px; width: min(280px, calc(100vw - 24px));
  box-sizing: border-box; display: grid; gap: 6px; padding: 10px; border: 1px solid #67717c;
  border-radius: 8px; background: #20252c; }
body.aoo-touch-mode .aoo-party form { right: auto; left: -146px; }
.aoo-party [hidden], .aoo-party[hidden] { display: none; }
.aoo-party form button, .aoo-party input { min-width: 0; min-height: 44px; width: 100%;
  box-sizing: border-box; padding: 0 10px; border-radius: 5px; border: 1px solid #67717c;
  font: inherit; }
.aoo-party form button { background: #34484a; color: inherit; cursor: pointer; }
.aoo-party input { text-transform: uppercase; font-size: 16px; }
.aoo-party p { margin: 0; }
.aoo-party .room-code { font: 700 20px ui-monospace, monospace; user-select: all; }
.aoo-party .door-status { position: fixed; top: 102px; left: 50%; transform: translateX(-50%);
  padding: 8px 12px; border-radius: 6px; background: #20252c; text-align: center; pointer-events: none; }
body.aoo-touch-mode .aoo-party .door-status { top: 118px; }
`;

/** Room controls in the same HUD row as pause and callouts. Doors are managed by the HQ. */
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
  private readonly status = el('p');
  private readonly doorStatus = el('p', 'door-status', str('duo.waitDoor'));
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
      this.create,
      this.code,
      this.join,
      this.hq,
      this.leave,
    );
    this.root.append(this.toggle, this.form, this.doorStatus);
    parent.append(this.root);

    const unwatch = this.room.watch(() => this.render());
    window.addEventListener(
      'pagehide',
      () => {
        unwatch();
        document.removeEventListener('pointerdown', dismiss);
      },
      { once: true },
    );
  }

  setAvailable(on: boolean): void {
    if (this.root.hidden === !on) return;
    this.root.hidden = !on;
    if (!on) this.setOpen(false);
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

  private render(): void {
    const { code, error, connected, paired, seat } = this.room;
    if (this.goToHq && connected) {
      this.goToHq = false;
      this.openHq();
      return;
    }
    this.create.hidden = this.join.hidden = this.code.hidden = !!code;
    this.leave.hidden = this.roomCode.hidden = !code;
    this.hq.hidden = this.inHq || !code;
    this.toggle.toggleAttribute('data-in-room', !!code);
    setText(this.roomCode, code ? str('duo.room', { code }) : '');
    this.status.hidden = !error && !code && this.inHq;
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
