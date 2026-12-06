import * as THREE from 'three';
import type { DistrictTemplate } from '../core/index.ts';
import type { Landform } from '../content/landforms.ts';
import { MARGIN, TerrainField, WATER_LEVEL, fbm } from './terrainField.ts';

/**
 * The ground on screen: a faceted low-poly mesh (fine over the map, coarser in the outskirts),
 * coloured by a painted map of the town (paths, cobbles, furrows, banks) and by slope and
 * height in the shader (rock on the cliffs, snow on the peaks), plus a moving water surface.
 */
const GROUND_GLSL = /* glsl */ `
uniform vec3 uRock;
uniform vec3 uRockDark;
uniform float uSnowLine;
varying vec3 vDzWorld;
`;

function groundMaterial(land: Landform, map: THREE.Texture | null): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map,
    vertexColors: !map,
    roughness: 1,
    metalness: 0,
    flatShading: true,
  });
  const uniforms = {
    uRock: { value: new THREE.Color(land.palette.rock) },
    uRockDark: { value: new THREE.Color(land.palette.rockDark) },
    uSnowLine: { value: land.snowLine === Infinity ? 1e6 : land.snowLine },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDzWorld;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvDzWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GROUND_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  vec3 dzN = normalize(cross(dFdx(vDzWorld), dFdy(vDzWorld)));
  float dzSteep = 1.0 - abs(dzN.y);
  float dzBand = fract(vDzWorld.y * 0.9 + sin(vDzWorld.x * 0.7) * 0.15);
  vec3 dzRock = mix(uRockDark, uRock, smoothstep(0.15, 0.85, dzBand));
  diffuseColor.rgb = mix(diffuseColor.rgb, dzRock, smoothstep(0.42, 0.62, dzSteep));
  float dzSnow = smoothstep(uSnowLine - 0.6, uSnowLine + 0.4, vDzWorld.y + sin(vDzWorld.x * 1.3 + vDzWorld.z) * 0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98), dzSnow * (1.0 - smoothstep(0.55, 0.8, dzSteep)));`,
      );
  };
  mat.customProgramCacheKey = () => `dz-ground-${map ? 'map' : 'vc'}`;
  return mat;
}

const hex = (c: string) => new THREE.Color(c);

/** Ground colour of a code (outskirts and the base of the painted map). */
function baseColour(land: Landform, code: string, x: number, z: number, seed: number): THREE.Color {
  const p = land.palette;
  const n = fbm(x * 0.12, z * 0.12, seed + 21);
  const grass = hex(p.grass).lerp(hex(p.grassDry), Math.max(0, n - 0.35) * 1.4);
  switch (code) {
    case 'R':
      return hex(p.rock);
    case 'v':
      return hex('#2E2B29');
    case 's':
      return hex(p.rock).lerp(hex(p.dirt), 0.4);
    case 'w':
    case 'b':
      return hex(p.sand).multiplyScalar(0.7);
    case 'f':
      return hex(p.grass)
        .multiplyScalar(0.82)
        .lerp(hex(p.grassDry), n * 0.25);
    case 'd':
      return hex(p.dirt).lerp(grass, 0.25 + n * 0.3);
    case 'c':
      return hex(p.crops);
    case 'p':
      return hex(p.plaza);
    case 'r':
      return hex(p.path);
    default:
      return grass;
  }
}

export interface GroundMeshes {
  group: THREE.Group;
  water: THREE.Mesh;
  field: TerrainField;
  /** Repaint the town map (roads changed). */
  repaint(roads: Set<number>): void;
  update(time: number): void;
  dispose(): void;
}

const PX = 24;

/** Paints the town ground from above: colours, banks, paths, cobbles, furrows and ballast. */
function paintTown(
  field: TerrainField,
  template: DistrictTemplate,
  roads: Set<number>,
  canvas: HTMLCanvasElement,
): void {
  const W = template.width;
  const H = template.height;
  const land = field.land;
  const ctx = canvas.getContext('2d')!;
  // 1. Low-resolution base with soft transitions and noise, scaled up smoothly.
  const LO = 6;
  const lo = document.createElement('canvas');
  lo.width = W * LO;
  lo.height = H * LO;
  const lctx = lo.getContext('2d')!;
  const img = lctx.createImageData(lo.width, lo.height);
  const code = (x: number, y: number) => {
    const c = field.codeAt(x, y);
    return roads.has(Math.floor(y) * W + Math.floor(x)) && c !== 'w' ? 'r' : c;
  };
  const sand = hex(land.palette.sand);
  const tmp = new THREE.Color();
  for (let py = 0; py < lo.height; py++)
    for (let px = 0; px < lo.width; px++) {
      const x = (px + 0.5) / LO;
      const y = (py + 0.5) / LO;
      let c = code(x, y);
      if (c === 'r' || c === 'p' || c === 't') c = 'd';
      const col = baseColour(land, c, x, y, field.seed);
      // Banks: sand and wet earth by the water.
      if (c !== 'w' && c !== 'R') {
        let near = 9;
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++)
            if (field.codeAt(x + dx, y + dy) === 'w') near = Math.min(near, Math.hypot(dx, dy));
        const beach = land.sea ? 2.4 : 1.2;
        if (near < beach) col.lerp(sand, (1 - near / beach) * 0.85);
      }
      // Grain: fine speckle so wide fields are never flat paint.
      const g = 0.92 + fbm(x * 1.7, y * 1.7, field.seed + 31, 2) * 0.16;
      tmp.copy(col).multiplyScalar(g);
      const i = (py * lo.width + px) * 4;
      img.data[i] = Math.min(255, tmp.r * 255);
      img.data[i + 1] = Math.min(255, tmp.g * 255);
      img.data[i + 2] = Math.min(255, tmp.b * 255);
      img.data[i + 3] = 255;
    }
  lctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(lo, 0, 0, canvas.width, canvas.height);
  const P = canvas.width / W;
  let rnd = field.seed % 2147483647 || 7;
  const rand = () => {
    rnd = (rnd * 16807) % 2147483647;
    return rnd / 2147483647;
  };
  // 2. Furrows in the fields.
  ctx.lineWidth = P * 0.12;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (code(x, y) !== 'c') continue;
      for (let k = 0; k < 4; k++) {
        const yy = (y + 0.125 + k * 0.25) * P;
        ctx.strokeStyle = k % 2 ? 'rgba(60,40,20,0.35)' : 'rgba(150,170,70,0.35)';
        ctx.beginPath();
        ctx.moveTo(x * P, yy);
        ctx.lineTo((x + 1) * P, yy);
        ctx.stroke();
      }
    }
  // 3. Rail ballast.
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (code(x, y) !== 't') continue;
      ctx.fillStyle = '#6F6A63';
      ctx.fillRect(x * P, y * P, P, P);
      for (let k = 0; k < 14; k++) {
        ctx.fillStyle = rand() < 0.5 ? '#5B5752' : '#857F77';
        ctx.fillRect((x + rand()) * P, (y + rand()) * P, P * 0.08, P * 0.08);
      }
    }
  // 4. Paths: a darker verge, the worn earth, two ruts, joined through the diagonals.
  const isRoad = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && code(x, y) === 'r';
  const segments: [number, number, number, number][] = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!isRoad(x, y)) continue;
      if (isRoad(x + 1, y)) segments.push([x, y, x + 1, y]);
      if (isRoad(x, y + 1)) segments.push([x, y, x, y + 1]);
      if (isRoad(x + 1, y + 1) && !isRoad(x + 1, y) && !isRoad(x, y + 1))
        segments.push([x, y, x + 1, y + 1]);
      if (isRoad(x - 1, y + 1) && !isRoad(x - 1, y) && !isRoad(x, y + 1))
        segments.push([x, y, x - 1, y + 1]);
      // Dead ends and road meeting the plaza.
      segments.push([x, y, x, y]);
    }
  const stroke = (width: number, style: string) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width * P;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const [a, b, c, d] of segments) {
      ctx.moveTo((a + 0.5) * P, (b + 0.5) * P);
      ctx.lineTo((c + 0.5) * P + (a === c && b === d ? 0.01 : 0), (d + 0.5) * P);
    }
    ctx.stroke();
  };
  stroke(1.05, 'rgba(70,58,40,0.35)');
  stroke(0.86, land.palette.path);
  ctx.globalAlpha = 0.5;
  stroke(0.5, new THREE.Color(land.palette.path).multiplyScalar(1.08).getStyle());
  ctx.globalAlpha = 1;
  // 5. The plaza: grout and cobbles.
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (code(x, y) !== 'p') continue;
      ctx.fillStyle = new THREE.Color(land.palette.plaza).multiplyScalar(0.7).getStyle();
      ctx.fillRect(x * P, y * P, P, P);
      const n = 4;
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const tone = 0.85 + rand() * 0.25;
          ctx.fillStyle = new THREE.Color(land.palette.plaza).multiplyScalar(tone).getStyle();
          const s = P / n;
          const off = j % 2 ? s / 2 : 0;
          ctx.beginPath();
          ctx.roundRect(x * P + i * s + off + 1, y * P + j * s + 1, s - 2, s - 2, s * 0.3);
          ctx.fill();
        }
    }
}

export function buildGround(
  template: DistrictTemplate,
  land: Landform,
  roads: Set<number>,
): GroundMeshes {
  const field = new TerrainField(template, land, roads);
  const group = new THREE.Group();
  const W = template.width;
  const H = template.height;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  // Town map texture.
  const canvas = document.createElement('canvas');
  canvas.width = W * (coarse ? 16 : PX);
  canvas.height = H * (coarse ? 16 : PX);
  paintTown(field, template, roads, canvas);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // Inner mesh: step 0.5, triangles split along alternating diagonals (less regular facets).
  const STEP = 0.5;
  const pos: number[] = [];
  const uv: number[] = [];
  const quad = (
    x0: number,
    z0: number,
    s: number,
    inner: boolean,
    cols?: number[],
    c?: THREE.Color[],
  ) => {
    const p = [
      [x0, z0],
      [x0 + s, z0],
      [x0, z0 + s],
      [x0 + s, z0 + s],
    ].map(([x, z]) => {
      // The seam between the fine map and the coarse outskirts has no jitter, so they meet.
      const seam =
        (x === 0 || z === 0 || x === W || z === H) && x! >= 0 && z! >= 0 && x! <= W && z! <= H;
      const y = seam ? field.heightAt(x!, z!) : field.surfaceAt(x!, z!);
      return [x!, y, z!] as const;
    });
    const flip = ((Math.round(x0 / s) + Math.round(z0 / s)) & 1) === 0;
    const tris = flip ? [0, 2, 1, 1, 2, 3] : [0, 2, 3, 0, 3, 1];
    for (const t of tris) {
      const v = p[t]!;
      pos.push(v[0], v[1], v[2]);
      if (inner) uv.push(v[0] / W, 1 - v[2] / H);
      if (cols && c) {
        const col = c[t]!;
        cols.push(col.r, col.g, col.b);
      }
    }
  };
  for (let z = 0; z < H; z += STEP) for (let x = 0; x < W; x += STEP) quad(x, z, STEP, true);
  const innerGeo = new THREE.BufferGeometry();
  innerGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  innerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  innerGeo.computeVertexNormals();
  const innerMesh = new THREE.Mesh(innerGeo, groundMaterial(land, tex));
  innerMesh.receiveShadow = true;
  innerMesh.castShadow = true;
  innerMesh.name = 'ground';
  group.add(innerMesh);
  // Outskirts: step 1 near the map, 2 further out.
  pos.length = 0;
  const cols: number[] = [];
  const M = MARGIN;
  for (let z = -M; z < H + M; z += 1)
    for (let x = -M; x < W + M; x += 1) {
      if (x >= 0 && z >= 0 && x < W && z < H) continue;
      const corners = [
        [x, z],
        [x + 1, z],
        [x, z + 1],
        [x + 1, z + 1],
      ].map(([cx, cz]) => baseColour(land, field.codeAt(x + 0.5, z + 0.5), cx!, cz!, field.seed));
      quad(x, z, 1, false, cols, corners);
    }
  const outerGeo = new THREE.BufferGeometry();
  outerGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  outerGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  outerGeo.computeVertexNormals();
  const outerMesh = new THREE.Mesh(outerGeo, groundMaterial(land, null));
  outerMesh.receiveShadow = true;
  outerMesh.castShadow = true;
  outerMesh.name = 'outskirts';
  group.add(outerMesh);
  // Water: a gently waving faceted sheet over every bed (and the sea).
  const span = W + 2 * M;
  const waterGeo = new THREE.PlaneGeometry(
    span,
    H + 2 * M,
    Math.round(span / 1.5),
    Math.round((H + 2 * M) / 1.5),
  ).toNonIndexed();
  waterGeo.rotateX(-Math.PI / 2);
  waterGeo.translate(W / 2, WATER_LEVEL, H / 2);
  const waterUniforms = { uTime: { value: 0 } };
  const waterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(land.palette.water),
    roughness: 0.25,
    metalness: 0.05,
    transparent: true,
    opacity: 0.82,
    flatShading: true,
  });
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vec4 dzW = modelMatrix * vec4(transformed, 1.0);
  transformed.y += sin(dzW.x * 1.1 + uTime * 1.2) * 0.035 + cos(dzW.z * 0.9 - uTime * 0.9) * 0.035;`,
      );
  };
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.name = 'water';
  water.receiveShadow = true;
  group.add(water);
  return {
    group,
    water,
    field,
    repaint(next) {
      paintTown(field, template, next, canvas);
      tex.needsUpdate = true;
    },
    update(time) {
      waterUniforms.uTime.value = time;
    },
    dispose() {
      innerGeo.dispose();
      outerGeo.dispose();
      waterGeo.dispose();
      tex.dispose();
      (innerMesh.material as THREE.Material).dispose();
      (outerMesh.material as THREE.Material).dispose();
      waterMat.dispose();
    },
  };
}
