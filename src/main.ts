import { Game } from './app/game';
import { loadStoredQuality, parseQuality, resolveTouchMode } from './core/visual-quality';
import { resolveStageId } from './core/config';
import { hashSeed } from './core/rng';

function parseSeed(search: string): number {
  const raw = new URLSearchParams(search).get('seed');
  if (raw === null || raw === '') return hashSeed(`${Date.now()}:${Math.floor(Math.random() * 1e9)}`);
  const n = Number(raw);
  if (Number.isFinite(n)) return n >>> 0;
  return hashSeed(raw);
}

function boot(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui');
  if (!canvas || !uiRoot) throw new Error('Hamster Ball: missing canvas or #ui root');

  const search = window.location.search;
  const params = new URLSearchParams(search);
  const qa = params.get('qa') === '1';
  const rawScale = Number(params.get('scale'));
  const qaScale = qa && Number.isFinite(rawScale) && rawScale > 0 ? Math.min(1, Math.max(0.25, rawScale)) : 1;
  const dev = import.meta.env.DEV;
  const touchMode = resolveTouchMode(search);
  const qualityLevel = parseQuality(search, touchMode, loadStoredQuality());
  const seed = parseSeed(search);
  const rawStage = params.get('stage');
  // `?stage=<id>` boots straight into that stage; unknown ids fall back.
  const bootStage = rawStage !== null ? resolveStageId(rawStage) : null;

  const game = new Game({
    canvas,
    uiRoot,
    seed,
    bootStage,
    qualityLevel,
    touchMode,
    qa,
    qaScale,
    dev,
  });

  if (dev || qa) {
    game.installDebugHooks();
  }

  game.start();
}

function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const register = (): void => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Offline play is optional; the game still runs without the worker.
    });
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}

boot();
registerServiceWorker();
