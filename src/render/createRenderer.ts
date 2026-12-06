import * as Phaser from 'phaser';
import type { PhaseKind } from '../core/index.ts';
import type { GameSession } from '../game/session.ts';
import type { RendererHandle } from '../game/renderer.ts';
import { PALETTE } from './palette.ts';
import { ARENA_SCENE, ArenaScene } from './scenes/ArenaScene.ts';
import { DISTRICT_SCENE, DistrictScene } from './scenes/DistrictScene.ts';
import { PHASE_SCENE, PhaseScene } from './scenes/PhaseScene.ts';
import { District3D } from '../render3d/district3d.ts';

/** The 3D district (DECISIONS I-84), opt-in with `?engine=3d` while it is being built. */
function want3d(): boolean {
  if (new URLSearchParams(window.location.search).get('engine') !== '3d') return false;
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Creates the Phaser game inside `parent` and keeps the active scene in sync with the session phase. */
/**
 * Development aid: `window.__game` is the live game (React's dev double-mount can create and
 * destroy one in between), for inspecting scenes from the console. Never in production builds.
 */
const liveGames: Phaser.Game[] = [];
if (import.meta.env.DEV)
  Object.defineProperty(window, '__game', { configurable: true, get: () => liveGames.at(-1) });

export function mountRenderer(parent: HTMLElement, session: GameSession): RendererHandle {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: PALETTE.coal,
    banner: false,
    scale: {
      mode: Phaser.Scale.RESIZE,
      width: parent.clientWidth || 800,
      height: parent.clientHeight || 600,
    },
    input: { activePointers: 3 },
    maxLights: 16,
    audio: { noAudio: true },
    scene: [new DistrictScene(session), new PhaseScene(), new ArenaScene(session)],
  });
  if (import.meta.env.DEV) liveGames.push(game);

  // Simulation time is real time: use raw timestamps, not Phaser's smoothed/capped delta,
  // so a slow device renders fewer frames but the in-game clock keeps the same pace.
  let last: number | null = null;
  game.events.on(Phaser.Core.Events.STEP, (time: number) => {
    if (last !== null) session.update(Math.min(time - last, 1000));
    last = time;
  });

  const district3d = want3d() ? new District3D(parent, session) : null;
  if (import.meta.env.DEV && district3d)
    Object.defineProperty(window, '__d3', { configurable: true, get: () => district3d });

  let current: PhaseKind | null = null;
  const sync = () => {
    const kind = session.getState().phase.kind;
    if (kind === current) return;
    current = kind;
    const scenes = game.scene;
    const in3d = !!district3d && (kind === 'district' || kind === 'selection');
    // The 3D district has its own canvas and loop; Phaser sleeps meanwhile.
    game.canvas.style.visibility = in3d ? 'hidden' : 'visible';
    if (in3d) {
      if (scenes.isActive(DISTRICT_SCENE)) scenes.stop(DISTRICT_SCENE);
      if (scenes.isActive(PHASE_SCENE)) scenes.stop(PHASE_SCENE);
      if (scenes.isActive(ARENA_SCENE)) scenes.stop(ARENA_SCENE);
      game.loop.sleep();
      district3d.show();
      return;
    }
    district3d?.hide();
    if (!game.loop.running) {
      game.loop.wake();
      last = null;
    }
    // The Criba happens in the district's own plaza.
    if (kind === 'district' || kind === 'selection') {
      if (scenes.isActive(PHASE_SCENE)) scenes.stop(PHASE_SCENE);
      if (scenes.isActive(ARENA_SCENE)) scenes.stop(ARENA_SCENE);
      if (scenes.isSleeping(DISTRICT_SCENE)) scenes.wake(DISTRICT_SCENE);
      else if (!scenes.isActive(DISTRICT_SCENE)) scenes.start(DISTRICT_SCENE);
    } else if (kind === 'arena') {
      if (scenes.isActive(DISTRICT_SCENE)) scenes.sleep(DISTRICT_SCENE);
      scenes.stop(PHASE_SCENE);
      scenes.start(ARENA_SCENE);
    } else {
      if (scenes.isActive(DISTRICT_SCENE)) scenes.sleep(DISTRICT_SCENE);
      scenes.stop(ARENA_SCENE);
      scenes.stop(PHASE_SCENE);
      scenes.start(PHASE_SCENE, { kind });
    }
  };

  const start = () => {
    // Scenes listed in config autostart the first one; normalise to the session phase.
    current = null;
    if (session.getState().phase.kind !== 'district' || district3d) game.scene.stop(DISTRICT_SCENE);
    sync();
  };
  if (game.isBooted) start();
  else game.events.once(Phaser.Core.Events.READY, start);

  const offPhase = session.events.on('phase/changed', sync);

  return {
    destroy() {
      offPhase();
      district3d?.destroy();
      liveGames.splice(liveGames.indexOf(game) >>> 0, 1);
      game.destroy(true);
    },
  };
}
