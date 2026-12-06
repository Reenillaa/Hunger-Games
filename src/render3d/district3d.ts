import * as THREE from 'three';
import type { DistrictState } from '../core/index.ts';
import { checkPlacement, generateDistrict, seedFromString } from '../core/index.ts';
import { HOME_DISTRICTS } from '../content/homeDistricts.ts';
import { TEMPLATES } from '../content/maps/index.ts';
import { neighbourOf } from '../content/neighbours.ts';
import type { EdgeDir } from '../content/neighbours.ts';
import { STRUCTURE_FOOTPRINTS } from '../content/structures.ts';
import type { GameSession } from '../game/session.ts';
import { getSettings } from '../platform/settings.ts';
import { CameraRig } from './cameraRig.ts';
import { ModelLibrary } from './models.ts';
import { DistrictWorld } from './world3d.ts';

/** Shared with the UI: is the 3D district on screen (cinematics film in-engine then). */
export const IS_3D = { on: false };

/**
 * The 3D district on screen (DECISIONS I-84): owns the WebGL canvas, the camera rig, the world
 * and the frame loop while the district (or the Reaping in its plaza) is the phase. Taps place
 * and select buildings like before; the clock runs from this loop while it is visible.
 */
export class District3D {
  private readonly session: GameSession;
  private readonly host: HTMLDivElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly rig: CameraRig;
  readonly library = new ModelLibrary();
  world: DistrictWorld | null = null;
  private building: Promise<void> | null = null;
  private shownId: string | null = null;
  private visiting: string | null = null;
  private raf = 0;
  private last = 0;
  private time = 0;
  private lastVersion = -1;
  private syncing = false;
  private visible = false;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private hasPointer = false;
  private ghost: THREE.Group | null = null;
  private ghostKind: string | null = null;
  private readonly ring: THREE.Mesh;
  private readonly footprint: THREE.Mesh;
  private readonly resizeObserver: ResizeObserver;
  readonly mobile = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  /** Hooks run every frame (people, avatar, weather, ceremony). */
  readonly tickers = new Set<(dt: number, time: number) => void>();
  /** Hooks run when a world is (re)built. */
  readonly onWorld = new Set<(world: DistrictWorld) => void>();
  private readonly off: (() => void)[] = [];

