import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Grade, ModelDef, Piece } from './catalog.ts';
import { MODEL_BASE } from './catalog.ts';

/** Shared uniforms: the wind sways every tree with one clock. */
export const WIND = { uTime: { value: 0 }, uWind: { value: 0.4 } };

const GRADE_GLSL = /* glsl */ `
uniform vec3 uGrade;
vec3 dzGrade(vec3 c) {
  const vec3 k = vec3(0.57735);
  float a = uGrade.x * 6.2831853;
  float ca = cos(a);
  c = c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return max(vec3(0.0), mix(vec3(l), c, uGrade.y) * uGrade.z);
}
`;

/**
 * Loads Kenney GLBs once and hands out graded copies (DECISIONS I-84). Materials are matte, take
 * the district's colour grade, cast and receive shadows; trees sway in the shared wind.
 */
export class ModelLibrary {
  private readonly loader = new GLTFLoader();
  private readonly gltfs = new Map<string, Promise<GLTF>>();
  private readonly materials = new Map<string, THREE.Material>();
  /** Normalised piece prototypes (scaled and centred), keyed by piece signature. */
  private readonly prototypes = new Map<string, THREE.Object3D>();

  load(path: string): Promise<GLTF> {
    let p = this.gltfs.get(path);
    if (!p) {
      p = this.loader.loadAsync(`${MODEL_BASE}/${path}.glb`);
      this.gltfs.set(path, p);
    }
    return p;
  }

  /** Loads everything a set of definitions needs (in parallel). */
  async preload(paths: Iterable<string>): Promise<void> {
    await Promise.all([...new Set(paths)].map((p) => this.load(p).catch(() => null)));
  }

  private material(
    src: THREE.Material,
    grade: Grade | undefined,
    swaps: Piece['swaps'],
    tree: boolean,
  ): THREE.Material {
    const g = grade ?? { hue: 0, sat: 1, val: 1 };
    const swap = swaps
      ? Object.entries(swaps).find(([k]) => src.name.toLowerCase().includes(k))?.[1]
      : undefined;
    const key = `${src.uuid}|${g.hue},${g.sat},${g.val}|${swap ?? ''}|${tree}`;
    const m = this.materials.get(key);
    if (m) return m;
    const base = src as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({
      map: base.map ?? null,
      color: swap ? new THREE.Color(swap) : base.color.clone(),
      roughness: 0.92,
      metalness: 0,
      side: base.side,
      transparent: base.transparent,
      alphaTest: base.alphaTest,
    });
    mat.name = src.name;
    const uGrade = { value: new THREE.Vector3(g.hue, g.sat, g.val) };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uGrade = uGrade;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${GRADE_GLSL}`)
        .replace(
          '#include <map_fragment>',
          '#include <map_fragment>\ndiffuseColor.rgb = dzGrade(diffuseColor.rgb);',
        );
      if (tree) {
        shader.uniforms.uTime = WIND.uTime;
        shader.uniforms.uWind = WIND.uWind;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nuniform float uTime;\nuniform float uWind;',
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec2 dzRoot = instanceMatrix[3].xz;
#else
  vec2 dzRoot = modelMatrix[3].xz;
#endif
  float dzPhase = dzRoot.x * 0.37 + dzRoot.y * 0.61;
  float dzBend = max(0.0, position.y) * uWind;
  transformed.x += sin(uTime * 1.7 + dzPhase) * 0.035 * dzBend;
  transformed.z += cos(uTime * 1.3 + dzPhase * 1.3) * 0.025 * dzBend;`,
          );
      }
    };
    mat.customProgramCacheKey = () => (tree ? 'dz-tree' : 'dz-grade');
    this.materials.set(key, mat);
    return mat;
  }

  /** A piece scaled to its height/span, centred on x/z, resting on y = 0 (shared prototype). */
  private async prototype(piece: Piece, tree: boolean): Promise<THREE.Object3D | null> {
    const key = JSON.stringify([piece.m, piece.h, piece.span, piece.grade, piece.swaps, tree]);
    const ready = this.prototypes.get(key);
    if (ready) return ready;
    const gltf = await this.load(piece.m).catch(() => null);
    if (!gltf) return null;
    const root = gltf.scene.clone(true);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const k = piece.span
      ? piece.span / Math.max(1e-6, size.x, size.z)
      : (piece.h ?? 1) / Math.max(1e-6, size.y);
    const holder = new THREE.Group();
    root.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    holder.add(root);
    holder.scale.setScalar(k);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const graded = mats.map((m) => this.material(m, piece.grade, piece.swaps, tree));
      mesh.material = Array.isArray(mesh.material) ? graded : graded[0]!;
    });
    this.prototypes.set(key, holder);
    return holder;
  }

  /** A whole model (all its pieces) as one group, origin at the footprint centre on the ground. */
  async build(def: ModelDef): Promise<THREE.Group> {
    const group = new THREE.Group();
    const tree = def.kind === 'tree';
    const parts = await Promise.all(def.pieces.map((pc) => this.prototype(pc, tree)));
    def.pieces.forEach((pc, i) => {
      const proto = parts[i];
      if (!proto) return;
      const inst = proto.clone(true);
      const holder = new THREE.Group();
      holder.add(inst);
      holder.position.set(pc.x ?? 0, pc.y ?? 0, pc.z ?? 0);
      holder.rotation.y = THREE.MathUtils.degToRad(pc.rot ?? 0);
      group.add(holder);
    });
    return group;
  }

  /**
   * Many copies of one model (woods, rocks, grass) as instanced meshes: one draw per sub-mesh.
   * `at` holds [x, y, z, rotation, scale] per copy.
   */
  async instanced(
    piece: Piece,
    at: number[][],
    tree: boolean,
    shadows = true,
  ): Promise<THREE.Group> {
    const group = new THREE.Group();
    const proto = await this.prototype(piece, tree);
    if (!proto || at.length === 0) return group;
    proto.updateMatrixWorld(true);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    proto.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const local = mesh.matrixWorld.clone();
      const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, at.length);
      at.forEach(([x, y, z, rot, s], i) => {
        q.setFromAxisAngle(up, rot ?? 0);
        m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s ?? 1, s ?? 1, s ?? 1));
        im.setMatrixAt(i, m.multiply(local));
      });
      im.castShadow = shadows;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      group.add(im);
    });
    return group;
  }

  /** An animated character: its own skeleton, the clips by name. */
  async character(
    path: string,
    height: number,
  ): Promise<{ root: THREE.Object3D; clips: THREE.AnimationClip[] } | null> {
    const gltf = await this.load(path).catch(() => null);
    if (!gltf) return null;
    const inner = cloneSkinned(gltf.scene);
    inner.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(inner);
    const k = height / Math.max(1e-6, box.max.y - box.min.y);
    inner.position.y = -box.min.y * k;
    inner.scale.setScalar(k);
    inner.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const graded = mats.map((mm) =>
        this.material(mm, { hue: 0.01, sat: 0.92, val: 0.95 }, undefined, false),
      );
      mesh.material = Array.isArray(mesh.material) ? graded : graded[0]!;
    });
    const root = new THREE.Group();
    root.add(inner);
    return { root, clips: gltf.animations };
  }

  dispose(): void {
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
  }
}
