/**
 * Copies the Kenney models the 3D world uses (src/render3d/catalog.ts) into
 * public/assets/models3d/<kit>/, with each kit's shared colour map. Run after changing the
 * catalogue: `node tools/art/pack_models3d.ts`.
 */
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { allModelPaths } from '../../src/render3d/catalog.ts';

const KITS: Record<string, string> = {
  nature: 'kenney_nature-kit',
  town: 'kenney_fantasy-town-kit',
  survival: 'kenney_survival-kit',
  graveyard: 'kenney_graveyard-kit',
  train: 'kenney_train-kit',
  shop: 'kenney_mini-shop',
  suburban: 'kenney_city-kit-suburban',
  industrial: 'kenney_city-kit-industrial',
  commercial: 'kenney_city-kit-commercial',
  characters: 'kenney_mini-characters',
};
const out = 'public/assets/models3d';
rmSync(out, { recursive: true, force: true });
const kits = new Set<string>();
let missing = 0;
for (const path of allModelPaths()) {
  const [kit, name] = path.split('/') as [string, string];
  const src = join('assets/models', KITS[kit]!, 'glb', `${name}.glb`);
  if (!existsSync(src)) {
    console.error('missing', src);
    missing++;
    continue;
  }
  const dst = join(out, kit, `${name}.glb`);
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
  kits.add(kit);
}
for (const kit of kits) {
  const tex = join('assets/models', KITS[kit]!, 'glb', 'Textures', 'colormap.png');
  if (!existsSync(tex)) continue;
  mkdirSync(join(out, kit, 'Textures'), { recursive: true });
  copyFileSync(tex, join(out, kit, 'Textures', 'colormap.png'));
}
console.log(`${allModelPaths().length} models, ${kits.size} kits, ${missing} missing`);
if (missing) process.exit(1);
