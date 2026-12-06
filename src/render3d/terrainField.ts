import type { DistrictTemplate, TerrainCode } from '../core/index.ts';
import type { Landform } from '../content/landforms.ts';

/**
 * The 3D ground as numbers (no three.js here, so it is testable): the district's height field,
 * extended MARGIN cells beyond the map so the land goes on to the horizon (DECISIONS I-85).
 *
 * World units are cells: cell (i, j) covers x ∈ [i, i + 1], z ∈ [j, j + 1]; y is up. Everything
 * the town uses (grass, earth, roads, plaza, rails, fields) is a gentle swell; rock rises into
 * mountains, woods roll into hills, water sinks into a bed. Deterministic for a template.
 */
export const MARGIN = 40;
/** The water surface. */
export const WATER_LEVEL = -0.22;

const FLOOR: ReadonlySet<string> = new Set(['g', 'd', 'p', 'r', 't', 'c']);

function hash(i: number, j: number, seed: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, seed);
  const b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed);
  const d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Fractal noise in [0, 1). */
export function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += noise(x * f, y * f, seed + o * 101) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class TerrainField {
  readonly width: number;
  readonly height: number;
  /** Extended grid size (map + margin on every side). */
  readonly ew: number;
  readonly eh: number;
  private readonly codes: string[];
  private readonly cellH: Float32Array;
  private readonly corners: Float32Array;
  readonly land: Landform;
  readonly seed: number;
  /** Highest point (for the snow line and the camera). */
  readonly peak: number;

  constructor(template: DistrictTemplate, land: Landform, roads: Iterable<number> = []) {
    const W = template.width;
    const H = template.height;
    this.width = W;
    this.height = H;
    this.land = land;
    let seed = 17;
    for (const ch of template.id) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
    this.seed = seed >>> 8;
    const M = MARGIN;
    const EW = W + 2 * M;
    const EH = H + 2 * M;
    this.ew = EW;
    this.eh = EH;
    const extra = new Set(roads);
    // Codes over the extended grid: inside, the template; outside, the edge carried on (rivers,
    // roads and rails run off the map) and the open country turned into fields and woods.
    this.codes = new Array<string>(EW * EH);
    for (let ey = 0; ey < EH; ey++)
      for (let ex = 0; ex < EW; ex++) {
        const x = ex - M;
        const y = ey - M;
        const cx = Math.max(0, Math.min(W - 1, x));
        const cy = Math.max(0, Math.min(H - 1, y));
        let c = template.terrain[cy]?.[cx] ?? 'g';
        if (x === cx && y === cy && extra.has(cy * W + cx) && FLOOR.has(c)) c = 'r';
        if (x !== cx || y !== cy) {
          const out = Math.max(cx - x, x - cx, cy - y, y - cy);
          if (c === 'r' || c === 't') {
            // Roads and rails go on a while, then fade into the country.
            if (out > 18) c = 'g';
          } else if (c === 'b') c = 'w';
          else if (FLOOR.has(c) || c === 's') c = 'g';
          if (c === 'g' || c === 'f') {
            const n = fbm(x * 0.07, y * 0.07, this.seed + 7);
            const fields = fbm(x * 0.05, y * 0.05, this.seed + 9);
            c = n < land.woods ? 'f' : fields < land.fields ? 'c' : 'g';
          }
        }
        this.codes[ey * EW + ex] = c;
      }
    // Distance (4-neighbour steps, capped) from each cell to a cell of another kind.
    const dist = new Float32Array(EW * EH).fill(99);
    const queue: number[] = [];
    const kind = (c: string) =>
      c === 'R' || c === 'v' ? 'R' : c === 'f' ? 'f' : c === 'w' || c === 'b' ? 'w' : 'g';
    for (let ey = 0; ey < EH; ey++)
      for (let ex = 0; ex < EW; ex++) {
        const k = kind(this.codes[ey * EW + ex]!);
        if (k === 'g') {
          dist[ey * EW + ex] = 0;
          queue.push(ey * EW + ex);
          continue;
        }
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = ex + dx;
          const ny = ey + dy;
          if (nx < 0 || ny < 0 || nx >= EW || ny >= EH) continue;
          if (kind(this.codes[ny * EW + nx]!) !== k) {
            dist[ey * EW + ex] = 1;
            queue.push(ey * EW + ex);
            break;
          }
        }
      }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q]!;
      const ex = i % EW;
      const ey = (i - ex) / EW;
      const k = kind(this.codes[i]!);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = ex + dx;
        const ny = ey + dy;
        if (nx < 0 || ny < 0 || nx >= EW || ny >= EH) continue;
        const j = ny * EW + nx;
        if (kind(this.codes[j]!) !== k || k === 'g') continue;
        if (dist[j]! > dist[i]! + 1) {
          dist[j] = dist[i]! + 1;
          queue.push(j);
        }
      }
    }
    this.cellH = new Float32Array(EW * EH);
    let peak = 0;
    for (let ey = 0; ey < EH; ey++)
      for (let ex = 0; ex < EW; ex++) {
        const i = ey * EW + ex;
        const x = ex - M + 0.5;
        const y = ey - M + 0.5;
        const c = this.codes[i]!;
        const d = dist[i]!;
        const floor = this.floorAt(x, y);
        // Beyond the map: hills and ranges frame the horizon.
        const out = Math.max(-x, x - W, -y, y - H, 0);
        const ring =
          land.outskirts *
          smooth(3, 30, out) *
          (0.45 + fbm(x * 0.045, y * 0.045, this.seed + 3) * 1.1);
        let h: number;
        if (c === 'R' || c === 'v') {
          const scale = c === 'v' ? 0.35 : 1;
          const rise = land.mountain * scale * (1 - Math.exp(-d / 1.7));
          const rough =
            land.rugged * (fbm(x * 0.18, y * 0.18, this.seed + 1) - 0.5) * 2 * Math.min(1, d / 2);
          const crest = Math.max(0, d - 5) * 0.35 * fbm(x * 0.06, y * 0.06, this.seed + 2);
          h = floor + Math.max(0.6, rise + rough + crest) + ring;
        } else if (c === 'f') {
          const swell = smooth(1, 6, d);
          h = floor + land.hills * swell * (0.35 + fbm(x * 0.09, y * 0.09, this.seed + 5)) + ring;
        } else if (c === 'w') {
          const open = land.sea ? Math.min(d, 12) * 0.32 : Math.min(d, 6) * 0.07;
          h = floor - 0.62 - open;
        } else if (c === 's') {
          h = floor + 0.18 + fbm(x * 0.5, y * 0.5, this.seed + 6) * 0.25;
        } else {
          h = floor + ring;
        }
        this.cellH[i] = h;
        peak = Math.max(peak, h);
      }
    this.peak = peak;
    // Corner heights: a corner touching the town floor takes the floor's height, so the town
    // is level and the slopes and banks happen inside the rock, wood and water cells.
    this.corners = new Float32Array((EW + 1) * (EH + 1));
    for (let j = 0; j <= EH; j++)
      for (let i = 0; i <= EW; i++) {
        let sum = 0;
        let n = 0;
        let fsum = 0;
        let fn = 0;
        for (const [ex, ey] of [
          [i - 1, j - 1],
          [i, j - 1],
          [i - 1, j],
          [i, j],
        ] as const) {
          if (ex < 0 || ey < 0 || ex >= EW || ey >= EH) continue;
          const v = this.cellH[ey * EW + ex]!;
          sum += v;
          n++;
          const c = this.codes[ey * EW + ex]!;
          if (FLOOR.has(c)) {
            fsum += v;
            fn++;
          }
        }
        this.corners[j * (EW + 1) + i] = fn > 0 ? fsum / fn : n > 0 ? sum / n : 0;
      }
  }

  /** The gentle swell of the open ground (no rock, wood or water). */
  floorAt(x: number, y: number): number {
    const l = this.land;
    return l.floor * (fbm(x * 0.045, y * 0.045, this.seed + 11, 3) - 0.5) * 2;
  }

  /** Terrain code at a world point (extended map). */
  codeAt(x: number, z: number): TerrainCode | string {
    const ex = Math.floor(x) + MARGIN;
    const ey = Math.floor(z) + MARGIN;
    if (ex < 0 || ey < 0 || ex >= this.ew || ey >= this.eh) return 'g';
    return this.codes[ey * this.ew + ex]!;
  }

  /** Smooth surface height at a world point (bilinear over the corners). */
  heightAt(x: number, z: number): number {
    const u = Math.min(this.ew, Math.max(0, x + MARGIN));
    const v = Math.min(this.eh, Math.max(0, z + MARGIN));
    const i = Math.min(this.ew - 1, Math.floor(u));
    const j = Math.min(this.eh - 1, Math.floor(v));
    const fx = u - i;
    const fy = v - j;
    const W1 = this.ew + 1;
    const a = this.corners[j * W1 + i]!;
    const b = this.corners[j * W1 + i + 1]!;
    const c = this.corners[(j + 1) * W1 + i]!;
    const d = this.corners[(j + 1) * W1 + i + 1]!;
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }

  /** Height with the facets' small jitter (rock and hills only; the town stays smooth). */
  surfaceAt(x: number, z: number): number {
    const base = this.heightAt(x, z);
    const c = this.codeAt(x, z);
    if (FLOOR.has(c)) return base;
    const amp = c === 'R' || c === 'v' ? 0.22 : c === 'w' ? 0.05 : 0.08;
    return base + (hash(Math.round(x * 2), Math.round(z * 2), this.seed + 13) - 0.5) * amp;
  }

  /** Lowest ground under a footprint (where a building stands). */
  baseOf(x: number, y: number, w: number, d: number): number {
    let low = Infinity;
    for (let j = 0; j <= d; j++)
      for (let i = 0; i <= w; i++) low = Math.min(low, this.heightAt(x + i, y + j));
    return low;
  }

  /** True inside the playable map. */
  inside(x: number, z: number): boolean {
    return x >= 0 && z >= 0 && x < this.width && z < this.height;
  }
}
