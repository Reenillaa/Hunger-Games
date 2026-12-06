import * as THREE from 'three';

/**
 * Three ways to look at the district (DECISIONS I-84):
 * - **builder**: the city-builder camera. Drag to pan, right-drag or two fingers to turn and
 *   tilt, wheel or pinch to zoom; WASD/arrows pan, Q/E turn. The closer, the lower the angle.
 * - **follow**: behind the player's character on foot; dragging looks around.
 * - **shot**: a cinematic mark (position + point of interest) the camera glides or cuts to.
 */
export type RigMode = 'builder' | 'follow' | 'shot';

export interface Shot {
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** Field of view for this shot (narrow = telephoto close-up). */
  fov?: number;
  /** 0 = cut, otherwise seconds to glide there. */
  glide?: number;
  /** Slow drift during the shot (cells per second along the given vector). */
  drift?: THREE.Vector3;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: RigMode = 'builder';
  /** Builder: point on the ground the camera orbits. */
  readonly target = new THREE.Vector3();
  yaw = Math.PI * 0.25;
  /** Extra tilt the player added on top of the automatic one. */
  tilt = 0;
  dist = 26;
  minDist = 5;
  maxDist = 70;
  bounds = { x0: 0, z0: 0, x1: 64, z1: 64 };
  /** Follow mode: what to follow and how the player looks around. */
  followTarget: THREE.Object3D | null = null;
  followYaw = 0;
  followPitch = 0.32;
  private shot: Shot | null = null;
  private shotT = 0;
  private readonly shotFrom = new THREE.Vector3();
  private readonly shotLook = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, { x: number; y: number; button: number }>();
  private pinch: { d: number; a: number; y: number } | null = null;
  /** Pixels moved during the current press (to tell taps from drags). */
  dragged = 0;
  heightAt: (x: number, z: number) => number = () => 0;
  private readonly off: (() => void)[] = [];