  constructor(parent: HTMLElement, session: GameSession) {
    this.session = session;
    this.host = document.createElement('div');
    this.host.className = 'dz-3d';
    Object.assign(this.host.style, {
      position: 'absolute',
      inset: '0',
      display: 'none',
      touchAction: 'none',
    });
    parent.appendChild(this.host);
    const quality = getSettings().quality;
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.mobile || quality === 'high',
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.6 : 2));
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.setAttribute('data-testid', 'district-3d');
    this.host.appendChild(this.renderer.domElement);
    this.rig = new CameraRig(this.renderer.domElement, 1);
    // Selection ring and placement footprint: soft pools of light on the ground.
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xe2a84b,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48), ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.ring.renderOrder = 5;
    this.footprint = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        color: 0x9be08a,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    this.footprint.rotation.x = -Math.PI / 2;
    this.footprint.visible = false;
    this.footprint.renderOrder = 5;
    const el = this.renderer.domElement;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      this.pointer.set(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        -((e.clientY - r.top) / r.height) * 2 + 1,
      );
      this.hasPointer = true;
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', move);
    const up = (e: PointerEvent) => {
      move(e);
      if (this.rig.dragged < 8) this.onTap(e.button === 2);
    };
    el.addEventListener('pointerup', up);
    this.off.push(() => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerdown', move);
      el.removeEventListener('pointerup', up);
    });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(parent);
    this.resize();
  }

  private resize(): void {
    const w = this.host.parentElement?.clientWidth || window.innerWidth;
    const h = this.host.parentElement?.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.rig.resize(w / Math.max(1, h));
  }

  /** The district on screen: ours, or a neighbour we visit through the fog. */
  private shown(): { id: string; home: string; district: DistrictState } {
    const state = this.session.getState();
    const visit = this.session.ui.get().visiting;
    const profile = visit ? HOME_DISTRICTS[visit as keyof typeof HOME_DISTRICTS] : undefined;
    const template = visit ? TEMPLATES[visit] : undefined;
    if (visit && profile && template)
      return {
        id: `visit:${visit}`,
        home: visit,
        district: generateDistrict(
          template,
          STRUCTURE_FOOTPRINTS,
          seedFromString(`visit-${visit}`),
          profile,
        ),
      };
    return {
      id: `home:${state.meta.homeDistrictId}`,
      home: state.meta.homeDistrictId,
      district: state.district,
    };
  }

  show(): void {
    if (this.visible) return;
    this.visible = true;
    IS_3D.on = true;
    this.host.style.display = 'block';
    this.resize();
    this.ensureWorld();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    IS_3D.on = false;
    this.host.style.display = 'none';
    cancelAnimationFrame(this.raf);
  }

  private ensureWorld(): void {
    const shown = this.shown();
    if (this.shownId === shown.id || this.building) return;
    this.shownId = shown.id;
    this.visiting = this.session.ui.get().visiting;
    const old = this.world;
    const world = new DistrictWorld(
      shown.district.templateId,
      shown.home,
      this.library,
      this.mobile,
    );
    this.building = world.build(shown.district).then(() => {
      if (old) old.dispose();
      this.world = world;
      world.scene.add(this.ring, this.footprint);
      const t = TEMPLATES[shown.district.templateId];
      if (t) {
        this.rig.heightAt = (x, z) => world.ground?.field.heightAt(x, z) ?? 0;
        this.rig.bounds = { x0: 1, z0: 1, x1: t.width - 1, z1: t.height - 1 };
        const p = t.plaza;
        this.rig.focus((p.x0 + p.x1 + 1) / 2, (p.y0 + p.y1 + 1) / 2 + 3, this.mobile ? 30 : 26);
      }
      this.lastVersion = this.session.getSnapshot().version;
      for (const f of this.onWorld) f(world);
      this.building = null;
      // The visit may have changed while this one was building.
      this.ensureWorld();
    });
  }

  private readonly frame = (now: number): void => {
    if (!this.visible) return;
    this.raf = requestAnimationFrame(this.frame);
    const ms = Math.min(1000, now - this.last);
    this.last = now;
    const dt = Math.min(0.1, ms / 1000);
    this.time += dt;
    // The game clock runs from here while the 3D district is on screen.
    this.session.update(ms);
    if (this.session.ui.get().visiting !== this.visiting) this.ensureWorld();
    const world = this.world;
    if (!world) return;
    const version = this.session.getSnapshot().version;
    if (version !== this.lastVersion && !this.syncing && !this.visiting) {
      this.lastVersion = version;
      this.syncing = true;
      void world.sync(this.session.getState().district).finally(() => (this.syncing = false));
    }
    for (const f of this.tickers) f(dt, this.time);
    this.rig.update(dt);
    const state = this.session.getState();
    const forced = Number(new URLSearchParams(window.location.search).get('hour') ?? NaN);
    const hour = Number.isFinite(forced)
      ? forced
      : (state.clock.tick % 24) + this.session.getTickProgress();
    const focus =
      this.rig.mode === 'builder' ? this.rig.target : this.rig.camera.position.clone().setY(0);
    world.update(dt, this.time, hour, focus);
    this.updatePlacement();
    this.updateEdge();
    this.renderer.render(world.scene, this.rig.camera);
  };

  /** Ground cell under the pointer (or null). */
  private pick(): { x: number; z: number; structure: string | null } | null {
    const world = this.world;
    if (!world || !this.hasPointer) return null;
    this.raycaster.setFromCamera(this.pointer, this.rig.camera);
    const hits = this.raycaster.intersectObjects(world.root.children, true);
    for (const h of hits) {
      if ((h.object as THREE.Sprite).isSprite) continue;
      const id = world.structureAt(h.object);
      if (id) return { x: h.point.x, z: h.point.z, structure: id };
      if (h.object.name === 'ground' || h.object.name === 'outskirts' || h.object.name === 'water')
        return { x: h.point.x, z: h.point.z, structure: null };
    }
    return null;
  }

  private updatePlacement(): void {
    const ui = this.session.ui.get();
    const world = this.world;
    if (!world) return;
    const field = world.ground?.field;
    if (ui.mode === 'place' && ui.placeKind && field && !this.visiting) {
      const kind = ui.placeKind;
      const { w, d } = STRUCTURE_FOOTPRINTS[kind];
      if (this.ghostKind !== kind) {
        this.ghostKind = kind;
        if (this.ghost) world.scene.remove(this.ghost);
        this.ghost = null;
        void world.ghost(kind).then((g) => {
          if (!g || this.ghostKind !== kind) return;
          this.ghost = g;
          world.scene.add(g);
        });
      }
      const hit = this.pick();
      if (!hit) return;
      const x = Math.floor(hit.x - (w - 1) / 2);
      const y = Math.floor(hit.z - (d - 1) / 2);
      const problem = checkPlacement(this.session.getState(), kind, x, y);
      this.session.ui.hint(problem);
      const base = field.baseOf(x, y, w, d);
      const color = problem ? 0xe0533f : 0x9be08a;
      (this.footprint.material as THREE.MeshBasicMaterial).color.setHex(color);
      this.footprint.visible = true;
      this.footprint.scale.set(w, d, 1);
      this.footprint.position.set(x + w / 2, base + 0.04, y + d / 2);
      if (this.ghost) {
        this.ghost.visible = true;
        const target = new THREE.Vector3(x + w / 2, base, y + d / 2);
        this.ghost.position.lerp(target, this.ghost.position.distanceTo(target) > 6 ? 1 : 0.35);
        this.ghost.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (m && 'emissive' in m) m.emissive.setHex(problem ? 0x5a0d05 : 0x0f3a08);
        });
      }
    } else {
      this.footprint.visible = false;
      if (this.ghost) this.ghost.visible = false;
      this.ghostKind = null;
    }
    // The selected building gets a ring of lamplight.
    const sel = ui.selectedId
      ? this.session.getState().district.structures.find((s) => s.id === ui.selectedId)
      : null;
    if (sel && field && !this.visiting) {
      const { w, d } = STRUCTURE_FOOTPRINTS[sel.kind];
      const r = Math.hypot(w, d) / 2 + 0.25;
      this.ring.visible = true;
      this.ring.scale.setScalar(r);
      this.ring.position.set(sel.x + w / 2, field.baseOf(sel.x, sel.y, w, d) + 0.05, sel.y + d / 2);
      (this.ring.material as THREE.MeshBasicMaterial).opacity =
        0.6 + Math.sin(this.time * 4) * 0.25;
    } else this.ring.visible = false;
  }

  /** A tap places the building being placed, or selects the one under the finger. */
  private onTap(secondary: boolean): void {
    if (this.visiting || this.rig.mode !== 'builder') return;
    const ui = this.session.ui.get();
    if (secondary) {
      this.session.ui.cancel();
      return;
    }
    const hit = this.pick();
    if (ui.mode === 'place' && ui.placeKind) {
      if (!hit) return;
      const { w, d } = STRUCTURE_FOOTPRINTS[ui.placeKind];
      const x = Math.floor(hit.x - (w - 1) / 2);
      const y = Math.floor(hit.z - (d - 1) / 2);
      const result = this.session.dispatch({ type: 'build/place', kind: ui.placeKind, x, y });
      if (result.ok) this.session.ui.cancel();
      return;
    }
    this.session.ui.select(hit?.structure ?? null);
  }

  /** Pressing the camera against an edge of the map shows the district beyond it. */
  private updateEdge(): void {
    const t = this.world && TEMPLATES[this.world.templateId];
    if (
      !t ||
      this.session.getState().phase.kind !== 'district' ||
      this.session.cinematic ||
      this.rig.mode !== 'builder'
    ) {
      this.session.ui.setEdge(null);
      return;
    }
    const { x, z } = this.rig.target;
    const near = 2.5;
    let dir: EdgeDir | null = null;
    if (z <= near) dir = 'n';
    else if (z >= t.height - near) dir = 's';
    else if (x <= near) dir = 'w';
    else if (x >= t.width - near) dir = 'e';
    const home = this.visiting ?? this.session.getState().meta.homeDistrictId;
    const district = dir ? neighbourOf(home, dir) : null;
    this.session.ui.setEdge(dir && district ? { dir, district } : null);
  }

  destroy(): void {
    this.hide();
    for (const f of this.off) f();
    this.resizeObserver.disconnect();
    this.rig.dispose();
    this.world?.dispose();
    this.library.dispose();
    this.renderer.dispose();
    this.host.remove();
  }
}
