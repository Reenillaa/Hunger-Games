import * as Phaser from 'phaser';
import type { WeatherId } from '../../core/index.ts';
import { getSettings } from '../../platform/settings.ts';

/**
 * The weather on screen (DECISIONS I-82): rain streaks, storm light and lightning, drifting
 * snowflakes with a white veil on the ground, banks of fog, and a wind strength for the trees.
 * Everything lives in world space over the camera's view (so the camera zoom applies to it like
 * to the rest of the scene) and cross-fades when the weather turns. Render-side randomness is
 * fine here: it never touches the simulation.
 */
interface Look {
  rain: number;
  snow: number;
  fog: number;
  /** Darkening of the light (0–1). */
  gloom: number;
  /** Snow cover on the ground (0–1). */
  cover: number;
  wind: number;
  lightning: boolean;
}

const LOOKS: Record<WeatherId, Look> = {
  clear: { rain: 0, snow: 0, fog: 0, gloom: 0, cover: 0, wind: 0.35, lightning: false },
  cloudy: { rain: 0, snow: 0, fog: 0, gloom: 0.1, cover: 0, wind: 0.55, lightning: false },
  rain: { rain: 1, snow: 0, fog: 0.1, gloom: 0.2, cover: 0, wind: 0.8, lightning: false },
  storm: { rain: 2, snow: 0, fog: 0.15, gloom: 0.34, cover: 0, wind: 1.6, lightning: true },
  fog: { rain: 0, snow: 0, fog: 1, gloom: 0.08, cover: 0, wind: 0.15, lightning: false },
  snow: { rain: 0, snow: 1.2, fog: 0.1, gloom: 0.04, cover: 0.62, wind: 0.4, lightning: false },
  blizzard: { rain: 0, snow: 2.6, fog: 0.4, gloom: 0.16, cover: 0.72, wind: 1.7, lightning: false },
};

export class WeatherFx {
  private readonly scene: Phaser.Scene;
  private rain?: Phaser.GameObjects.Particles.ParticleEmitter;
  private snow?: Phaser.GameObjects.Particles.ParticleEmitter;
  private gloom: Phaser.GameObjects.Rectangle;
  private flash: Phaser.GameObjects.Rectangle;
  private fogBanks: Phaser.GameObjects.TileSprite[] = [];
  private cover: Phaser.GameObjects.Rectangle;
  /** Where drops and flakes are born: a strip above the view, resized every frame. */
  private readonly rainZone = new Phaser.Geom.Rectangle(0, 0, 10, 1);
  private readonly snowZone = new Phaser.Geom.Rectangle(0, 0, 10, 1);
  private readonly reduced = getSettings().reducedMotion;
  private current: Look = LOOKS.clear;
  /** Eased values that follow `current`. */
  private shown: Look = { ...LOOKS.clear };
  private nextBolt = 0;
  private time = 0;
  /** Wind strength for the trees (eased). */
  wind = LOOKS.clear.wind;

  constructor(
    scene: Phaser.Scene,
    ground: { x: number; y: number; width: number; height: number },
  ) {
    this.scene = scene;
    this.makeTextures();
    this.rain = scene.add
      .particles(0, 0, 'fx_raindrop', {
        emitZone: { type: 'random', source: this.rainZone } as never,
        lifespan: 700,
        speedY: { min: 1400, max: 1700 },
        speedX: { min: -260, max: -200 },
        rotate: 12,
        alpha: { start: 0.7, end: 0.35 },
        scaleY: { min: 0.8, max: 1.3 },
        quantity: 2,
        frequency: 16,
        emitting: false,
      })
      .setDepth(150000);
    this.snow = scene.add
      .particles(0, 0, 'fx_flake', {
        emitZone: { type: 'random', source: this.snowZone } as never,
        lifespan: 6000,
        speedY: { min: 90, max: 170 },
        speedX: { min: -60, max: 30 },
        scale: { min: 1.1, max: 2.4 },
        alpha: { start: 0.95, end: 0.6 },
        quantity: 1,
        frequency: 30,
        emitting: false,
      })
      .setDepth(150000);
    this.gloom = scene.add.rectangle(0, 0, 10, 10, 0x18202c, 0).setOrigin(0, 0).setDepth(149000);
    this.flash = scene.add.rectangle(0, 0, 10, 10, 0xeaf2ff, 0).setOrigin(0, 0).setDepth(149500);
    for (let i = 0; i < 2; i++)
      this.fogBanks.push(
        scene.add
          .tileSprite(0, 0, 10, 10, 'fx_fogbank')
          .setOrigin(0, 0)
          .setDepth(148000 + i)
          .setAlpha(0),
      );
    // Snow lies on the ground, under every building, tree and person (they keep their colour).
    this.cover = scene.add
      .rectangle(ground.x, ground.y, ground.width, ground.height, 0xf4f8fd, 0)
      .setOrigin(0, 0)
      .setDepth(-9000);
  }

  private started = false;
  private lastNow = 0;

  set(weather: WeatherId): void {
    this.current = LOOKS[weather] ?? LOOKS.clear;
    // The scene opens with the day's sky already in place; later turns cross-fade.
    if (!this.started) {
      this.started = true;
      this.shown = { ...this.current };
    }
  }

