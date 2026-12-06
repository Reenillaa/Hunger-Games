import * as THREE from 'three';
import type { DistrictState, PlacedStructure, StructureKind } from '../core/index.ts';
import { BUILDINGS } from '../content/buildings.ts';
import { TEMPLATES } from '../content/maps/index.ts';
import { landformOf } from '../content/landforms.ts';
import { STRUCTURE_FOOTPRINTS } from '../content/structures.ts';
import { daylightAt } from '../render/district/daylight.ts';
import type { ModelDef } from './catalog.ts';
import { PROPS, SCATTER, siteModel, structureModel } from './catalog.ts';
import type { ModelLibrary } from './models.ts';
import { WIND } from './models.ts';
import type { GroundMeshes } from './terrain3d.ts';
import { buildGround } from './terrain3d.ts';
import { MARGIN, fbm } from './terrainField.ts';

/** One random value per (x, y, salt), stable (scenery only). */
const hash = (x: number, y: number, k: number) => {
  const v = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

interface StructureView {
  sig: string;
  group: THREE.Group;
  /** Rises out of the ground when it appears in play. */
  pop: number;
}

/**
 * The district in 3D (DECISIONS I-84): ground, buildings, props and scenery, sky, sun and
 * night. Kept in step with the game state by a cheap diff, like the 2D scene before it.
 */
export class DistrictWorld {
  readonly scene = new THREE.Scene();
  readonly library: ModelLibrary;
  readonly root = new THREE.Group();
  ground?: GroundMeshes;
  readonly templateId: string;
  readonly homeId: string;
  private readonly structures = new Map<string, StructureView>();
  private propsSig = '';
  private propsGroup = new THREE.Group();
  private roadsSig = '';
  readonly sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
  private readonly hemi = new THREE.HemisphereLight(0xcfe3f2, 0x5a5040, 1.15);
  private readonly sky: THREE.Mesh;
  private readonly skyUniforms = {
    uTop: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
  };
  private readonly glowTex: THREE.Texture;
  /** Warm lights that show at night: lamps and windows. */
  private readonly glows: { sprite: THREE.Sprite; strength: number }[] = [];
  private readonly lampLights: THREE.PointLight[] = [];
  private lamps: THREE.Vector3[] = [];
  private night = 0;
  /** Extra gloom from the weather (0–1). */
  gloom = 0;
  ready = false;

  constructor(templateId: string, homeId: string, library: ModelLibrary, mobile: boolean) {
    this.templateId = templateId;
    this.homeId = homeId;
    this.library = library;
    const land = landformOf(homeId);
    this.scene.add(this.root);
    this.root.add(this.propsGroup);
    // Sky dome: zenith to horizon gradient; the fog melts the land into the horizon colour.
    const skyGeo = new THREE.SphereGeometry(300, 24, 12);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
      fragmentShader: `uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGround; varying vec3 vDir;
        void main(){ float h = vDir.y; vec3 c = h > 0.0 ? mix(uHorizon, uTop, pow(smoothstep(0.0, 0.7, h), 0.8)) : mix(uHorizon, uGround, smoothstep(0.0, -0.2, h)); gl_FragColor = vec4(c, 1.0);
#include <colorspace_fragment>
}`,
    });
    this.sky = new THREE.Mesh(skyGeo, skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(new THREE.Color(land.palette.sky), 40, 150);
    this.scene.add(this.hemi);
    this.sun.castShadow = true;
    const size = mobile ? 1024 : 2048;
    this.sun.shadow.mapSize.set(size, size);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    const cam = this.sun.shadow.camera;
    cam.left = -26;
    cam.right = 26;
    cam.top = 26;
    cam.bottom = -26;
    cam.near = 1;
    cam.far = 120;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    for (let i = 0; i < (mobile ? 3 : 6); i++) {
      const l = new THREE.PointLight(0xffb060, 0, 7, 1.6);
      this.lampLights.push(l);
      this.scene.add(l);
    }
    // A soft round glow for lamps and windows.
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.glowTex = new THREE.CanvasTexture(c);
  }

  /** Builds the ground and the scenery, then the state's structures and props. */
  async build(district: DistrictState): Promise<void> {
    const template = TEMPLATES[this.templateId];
    if (!template) return;
    const land = landformOf(this.homeId);
    const roads = new Set(district.roads);
    this.roadsSig = district.roads.join(',');
    this.ground = buildGround(template, land, roads);
    this.root.add(this.ground.group);
    await this.scatter();
    await this.sync(district, false);
    this.ready = true;
  }

  /** Woods, rocks, grass, fields, rails, bridges and the tunnel: scenery from the ground itself. */
  private async scatter(): Promise<void> {
    const ground = this.ground;
    const template = TEMPLATES[this.templateId];
    if (!ground || !template) return;
    const field = ground.field;
    const land = field.land;
    const W = template.width;
    const H = template.height;
    const M = MARGIN;
    const mobile = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const sets: Record<string, number[][]> = {};
    const add = (model: string, at: number[]) => (sets[model] ??= []).push(at);
    const treeSets = land.trees.map((t) => SCATTER[t]);
    const pickTree = (x: number, z: number) => {
      const set = treeSets[Math.floor(hash(x, z, 9) * treeSets.length)] ?? SCATTER.pines;
      return set[Math.floor(hash(x, z, 4) * set.length)]!;
    };
    const occupied = new Set<string>();
    // Where the rails run into rock: a tunnel mouth, and nothing growing in front of it.
    for (let y = 1; y < H; y++) {
      const x = (template.terrain[y] ?? '').indexOf('t');
      if (x < 0) continue;
      if ([1, 2, 3].some((k) => template.terrain[y - k]?.[x] === 'R')) {
        const ty = y - [1, 2, 3].find((k) => template.terrain[y - k]?.[x] === 'R')!;
        const tunnel = await this.library.build({
          kind: 'rock',
          pieces: [
            {
              m: SCATTER.tunnel,
              h: 2.4,
              rot: 0,
              swaps: { dirt: land.palette.rock, grass: land.palette.grass },
            },
          ],
        });
        tunnel.position.set(x + 1, field.heightAt(x + 1, ty + 1.5) - 0.1, ty + 0.6);
        this.root.add(tunnel);
        for (let dy = -4; dy <= 2; dy++)
          for (let dx = -2; dx <= 3; dx++) occupied.add(`${x + dx},${ty + dy}`);
      }
      break;
    }
    const step = mobile ? 1.3 : 1;
    for (let z = -M; z < H + M; z += step)
      for (let x = -M; x < W + M; x += step) {
        const jx = x + hash(x, z, 1) * step;
        const jz = z + hash(x, z, 2) * step;
        const ix = Math.floor(jx);
        const iz = Math.floor(jz);
        if (occupied.has(`${ix},${iz}`)) continue;
        const code = field.codeAt(jx, jz);
        const inside = field.inside(jx, jz);
        const far = Math.max(-jx, jx - W, -jz, jz - H, 0);
        const y = field.surfaceAt(jx, jz);
        const r = hash(ix, iz, 3);
        const rot = hash(jx, jz, 5) * Math.PI * 2;
        const s = 0.8 + hash(jx, jz, 6) * 0.45;
        const slope =
          Math.abs(field.heightAt(jx + 0.4, jz) - field.heightAt(jx - 0.4, jz)) +
          Math.abs(field.heightAt(jx, jz + 0.4) - field.heightAt(jx, jz - 0.4));
        if (code === 'R' || code === 'v') {
          if (
            slope < 0.9 &&
            y < land.snowLine - 0.5 &&
            r < 0.55 &&
            fbm(jx * 0.15, jz * 0.15, 77) > 0.42
          )
            add(SCATTER.pines[Math.floor(hash(jx, jz, 7) * SCATTER.pines.length)]!, [
              jx,
              y - 0.05,
              jz,
              rot,
              s * 2.2,
            ]);
          else if (r < 0.08)
            add(SCATTER.rocks[Math.floor(hash(jx, jz, 8) * SCATTER.rocks.length)]!, [
              jx,
              y - 0.1,
              jz,
              rot,
              s * 0.9,
            ]);
        } else if (code === 'f') {
          // The template's own woods already have their trees inside the map.
          if (inside) {
            if (r < 0.18)
              add(SCATTER.bushes[Math.floor(hash(jx, jz, 7) * SCATTER.bushes.length)]!, [
                jx,
                y,
                jz,
                rot,
                s * 0.6,
              ]);
            continue;
          }
          if (r < (far > 25 ? 0.5 : 0.8)) add(pickTree(jx, jz), [jx, y - 0.05, jz, rot, s * 2.1]);
        } else if (code === 'c' && !inside) {
          if (r < 0.7)
            add(SCATTER.wheat[Math.floor(hash(jx, jz, 7) * 2)]!, [jx, y, jz, rot, s * 0.55]);
        } else if (code === 'g') {
          if (!inside && r < 0.05) add(pickTree(jx, jz), [jx, y - 0.05, jz, rot, s * 2]);
          else if (r < (inside ? 0.12 : 0.2))
            add(SCATTER.grass[Math.floor(hash(jx, jz, 7) * 3)]!, [jx, y, jz, rot, s * 0.32]);
          else if (r < (inside ? 0.16 : 0.24))
            add(SCATTER.flowers[Math.floor(hash(jx, jz, 7) * 4)]!, [jx, y, jz, rot, s * 0.3]);
        } else if (code === 'w') {
          // Reeds along the banks.
          const bank =
            ['g', 'd', 'f'].includes(field.codeAt(jx + 1, jz)) ||
            ['g', 'd', 'f'].includes(field.codeAt(jx - 1, jz));
          if (bank && r < 0.35 && y > -0.75)
            add(SCATTER.reeds[Math.floor(hash(jx, jz, 7) * 2)]!, [jx, -0.3, jz, rot, s * 0.5]);
        } else if (code === 's' && r < 0.25) {
          add(SCATTER.pebbles[Math.floor(hash(jx, jz, 7) * SCATTER.pebbles.length)]!, [
            jx,
            y,
            jz,
            rot,
            s * 0.3,
          ]);
        }
      }
    // Rails and bridges, cell by cell (the line goes on beyond the map).
    for (let z = -M; z < H + M; z++)
      for (let x = -M; x < W + M; x++) {
        const code = field.codeAt(x + 0.5, z + 0.5);
        if (code === 't') {
          const vertical =
            field.codeAt(x + 0.5, z - 0.5) === 't' || field.codeAt(x + 0.5, z + 1.5) === 't';
          add(SCATTER.rail, [
            x + 0.5,
            field.heightAt(x + 0.5, z + 0.5) + 0.01,
            z + 0.5,
            vertical ? 0 : Math.PI / 2,
            1,
          ]);
        }
        if (field.inside(x, z) && template.terrain[z]?.[x] === 'b') {
          const across =
            template.terrain[z]?.[x - 1] === 'w' || template.terrain[z]?.[x + 1] === 'w';
          const deck = Math.max(field.floorAt(x, z), 0) + 0.02;
          add(SCATTER.bridge, [x + 0.5, deck - 0.12, z + 0.5, across ? 0 : Math.PI / 2, 1]);
        }
      }
    const sizes: Record<string, { h?: number; span?: number }> = {
      [SCATTER.rail]: { span: 1 },
      [SCATTER.bridge]: { span: 1.04 },
    };
    const tree = (m: string) =>
      SCATTER.pines.includes(m) ||
      SCATTER.broadleaf.includes(m) ||
      SCATTER.autumn.includes(m) ||
      SCATTER.palms.includes(m);
    const small = (m: string) =>
      [
        ...SCATTER.grass,
        ...SCATTER.flowers,
        ...SCATTER.reeds,
        ...SCATTER.pebbles,
        ...SCATTER.wheat,
      ].includes(m);
    await Promise.all(
      Object.entries(sets).map(async ([m, at]) => {
        const size = sizes[m] ?? { h: 1 };
        const group = await this.library.instanced(
          {
            m,
            ...size,
            grade: { hue: 0, sat: 1.05, val: 1 },
            swaps:
              SCATTER.rocks.includes(m) || SCATTER.pebbles.includes(m)
                ? { dirt: land.palette.rock, grass: land.palette.grass }
                : undefined,
          },
          at,
          tree(m),
          !small(m),
        );
        this.root.add(group);
      }),
    );
  }

  /** Brings structures and props in line with the state (only what changed is rebuilt). */
  async sync(district: DistrictState, animate = true): Promise<void> {
    const ground = this.ground;
    if (!ground) return;
    if (district.roads.join(',') !== this.roadsSig) {
      this.roadsSig = district.roads.join(',');
      ground.repaint(new Set(district.roads));
    }
    const seen = new Set<string>();
    const jobs: Promise<void>[] = [];
    for (const s of district.structures) {
      seen.add(s.id);
      const def = BUILDINGS[s.kind];
      const pct = s.built ? 1 : Math.floor((s.progress / Math.max(1, def.buildWork)) * 10) / 10;
      const sig = `${s.built}:${s.level}:${s.x},${s.y}:${pct}`;
      const view = this.structures.get(s.id);
      if (view?.sig === sig) continue;
      const finished = !!view && view.sig.startsWith('false') && s.built;
      jobs.push(this.placeStructure(s, pct, sig, animate && (finished || !view)));
    }
    for (const [id, view] of this.structures)
      if (!seen.has(id)) {
        this.root.remove(view.group);
        this.structures.delete(id);
      }
    const sig = district.props.map((p) => `${p.kind}${p.x},${p.y}`).join('|');
    if (sig !== this.propsSig) {
      this.propsSig = sig;
      jobs.push(this.placeProps(district));
    }
    await Promise.all(jobs);
  }

  /** Which way a building's door faces: towards the nearest road or open ground. */
  private facing(s: PlacedStructure): number {
    const { w, d } = STRUCTURE_FOOTPRINTS[s.kind];
    const field = this.ground!.field;
    const road = (x: number, y: number) => {
      const c = field.codeAt(x + 0.5, y + 0.5);
      return c === 'r' || c === 'p' ? 2 : c === 'd' || c === 'g' ? 0.2 : 0;
    };
    const sides: [number, number][] = [
      [0, 0], // +z (south)
      [Math.PI, 0], // −z (north)
      [Math.PI / 2, 0], // +x (east)
      [-Math.PI / 2, 0], // −x (west)
    ];
    for (let i = 0; i < w; i++) {
      sides[0]![1] += road(s.x + i, s.y + d) + road(s.x + i, s.y + d + 1) * 0.5;
      sides[1]![1] += road(s.x + i, s.y - 1) + road(s.x + i, s.y - 2) * 0.5;
    }
    for (let j = 0; j < d; j++) {
      sides[2]![1] += road(s.x + w, s.y + j) + road(s.x + w + 1, s.y + j) * 0.5;
      sides[3]![1] += road(s.x - 1, s.y + j) + road(s.x - 2, s.y + j) * 0.5;
    }
    // Long buildings can only turn round (a quarter turn would not fit the footprint).
    const allowed = w === d ? sides : sides.slice(0, 2);
    if (s.kind === 'stage') return Math.PI * 0; // the stage faces the plaza (south)
    if (s.kind === 'town_hall') return 0;
    return allowed.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  }

  private async placeStructure(
    s: PlacedStructure,
    pct: number,
    sig: string,
    pop: boolean,
  ): Promise<void> {
    const { w, d } = STRUCTURE_FOOTPRINTS[s.kind];
    const def: ModelDef | null = s.built
      ? structureModel(s.kind, this.homeId, s.level)
      : siteModel(w, d);
    if (!def) return;
    const group = await this.library.build(def);
    const field = this.ground!.field;
    const cx = s.x + w / 2;
    const cz = s.y + d / 2;
    group.position.set(cx, field.baseOf(s.x, s.y, w, d), cz);
    group.rotation.y = this.facing(s);
    group.userData.structureId = s.id;
    group.traverse((o) => (o.userData.structureId = s.id));
    if (!s.built) group.add(this.progressBar(pct, Math.max(w, d)));
    const old = this.structures.get(s.id);
    if (old) this.root.remove(old.group);
    // Lit windows at night (homes and civic buildings).
    if (
      s.built &&
      !['garden', 'quarry', 'farm', 'stage', 'well', 'market', 'fishery'].includes(s.kind)
    ) {
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: 0xffa850,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      glow.position.set(0, 0.55, 0);
      glow.scale.setScalar(Math.max(w, d) * 1.6);
      group.add(glow);
      this.glows.push({ sprite: glow, strength: s.kind === 'town_hall' ? 0.5 : 0.32 });
    }
    this.root.add(group);
    this.structures.set(s.id, { sig, group, pop: pop ? 0 : 1 });
  }

  /** A little board on posts with the construction progress. */
  private progressBar(pct: number, size: number): THREE.Object3D {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 24;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(22,22,26,0.85)';
    ctx.beginPath();
    ctx.roundRect(0, 0, 128, 24, 8);
    ctx.fill();
    ctx.fillStyle = '#E2A84B';
    ctx.beginPath();
    ctx.roundRect(4, 4, 120 * pct, 16, 6);
    ctx.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
    sprite.scale.set(1.2, 0.22, 1);
    sprite.position.set(0, 1.1 + size * 0.1, 0);
    sprite.renderOrder = 10;
    return sprite;
  }

  private async placeProps(district: DistrictState): Promise<void> {
    const field = this.ground!.field;
    const byKind = new Map<string, number[][]>();
    this.lamps = [];
    for (const p of district.props) {
      const x = p.x + 0.5 + p.ox;
      const z = p.y + 0.5 + p.oy;
      const list = byKind.get(p.kind) ?? [];
      list.push([
        x,
        field.heightAt(x, z) - 0.03,
        z,
        hash(p.x, p.y, 3) * Math.PI * 2,
        0.9 + hash(p.x, p.y, 4) * 0.25,
      ]);
      byKind.set(p.kind, list);
      if (p.kind === 'lamp' || p.kind === 'k_lantern' || p.kind === 'k_lightpost')
        this.lamps.push(new THREE.Vector3(x, field.heightAt(x, z) + 1.2, z));
    }
    const fresh = new THREE.Group();
    await Promise.all(
      [...byKind].map(async ([kind, at]) => {
        const def = PROPS[kind as keyof typeof PROPS];
        if (!def) return;
        if (def.pieces.length === 1) {
          fresh.add(await this.library.instanced(def.pieces[0]!, at, def.kind === 'tree'));
          return;
        }
        for (const [x, y, z, rot] of at) {
          const g = await this.library.build(def);
          g.position.set(x!, y!, z!);
          g.rotation.y = rot!;
          fresh.add(g);
        }
      }),
    );
    for (const l of this.lamps) {
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: 0xffc070,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      glow.position.copy(l);
      glow.scale.setScalar(1.4);
      fresh.add(glow);
      this.glows.push({ sprite: glow, strength: 0.9 });
    }
    this.root.remove(this.propsGroup);
    this.propsGroup = fresh;
    this.root.add(fresh);
  }

  /** The structure under a ray hit (or null). */
  structureAt(object: THREE.Object3D | null): string | null {
    let o: THREE.Object3D | null = object;
    while (o) {
      if (o.userData.structureId) return o.userData.structureId as string;
      o = o.parent;
    }
    return null;
  }

  structureGroup(id: string): THREE.Group | undefined {
    return this.structures.get(id)?.group;
  }

  /** A ghost model for placement (cached per kind). */
  private ghosts = new Map<StructureKind, Promise<THREE.Group | null>>();
  ghost(kind: StructureKind): Promise<THREE.Group | null> {
    let g = this.ghosts.get(kind);
    if (!g) {
      const def = structureModel(kind, this.homeId, 1);
      g = def
        ? this.library.build(def).then((group) => {
            group.traverse((o) => {
              const mesh = o as THREE.Mesh;
              if (!mesh.isMesh) return;
              mesh.castShadow = false;
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              const ghost = mats.map((m) => {
                const c = (m as THREE.MeshStandardMaterial).clone();
                c.transparent = true;
                c.opacity = 0.6;
                c.emissive = new THREE.Color(0x000000);
                c.depthWrite = false;
                return c;
              });
              mesh.material = Array.isArray(mesh.material) ? ghost : ghost[0]!;
            });
            return group;
          })
        : Promise.resolve(null);
      this.ghosts.set(kind, g);
    }
    return g;
  }

  /** Sun, sky, fog and night lights for the hour; buildings that just appeared rise up. */
  update(dt: number, time: number, hour: number, focus: THREE.Vector3): void {
    const land = landformOf(this.homeId);
    const light = daylightAt(hour);
    const night = light.night;
    this.night = night;
    const gloom = this.gloom;
    // The sun's arc: rises in the east (+x), sets in the west, a little to the south.
    const t = THREE.MathUtils.clamp((hour - 5.5) / 15, 0, 1);
    const arc = t * Math.PI;
    const elev = Math.max(0.12, Math.sin(arc)) * 0.95;
    const dir = new THREE.Vector3(Math.cos(arc) * 0.9, elev + 0.25, 0.55).normalize();
    if (night > 0.6) dir.set(-0.4, 0.8, 0.5).normalize(); // moonlight from high up
    this.sun.position.copy(focus).addScaledVector(dir, 60);
    this.sun.target.position.copy(focus);
    const warm = new THREE.Color(0xfff1dc).lerp(
      new THREE.Color(0xffb27a),
      Math.max(0, 1 - elev * 2.2),
    );
    const moon = new THREE.Color(0xa8bdf0);
    this.sun.color.copy(warm).lerp(moon, night);
    this.sun.intensity = THREE.MathUtils.lerp(2.7, 0.9, night) * (1 - gloom * 0.6);
    const sky = new THREE.Color(land.palette.sky);
    const dusk = new THREE.Color(0xe8a27a);
    const nightSky = new THREE.Color(0x1a2236);
    const horizon = sky
      .clone()
      .lerp(dusk, Math.max(0, Math.min(1, night * 2.5)) * (1 - night))
      .lerp(nightSky, night)
      .lerp(new THREE.Color(0x8a9098), gloom * 0.6);
    const top = new THREE.Color(0x5d8fc4)
      .lerp(nightSky.clone().multiplyScalar(0.6), night)
      .lerp(new THREE.Color(0x6a717c), gloom * 0.7);
    this.skyUniforms.uHorizon.value.copy(horizon);
    this.skyUniforms.uTop.value.copy(top);
    this.skyUniforms.uGround.value.copy(horizon).multiplyScalar(0.8);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(horizon);
    this.hemi.color.copy(new THREE.Color(0xcfe3f2).lerp(new THREE.Color(0x7b8cc4), night));
    this.hemi.groundColor.copy(new THREE.Color(0x5a5040).lerp(new THREE.Color(0x343448), night));
    this.hemi.intensity = THREE.MathUtils.lerp(1.2, 1.05, night) * (1 - gloom * 0.25);
    for (const g of this.glows)
      (g.sprite.material as THREE.SpriteMaterial).opacity = g.strength * night;
    // The nearest lamps light the ground around them at night.
    if (night > 0.05 && this.lamps.length) {
      const near = [...this.lamps].sort(
        (a, b) => a.distanceToSquared(focus) - b.distanceToSquared(focus),
      );
      this.lampLights.forEach((l, i) => {
        const p = near[i];
        l.intensity = p ? 2.4 * night : 0;
        if (p) l.position.copy(p);
      });
    } else for (const l of this.lampLights) l.intensity = 0;
    WIND.uTime.value = time;
    this.ground?.update(time);
    // Pop-in: a finished building springs up from the ground.
    for (const v of this.structures.values()) {
      if (v.pop >= 1) continue;
      v.pop = Math.min(1, v.pop + dt / 0.6);
      const k = v.pop;
      const back = 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);
      v.group.scale.set(1, Math.max(0.05, back), 1);
    }
  }

  get isNight(): number {
    return this.night;
  }

  dispose(): void {
    this.ground?.dispose();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && (mesh as THREE.InstancedMesh).isInstancedMesh)
        (mesh as THREE.InstancedMesh).dispose();
    });
    this.glowTex.dispose();
  }
}