  constructor(el: HTMLElement, aspect: number) {
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 400);
    const on = <K extends keyof HTMLElementEventMap>(
      t: HTMLElement | Window,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      t.addEventListener(type, fn as EventListener, opts);
      this.off.push(() => t.removeEventListener(type, fn as EventListener));
    };
    on(el, 'contextmenu', (e) => e.preventDefault());
    on(el, 'pointerdown', (e) => {
      el.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });
      if (this.pointers.size === 1) this.dragged = 0;
      this.pinch = null;
    });
    on(el, 'pointermove', (e) => this.onMove(e));
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.pinch = null;
    };
    on(el, 'pointerup', up);
    on(el, 'pointercancel', up);
    on(
      el,
      'wheel',
      (e) => {
        e.preventDefault();
        if (this.mode === 'builder') this.dist *= Math.exp(e.deltaY * 0.0012);
        this.clamp();
      },
      { passive: false },
    );
    on(window as unknown as HTMLElement, 'keydown', (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      this.keys.add(e.key.toLowerCase());
    });
    on(window as unknown as HTMLElement, 'keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    on(window as unknown as HTMLElement, 'blur', () => this.keys.clear());
  }

  /** Keys held right now (the avatar reads WASD from here in follow mode). */
  held(key: string): boolean {
    return this.keys.has(key);
  }

  private onMove(e: PointerEvent): void {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    this.dragged += Math.abs(dx) + Math.abs(dy);
    if (this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const ang = Math.atan2(b!.y - a!.y, b!.x - a!.x);
      const my = (a!.y + b!.y) / 2;
      if (this.pinch && this.mode === 'builder') {
        this.dist *= this.pinch.d / Math.max(1, d);
        this.yaw -= ang - this.pinch.a;
        this.tilt += (my - this.pinch.y) * 0.004;
      } else if (this.pinch && this.mode === 'follow') {
        this.followYaw -= ang - this.pinch.a;
      }
      this.pinch = { d, a: ang, y: my };
      this.clamp();
      return;
    }
    if (this.mode === 'follow') {
      this.followYaw -= dx * 0.006;
      this.followPitch = THREE.MathUtils.clamp(this.followPitch + dy * 0.004, 0.05, 1.1);
      return;
    }
    if (this.mode !== 'builder') return;
    const rotate = p.button === 2 || e.ctrlKey || e.altKey;
    if (rotate) {
      this.yaw -= dx * 0.006;
      this.tilt += dy * 0.004;
    } else {
      // Pan: drag the ground under the finger (scaled by the distance).
      const k = this.dist * 0.0018;
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      this.target.x -= (dx * c + dy * s * 1.4) * k;
      this.target.z -= (-dx * s + dy * c * 1.4) * k;
    }
    this.clamp();
  }

  private clamp(): void {
    this.dist = THREE.MathUtils.clamp(this.dist, this.minDist, this.maxDist);
    this.tilt = THREE.MathUtils.clamp(this.tilt, -0.35, 0.45);
    const b = this.bounds;
    this.target.x = THREE.MathUtils.clamp(this.target.x, b.x0, b.x1);
    this.target.z = THREE.MathUtils.clamp(this.target.z, b.z0, b.z1);
  }

  /** The automatic tilt: low and cinematic up close, high above the map from afar. */
  pitch(): number {
    const t = (this.dist - this.minDist) / (this.maxDist - this.minDist);
    return THREE.MathUtils.clamp(0.42 + Math.sqrt(t) * 0.62 + this.tilt, 0.18, 1.35);
  }

  /** Cut or glide to a cinematic shot. */
  setShot(shot: Shot | null): void {
    if (!shot) {
      if (this.mode === 'shot') this.mode = 'builder';
      this.shot = null;
      this.camera.fov = 42;
      this.camera.updateProjectionMatrix();
      return;
    }
    if (this.mode !== 'shot' || !shot.glide) {
      this.shotFrom.copy(shot.from);
      this.shotLook.copy(shot.to);
    }
    this.mode = 'shot';
    this.shot = shot;
    this.shotT = 0;
  }

  /** Points the builder camera at a spot (used when leaving a cinematic or on start). */
  focus(x: number, z: number, dist?: number): void {
    this.target.set(x, this.heightAt(x, z), z);
    if (dist) this.dist = dist;
    this.clamp();
  }

  update(dt: number): void {
    const cam = this.camera;
    if (this.mode === 'shot' && this.shot) {
      const s = this.shot;
      this.shotT += dt;
      if (s.drift) {
        s.from.addScaledVector(s.drift, dt);
        s.to.addScaledVector(s.drift, dt * 0.5);
      }
      const k = s.glide ? 1 - Math.exp(-dt * (3 / s.glide)) : 1;
      this.shotFrom.lerp(s.from, k);
      this.shotLook.lerp(s.to, k);
      cam.position.copy(this.shotFrom);
      cam.lookAt(this.shotLook);
      const fov = s.fov ?? 42;
      if (Math.abs(cam.fov - fov) > 0.01) {
        cam.fov += (fov - cam.fov) * (s.glide ? k : 1);
        cam.updateProjectionMatrix();
      }
      return;
    }
    if (this.mode === 'follow' && this.followTarget) {
      const t = this.followTarget.position;
      const d = 4.2;
      const want = new THREE.Vector3(
        t.x + Math.sin(this.followYaw) * Math.cos(this.followPitch) * d,
        t.y + 0.6 + Math.sin(this.followPitch) * d,
        t.z + Math.cos(this.followYaw) * Math.cos(this.followPitch) * d,
      );
      // Never under the ground.
      want.y = Math.max(want.y, this.heightAt(want.x, want.z) + 0.5);
      const k = 1 - Math.exp(-dt * 8);
      cam.position.lerp(want, k);
      this.look.lerp(new THREE.Vector3(t.x, t.y + 0.55, t.z), 1 - Math.exp(-dt * 12));
      cam.lookAt(this.look);
      if (cam.fov !== 55) {
        cam.fov = 55;
        cam.updateProjectionMatrix();
      }
      return;
    }
    // Builder: keyboard pan/turn, then orbit.
    const pan = this.dist * 0.9 * dt;
    let fx = 0;
    let fz = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) fz -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) fz += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) fx -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) fx += 1;
    if (this.keys.has('q')) this.yaw += dt * 1.6;
    if (this.keys.has('e')) this.yaw -= dt * 1.6;
    if (this.keys.has('z') || this.keys.has('+')) this.dist *= Math.exp(-dt * 1.4);
    if (this.keys.has('x') || this.keys.has('-')) this.dist *= Math.exp(dt * 1.4);
    if (fx || fz) {
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      this.target.x += (fx * c + fz * s) * pan;
      this.target.z += (-fx * s + fz * c) * pan;
    }
    this.clamp();
    const ground = this.heightAt(this.target.x, this.target.z);
    this.target.y += (Math.max(0, ground) - this.target.y) * (1 - Math.exp(-dt * 6));
    const pitch = this.pitch();
    const want = new THREE.Vector3(
      this.target.x + Math.sin(this.yaw) * Math.cos(pitch) * this.dist,
      this.target.y + Math.sin(pitch) * this.dist,
      this.target.z + Math.cos(this.yaw) * Math.cos(pitch) * this.dist,
    );
    want.y = Math.max(want.y, this.heightAt(want.x, want.z) + 1.2);
    const k = 1 - Math.exp(-dt * 10);
    cam.position.lerp(want, k);
    this.look.lerp(this.target, k);
    cam.lookAt(this.look);
    if (cam.fov !== 42) {
      cam.fov += (42 - cam.fov) * k;
      if (Math.abs(cam.fov - 42) < 0.05) cam.fov = 42;
      cam.updateProjectionMatrix();
    }
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    for (const f of this.off) f();
  }
}
