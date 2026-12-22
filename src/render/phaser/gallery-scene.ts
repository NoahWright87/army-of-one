import Phaser from 'phaser';
import { advance, createFixedStepper, type FixedStepper } from '../../app/fixed-step';
import { LOADOUT_ICON_IDS, loadoutIconKey } from '../../content/loadout-art';
import { optionalAssetUrl } from '../assets/asset-urls';
import {
  LOADOUT_CAPTIONS,
  LOADOUT_GALLERY_MAP,
  loadoutGalleryView,
} from './__fixtures__/loadout-fixture';
import { str } from '../../content/strings';
import { DEFAULT_TUNING } from '../../content/tuning';
import { hashState } from '../../sim/core/hash';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import type { WorldView } from '../../sim/view';
import { entityCounts } from '../../ui/hud/debug-model';
import { buildHudModel } from '../../ui/hud/hud-model';
import { DEPTH } from '../depth';
import {
  GALLERY_CAPTIONS,
  GALLERY_LIVE_ID,
  GALLERY_MAP,
  galleryView,
} from './__fixtures__/gallery-fixture';
import {
  INFANTRY_GALLERY_MAP,
  INFANTRY_CAPTIONS,
  infantryGalleryView,
} from './__fixtures__/infantry-fixture';
import {
  EXPLOSION_GALLERY_MAP,
  EXPLOSION_CAPTIONS,
  explosionGalleryView,
  CASUALTY_CAPTIONS,
  CASUALTY_GALLERY_MAP,
  casualtyGalleryView,
} from './explosion-gallery';
import type { SceneServices } from './services';
import { SoundBank } from './sound-bank';
import { WorldRenderer } from './world-renderer';
import { VEHICLE_GALLERY_MAP, VEHICLE_CAPTIONS, vehicleGalleryView } from './vehicle-gallery';
import { TERRAIN_GALLERY_MAP, TERRAIN_CAPTIONS, terrainGalleryView } from './terrain-gallery';
import { COMBAT_GALLERY_MAP, COMBAT_CAPTIONS, combatGalleryView } from './combat-gallery';
import { TRAIL_GALLERY_MAP, TRAIL_CAPTIONS, trailGalleryView } from './trail-gallery';
import { PROPS_GALLERY_MAP, PROPS_CAPTIONS, propsGalleryView } from './props-gallery';
import { FINISHED_GALLERY_MAP, FINISHED_CAPTIONS, finishedGalleryView } from './finished-gallery';
import {
  TRANSITION_GALLERY_MAP,
  TRANSITION_CAPTIONS,
  transitionGalleryView,
} from './transition-gallery';
import {
  DESERT_GALLERY_PAGE,
  OUTCROP_GALLERY_PAGE,
  PAVEMENT_GALLERY_PAGE,
  WINTER_GALLERY_PAGE,
  TRANSITION_FEATURE_PAGES,
  TRANSITION_PAIR_PAGES,
  TRANSITION_PAIRS,
  TRANSITION_PAIRS_PER_PAGE,
  transitionPairGallery,
} from './transition-pair-gallery';

/**
 * `?scene=gallery`: renders the hand-written fixture (one of every entity kind and soldier
 * state) through the real WorldRenderer. A visual test page; no sim involved.
 */
export class GalleryScene extends Phaser.Scene {
  private stepper!: FixedStepper;
  private tick = 0;
  private view!: WorldView;
  private worldRenderer!: WorldRenderer;
  private galleryMap = GALLERY_MAP;
  private makeView = galleryView;

  constructor(private readonly services: SceneServices) {
    super('gallery');
  }