  /** Called every frame; `night` (0–1) dims the flashes and the snow glare. */
  update(delta: number, night: number): void {
    // Wall-clock time: the engine's delta is clamped, which would stretch the fades.
    const now = performance.now();
    const dt = this.lastNow ? Math.min(250, now - this.lastNow) : delta;
    this.lastNow = now;
    this.time += dt;
    const k = Math.min(1, dt / 1400);
    const s = this.shown;
    const c = this.current;
    for (const key of ['rain', 'snow', 'fog', 'gloom', 'cover', 'wind'] as const)
      s[key] += (c[key] - s[key]) * k;
    this.wind = s.wind;
    const view = this.scene.cameras.main.worldView;
    const pad = 200;
    const area = {
      x: view.x - pad,
      y: view.y - pad,
      w: view.width + pad * 2,
      h: view.height + pad * 2,
    };
    for (const r of [this.gloom, this.flash]) r.setPosition(area.x, area.y).setSize(area.w, area.h);
    this.gloom.setFillStyle(0x18202c, s.gloom * (1 - night * 0.5));
    this.cover.setFillStyle(0xf2f6fb, s.cover * (1 - night * 0.45));
    // Particles fall from just above the view, across its width (plus the wind's drift).
    const zoom = this.scene.cameras.main.zoom;
    const flow = (
      emitter: Phaser.GameObjects.Particles.ParticleEmitter | undefined,
      zone: Phaser.Geom.Rectangle,
      amount: number,
      base: number,
      above: number,
    ) => {
      if (!emitter) return;
      zone.setTo(area.x, view.y - above / zoom, area.w + 400, 1);
      const on = amount > 0.05 && !this.reduced;
      if (on) {
        // More drops when the view is wider (zoomed out), so the density on screen holds.
        emitter.frequency = Math.max(2, base / (amount * Math.max(0.6, 1 / zoom)));
        emitter.quantity = amount > 1.4 ? 3 : amount > 0.8 ? 2 : 1;
        if (!emitter.emitting) emitter.start();
      } else if (emitter.emitting) emitter.stop();
    };
    flow(this.rain, this.rainZone, s.rain, 26, 120);
    flow(this.snow, this.snowZone, s.snow, 46, 60);
    for (const [i, bank] of this.fogBanks.entries()) {
      bank.setPosition(area.x, area.y).setSize(area.w, area.h);
      bank.tilePositionX = view.x * (0.15 + i * 0.1) + ((this.time * (0.012 + i * 0.008)) % 4096);
      bank.tilePositionY = view.y * (0.15 + i * 0.1) + Math.sin(this.time / 9000 + i) * 40;
      bank.setAlpha(s.fog * (i === 0 ? 0.42 : 0.3));
    }
    // Lightning: two quick flashes, every few seconds in a storm.
    if (c.lightning && !getSettings().reducedMotion) {
      if (this.time > this.nextBolt) {
        this.nextBolt = this.time + 3500 + Math.random() * 7000;
        const peak = 0.55 * (1 - night * 0.3);
        this.scene.tweens.chain({
          targets: this.flash,
          tweens: [
            { fillAlpha: peak, duration: 50 },
            { fillAlpha: 0.05, duration: 90 },
            { fillAlpha: peak * 0.8, duration: 40 },
            { fillAlpha: 0, duration: 420, ease: 'Quad.easeOut' },
          ],
        });
      }
    }
  }

  private makeTextures(): void {
    const tex = this.scene.textures;
    if (!tex.exists('fx_raindrop')) {
      const c = tex.createCanvas('fx_raindrop', 4, 28)!;
      const ctx = c.getContext();
      const g = ctx.createLinearGradient(0, 0, 0, 28);
      g.addColorStop(0, 'rgba(210,225,245,0)');
      g.addColorStop(1, 'rgba(225,236,250,0.95)');
      ctx.fillStyle = g;
      ctx.fillRect(1, 0, 2, 28);
      c.refresh();
    }
    if (!tex.exists('fx_flake')) {
      const c = tex.createCanvas('fx_flake', 12, 12)!;
      const ctx = c.getContext();
      const g = ctx.createRadialGradient(6, 6, 0, 6, 6, 6);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.8)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 12, 12);
      c.refresh();
    }
    if (!tex.exists('fx_fogbank')) {
      // A seamless tile of soft fog puffs (wrapped at the edges).
      const size = 512;
      const c = tex.createCanvas('fx_fogbank', size, size)!;
      const ctx = c.getContext();
      let seed = 7;
      const rnd = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      for (let i = 0; i < 46; i++) {
        const x = rnd() * size;
        const y = rnd() * size;
        const r = 50 + rnd() * 110;
        for (const [ox, oy] of [
          [0, 0],
          [-size, 0],
          [size, 0],
          [0, -size],
          [0, size],
        ] as const) {
          const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
          g.addColorStop(0, 'rgba(232,238,244,0.5)');
          g.addColorStop(1, 'rgba(232,238,244,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, size, size);
        }
      }
      c.refresh();
    }
  }

  destroy(): void {
    this.rain?.destroy();
    this.snow?.destroy();
    this.gloom.destroy();
    this.flash.destroy();
    this.cover.destroy();
    for (const b of this.fogBanks) b.destroy();
  }
}
