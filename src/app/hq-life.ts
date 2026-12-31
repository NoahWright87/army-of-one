/**
 * What makes Mission Command (and any HQ area) feel lived in, drawn over the area's battle
 * scene: NPC chatter as you walk past, the armory's troopers showing your classes, your army flag
 * on every pole, and the orders board saying where the truck goes. Looks only: nothing here
 * touches the sim.
 */
import Phaser from 'phaser';
import type { ClassId, KitId } from '../contracts/mission';
import { CLASSES, weaponDef, type LoadoutSet } from '../content/loadouts';
import { str } from '../content/strings';
import { cloneWorldText } from '../content/world-text';
import { NPC_LIFE } from '../content/tuning';
import { kitId } from '../content/loadouts';
import type { MapDef } from '../sim/world/map';
import { DEPTH } from '../render/depth';
import { npcPose } from '../render/npc-pose';
import { SpeechLayer } from '../render/worldtext/speech-layer';
import { flagCanvas } from '../ui/flags/flag';
import { Chatter, npcContexts, trooperClasses, trooperContexts, type Speaker } from './hq-chatter';

const FLAG_KEY = 'hq_army_flag';

export class HqLife {
  private speech: SpeechLayer | null = null;
  private readonly chatter = new Chatter();
  private readonly classOf: Map<string, ClassId>;
  private readonly trooperKits = new Map<string, KitId>();
  private readonly labels = new Map<string, Phaser.GameObjects.Text>();
  private banner: Phaser.GameObjects.Text | null = null;
  private loadouts: LoadoutSet;
  private readonly positions = new Map<string, { x: number; y: number }>();
  private scene: Phaser.Scene | null = null;

  constructor(
    private readonly map: MapDef,
    loadouts: LoadoutSet,
    /** Signposts by the road exits and what they say ("Records 🔽"). */
    private readonly exitSigns: readonly { x: number; y: number; text: string }[] = [],
  ) {
    this.loadouts = loadouts;
    const troopers = (map.npcs ?? []).filter((n) => n.npc === 'trooper');
    this.classOf = trooperClasses(
      troopers,
      CLASSES.map((c) => c.id),
    );
  }

  trooperKit(id: string): KitId | undefined {
    return this.trooperKits.get(id);
  }

  create(scene: Phaser.Scene): void {
    this.scene = scene;
    this.speech = new SpeechLayer(scene, cloneWorldText());
    for (const [id] of this.classOf) {
      const n = this.map.npcs!.find((x) => x.id === id)!;
      this.labels.set(
        id,
        scene.add
          .text(n.at.x, n.at.y + NPC_LIFE.size / 2 + 4, '', {
            fontFamily: 'system-ui, sans-serif',
            fontSize: '13px',
            fontStyle: 'bold',
            color: '#e8edf2',
            align: 'center',
            backgroundColor: '#0d1014c0',
            padding: { x: 4, y: 2 },
          })
          .setOrigin(0.5, 0)
          .setDepth(DEPTH.labels),
      );
    }
    this.relabel();
    for (const sg of this.exitSigns) {
      scene.add
        .text(sg.x, sg.y - 18, sg.text, {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#fff3c4',
          align: 'center',
          backgroundColor: '#3a2a16e0',
          padding: { x: 6, y: 3 },
        })
        .setOrigin(0.5, 1)
        .setDepth(DEPTH.labels);
    }
    // The orders board.
    const board = this.map.stations?.find((s) => s.station === 'banner');
    if (board) {
      this.banner = scene.add
        .text(board.rect.x + board.rect.w / 2, board.rect.y + board.rect.h / 2, '', {
          fontFamily: '"Press Start 2P", monospace',
          fontSize: `${Math.max(10, Math.round(board.rect.h * 0.22))}px`,
          color: '#ffd34d',
          align: 'center',
          wordWrap: { width: board.rect.w * 0.92 },
        })
        .setOrigin(0.5)
        .setDepth(DEPTH.labels - 1);
    }
    // Your flag on every pole, and on the stand.
    this.paintFlag();
    const spots = [
      ...(this.map.scenery ?? []).filter((d) => d.image === 'prop_flag_pole').map((d) => d.rect),
      ...(this.map.stations ?? []).filter((s) => s.station === 'flag').map((s) => s.rect),
    ];
    for (const r of spots) {
      const w = Math.max(r.w, 40) * 1.1;
      scene.add
        .image(r.x + r.w / 2, r.y, FLAG_KEY)
        .setOrigin(0, 1)
        .setDisplaySize(w, (w * 2) / 3)
        .setDepth(DEPTH.labels - 2);
    }
    const repaint = () => this.paintFlag();
    window.addEventListener('army-flag-change', repaint);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener('army-flag-change', repaint);
      this.speech?.destroy();
    });
  }

  private paintFlag(): void {
    const scene = this.scene;
    if (!scene) return;
    const canvas = flagCanvas();
    const tex = scene.textures.exists(FLAG_KEY) ? scene.textures.get(FLAG_KEY) : null;
    if (tex instanceof Phaser.Textures.CanvasTexture) {
      tex.setSize(canvas.width, canvas.height);
      tex.context.clearRect(0, 0, canvas.width, canvas.height);
      tex.context.drawImage(canvas, 0, 0);
      tex.refresh();
    } else {
      scene.textures.addCanvas(FLAG_KEY, canvas);
    }
  }

  private relabel(): void {
    for (const [id, cls] of this.classOf) {
      const l = this.loadouts[cls];
      this.trooperKits.set(id, kitId(l));
      const name = str(CLASSES.find((c) => c.id === cls)!.nameKey);
      this.labels.get(id)?.setText(`${name}\n${str(weaponDef(l.weapon).nameKey)}`);
    }
  }

  /** The armory saved: troopers show their new kit, and the ones that changed say so. */
  setLoadouts(next: LoadoutSet): void {
    const before = this.loadouts;
    this.loadouts = next;
    this.relabel();
    let first = true;
    for (const [id, cls] of this.classOf) {
      if (kitId(before[cls]) === kitId(next[cls])) continue;
      // The first who changed cheers; the rest say what they got.
      const contexts = first ? ['trooper.changed'] : trooperContexts(next[cls]);
      const text = this.chatter.line(id, contexts);
      if (text) this.speech?.say(id, text);
      first = false;
    }
  }

  /** Someone near the truck sees you off (the mechanic, else nobody). */
  seeOff(nowMs: number): void {
    const mech = (this.map.npcs ?? []).find((n) => n.npc === 'mechanic');
    if (!mech) return;
    const text = this.chatter.force(mech.id, ['mechanic.depart'], nowMs);
    if (text) this.speech?.say(mech.id, text, { keepOnScreen: true });
  }

  update(nowMs: number, me: { x: number; y: number } | null, banner: string): void {
    const speakers: Speaker[] = [];
    for (const n of this.map.npcs ?? []) {
      const p = npcPose(n, nowMs);
      this.positions.set(n.id, p);
      const cls = this.classOf.get(n.id);
      speakers.push({
        id: n.id,
        x: p.x,
        y: p.y,
        contexts: cls
          ? trooperContexts(this.loadouts[cls])
          : npcContexts(n.npc, n.at, this.map.stations ?? [], this.map.props ?? []),
      });
    }
    const said = this.chatter.update(speakers, me, nowMs);
    if (said) this.speech?.say(said.id, said.text);
    this.speech?.update(nowMs, (id) => this.positions.get(id) ?? null);
    if (this.banner && this.banner.text !== banner) this.banner.setText(banner);
  }
}