  create(data: { page?: number } = {}): void {
    const { display } = this.services;
    this.tick = 0;
    this.stepper = createFixedStepper(TICKS_PER_SECOND);
    const params = new URLSearchParams(window.location.search);
    const infantry = params.has('infantry');
    const explosions = params.has('explosions');
    const casualties = params.has('casualties');
    const combat = params.has('combat');
    const terrain = params.has('terrain');
    const vehicles = params.has('vehicles');
    const transitions = params.has('transitions');
    const featuredPages = new Map([
      ['outcrops', OUTCROP_GALLERY_PAGE],
      ['paving', PAVEMENT_GALLERY_PAGE],
      ['desert', DESERT_GALLERY_PAGE],
      ['winter', WINTER_GALLERY_PAGE],
    ]);
    const page = data.page ?? featuredPages.get(params.get('transitions') ?? '') ?? 0;
    const trails = params.has('trails');
    const props = params.has('props');
    const finished = params.has('finished');
    const loadout = params.has('loadout');
    this.galleryMap = transitions
      ? TRANSITION_GALLERY_MAP
      : vehicles
        ? VEHICLE_GALLERY_MAP
        : terrain
          ? TERRAIN_GALLERY_MAP
          : combat
            ? COMBAT_GALLERY_MAP
            : explosions
              ? EXPLOSION_GALLERY_MAP
              : infantry
                ? INFANTRY_GALLERY_MAP
                : GALLERY_MAP;
    if (trails) this.galleryMap = TRAIL_GALLERY_MAP;
    if (props) this.galleryMap = PROPS_GALLERY_MAP;
    if (finished) this.galleryMap = FINISHED_GALLERY_MAP;
    if (casualties) this.galleryMap = CASUALTY_GALLERY_MAP;
    this.makeView = transitions
      ? transitionGalleryView
      : vehicles
        ? vehicleGalleryView
        : terrain
          ? terrainGalleryView
          : combat
            ? combatGalleryView
            : explosions
              ? explosionGalleryView
              : infantry
                ? infantryGalleryView
                : galleryView;
    if (trails) this.makeView = trailGalleryView;
    if (props) this.makeView = propsGalleryView;
    if (finished) this.makeView = finishedGalleryView;
    if (casualties) this.makeView = casualtyGalleryView;
    const pairs =
      transitions &&
      params.get('transitions') !== 'examples' &&
      !trails &&
      !props &&
      !finished &&
      !casualties
        ? transitionPairGallery(page)
        : null;
    if (pairs) this.galleryMap = pairs.map;
    if (loadout) {
      this.galleryMap = LOADOUT_GALLERY_MAP;
      this.makeView = loadoutGalleryView;
    }
    this.view = this.makeView(0);
    const sounds = new SoundBank(this, display);
    this.worldRenderer = new WorldRenderer(this, this.galleryMap, this.view, display, sounds, {
      spriteRadius: DEFAULT_TUNING.soldier.spriteRadius,
    });
    for (const mine of this.view.mines) {
      if (mine.state !== 'detonated') continue;
      this.worldRenderer.groundScars.record([
        {
          kind: 'mineDetonated',
          tick: 0,
          id: mine.id,
          x: mine.x,
          y: mine.y,
          radius: mine.blastRadius,
        },
      ]);
    }
    this.worldRenderer.onCue = (c) => {
      if (c.type === 'liveDamaged' && display.incomingFire) this.services.hud.flashDamage(0.5);
    };
    const captions = finished
      ? FINISHED_CAPTIONS
      : props
        ? PROPS_CAPTIONS
        : trails
          ? TRAIL_CAPTIONS
          : transitions
            ? (pairs?.captions ?? TRANSITION_CAPTIONS)
            : vehicles
              ? VEHICLE_CAPTIONS
              : terrain
                ? TERRAIN_CAPTIONS
                : combat
                  ? COMBAT_CAPTIONS
                  : explosions
                    ? EXPLOSION_CAPTIONS
                    : infantry
                      ? INFANTRY_CAPTIONS
                      : GALLERY_CAPTIONS;
    for (const c of loadout ? LOADOUT_CAPTIONS : casualties ? CASUALTY_CAPTIONS : captions) {
      this.add
        .text(c.x, c.y, c.text, {
          fontFamily: 'ui-monospace, monospace',
          fontSize: pairs ? '24px' : '12px',
          align: 'center',
          ...(pairs ? { wordWrap: { width: 374 } } : {}),
          color: '#e6e9ec',
          backgroundColor: 'rgba(0,0,0,0.55)',
          padding: { x: 4, y: 2 },
        })
        .setOrigin(0.5, 0)
        .setDepth(DEPTH.prompts)
        .setResolution(2);
    }
    const navigation = loadout
      ? this.loadoutIcons()
      : pairs
        ? this.transitionNavigation(page)
        : null;
    const fit = () => this.fit(navigation?.offsetHeight ?? 0);
    fit();
    this.scale.on(Phaser.Scale.Events.RESIZE, fit);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, fit);
      navigation?.remove();
      sounds.destroy();
    });
  }

  private loadoutIcons(): HTMLElement {
    const icons = document.createElement('div');
    icons.style.cssText =
      'position:fixed;z-index:20;inset:0 0 auto;display:flex;flex-wrap:wrap;justify-content:center;' +
      'gap:4px;padding:8px;background:#151818;';
    for (const id of LOADOUT_ICON_IDS) {
      const src = optionalAssetUrl(loadoutIconKey(id));
      if (!src) continue;
      const icon = document.createElement('img');
      icon.src = src;
      icon.alt = id.replaceAll('_', ' ');
      icon.title = icon.alt;
      icon.width = 32;
      icon.height = 32;
      icon.style.cssText =
        'padding:4px;border:1px solid #666457;background:#32372f;border-radius:4px';
      icons.append(icon);
    }
    document.body.append(icons);
    return icons;
  }

  private transitionNavigation(page: number): HTMLElement {
    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', str('gallery.transition.pages'));
    nav.style.cssText =
      'position:fixed;z-index:20;inset:0 0 auto;display:flex;justify-content:center;gap:6px;' +
      'padding:max(8px, env(safe-area-inset-top)) 8px 8px;background:#111418;';
    const select = document.createElement('select');
    select.setAttribute('aria-label', str('gallery.transition.pages'));
    select.style.cssText = 'min-width:0;max-width:100%;min-height:44px;font:16px system-ui;';
    select.add(new Option(str('gallery.transition.showcase'), '0'));
    select.add(new Option(str('gallery.transition.builtShowcase'), '1'));
    select.add(new Option(str('gallery.transition.outcrops'), String(OUTCROP_GALLERY_PAGE)));
    select.add(new Option(str('gallery.transition.paving'), String(PAVEMENT_GALLERY_PAGE)));
    select.add(new Option(str('gallery.transition.desert'), String(DESERT_GALLERY_PAGE)));
    select.add(new Option(str('gallery.transition.winter'), String(WINTER_GALLERY_PAGE)));
    for (let i = 1; i <= TRANSITION_PAIR_PAGES; i++) {
      const total = TRANSITION_PAIRS.length;
      const first = (i - 1) * TRANSITION_PAIRS_PER_PAGE + 1;
      const last = Math.min(i * TRANSITION_PAIRS_PER_PAGE, total);
      select.add(
        new Option(
          str('gallery.transition.pairs', { first, last, total }),
          String(i + TRANSITION_FEATURE_PAGES - 1),
        ),
      );
    }
    select.value = String(page);
    select.onchange = () => this.scene.restart({ page: Number(select.value) });
    const button = (label: string, target: number) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.textContent = label;
      element.disabled = target < 0 || target >= TRANSITION_PAIR_PAGES + TRANSITION_FEATURE_PAGES;
      element.style.cssText = 'min-height:44px;font:14px system-ui;';
      element.onclick = () => this.scene.restart({ page: target });
      return element;
    };
    nav.append(
      button(str('gallery.transition.previous'), page - 1),
      select,
      button(str('gallery.transition.next'), page + 1),
    );
    document.body.append(nav);
    return nav;
  }

  private fit(headerHeight: number): void {
    const cam = this.cameras.main;
    const { width, height } = this.scale;
    const canvasHeight = this.game.canvas.getBoundingClientRect().height || height;
    const top = Math.min(height - 1, Math.ceil((headerHeight * height) / canvasHeight));
    cam.setViewport(0, top, width, height - top);
    const zoom = Math.min(width / this.galleryMap.width, (height - top) / this.galleryMap.height);
    cam.setZoom(zoom);
    cam.centerOn(this.galleryMap.width / 2, this.galleryMap.height / 2);
  }

  override update(time: number): void {
    const { steps, alpha } = advance(
      this.stepper,
      this.game.loop.rawDelta,
      Number(this.services.display.timeScale) || 1,
    );
    for (let i = 0; i < steps; i++) {
      const prev = this.view;
      this.tick++;
      this.view = this.makeView(this.tick);
      this.worldRenderer.onStep(prev, this.view, GALLERY_LIVE_ID);
    }
    this.worldRenderer.render({ alpha, nowMs: time, liveId: GALLERY_LIVE_ID, pointer: null });
    this.services.hud.update(buildHudModel(this.view, GALLERY_LIVE_ID));
    if (this.services.debug.visible) {
      this.services.debug.update({
        fps: this.game.loop.actualFps,
        tick: this.view.tick,
        counts: entityCounts(this.view),
        hash: hashState({ ...this.view, events: [] }),
        stepMs: 0,
      });
    }
  }
}
