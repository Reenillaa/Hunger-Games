import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { MountRenderer } from './game/renderer.ts';
import { SaveRepository } from './persistence/saveRepository.ts';
import { App } from './ui/App.tsx';
import { installAudioUnlock, setMusicEnabled, setVolume } from './platform/audio.ts';
import { applySettingsToDocument, getSettings, onSettingsChange } from './platform/settings.ts';
import type { AppServices } from './ui/services.ts';
import { ServicesContext } from './ui/services.ts';
import '@fontsource-variable/cinzel';
import '@fontsource-variable/inter';
import '@fontsource-variable/oswald';
import './ui/theme/tokens.css';
import './ui/theme/base.css';

// The built game is running (index.html's fallback notice stays hidden).
(window as unknown as { __diezmoStarted?: boolean }).__diezmoStarted = true;
try {
  sessionStorage.removeItem('diezmo-rescue');
} catch {
  // Private mode without storage: nothing to reset.
}

/** Composition root: the only module that wires ui, render and persistence together. */

// The engine bundle is loaded on demand, so the menu is interactive before Phaser downloads.
const mountRenderer: MountRenderer = async (parent, session) => {
  const { mountRenderer: mount } = await import('./render/createRenderer.ts');
  return mount(parent, session);
};

async function boot(): Promise<void> {
  applySettingsToDocument();
  installAudioUnlock();
  const settings = getSettings();
  setVolume(settings.volume, settings.muted);
  setMusicEnabled(settings.music);
  onSettingsChange((s) => {
    setVolume(s.volume, s.muted);
    setMusicEnabled(s.music);
  });
  const repository = await SaveRepository.open().catch((error: unknown) => {
    console.warn('Saving disabled:', error);
    return null;
  });
  const services: AppServices = {
    repository,
    mountRenderer,
    debug: new URLSearchParams(window.location.search).has('debug'),
  };
  const root = document.getElementById('root');
  if (!root) throw new Error('#root missing');
  createRoot(root).render(
    <StrictMode>
      <ServicesContext.Provider value={services}>
        <App />
      </ServicesContext.Provider>
    </StrictMode>,
  );
}

void boot();
