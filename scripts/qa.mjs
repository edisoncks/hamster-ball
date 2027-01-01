#!/usr/bin/env node
/**
 * Hamster Ball browser QA.
 *
 * Serves the built game with `vite preview`, drives it with Playwright and
 * saves screenshots into docs/qa/. Fails on any console error, page error,
 * failed request or any request that is not to the local preview server.
 *
 * Usage: npm run build && npm run qa
 *   node scripts/qa.mjs --only=desktop-high,language   # run selected flows (substring match)
 *   HB_QA_SOFTWARE=1 node scripts/qa.mjs               # allow SwiftShader (no GPU flags)
 *   HB_QA_SCALE=0.5 node scripts/qa.mjs                # QA-only WebGL buffer scale (default 0.5)
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'docs', 'qa');
const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}`;
const STAGES = ['pantry-press', 'counter-push', 'sunflower-spin'];
const PKG_VERSION = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const QA_GL_ARGS = ['--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
const QA_SOFTWARE = process.env.HB_QA_SOFTWARE === '1';
const QA_SCALE = (() => {
  const n = Number(process.env.HB_QA_SCALE);
  return Number.isFinite(n) && n > 0 ? Math.min(1, Math.max(0.25, n)) : 0.5;
})();
const QA_SCALE_PARAM = `&scale=${QA_SCALE}`;

mkdirSync(SHOTS, { recursive: true });

if (!existsSync(path.join(ROOT, 'dist', 'index.html'))) {
  console.error('dist/index.html is missing. Run `npm run build` first.');
  process.exit(1);
}

// ---------------------------------------------------------------- reporting
const results = [];
const errors = [];
const badRequests = [];
const screenshots = [];

function check(condition, label) {
  results.push({ ok: !!condition, label });
  if (condition) console.log(`  ok   ${label}`);
  else console.error(`  FAIL ${label}`);
}

// ---------------------------------------------------------------- server
let server = null;
async function startServer() {
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  server = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => (log += d.toString()));
  server.stderr.on('data', (d) => (log += d.toString()));
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(BASE + '/', { signal: AbortSignal.timeout(1000) });
      if (res.ok) return;
    } catch {
      /* not ready yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`preview server did not start:\n${log}`);
}
function stopServer() {
  if (server) {
    server.kill('SIGTERM');
    server = null;
  }
}

// ---------------------------------------------------------------- page helpers
async function newPage(browser, label, viewport = { width: 1280, height: 720 }, extra = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...extra });
  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`[${label}] console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`[${label}] pageerror: ${err.message}`));
  page.on('requestfailed', (req) => {
    errors.push(`[${label}] request failed: ${req.url()} (${req.failure()?.errorText ?? 'unknown'})`);
  });
  page.on('request', (req) => {
    const url = req.url();
    const local = url.startsWith(BASE) || url.startsWith('data:') || url.startsWith('blob:');
    if (!local) badRequests.push(`[${label}] ${url}`);
  });
  return { context, page };
}

async function shot(page, name) {
  // QA pages render the 3D canvas at a reduced scale while logic runs; restore full resolution for screenshots.
  const prevScale = await page.evaluate(() => {
    const d = window.__hamsterBall;
    return d && typeof d.setRenderScale === 'function' ? d.setRenderScale(1) : null;
  });
  if (prevScale !== null) {
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  }
  await page.screenshot({ path: path.join(SHOTS, name) });
  screenshots.push(name);
  if (prevScale !== null) {
    await page.evaluate((scale) => window.__hamsterBall?.setRenderScale?.(scale), prevScale);
  }
}

async function waitGame(page) {
  await page.waitForFunction(() => !!window.__hamsterBall && typeof window.__hamsterBall.getDebugState === 'function', null, {
    timeout: 15000,
  });
}

async function getState(page) {
  return page.evaluate(() => window.__hamsterBall.getDebugState());
}

async function waitScreen(page, screen, timeout = 10000) {
  await page.waitForFunction((s) => window.__hamsterBall?.getDebugState().screen === s, screen, { timeout });
}

async function skipCountdown(page) {
  await page.evaluate(() => window.__hamsterBall.skipCountdown());
  await waitScreen(page, 'playing', 4000);
}

async function fastForward(page, seconds) {
  return page.evaluate((s) => window.__hamsterBall.fastForward(s), seconds);
}

async function fastForwardUntil(page, predicate, maxSeconds = 3, step = 0.05, arg = null) {
  return page.evaluate(
    ({ src, maxSeconds: max, stride, argument }) => {
      const pred = new Function('state', 'arg', 'return (' + src + ')(state, arg)');
      const d = window.__hamsterBall;
      const steps = Math.ceil(max / stride);
      for (let i = 0; i < steps; i++) {
        if (pred(d.getDebugState(), argument)) return true;
        if (!d.fastForward(stride)) break;
      }
      return pred(d.getDebugState(), argument);
    },
    { src: predicate.toString(), maxSeconds, stride: step, argument: arg },
  );
}

async function webglBackend(browser) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return { ok: false, renderer: 'unavailable' };
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        ok: true,
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      };
    });
  } finally {
    await page.close();
  }
}

async function canvasVariance(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('game-canvas');
    const w = 160;
    const h = 90;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(canvas, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    let sum2 = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += lum;
      sum2 += lum * lum;
      n++;
    }
    const mean = sum / n;
    return { mean, variance: sum2 / n - mean * mean };
  });
}

async function ensureReady(page, ids) {
  await page.waitForFunction(
    (list) => {
      const st = window.__hamsterBall.getDebugState();
      return list.every((id) => st.balls[id].alive && !st.balls[id].invulnerable);
    },
    ids,
    { timeout: 8000 },
  );
}

async function fastForwardToMatchResults(page) {
  const deadline = Date.now() + 90000;
  let advanced = false;
  while (Date.now() < deadline) {
    const st = await getState(page);
    if (st.screen === 'matchResults') return;
    if (st.screen === 'playing') {
      await page.evaluate(() => {
        const d = window.__hamsterBall;
        d.setTime(0.05);
        d.fastForward(0.1);
      });
      await page.waitForTimeout(60);
    } else if (st.screen === 'countdown') {
      await skipCountdown(page);
    } else if (st.screen === 'stageIntro') {
      if (advanced) await page.waitForTimeout(120);
      await page.keyboard.press('KeyX');
      advanced = false;
      await waitScreen(page, 'countdown', 3000).catch(() => {});
    } else if (st.screen === 'roundResults') {
      await page.waitForTimeout(100);
      await page.keyboard.press('Space');
      advanced = true;
      await page.waitForTimeout(160);
    } else {
      await page.waitForTimeout(100);
    }
  }
  throw new Error('fast-forward to match results timed out');
}

// ---------------------------------------------------------------- desktop flow
async function desktopRun(browser, quality, full) {
  console.log(`\n=== Desktop flow (${quality}) ===`);
  const { context, page } = await newPage(browser, `desktop-${quality}`);
  // deterministic Fullscreen API stub for headless Chromium
  await page.addInitScript(() => {
    let fsEl = null;
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    Object.defineProperty(document, 'fullscreenElement', { get: () => fsEl, configurable: true });
    Element.prototype.requestFullscreen = function () {
      fsEl = this;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
    Document.prototype.exitFullscreen = function () {
      fsEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
  });
  await page.goto(`${BASE}/?qa=1&seed=42&quality=${quality}${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(800);

  // Open Graph / link-preview metadata (WhatsApp, X, etc.)
  const og = await page.evaluate(() => ({
    title: document.querySelector('meta[property="og:title"]')?.getAttribute('content') ?? '',
    description: document.querySelector('meta[property="og:description"]')?.getAttribute('content') ?? '',
    image: document.querySelector('meta[property="og:image"]')?.getAttribute('content') ?? '',
    url: document.querySelector('meta[property="og:url"]')?.getAttribute('content') ?? '',
  }));
  check(og.title === 'Hamster Ball' && og.description.length > 20, 'Open Graph title and description are set');
  check(
    /^https:\/\/.+\/$/.test(og.url) && /^https:\/\/.+\.jpg$/.test(og.image),
    'Open Graph url and image are absolute HTTPS URLs',
  );
  const ogImage = await page.evaluate(async () => {
    const r = await fetch('./og-image.jpg');
    const blob = await r.blob();
    return { ok: r.ok, type: r.headers.get('content-type') ?? '', bytes: blob.size };
  });
  check(
    ogImage.ok && ogImage.type.startsWith('image/jpeg') && ogImage.bytes > 20000 && ogImage.bytes < 600000,
    `og-image.jpg is served and small enough for chat previews (${ogImage.bytes} bytes)`,
  );

  // title
  const titleText = await page.textContent('.game-title');
  check(titleText && titleText.includes('HAMSTER') && titleText.includes('BALL'), 'title shows the game name');
  const enTagline = ((await page.locator('.tagline').textContent()) ?? '').trim();
  const enTabTitle = await page.title();
  check(
    enTabTitle === 'Hamster Ball' && enTagline === 'A cosy rolling sumo brawl for four hamsters',
    `English tab title and four-hamster tagline are shown (${enTabTitle} · ${enTagline})`,
  );
  let v = await canvasVariance(page);
  check(v.variance > 25 && v.mean > 20, `title canvas is not blank (mean ${v.mean.toFixed(0)}, var ${v.variance.toFixed(0)})`);
  await shot(page, `title-${quality}.png`);

  // title menu keeps only the three main actions
  const titleButtons = (await page.locator('.title-screen .menu-buttons .btn').allTextContents()).map((t) => t.trim());
  check(titleButtons.join(',') === 'START MATCH,HELP,OPTIONS', `title menu has 3 buttons (${titleButtons.join(', ')})`);
  const legendCopy = ((await page.locator('.title-screen .legend').textContent()) ?? '').replace(/\s+/g, ' ');
  check(
    legendCopy.includes('Fullscreen') && !legendCopy.includes('FPS'),
    'title legend maps F to Fullscreen instead of the FPS counter',
  );

  // options panel: difficulty segments, sound, FPS, fullscreen, install entry
  await page.getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await page.waitForTimeout(180);
  check(await page.locator('.options-overlay').isVisible(), 'OPTIONS opens the options panel');
  const pageName0 = ((await page.textContent('.page-current')) ?? '').trim();
  check(
    pageName0 === 'Gameplay' && (await page.locator('.options-overlay .page-arrow').count()) === 2,
    `options panel opens on Gameplay with prev/next arrows (${pageName0})`,
  );
  check(
    (((await page.textContent('.options-overlay .value-btn')) ?? '').includes('Auto (English)')),
    'language selector defaults to Auto (English)',
  );
  const segCount = await page.locator('.options-overlay .seg-btn[data-difficulty]').count();
  const activeDiff = (await page.locator('.options-overlay .seg-btn[data-difficulty].on').textContent()) ?? '';
  check(segCount === 3 && activeDiff === 'NORMAL', `options panel shows 3 difficulty segments with NORMAL active (${activeDiff})`);
  const installBtn = page.locator('.options-overlay .btn.install');
  check(await installBtn.isHidden(), 'INSTALL APP stays hidden when the browser offers no install prompt');

  // difficulty selection + persistence (the first click also unlocks audio)
  const diffBefore = await page.evaluate(() => localStorage.getItem('hamster-ball-difficulty'));
  const hardBtn = page.locator('.options-overlay .seg-btn', { hasText: 'HARD' });
  await hardBtn.click();
  await page.waitForTimeout(350);
  const audioTitle = (await getState(page)).audio;
  check(audioTitle.state === 'running' && audioTitle.song === 'title', `first click unlocks audio and starts the title theme (${audioTitle.state}, ${audioTitle.song})`);
  const notesBefore = audioTitle.notesScheduled;
  await page.waitForTimeout(500);
  const audioTitle2 = (await getState(page)).audio;
  check(audioTitle2.notesScheduled > notesBefore, 'title theme keeps scheduling notes');
  const storedDiff = await page.evaluate(() => localStorage.getItem('hamster-ball-difficulty'));
  check(
    storedDiff === 'HARD' && (await hardBtn.getAttribute('aria-pressed')) === 'true',
    `difficulty selected and persisted (${diffBefore} -> ${storedDiff})`,
  );
  const normalBtn = page.locator('.options-overlay .seg-btn', { hasText: 'NORMAL' });
  await normalBtn.click();
  check(
    (await page.evaluate(() => localStorage.getItem('hamster-ball-difficulty'))) === 'NORMAL' &&
      (await normalBtn.getAttribute('aria-pressed')) === 'true' &&
      (await hardBtn.getAttribute('aria-pressed')) === 'false',
    'difficulty segment switches back to NORMAL',
  );

  // switch to the Display & Audio page for quality, sound and FPS settings
  await page.getByRole('button', { name: 'Next options page' }).click();
  await page.waitForTimeout(140);
  const pageName1 = ((await page.textContent('.page-current')) ?? '').trim();
  const qualitySegs = await page.locator('.options-overlay .seg-btn[data-quality]').count();
  const activeQuality = (await page.locator('.options-overlay .seg-btn[data-quality].on').textContent()) ?? '';
  check(
    pageName1 === 'Display & Audio' &&
      qualitySegs === 2 &&
      activeQuality === quality.toUpperCase() &&
      (await page.locator('.options-overlay .seg-btn[data-quality]').first().isVisible()),
    `next page shows Display & Audio with 2 quality segments and ${quality.toUpperCase()} active (${activeQuality})`,
  );

  // sound selector + persistence
  const muteBefore = await page.evaluate(() => localStorage.getItem('hamster-ball-mute'));
  const soundOn = page.locator('.options-overlay .seg-btn[data-sound="on"]');
  const soundOff = page.locator('.options-overlay .seg-btn[data-sound="off"]');
  check(
    (await soundOn.getAttribute('aria-pressed')) === 'true' && (await soundOff.getAttribute('aria-pressed')) === 'false',
    'Sound selector starts with ON active',
  );
  await soundOff.click();
  const muteAfter = await page.evaluate(() => localStorage.getItem('hamster-ball-mute'));
  check(
    muteBefore !== muteAfter &&
      muteAfter === '1' &&
      (await soundOff.getAttribute('aria-pressed')) === 'true' &&
      (await soundOn.getAttribute('aria-pressed')) === 'false',
    `Sound OFF selected and persisted (${muteBefore} -> ${muteAfter})`,
  );
  await soundOn.click();
  check(
    (await soundOn.getAttribute('aria-pressed')) === 'true' &&
      (await soundOff.getAttribute('aria-pressed')) === 'false' &&
      (await page.evaluate(() => localStorage.getItem('hamster-ball-mute'))) === '0',
    'Sound selector returns to ON',
  );

  // Show FPS selector + persistence
  const fpsOn = page.locator('.options-overlay .seg-btn[data-fps="on"]');
  const fpsOff = page.locator('.options-overlay .seg-btn[data-fps="off"]');
  check(
    !(await page.locator('.fps-counter').isVisible()) && (await fpsOff.getAttribute('aria-pressed')) === 'true',
    'Show FPS selector starts with OFF active and counter hidden',
  );
  await fpsOn.click();
  await page.waitForTimeout(350);
  check(
    (await fpsOn.getAttribute('aria-pressed')) === 'true' && (await fpsOff.getAttribute('aria-pressed')) === 'false',
    'Show FPS selector switches to ON',
  );
  const fpsText = ((await page.textContent('.fps-counter')) ?? '').trim();
  check(
    (await page.locator('.fps-counter').isVisible()) && /^\d+ FPS$/.test(fpsText),
    `FPS counter shows a value (${fpsText})`,
  );
  check((await page.evaluate(() => localStorage.getItem('hamster-ball-fps'))) === '1', 'FPS setting persisted');
  await fpsOff.click();
  await page.waitForTimeout(180);
  check(
    !(await page.locator('.fps-counter').isVisible()) && (await fpsOff.getAttribute('aria-pressed')) === 'true',
    'Show FPS selector switches to OFF',
  );
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(220);
  check(
    !(await page.locator('.fps-counter').isVisible()) &&
      (await page.evaluate(() => !!document.fullscreenElement)) &&
      (await page.locator('.options-overlay').getByRole('button', { name: 'EXIT FULLSCREEN' }).isVisible()),
    'F enters fullscreen without changing the FPS counter',
  );
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(220);
  check(
    !(await page.locator('.fps-counter').isVisible()) &&
      (await page.evaluate(() => !document.fullscreenElement)) &&
      (await page.locator('.options-overlay').getByRole('button', { name: 'FULLSCREEN' }).isVisible()),
    'F leaves fullscreen and keeps the FPS counter hidden',
  );

  // close the options panel
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.waitForTimeout(180);
  check(
    !(await page.locator('.options-overlay').isVisible()) &&
      (await page.evaluate(() => window.__hamsterBall.getDebugState().screen)) === 'title',
    'DONE closes the options panel back to the title screen',
  );

  // match setup sheet (opened by START MATCH)
  await page.getByRole('button', { name: 'START MATCH', exact: true }).click();
  await page.waitForTimeout(180);
  check(await page.locator('.match-setup-overlay').isVisible(), 'START MATCH opens the Match Setup sheet');
  check(
    (await page.textContent('.rounds-value')) === '6' && (await page.textContent('.round-time-value')) === '60 s',
    'match setup defaults to 6 rounds and 60 s',
  );
  check((await page.locator('.arena-chip.on').count()) === 3, 'match setup defaults to all 3 arenas');
  await shot(page, `match-setup-${quality}.png`);
  await page.getByRole('button', { name: 'BACK' }).click();
  await page.waitForTimeout(160);
  check(
    !(await page.locator('.match-setup-overlay').isVisible()) && (await page.locator('.title-screen').isVisible()),
    'BACK closes Match Setup back to the title',
  );

  // start match -> stage intro -> countdown -> playing
  await page.getByRole('button', { name: 'START MATCH', exact: true }).click();
  await page.waitForTimeout(160);
  await page.getByRole('button', { name: 'PLAY' }).click();
  await waitScreen(page, 'stageIntro');
  await page.waitForTimeout(250);
  check(await page.locator('.stage-intro').isVisible(), 'stage intro overlay visible');
  check((await page.textContent('.intro-card')).includes('Pantry Press'), 'stage intro names the stage');
  await shot(page, `stage-intro-${quality}.png`);
  await page.waitForTimeout(1800);
  check(await page.locator('.stage-intro').isVisible(), 'stage intro stays up long enough to read');
  await page.keyboard.press('KeyX'); // any key skips
  await waitScreen(page, 'countdown');
  await page.waitForTimeout(350);
  check(await page.locator('.countdown-overlay').isVisible(), 'countdown overlay visible');
  await shot(page, `countdown-${quality}.png`);
  await skipCountdown(page);

  const timerText = await page.textContent('.timer');
  check(/^\d+$/.test((timerText ?? '').trim()), `HUD timer shows digits (${timerText})`);
  check((await page.locator('.score-card').count()) === 4, 'HUD shows 4 score cards');
  check((await page.textContent('.stage-chip')) === 'Pantry Press', 'HUD shows the stage name');
  check((await page.textContent('.round-chip'))?.includes('ROUND 1 / 6'), 'HUD shows round 1 of 6');
  const audioStage = (await getState(page)).audio;
  check(audioStage.state === 'running' && audioStage.song === 'pantry-press', `stage theme plays in the match (${audioStage.song})`);
  await page.waitForTimeout(500);
  const audioStage2 = (await getState(page)).audio;
  check(audioStage2.notesScheduled > audioStage.notesScheduled, 'stage theme keeps scheduling notes');
  await page.waitForTimeout(900);
  v = await canvasVariance(page);
  check(v.variance > 25, `gameplay canvas is not blank (var ${v.variance.toFixed(0)})`);

  // keyboard movement is camera-relative
  const s0 = await getState(page);
  const x0 = s0.balls[0].x;
  const z0 = s0.balls[0].z;
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(550);
  await page.keyboard.up('KeyA');
  const s1 = await getState(page);
  const dx = s1.balls[0].x - x0;
  const dz = s1.balls[0].z - z0;
  check(Math.hypot(dx, dz) > 0.5 && dx < 0, `A moves the player left (${dx.toFixed(2)}, ${dz.toFixed(2)})`);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(550);
  await page.keyboard.up('KeyW');
  const s2 = await getState(page);
  check(s2.balls[0].z < s1.balls[0].z, 'W moves the player up-screen (world -Z)');
  // dash
  await page.keyboard.press('Space');
  await page.waitForTimeout(120);
  const s3 = await getState(page);
  check(s3.balls[0].dashCooldown > 0.5, `Space dashes and starts the cooldown (${s3.balls[0].dashCooldown.toFixed(2)} s)`);
  await shot(page, `gameplay-${quality}.png`);

  // pause
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(180);
  check((await getState(page)).paused, 'P pauses the simulation');
  check(await page.locator('.pause-overlay').isVisible(), 'pause overlay visible');
  const pauseLabels = (await page.locator('.pause-buttons .btn').allTextContents()).map((t) => t.trim());
  check(pauseLabels.join(',') === 'RESUME,OPTIONS,QUIT TO TITLE', `pause menu has 3 buttons (${pauseLabels.join(', ')})`);
  await shot(page, `pause-${quality}.png`);
  await page.locator('.pause-buttons').getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await page.waitForTimeout(180);
  check(await page.locator('.options-overlay').isVisible(), 'pause OPTIONS opens the shared options panel');
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.waitForTimeout(150);
  check(
    !(await page.locator('.options-overlay').isVisible()) &&
      (await page.locator('.pause-overlay').isVisible()) &&
      (await getState(page)).paused,
    'DONE closes options back to the paused game',
  );
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(150);
  check(!(await getState(page)).paused, 'P resumes the simulation');

  // help
  await page.keyboard.press('KeyH');
  await page.waitForTimeout(180);
  check(await page.locator('.help-overlay').isVisible(), 'H opens the help overlay');
  const helpCopy = (await page.textContent('.help-panel')) ?? '';
  check(
    helpCopy.includes('Toggle fullscreen') && !helpCopy.includes('FPS counter'),
    'help panel lists F as fullscreen toggle instead of the FPS counter',
  );
  await shot(page, `help-${quality}.png`);
  await page.getByRole('button', { name: 'CLOSE' }).click();
  await page.waitForTimeout(150);
  check(!(await page.locator('.help-overlay').isVisible()), 'help closes');

  // round results
  await page.evaluate(() => window.__hamsterBall.setTime(0.05));
  await waitScreen(page, 'roundResults', 6000);
  await page.waitForTimeout(300);
  check((await page.locator('.round-results .result-row:not(.header)').count()) === 4, 'round results table has 4 rows');
  check(await page.locator('.next-arena').isVisible(), 'round results preview the next arena');
  await shot(page, `round-results-${quality}.png`);

  await fastForwardToMatchResults(page);
  await page.waitForTimeout(400);
  check(await page.locator('.match-results').isVisible(), 'match results overlay visible');
  const banner = (await page.textContent('.winner-banner')) ?? '';
  check(banner.includes('WINS') || banner.includes('DRAW'), `match results show a winner or draw (${banner.trim()})`);
  check((await page.locator('.match-results .result-row:not(.header)').count()) === 4, 'match results table has 4 rows');
  await shot(page, `match-results-${quality}.png`);

  if (full) {
    // TITLE button
    await page.getByRole('button', { name: 'TITLE' }).click();
    await waitScreen(page, 'title');
    check(await page.locator('.title-screen').isVisible(), 'TITLE button returns to the title screen');
    // play another match quickly, then REMATCH
    await page.getByRole('button', { name: 'START MATCH', exact: true }).click();
    await page.waitForTimeout(160);
    await page.getByRole('button', { name: 'PLAY' }).click();
    await waitScreen(page, 'stageIntro');
    await page.waitForTimeout(360);
    await page.keyboard.press('KeyX');
    await waitScreen(page, 'countdown', 3000);
    await skipCountdown(page);
    await fastForwardToMatchResults(page);
    await page.waitForTimeout(350);
    await page.getByRole('button', { name: 'REMATCH' }).click();
    await page.waitForTimeout(300);
    const rs = await getState(page);
    check(rs.screen === 'countdown' || rs.screen === 'stageIntro', `REMATCH starts a new match (${rs.screen})`);
    check(rs.scores.every((s) => s === 0), 'REMATCH resets all scores');
  }
  await context.close();
}

// ---------------------------------------------------------------- per-stage flow
async function stageHazardKO(page, stageId, quality) {
  // The player ball (id 0) has no AI input, so it stays where it is teleported.
  // A bot ball (id 1) is teleported in to touch it right before the hazard, so
  // the KO is credited and the credit window stays tight.
  let diedOk = false;
  let credited = false;
  for (let attempt = 0; attempt < 4 && !credited; attempt++) {
    await ensureReady(page, [0, 1]);

    // 1. wait for the right moment in the hazard cycle (before touching!)
    if (stageId === 'pantry-press') {
      await fastForwardUntil(
        page,
        (s) => {
          const local = s.playTick % 270;
          return local > 2 && local < 38;
        },
        5.2,
      );
    } else if (stageId === 'counter-push') {
      await fastForwardUntil(
        page,
        (s) => {
          const local = s.playTick % 300;
          return Math.floor(s.playTick / 300) % 2 === 0 && local > 2 && local < 22;
        },
        10.2,
      );
    }

    // 2. fresh touch in a quiet corner (balls overlap for a tick)
    await page.evaluate(() => {
      const d = window.__hamsterBall;
      d.teleport(0, -8, -8);
      d.teleport(1, -8, -7.0);
    });
    await page.waitForTimeout(130);
    const scoreBefore = (await getState(page)).scores[1];

    // 3. move the toucher away and place the victim in the hazard's path
    if (stageId === 'pantry-press') {
      await page.evaluate(() => {
        const d = window.__hamsterBall;
        const st = d.getDebugState();
        const cycle = Math.floor(st.playTick / 270);
        const zone = st.stage.schedule[cycle % st.stage.schedule.length];
        const centres = [
          [6.5, 0],
          [-3.25, 5.627],
          [-3.25, -5.627],
        ];
        d.teleport(1, 6, -6);
        d.teleport(0, centres[zone][0], centres[zone][1]);
      });
    } else if (stageId === 'counter-push') {
      await page.evaluate(() => {
        const d = window.__hamsterBall;
        d.teleport(1, 6, -6);
        d.teleport(0, 0, -10.5); // north lane: the punch launches it off the south rim
      });
    } else {
      await page.evaluate(() => {
        const d = window.__hamsterBall;
        const st = d.getDebugState();
        const t = (st.playTick + 16) / 60; // the arm reaches this spot in ~0.27 s
        const phi = 1.05 * t;
        d.teleport(1, 6, -6);
        d.teleport(0, Math.cos(phi) * 13.2, -Math.sin(phi) * 13.2); // inside arm reach (13.55) and near the rim
      });
    }

    const died = await fastForwardUntil(page, (s) => !s.balls[0].alive, 3.5);
    if (died) {
      diedOk = true;
      await page.waitForTimeout(140);
      const st = await getState(page);
      credited = st.scores[1] >= scoreBefore + 1;
      if (!credited) {
        await fastForwardUntil(page, (s) => s.balls[0].alive && !s.balls[0].invulnerable, 3.5);
      }
    }
  }
  if (!diedOk && stageId === 'sunflower-spin') {
    // fallback if the arm timing was unlucky: stage the sweeper elimination directly
    await page.evaluate(() => window.__hamsterBall.forceKO(0, 'sweep'));
    await page.waitForTimeout(150);
    diedOk = true;
  }
  check(diedOk, `hazard KO staged on ${stageId}`);
  check(credited, `hazard KO credits the last toucher on ${stageId}`);
  await shot(page, `hazard-${stageId}-${quality}.png`);
}

async function stageRun(browser, quality, stageId) {
  console.log(`\n=== Stage flow: ${stageId} (${quality}) ===`);
  const { context, page } = await newPage(browser, `stage-${stageId}-${quality}`);
  await page.goto(`${BASE}/?qa=1&seed=42&stage=${stageId}&quality=${quality}${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(page);
  await waitScreen(page, 'countdown', 5000);
  await skipCountdown(page);
  await fastForward(page, 0.8);
  await page.waitForTimeout(820);

  const s0 = await getState(page);
  check(s0.stageId === stageId, `?stage=${stageId} boots straight into ${stageId}`);
  check(s0.screen === 'playing', `${stageId} reaches the playing screen`);
  await shot(page, `gameplay-${stageId}-${quality}.png`);

  // hazard KO + credit + respawn with invulnerability
  await stageHazardKO(page, stageId, quality);
  const respawned = await fastForwardUntil(page, (s) => s.balls[0].alive && s.balls[0].invulnerable, 3.5);
  check(respawned, `eliminated ball respawns with invulnerability on ${stageId}`);
  await shot(page, `respawn-${stageId}-${quality}.png`);
  check((await getState(page)).stageId === stageId, `${stageId} stays loaded after the KO`);

  // ring-out staged through the debug hook
  await ensureReady(page, [2]);
  await page.evaluate(() => {
    const d = window.__hamsterBall;
    const id = d.getDebugState().stageId;
    const rim = id === 'pantry-press' ? [14.75, 0] : id === 'counter-push' ? [14.7, 0] : [14.2, 0];
    d.teleport(2, rim[0], rim[1]);
    d.setVelocity(2, 6, 0);
  });
  const fell = await fastForwardUntil(page, (s) => !s.balls[2].alive, 2.5);
  check(fell, `ring-out staged on ${stageId}`);
  await shot(page, `ringout-${stageId}-${quality}.png`);
  await context.close();
}

// ---------------------------------------------------------------- mobile flow
async function mobileRun(browser) {
  console.log('\n=== Mobile preview (?touch=1) ===');
  const { context, page } = await newPage(browser, 'mobile', { width: 844, height: 390 });
  // deterministic Fullscreen API stub for headless Chromium
  await page.addInitScript(() => {
    let fsEl = null;
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    Object.defineProperty(document, 'fullscreenElement', { get: () => fsEl, configurable: true });
    Element.prototype.requestFullscreen = function () {
      fsEl = this;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
    Document.prototype.exitFullscreen = function () {
      fsEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
  });
  await page.goto(`${BASE}/?qa=1&seed=42&touch=1&quality=low${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(500);
  check(await page.locator('.fullscreen-prompt').isVisible(), 'fullscreen prompt asks on touch devices');
  check(((await page.textContent('.fullscreen-panel')) ?? '').includes('Play fullscreen?'), 'fullscreen prompt has copy');
  await shot(page, 'mobile-fullscreen-prompt.png');
  await page.getByRole('button', { name: 'NOT NOW' }).click();
  await page.waitForTimeout(200);
  check(
    !(await page.locator('.fullscreen-prompt').isVisible()) &&
      !(await page.evaluate(() => !!document.fullscreenElement)) &&
      (await page.evaluate(() => localStorage.getItem('hamster-ball-fullscreen-ask'))) === null,
    'NOT NOW dismisses the prompt for this session without entering fullscreen or saving a preference',
  );
  await page.reload({ waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(450);
  check(
    await page.locator('.fullscreen-prompt').isVisible(),
    'fullscreen prompt appears again on every launch (no saved preference)',
  );
  await page.getByRole('button', { name: 'GO FULLSCREEN' }).click();
  await page.waitForTimeout(220);
  check(
    !(await page.locator('.fullscreen-prompt').isVisible()) &&
      (await page.evaluate(() => !!document.fullscreenElement)),
    'GO FULLSCREEN on the prompt enters fullscreen and closes the prompt',
  );
  await page.getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await page.waitForTimeout(180);
  const mobileOptFit = await page.evaluate(() => {
    const el = document.querySelector('.options-panel');
    return { h: el.offsetHeight, sh: el.scrollHeight, ch: el.clientHeight, vh: innerHeight };
  });
  check(
    mobileOptFit.sh <= mobileOptFit.ch + 1 && mobileOptFit.h <= mobileOptFit.vh,
    `options panel fits without scrolling on 844×390 (${mobileOptFit.h}/${mobileOptFit.vh} px)`,
  );
  await page.locator('.options-overlay').getByRole('button', { name: 'EXIT FULLSCREEN' }).click();
  await page.waitForTimeout(220);
  check(
    (await page.locator('.options-overlay').getByRole('button', { name: 'FULLSCREEN' }).isVisible()) &&
      (await page.evaluate(() => !document.fullscreenElement)),
    'EXIT FULLSCREEN returns to windowed mode',
  );
  const optFsBtn = page.locator('.options-overlay').getByRole('button', { name: 'FULLSCREEN' });
  await optFsBtn.click();
  await page.waitForTimeout(220);
  check(
    (await page.locator('.options-overlay').getByRole('button', { name: 'EXIT FULLSCREEN' }).isVisible()) &&
      (await page.evaluate(() => !!document.fullscreenElement)),
    'FULLSCREEN button enters fullscreen and relabels to EXIT FULLSCREEN',
  );
  await page.locator('.options-overlay').getByRole('button', { name: 'EXIT FULLSCREEN' }).click();
  await page.waitForTimeout(220);
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.waitForTimeout(180);
  check(!(await page.locator('.options-overlay').isVisible()), 'DONE closes options on touch layout');
  await shot(page, 'mobile-title.png');
  await page.getByRole('button', { name: 'START MATCH', exact: true }).click();
  await page.waitForTimeout(180);
  check(await page.locator('.match-setup-overlay').isVisible(), 'START MATCH opens Match Setup on touch layout');
  await shot(page, 'mobile-match-setup.png');
  await page.getByRole('button', { name: 'PLAY' }).click();
  await waitScreen(page, 'stageIntro');
  await page.waitForTimeout(360);
  await page.keyboard.press('KeyX');
  await waitScreen(page, 'countdown', 5000);
  await skipCountdown(page);
  await page.waitForFunction(() => document.querySelector('.countdown-overlay')?.hidden === true, null, { timeout: 2500 });
  await page.waitForTimeout(150);
  check(await page.locator('.mobile-ui').isVisible(), 'mobile UI visible with ?touch=1');
  check(await page.locator('.joystick-zone').isVisible(), 'joystick zone visible');
  check(await page.locator('.joystick-ghost').isVisible(), 'resting joystick ghost visible while idle');
  await shot(page, 'mobile-gameplay-idle.png');
  check(await page.locator('.dash-button').isVisible(), 'DASH button visible');
  check(await page.locator('.mobile-pause-button').isVisible(), 'mobile pause button visible');

  const before = await getState(page);
  const x0 = before.balls[0].x;
  const z0 = before.balls[0].z;
  await page.mouse.move(140, 260);
  await page.mouse.down();
  await page.mouse.move(196, 260, { steps: 5 });
  check(!(await page.locator('.joystick-ghost').isVisible()), 'resting joystick ghost hides while dragging');
  await page.waitForTimeout(800);
  await shot(page, 'mobile-gameplay.png');
  await page.mouse.up();
  await page.waitForTimeout(120);
  check(await page.locator('.joystick-ghost').isVisible(), 'resting joystick ghost returns after release');
  const after = await getState(page);
  check(
    Math.hypot(after.balls[0].x - x0, after.balls[0].z - z0) > 0.5,
    'joystick drag moves the player ball',
  );

  const dashBox = await page.locator('.dash-button').boundingBox();
  await ensureReady(page, [0]);
  await page.mouse.click(dashBox.x + dashBox.width / 2, dashBox.y + dashBox.height / 2);
  await page.waitForTimeout(180);
  let d2 = await getState(page);
  if (!(d2.balls[0].dashCooldown > 0.4)) {
    // the ball may have just been knocked out; wait for it to be ready and retry once
    await page.waitForTimeout(600);
    await ensureReady(page, [0]);
    await page.mouse.click(dashBox.x + dashBox.width / 2, dashBox.y + dashBox.height / 2);
    await page.waitForTimeout(180);
    d2 = await getState(page);
  }
  check(d2.balls[0].dashCooldown > 0.4, 'DASH button triggers a dash');

  // mobile pause button
  const pauseBox = await page.locator('.mobile-pause-button').boundingBox();
  await page.mouse.click(pauseBox.x + pauseBox.width / 2, pauseBox.y + pauseBox.height / 2);
  await page.waitForTimeout(200);
  check((await getState(page)).paused, 'mobile pause button pauses');
  await page.getByRole('button', { name: 'RESUME' }).click();
  await page.waitForTimeout(150);

  // cursor auto-hide during fullscreen play
  const cursorState = () =>
    page.evaluate(() => ({
      hiddenClass: document.documentElement.classList.contains('cursor-idle'),
      canvasCursor: getComputedStyle(document.getElementById('game-canvas')).cursor,
    }));
  await page.mouse.click(pauseBox.x + pauseBox.width / 2, pauseBox.y + pauseBox.height / 2);
  await page.waitForTimeout(200);
  await page.locator('.pause-buttons').getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await page.waitForTimeout(180);
  await page.locator('.options-overlay').getByRole('button', { name: 'FULLSCREEN' }).click();
  await page.waitForTimeout(220);
  check(await page.evaluate(() => !!document.fullscreenElement), 'pause menu FULLSCREEN button enters fullscreen');
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.waitForTimeout(160);
  await page.getByRole('button', { name: 'RESUME' }).click();
  const hid = await page
    .waitForFunction(() => document.documentElement.classList.contains('cursor-idle'), null, { timeout: 4500 })
    .then(() => true)
    .catch(() => false);
  const hiddenCursor = await cursorState();
  check(hid && hiddenCursor.canvasCursor === 'none', 'cursor hides after 1.5 s idle in fullscreen play');
  await page.mouse.move(420, 190);
  await page.waitForTimeout(140);
  const shownCursor = await cursorState();
  check(!shownCursor.hiddenClass && shownCursor.canvasCursor !== 'none', 'mouse movement shows the cursor again');
  await page.mouse.click(pauseBox.x + pauseBox.width / 2, pauseBox.y + pauseBox.height / 2);
  await page.waitForTimeout(1900);
  const pausedCursor = await cursorState();
  check((await getState(page)).paused && !pausedCursor.hiddenClass, 'pause keeps the cursor visible past the idle delay');
  await page.locator('.pause-buttons').getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await page.waitForTimeout(180);
  await page.locator('.options-overlay').getByRole('button', { name: 'EXIT FULLSCREEN' }).click();
  await page.waitForTimeout(180);
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.waitForTimeout(140);
  await page.getByRole('button', { name: 'RESUME' }).click();
  await page.waitForTimeout(1900);
  const windowedCursor = await cursorState();
  check(
    !(await page.evaluate(() => !!document.fullscreenElement)) && !windowedCursor.hiddenClass,
    'windowed play keeps the cursor visible past the idle delay',
  );

  // portrait rotate gate
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  check(await page.locator('.rotate-gate').isVisible(), 'rotate gate visible in portrait');
  await shot(page, 'mobile-rotate-gate.png');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(350);
  check(!(await page.locator('.rotate-gate').isVisible()), 'rotate gate hides in landscape');
  await context.close();

  // ?touch=0 forces the keyboard layout
  const kb = await newPage(browser, 'touch0', { width: 844, height: 390 });
  await kb.page.goto(`${BASE}/?qa=1&seed=42&touch=0&quality=low${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(kb.page);
  await kb.page.waitForTimeout(500);
  const st = await getState(kb.page);
  check(st.touch === false, '?touch=0 forces keyboard layout');
  check(!(await kb.page.locator('.mobile-ui').isVisible().catch(() => false)), '?touch=0 hides mobile controls');
  await kb.context.close();

  // Without the Fullscreen API (e.g. iPhone Safari), the F hint, help row and FULLSCREEN button hide.
  const noFs = await newPage(browser, 'no-fullscreen', { width: 1280, height: 720 });
  await noFs.page.addInitScript(() => {
    Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true });
    Element.prototype.requestFullscreen = undefined;
    Element.prototype.webkitRequestFullscreen = undefined;
  });
  await noFs.page.goto(`${BASE}/?qa=1&seed=42&quality=high${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(noFs.page);
  await noFs.page.waitForTimeout(380);
  const fsLegend = noFs.page.locator('.title-screen .legend .legend-item', { hasText: 'Fullscreen' });
  const muteLegend = noFs.page.locator('.title-screen .legend .legend-item', { hasText: 'Mute' });
  await noFs.page.getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await noFs.page.waitForTimeout(150);
  check(
    (await fsLegend.isHidden()) &&
      (await muteLegend.isVisible()) &&
      (await noFs.page.locator('.options-overlay').getByRole('button', { name: 'FULLSCREEN' }).isHidden()),
    'F hint and FULLSCREEN button hide when the Fullscreen API is unavailable',
  );
  await noFs.page.keyboard.press('Escape');
  await noFs.page.waitForTimeout(150);
  await noFs.page.keyboard.press('KeyH');
  await noFs.page.waitForTimeout(180);
  const helpFsRow = noFs.page.locator('.help-panel .help-list li', { hasText: 'Toggle fullscreen' });
  const helpMuteRow = noFs.page.locator('.help-panel .help-list li', { hasText: 'Mute' });
  check(
    (await helpFsRow.isHidden()) && (await helpMuteRow.isVisible()),
    'help panel hides the F fullscreen row when the Fullscreen API is unavailable',
  );
  await noFs.context.close();

  // Standalone display (home-screen shortcut) can still show system bars, so it must ask too.
  const standalone = await newPage(browser, 'standalone-prompt', { width: 844, height: 390 });
  await standalone.page.addInitScript(() => {
    const orig = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      if (query === '(display-mode: standalone)') {
        return {
          matches: true,
          media: query,
          onchange: null,
          addEventListener() {},
          removeEventListener() {},
          addListener() {},
          removeListener() {},
          dispatchEvent() {
            return false;
          },
        };
      }
      return orig(query);
    };
    let fsEl = null;
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    Object.defineProperty(document, 'fullscreenElement', { get: () => fsEl, configurable: true });
    Element.prototype.requestFullscreen = function () {
      fsEl = this;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
    Document.prototype.exitFullscreen = function () {
      fsEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
  });
  await standalone.page.goto(`${BASE}/?qa=1&seed=42&touch=1&quality=low${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(standalone.page);
  await standalone.page.waitForTimeout(450);
  const standalonePromptShown = await standalone.page.locator('.fullscreen-prompt').isVisible();
  if (standalonePromptShown) {
    await standalone.page.getByRole('button', { name: 'GO FULLSCREEN' }).click();
    await standalone.page.waitForTimeout(220);
  }
  check(
    standalonePromptShown && (await standalone.page.evaluate(() => !!document.fullscreenElement)),
    'standalone display launch still asks and enters fullscreen from the prompt',
  );
  await standalone.context.close();

  // Home-screen shortcut worst case: display-mode fullscreen + fullscreenEnabled false must still ask.
  const shortcut = await newPage(browser, 'shortcut-prompt', { width: 844, height: 390 });
  await shortcut.page.addInitScript(() => {
    const orig = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      if (query === '(display-mode: fullscreen)' || query === '(display-mode: standalone)') {
        return {
          matches: true,
          media: query,
          onchange: null,
          addEventListener() {},
          removeEventListener() {},
          addListener() {},
          removeListener() {},
          dispatchEvent() {
            return false;
          },
        };
      }
      return orig(query);
    };
    Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true });
    let fsEl = null;
    Object.defineProperty(document, 'fullscreenElement', { get: () => fsEl, configurable: true });
    Element.prototype.requestFullscreen = function () {
      fsEl = this;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
    Document.prototype.exitFullscreen = function () {
      fsEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
  });
  await shortcut.page.goto(`${BASE}/?qa=1&seed=42&touch=1&quality=low${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(shortcut.page);
  await shortcut.page.waitForTimeout(450);
  const shortcutPromptShown = await shortcut.page.locator('.fullscreen-prompt').isVisible();
  if (shortcutPromptShown) {
    await shortcut.page.getByRole('button', { name: 'GO FULLSCREEN' }).click();
    await shortcut.page.waitForTimeout(220);
  }
  check(
    shortcutPromptShown && (await shortcut.page.evaluate(() => !!document.fullscreenElement)),
    'shortcut launch in display-mode fullscreen with fullscreenEnabled false still asks',
  );
  await shortcut.context.close();
}

// ---------------------------------------------------------------- gamepad flow (stubbed Gamepad API)
async function gamepadRun(browser) {
  console.log('\n=== Gamepad (stubbed Gamepad API) ===');
  const { context, page } = await newPage(browser, 'gamepad');
  await page.addInitScript(() => {
    const state = {
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
    };
    window.__fakeGamepad = state;
    const pad = {
      id: 'Fake Pad (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: state.axes,
      buttons: state.buttons,
      timestamp: 0,
    };
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [pad, null, null, null],
      configurable: true,
    });
  });
  await page.goto(`${BASE}/?qa=1&seed=42&quality=high${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(500);

  const press = async (index, holdMs = 150) => {
    await page.evaluate((i) => {
      const b = window.__fakeGamepad.buttons[i];
      b.pressed = true;
      b.value = 1;
    }, index);
    await page.waitForTimeout(holdMs);
    await page.evaluate((i) => {
      const b = window.__fakeGamepad.buttons[i];
      b.pressed = false;
      b.value = 0;
    }, index);
    await page.waitForTimeout(130);
  };
  const focusText = () => page.evaluate(() => document.querySelector('.pad-focus')?.textContent ?? null);
  const D_RIGHT = 15;
  const D_DOWN = 13;
  const D_UP = 12;
  const D_LEFT = 14;
  const A = 0;
  const B = 1;
  const RT = 7;
  const START = 9;

  // --- title menu navigation ---
  await press(D_RIGHT);
  check((await focusText()) === 'HELP', `d-pad right highlights HELP (${await focusText()})`);
  await press(A);
  await page.waitForTimeout(220);
  check(await page.locator('.help-overlay').isVisible(), 'A opens the highlighted HELP overlay');
  await press(B);
  await page.waitForTimeout(220);
  check(!(await page.locator('.help-overlay').isVisible()), 'B closes the help overlay');
  await press(D_RIGHT); // HELP
  await press(D_RIGHT); // OPTIONS
  check((await focusText()) === 'OPTIONS', `d-pad right reaches OPTIONS (${await focusText()})`);
  await press(A);
  await page.waitForTimeout(200);
  check(await page.locator('.options-overlay').isVisible(), 'A opens the OPTIONS panel');
  await press(B);
  await page.waitForTimeout(200);
  check(!(await page.locator('.options-overlay').isVisible()), 'B closes the OPTIONS panel');
  await press(D_RIGHT); // HELP
  await press(D_RIGHT); // OPTIONS
  await press(A);
  await page.waitForTimeout(200);
  check(await page.locator('.options-overlay').isVisible(), 'OPTIONS reopens from the title');
  // Gameplay page visible buttons: prev arrow, next arrow, EASY, NORMAL, HARD, Language, FULLSCREEN, DONE
  await press(D_RIGHT); // next-page arrow
  check((await focusText()) === '→', `d-pad reaches the next-page arrow (${await focusText()})`);
  await press(A);
  await page.waitForTimeout(180);
  check(
    ((await page.textContent('.page-current')) ?? '').trim() === 'Display & Audio' &&
      (await focusText()) === '→',
    'A on the next-page arrow switches to Display & Audio and keeps focus on the arrow',
  );
  await press(A);
  await page.waitForTimeout(180);
  check(
    ((await page.textContent('.page-current')) ?? '').trim() === 'Gameplay' &&
      (await focusText()) === '→',
    'the arrow cycles back to Gameplay',
  );
  await press(D_RIGHT); // EASY
  await press(D_RIGHT); // NORMAL
  check((await focusText()) === 'NORMAL', `d-pad highlights NORMAL difficulty (${await focusText()})`);
  await press(D_RIGHT); // HARD
  check((await focusText()) === 'HARD', 'd-pad reaches HARD difficulty');
  await press(A);
  check(
    (await page.evaluate(() => localStorage.getItem('hamster-ball-difficulty'))) === 'HARD' &&
      (await page.getByRole('button', { name: 'HARD', exact: true }).getAttribute('aria-pressed')) === 'true',
    'A selects HARD difficulty',
  );
  await press(D_LEFT); // NORMAL
  await press(A);
  check(
    (await page.evaluate(() => localStorage.getItem('hamster-ball-difficulty'))) === 'NORMAL' &&
      (await focusText()) === 'NORMAL',
    'A switches difficulty back to NORMAL',
  );
  await press(D_RIGHT); // HARD
  await press(D_RIGHT); // Language value button
  check(
    ((await focusText()) ?? '').includes('Auto (English)'),
    `d-pad reaches the Language value button (${await focusText()})`,
  );
  await press(A); // open picker
  await page.waitForTimeout(180);
  check(await page.locator('.language-picker-overlay').isVisible(), 'A opens the language picker');
  await press(B);
  await page.waitForTimeout(180);
  check(
    !(await page.locator('.language-picker-overlay').isVisible()) &&
      (await page.locator('.options-overlay').isVisible()),
    'B closes the language picker back to Options',
  );
  // Reopen the picker (next arrow, EASY, NORMAL, HARD, Language) and pick English explicitly.
  for (let i = 0; i < 5; i++) await press(D_RIGHT);
  check(
    ((await focusText()) ?? '').includes('Auto (English)'),
    `d-pad returns to the Language value button (${await focusText()})`,
  );
  await press(A);
  await page.waitForTimeout(180);
  await press(D_RIGHT); // picker: Auto -> English
  check(
    ((await focusText()) ?? '').includes('English'),
    `d-pad reaches English in the language picker (${await focusText()})`,
  );
  await press(A);
  await page.waitForTimeout(220);
  check(
    (await page.evaluate(() => localStorage.getItem('hamster-ball-lang'))) === 'en' &&
      !(await page.locator('.language-picker-overlay').isVisible()) &&
      (await page.locator('.options-overlay').isVisible()) &&
      ((await page.textContent('.page-current')) ?? '').trim() === 'Gameplay',
    'A selects English in the picker and rebuilds Options in place',
  );

  // Switch to Display & Audio and walk HIGH/LOW, Sound, Show FPS, FULLSCREEN, DONE.
  await press(D_RIGHT); // next arrow
  await press(A);
  await page.waitForTimeout(180);
  check(
    ((await page.textContent('.page-current')) ?? '').trim() === 'Display & Audio' &&
      (await focusText()) === '→',
    'gamepad switches to the Display & Audio page',
  );
  await press(D_RIGHT); // HIGH
  check((await focusText()) === 'HIGH', `d-pad reaches HIGH quality (${await focusText()})`);
  await press(D_RIGHT); // LOW
  check((await focusText()) === 'LOW', 'd-pad reaches LOW quality');
  await press(A);
  check(
    (await page.evaluate(() => localStorage.getItem('hamster-ball-quality'))) === 'low' &&
      (await page.getByRole('button', { name: 'LOW', exact: true }).getAttribute('aria-pressed')) === 'true',
    'A switches quality to LOW',
  );
  await press(D_LEFT); // HIGH
  await press(A);
  check(
    (await page.evaluate(() => localStorage.getItem('hamster-ball-quality'))) === 'high' &&
      (await page.getByRole('button', { name: 'HIGH', exact: true }).getAttribute('aria-pressed')) === 'true',
    'A switches quality back to HIGH',
  );
  await press(D_RIGHT); // LOW
  await press(D_RIGHT); // Sound ON
  const focusAttr = (name) => page.evaluate((a) => document.querySelector('.options-overlay .pad-focus')?.getAttribute(a) ?? null, name);
  check((await focusText()) === 'ON' && (await focusAttr('data-sound')) === 'on', `d-pad reaches Sound ON (${await focusText()})`);
  await press(D_RIGHT); // Sound OFF
  check((await focusText()) === 'OFF' && (await focusAttr('data-sound')) === 'off', 'd-pad reaches Sound OFF');
  await press(A);
  check(
    (await page.evaluate(() => localStorage.getItem('hamster-ball-mute'))) === '1' &&
      (await page.getByRole('button', { name: 'Sound off' }).getAttribute('aria-pressed')) === 'true',
    'A selects Sound OFF',
  );
  await press(D_LEFT); // Sound ON
  await press(A);
  check(
    (await page.evaluate(() => localStorage.getItem('hamster-ball-mute'))) === '0' &&
      (await page.getByRole('button', { name: 'Sound on' }).getAttribute('aria-pressed')) === 'true',
    'A selects Sound ON',
  );
  await press(D_RIGHT); // Sound OFF
  await press(D_RIGHT); // Show FPS ON
  check((await focusText()) === 'ON' && (await focusAttr('data-fps')) === 'on', `d-pad reaches Show FPS ON (${await focusText()})`);
  await press(A);
  check(
    (await page.evaluate(() => localStorage.getItem('hamster-ball-fps'))) === '1' &&
      (await page.getByRole('button', { name: 'Show FPS on' }).getAttribute('aria-pressed')) === 'true',
    'A selects Show FPS ON',
  );
  await press(D_RIGHT); // Show FPS OFF
  await press(A);
  check(
    (await page.evaluate(() => localStorage.getItem('hamster-ball-fps'))) === '0' &&
      (await page.getByRole('button', { name: 'Show FPS off' }).getAttribute('aria-pressed')) === 'true',
    'A selects Show FPS OFF',
  );
  await press(D_RIGHT); // FULLSCREEN
  check((await focusText()) === 'FULLSCREEN', `d-pad reaches FULLSCREEN (${await focusText()})`);
  await press(D_RIGHT); // DONE (INSTALL APP hidden without event)
  check((await focusText()) === 'DONE', `d-pad reaches DONE (${await focusText()})`);
  await press(A);
  await page.waitForTimeout(200);
  check(!(await page.locator('.options-overlay').isVisible()), 'A on DONE closes the options panel');

  // Title globe button is reachable after the three main menu buttons and opens the picker directly.
  await press(D_RIGHT); // HELP
  await press(D_RIGHT); // OPTIONS
  await press(D_RIGHT); // title language button
  check((await focusText()) === 'English', `d-pad reaches the title language button (${await focusText()})`);
  await press(A);
  await page.waitForTimeout(180);
  check(
    (await page.locator('.language-picker-overlay').isVisible()) &&
      !(await page.locator('.options-overlay').isVisible()),
    'A opens the language picker directly from the title',
  );
  await press(B);
  await page.waitForTimeout(180);
  check(
    !(await page.locator('.language-picker-overlay').isVisible()) &&
      !(await page.locator('.options-overlay').isVisible()) &&
      (await page.locator('.title-screen').isVisible()),
    'B closes the title language picker back to the title',
  );
  await press(A);
  await page.waitForTimeout(200);
  check(await page.locator('.match-setup-overlay').isVisible(), 'gamepad A on START MATCH opens Match Setup');
  check((await page.textContent('.rounds-value')) === '6', 'Match Setup starts at 6 rounds');
  await press(D_RIGHT); // rounds +
  check((await focusText()) === '+', `d-pad right reaches the rounds + button (${await focusText()})`);
  await press(A);
  check((await page.textContent('.rounds-value')) === '7', 'A increases the round count to 7');
  await press(D_LEFT); // rounds -
  await press(A);
  check((await page.textContent('.rounds-value')) === '6', 'A decreases the round count back to 6');
  await press(B);
  await page.waitForTimeout(180);
  check(
    !(await page.locator('.match-setup-overlay').isVisible()) && (await page.locator('.title-screen').isVisible()),
    'B closes Match Setup back to the title',
  );
  await press(A); // START MATCH
  await page.waitForTimeout(180);
  check(await page.locator('.match-setup-overlay').isVisible(), 'gamepad reopens Match Setup on START MATCH');
  for (let i = 0; i < 7; i++) await press(D_RIGHT); // rounds -, +, time -, +, 3 arenas, PLAY
  check((await focusText()) === 'PLAY', `d-pad reaches PLAY in Match Setup (${await focusText()})`);
  await press(A);
  const started = await waitScreen(page, 'stageIntro', 5000).then(() => true).catch(() => false);
  check(started, 'gamepad A on PLAY starts a match');
  await page.waitForTimeout(360);
  await press(START);
  const counting = await waitScreen(page, 'countdown', 5000).then(() => true).catch(() => false);
  check(counting, 'gamepad Start skips the stage intro');
  if (counting) await skipCountdown(page);
  await page.waitForTimeout(600);

  // --- pause menu navigation ---
  await press(START);
  await page.waitForTimeout(200);
  check((await getState(page)).paused, 'gamepad Start pauses');
  await press(D_DOWN);
  check((await focusText()) === 'OPTIONS', `d-pad down highlights OPTIONS (${await focusText()})`);
  await press(D_DOWN);
  check((await focusText()) === 'QUIT TO TITLE', `d-pad down reaches QUIT TO TITLE (${await focusText()})`);
  await press(D_UP);
  check((await focusText()) === 'OPTIONS', `d-pad up returns to OPTIONS (${await focusText()})`);
  await press(A);
  await page.waitForTimeout(180);
  check(await page.locator('.options-overlay').isVisible(), 'A opens OPTIONS from the pause menu');
  await press(B);
  await page.waitForTimeout(180);
  check(
    !(await page.locator('.options-overlay').isVisible()) &&
      (await page.locator('.pause-overlay').isVisible()) &&
      (await getState(page)).paused,
    'B closes OPTIONS back to the paused game',
  );
  await press(A);
  await page.waitForTimeout(200);
  check(!(await getState(page)).paused, 'A on RESUME resumes the match');
  await press(START);
  await page.waitForTimeout(200);
  await press(B);
  await page.waitForTimeout(200);
  check(!(await getState(page)).paused, 'B resumes from the pause menu');
  await page.waitForTimeout(150);
  await press(START);
  await page.waitForTimeout(200);
  check((await getState(page)).paused, 'gamepad Start pauses again');
  await press(START);
  await page.waitForTimeout(200);
  check(!(await getState(page)).paused, 'gamepad Start resumes');

  // --- gameplay: stick movement and RT dash ---
  await ensureReady(page, [0]);
  const s0 = await getState(page);
  await page.evaluate(() => {
    window.__fakeGamepad.axes[0] = 0.9;
    window.__fakeGamepad.axes[1] = 0;
  });
  await page.waitForTimeout(650);
  await page.evaluate(() => {
    window.__fakeGamepad.axes[0] = 0;
  });
  const s1 = await getState(page);
  check(
    Math.hypot(s1.balls[0].x - s0.balls[0].x, s1.balls[0].z - s0.balls[0].z) > 0.5,
    'left stick moves the player ball',
  );
  await ensureReady(page, [0]);
  await press(RT);
  await page.waitForTimeout(140);
  const s2 = await getState(page);
  check(s2.balls[0].dashCooldown > 0.4, 'gamepad RT dashes');
  await shot(page, 'gamepad-gameplay.png');
  await context.close();
}

// ---------------------------------------------------------------- PWA
async function pwaRun(browser) {
  console.log('\n=== PWA / icons ===');
  const { context, page } = await newPage(browser, 'pwa');
  await page.goto(`${BASE}/?qa=1&seed=42${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(400);

  // head metadata and icon links
  const head = await page.evaluate(() => {
    const links = [...document.querySelectorAll('link[rel="icon"]')].map((l) => ({
      href: l.getAttribute('href') ?? '',
      type: l.getAttribute('type') ?? '',
      sizes: l.getAttribute('sizes') ?? '',
    }));
    return {
      icons: links,
      apple: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') ?? '',
      manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? '',
      themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? '',
      mobileCapable: document.querySelector('meta[name="mobile-web-app-capable"]')?.getAttribute('content') ?? '',
      appleCapable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute('content') ?? '',
    };
  });
  const iconHrefs = head.icons.map((i) => i.href);
  check(
    iconHrefs.some((h) => h.includes('favicon.ico')) &&
      iconHrefs.some((h) => h.includes('favicon-32.png')) &&
      iconHrefs.some((h) => h.includes('favicon-16.png')) &&
      !iconHrefs.some((h) => h.startsWith('data:')),
    'favicon links use the rendered capsule icons (ico + 16/32 PNG, no inline SVG)',
  );
  check(head.apple.endsWith('icons/apple-touch-icon.png'), 'apple-touch-icon link is set');
  check(head.manifest.endsWith('manifest.json'), 'web app manifest link is set');
  check(
    head.themeColor.toLowerCase() === '#bfe3f2' && head.mobileCapable === 'yes' && head.appleCapable === 'yes',
    'theme-color and mobile web app meta tags are set',
  );

  // manifest
  const manifestRes = await fetch(`${BASE}/manifest.json`);
  const manifestType = manifestRes.headers.get('content-type') ?? '';
  const manifest = await manifestRes.json();
  check(manifestRes.ok && /json/.test(manifestType), `manifest.json is served (${manifestType})`);
  check(
    manifest.name === 'Hamster Ball' &&
      manifest.short_name === 'Hamster Ball' &&
      manifest.display === 'standalone' &&
      Array.isArray(manifest.display_override) &&
      manifest.display_override[0] === 'fullscreen' &&
      manifest.display_override.includes('standalone') &&
      manifest.start_url === './' &&
      manifest.scope === './',
    'manifest has name, fullscreen display_override (standalone fallback), relative start_url and scope',
  );
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  const findIcon = (size, purpose) =>
    icons.find((i) => i.sizes === size && (i.purpose ?? 'any').split(/\s+/).includes(purpose));
  check(Boolean(findIcon('192x192', 'any') && findIcon('512x512', 'any')), 'manifest lists 192 and 512 any-purpose icons');
  check(Boolean(findIcon('512x512', 'maskable')), 'manifest lists a 512 maskable icon');

  // icon files: PNG dimensions + ICO container
  const iconChecks = await page.evaluate(async () => {
    const expectedPngs = [
      ['icons/favicon-16.png', 16],
      ['icons/favicon-32.png', 32],
      ['icons/apple-touch-icon.png', 180],
      ['icons/icon-192.png', 192],
      ['icons/icon-512.png', 512],
      ['icons/icon-maskable-512.png', 512],
    ];
    const pngs = [];
    for (const [path, expected] of expectedPngs) {
      const r = await fetch('./' + path);
      const buf = new Uint8Array(await r.arrayBuffer());
      const view = new DataView(buf.buffer);
      const isPng = buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
      pngs.push({
        path,
        ok: r.ok,
        type: r.headers.get('content-type') ?? '',
        bytes: buf.length,
        isPng,
        w: isPng ? view.getUint32(16) : 0,
        h: isPng ? view.getUint32(20) : 0,
        expected,
      });
    }
    const icoRes = await fetch('./favicon.ico');
    const icoBuf = new Uint8Array(await icoRes.arrayBuffer());
    const icoView = new DataView(icoBuf.buffer);
    return {
      pngs,
      ico: {
        ok: icoRes.ok,
        bytes: icoBuf.length,
        count: icoRes.ok && icoBuf.length > 6 ? icoView.getUint16(4, true) : 0,
        magic: icoBuf.length > 4 && icoView.getUint16(0, true) === 0 && icoView.getUint16(2, true) === 1,
      },
    };
  });
  check(
    iconChecks.pngs.every((i) => i.ok && i.isPng && i.type.startsWith('image/png') && i.w === i.expected && i.h === i.expected),
    'all PNG icons are served with the expected dimensions',
  );
  check(
    iconChecks.ico.ok && iconChecks.ico.magic && iconChecks.ico.count >= 3 && iconChecks.ico.bytes > 1000,
    `favicon.ico is a multi-size icon (${iconChecks.ico.count} sizes, ${iconChecks.ico.bytes} bytes)`,
  );
  for (const icon of icons) {
    const src = icon.src.replace(/^\.\//, '');
    const res = await fetch(`${BASE}/${src}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const dims =
      buf.length > 24 && buf.toString('ascii', 1, 4) === 'PNG'
        ? { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
        : null;
    const [w, h] = icon.sizes.split('x').map(Number);
    check(
      res.ok && (res.headers.get('content-type') ?? '').startsWith('image/png') && dims && dims.width === w && dims.height === h,
      `manifest icon ${icon.src} (${icon.sizes}, ${icon.purpose}) is valid`,
    );
  }

  // service worker registration + precache
  let sw = { ready: false };
  try {
    sw = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      const deadline = Date.now() + 5000;
      while (!navigator.serviceWorker.controller && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
      }
      const names = await caches.keys();
      const name = names.find((n) => n.startsWith('hamster-ball-')) ?? '';
      const keys = name ? await (await caches.open(name)).keys() : [];
      return {
        ready: true,
        active: reg.active?.state ?? '',
        controlled: !!navigator.serviceWorker.controller,
        cacheName: name,
        cacheNames: names,
        cached: keys.map((k) => new URL(k.url).pathname),
      };
    });
  } catch (err) {
    console.error('service worker check failed:', err.message);
  }
  check(sw.ready && sw.active === 'activated', `service worker is active (${sw.active})`);
  check(sw.controlled, 'service worker controls the page after registration');
  check(sw.cacheNames?.some((n) => n.startsWith('hamster-ball-')), `service worker cache exists (${sw.cacheName})`);
  const cachedHas = (needle) => (sw.cached ?? []).some((p) => p.endsWith(needle));
  check(
    cachedHas('index.html') &&
      cachedHas('manifest.json') &&
      cachedHas('favicon.ico') &&
      (sw.cached ?? []).some((p) => p.endsWith('.js') && p.includes('/assets/')),
    `precache holds ${sw.cached?.length ?? 0} files including the app shell and assets`,
  );

  // Chromium installability audit (manifest + icons + service worker)
  let installability = { ok: false, errors: ['not run'] };
  try {
    const cdp = await context.newCDPSession(page);
    const res = await cdp.send('Page.getInstallabilityErrors');
    installability = { ok: true, errors: res.installabilityErrors ?? [] };
  } catch (err) {
    installability = { ok: false, errors: [err.message] };
  }
  check(
    installability.ok && installability.errors.length === 0,
    `Chromium reports no installability errors${installability.errors.length ? ` (${installability.errors.map((e) => e.errorId ?? e).join(', ')})` : ''}`,
  );

  // menu rework + in-app install entry
  const titleButtons = (await page.locator('.title-screen .menu-buttons .btn').allTextContents()).map((t) => t.trim());
  check(titleButtons.join(',') === 'START MATCH,HELP,OPTIONS', `title menu has 3 buttons (${titleButtons.join(', ')})`);
  await page.getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await page.waitForTimeout(180);
  const optionsText = ((await page.locator('.options-overlay').textContent()) ?? '').trim();
  const pwaPage0 = ((await page.textContent('.page-current')) ?? '').trim();
  check(
    (await page.locator('.options-overlay').isVisible()) &&
      pwaPage0 === 'Gameplay' &&
      optionsText.includes('Difficulty') &&
      optionsText.includes('Language'),
    'OPTIONS opens on the Gameplay page with difficulty and language selectors',
  );
  await page.getByRole('button', { name: 'Next options page' }).click();
  await page.waitForTimeout(140);
  const displayText = ((await page.locator('.options-overlay').textContent()) ?? '').trim();
  check(
    ((await page.textContent('.page-current')) ?? '').trim() === 'Display & Audio' &&
      displayText.includes('Quality') &&
      displayText.includes('Sound') &&
      displayText.includes('Show FPS') &&
      (await page.locator('.options-overlay .seg-btn[data-quality]').first().isVisible()),
    'Display & Audio page holds quality, sound and FPS selectors',
  );
  const installBtn = page.locator('.options-overlay .btn.install');
  check(await installBtn.isHidden(), 'INSTALL APP stays hidden until the browser offers install');
  const deferredInstall = await page.evaluate(() => {
    window.__installPromptCalls = 0;
    const ev = new Event('beforeinstallprompt', { cancelable: true });
    ev.prompt = () => {
      window.__installPromptCalls++;
      return Promise.resolve({ outcome: 'accepted' });
    };
    ev.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
    window.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  check(deferredInstall, 'beforeinstallprompt is deferred instead of auto-prompting');
  await page.waitForTimeout(120);
  check(await installBtn.isVisible(), 'INSTALL APP appears when beforeinstallprompt fires');
  await installBtn.click();
  await page.waitForTimeout(200);
  const promptCalls = await page.evaluate(() => window.__installPromptCalls);
  check(promptCalls === 1 && (await installBtn.isHidden()), `INSTALL APP opens the native prompt once and hides (${promptCalls} call)`);
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.waitForTimeout(150);
  check(!(await page.locator('.options-overlay').isVisible()), 'DONE closes the options panel');

  // offline reload: the cached app shell must boot without network
  let offline = { ok: false, screen: '', variance: 0, error: '' };
  try {
    await context.setOffline(true);
    await page.reload({ waitUntil: 'load', timeout: 15000 });
    await waitGame(page);
    await page.waitForTimeout(600);
    const state = await getState(page);
    const v = await canvasVariance(page);
    offline = { ok: true, screen: state.screen, variance: v.variance, error: '' };
  } catch (err) {
    offline = { ok: false, screen: '', variance: 0, error: err.message };
  } finally {
    await context.setOffline(false);
  }
  check(
    offline.ok && offline.screen === 'title' && offline.variance > 25,
    `offline reload boots the title screen from cache (screen ${offline.screen || 'n/a'}, var ${offline.variance.toFixed(0)})`,
  );
  if (!offline.ok) console.error('offline reload error:', offline.error);
  await context.close();

  // Android fallback: no native prompt event -> INSTALL APP opens the steps sheet
  const ANDROID_UA =
    'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36';
  const { context: androidCtx, page: androidPage } = await newPage(
    browser,
    'pwa-android',
    { width: 844, height: 390 },
    { userAgent: ANDROID_UA },
  );
  await androidPage.goto(`${BASE}/?qa=1&seed=42&touch=1&quality=low${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(androidPage);
  await androidPage.waitForTimeout(450);
  const notNow = androidPage.getByRole('button', { name: 'NOT NOW' });
  if (await notNow.isVisible().catch(() => false)) {
    await notNow.click();
    await androidPage.waitForTimeout(160);
  }
  await androidPage.getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await androidPage.waitForTimeout(180);
  const androidInstall = androidPage.locator('.options-overlay .btn.install');
  check(await androidInstall.isVisible(), 'INSTALL APP is offered on Android without a native prompt event');
  await androidInstall.click();
  await androidPage.waitForTimeout(200);
  const stepsText = ((await androidPage.textContent('.install-steps').catch(() => '')) ?? '').replace(/\s+/g, ' ');
  check(
    (await androidPage.locator('.install-help').isVisible()) &&
      stepsText.includes('Install app') &&
      stepsText.includes('Add to Home screen'),
    'INSTALL APP opens the Android install help sheet with menu steps',
  );
  await androidPage.getByRole('button', { name: 'GOT IT' }).click();
  await androidPage.waitForTimeout(160);
  check(!(await androidPage.locator('.install-help').isVisible()), 'GOT IT closes the install help sheet');
  await androidCtx.close();
}

// ---------------------------------------------------------------- match setup (custom rules)
async function matchSetupRun(browser) {
  console.log('\n=== Match setup (custom rules) ===');
  const { context, page } = await newPage(browser, 'match-setup');
  await page.goto(`${BASE}/?qa=1&seed=42&quality=high${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(400);

  // keyboard opens and closes the setup sheet
  await page.keyboard.press('Enter');
  await page.waitForTimeout(160);
  check(await page.locator('.match-setup-overlay').isVisible(), 'Enter opens Match Setup from the title');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(160);
  check(!(await page.locator('.match-setup-overlay').isVisible()), 'Escape closes Match Setup');

  await page.getByRole('button', { name: 'START MATCH', exact: true }).click();
  await page.waitForTimeout(160);

  // steppers down to 1 round / 30 s, both floors reached
  const roundsMinus = page.locator('.setup-field').nth(0).getByRole('button', { name: 'One fewer round' });
  for (let i = 0; i < 5; i++) await roundsMinus.click();
  const timeMinus = page.locator('.setup-field').nth(1).getByRole('button', { name: /shorter/ });
  await timeMinus.click();
  await timeMinus.click();
  check(
    (await page.textContent('.rounds-value')) === '1' &&
      (await page.textContent('.round-time-value')) === '30 s' &&
      (await roundsMinus.isDisabled()) &&
      (await timeMinus.isDisabled()),
    'steppers reach 1 round / 30 s and disable their lower bounds',
  );

  // arena toggles down to one; the last arena locks
  await page.locator('.arena-chip[data-stage="pantry-press"]').click();
  await page.locator('.arena-chip[data-stage="counter-push"]').click();
  await page.waitForTimeout(160);
  const sunflower = page.locator('.arena-chip[data-stage="sunflower-spin"]');
  check(
    (await page.locator('.arena-chip.on').count()) === 1 &&
      (await sunflower.getAttribute('aria-pressed')) === 'true' &&
      (await sunflower.isDisabled()),
    'arena toggles leave Sunflower Spin as the locked last arena',
  );
  const stored = await page.evaluate(() => localStorage.getItem('hamster-ball-match'));
  check(
    stored === JSON.stringify({ rounds: 1, roundLength: 30, stages: ['sunflower-spin'] }),
    `match settings persist in localStorage (${stored})`,
  );

  await page.getByRole('button', { name: 'PLAY' }).click();
  await waitScreen(page, 'stageIntro');
  await page.waitForTimeout(220);
  check((await page.textContent('.intro-card')).includes('ROUND 1 OF 1'), 'stage intro shows a 1-round match');
  check((await page.textContent('.intro-card')).includes('Sunflower Spin'), 'stage intro uses the selected arena');
  await page.keyboard.press('KeyX');
  await waitScreen(page, 'countdown');
  await skipCountdown(page);
  await page.waitForTimeout(250);
  const st = await getState(page);
  const timerStart = ((await page.textContent('.timer')) ?? '').trim();
  check(
    st.roundsTotal === 1 &&
      st.roundLength === 30 &&
      st.stageId === 'sunflower-spin' &&
      Math.round(st.roundTime) === 30 &&
      timerStart === '30' &&
      (await page.textContent('.round-chip'))?.includes('ROUND 1 / 1') &&
      (await page.textContent('.stage-chip')) === 'Sunflower Spin',
    `custom match runs 1 round of 30 s on Sunflower Spin (timer ${timerStart})`,
  );

  await page.evaluate(() => window.__hamsterBall.setTime(0.05));
  await waitScreen(page, 'roundResults', 6000);
  await page.waitForTimeout(250);
  check((await page.textContent('.round-results')).includes('ROUND 1 OF 1 COMPLETE'), 'round results mark round 1 of 1');
  check((await page.textContent('.next-arena')).includes('FINAL ROUND'), 'single-round match shows the final-round notice');
  await page.keyboard.press('Space');
  await waitScreen(page, 'matchResults');
  await page.waitForTimeout(250);
  check(await page.locator('.match-results').isVisible(), 'single-round match goes straight to match results');

  await page.getByRole('button', { name: 'REMATCH' }).click();
  await waitScreen(page, 'countdown', 5000);
  await skipCountdown(page);
  await page.waitForTimeout(250);
  const rs = await getState(page);
  check(
    rs.roundsTotal === 1 &&
      rs.roundLength === 30 &&
      rs.stageId === 'sunflower-spin' &&
      (await page.textContent('.round-chip'))?.includes('ROUND 1 / 1'),
    'REMATCH reuses the custom match settings without reopening setup',
  );

  // settings survive a reload and repopulate the sheet
  await page.goto(`${BASE}/?qa=1&seed=43&quality=high${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'START MATCH', exact: true }).click();
  await page.waitForTimeout(160);
  check(
    (await page.textContent('.rounds-value')) === '1' &&
      (await page.textContent('.round-time-value')) === '30 s' &&
      (await page.locator('.arena-chip.on').count()) === 1 &&
      (await page.locator('.arena-chip[data-stage="sunflower-spin"]').getAttribute('aria-pressed')) === 'true',
    'saved match settings reload into Match Setup',
  );
  await context.close();
}

// ---------------------------------------------------------------- quality options + version
async function qualityRun(browser) {
  console.log('\n=== Quality options + version ===');
  const { context, page } = await newPage(browser, 'quality', { width: 1440, height: 900 });
  const canvasSize = () =>
    page.evaluate(() => {
      const c = document.getElementById('game-canvas');
      return { w: c.width, h: c.height };
    });
  const openOptions = async () => {
    await page.getByRole('button', { name: 'OPTIONS', exact: true }).click();
    await page.waitForTimeout(180);
    await page.getByRole('button', { name: 'Next options page' }).click();
    await page.waitForTimeout(140);
  };
  const closeOptions = async () => {
    await page.getByRole('button', { name: 'DONE' }).click();
    await page.waitForTimeout(180);
  };
  const qBtn = (label) => page.locator('.options-overlay .seg-btn[data-quality]', { hasText: label });

  await page.goto(`${BASE}/?qa=1&seed=42`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(700);
  let st = await getState(page);
  const badge = ((await page.textContent('.version-badge')) ?? '').trim();
  check(
    st.quality === 'high' &&
      st.version === PKG_VERSION &&
      badge === `v${st.version} · ${st.build}` &&
      /^v\d+\.\d+\.\d+ · \S+$/.test(badge),
    `desktop defaults to HIGH and shows version ${badge}`,
  );
  let size = await canvasSize();
  check(size.w === 1440 && size.h === 900, `HIGH uses the full native drawing buffer (${size.w}×${size.h})`);

  await openOptions();
  check(
    (await page.locator('.options-overlay .seg-btn[data-quality]').count()) === 2 &&
      (await qBtn('HIGH').getAttribute('aria-pressed')) === 'true' &&
      (await qBtn('LOW').getAttribute('aria-pressed')) === 'false',
    'options panel shows HIGH/LOW quality with HIGH active on desktop',
  );
  check(
    ((await page.textContent('.options-version')) ?? '').trim() === badge,
    'options panel shows the same version label as the title',
  );
  await shot(page, 'options-quality-high.png');

  await qBtn('LOW').click();
  await page.waitForTimeout(500);
  st = await getState(page);
  size = await canvasSize();
  check(
    st.quality === 'low' &&
      (await qBtn('LOW').getAttribute('aria-pressed')) === 'true' &&
      (await qBtn('HIGH').getAttribute('aria-pressed')) === 'false' &&
      (await page.evaluate(() => localStorage.getItem('hamster-ball-quality'))) === 'low',
    'selecting LOW switches quality live and persists it',
  );
  check(
    size.w === 1152 && size.h === 720,
    `LOW caps the drawing buffer to the 1280×720 budget (${size.w}×${size.h})`,
  );
  let v = await canvasVariance(page);
  check(v.variance > 10, `title canvas still renders after switching to LOW (var ${v.variance.toFixed(0)})`);
  await shot(page, 'options-quality-low.png');

  await closeOptions();
  await page.goto(`${BASE}/?qa=1&seed=42`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(500);
  st = await getState(page);
  size = await canvasSize();
  check(st.quality === 'low' && size.w === 1152 && size.h === 720, 'saved LOW persists across reload without a URL parameter');
  await openOptions();
  check((await qBtn('LOW').getAttribute('aria-pressed')) === 'true', 'saved LOW is shown active in Options after reload');
  await qBtn('HIGH').click();
  await page.waitForTimeout(500);
  st = await getState(page);
  size = await canvasSize();
  check(
    st.quality === 'high' &&
      size.w === 1440 &&
      size.h === 900 &&
      (await qBtn('HIGH').getAttribute('aria-pressed')) === 'true' &&
      (await page.evaluate(() => localStorage.getItem('hamster-ball-quality'))) === 'high',
    'selecting HIGH restores the native buffer live and persists',
  );
  await closeOptions();

  await page.goto(`${BASE}/?qa=1&seed=42&quality=low`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(500);
  check((await getState(page)).quality === 'low', '?quality=low overrides the saved HIGH setting on boot');
  await openOptions();
  check((await qBtn('LOW').getAttribute('aria-pressed')) === 'true', 'URL override is reflected in the Options panel');
  await qBtn('HIGH').click();
  await page.waitForTimeout(500);
  st = await getState(page);
  size = await canvasSize();
  check(
    st.quality === 'high' &&
      !new URL(page.url()).searchParams.has('quality') &&
      size.w === 1440 &&
      size.h === 900 &&
      (await page.evaluate(() => localStorage.getItem('hamster-ball-quality'))) === 'high',
    'choosing HIGH in Options clears the URL override and saves the choice',
  );
  await closeOptions();

  // Live quality switch from the pause menu keeps the match intact and resumes cleanly.
  await page.goto(`${BASE}/?qa=1&seed=42&stage=pantry-press&quality=high`, { waitUntil: 'load' });
  await waitGame(page);
  await waitScreen(page, 'countdown', 5000);
  await skipCountdown(page);
  await page.waitForTimeout(250);
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(180);
  await page.locator('.pause-buttons').getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await page.waitForTimeout(180);
  await page.getByRole('button', { name: 'Next options page' }).click();
  await page.waitForTimeout(140);
  await qBtn('LOW').click();
  await page.waitForTimeout(500);
  const pausedLow = await getState(page);
  check(
    pausedLow.paused && pausedLow.screen === 'playing' && pausedLow.quality === 'low',
    'switching quality from pause keeps the match paused and running',
  );
  await closeOptions();
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(400);
  const resumed = await getState(page);
  v = await canvasVariance(page);
  check(
    !resumed.paused && resumed.tick > pausedLow.tick && resumed.quality === 'low' && v.variance > 10,
    'match resumes cleanly after a live quality switch',
  );
  await context.close();

  // High-DPI screens: the drawing buffer follows the device pixel ratio, not 1×.
  const hidpi = await newPage(
    browser,
    'quality-hidpi',
    { width: 844, height: 390 },
    { deviceScaleFactor: 3, hasTouch: true, isMobile: true },
  );
  const hidpiSize = () =>
    hidpi.page.evaluate(() => {
      const c = document.getElementById('game-canvas');
      return { w: c.width, h: c.height, dpr: devicePixelRatio };
    });
  await hidpi.page.goto(`${BASE}/?qa=1&seed=42&touch=1&quality=high`, { waitUntil: 'load' });
  await waitGame(hidpi.page);
  await hidpi.page.waitForTimeout(450);
  const hdHigh = await getState(hidpi.page);
  let hd = await hidpiSize();
  check(
    hd.dpr === 3 && hdHigh.quality === 'high' && hd.w === 1688 && hd.h === 780,
    `HIGH on a 3× phone renders at 2× DPR (${hd.w}×${hd.h} @ ${hd.dpr}×)`,
  );
  await hidpi.page.goto(`${BASE}/?qa=1&seed=42&touch=1&quality=low`, { waitUntil: 'load' });
  await waitGame(hidpi.page);
  await hidpi.page.waitForTimeout(450);
  hd = await hidpiSize();
  check(
    hd.w === 1266 && hd.h === 585,
    `LOW on a 3× phone caps at 1.5× DPR (${hd.w}×${hd.h})`,
  );
  await hidpi.context.close();
}

// ---------------------------------------------------------------- localization + paged options
async function languageRun(browser) {
  console.log('\n=== Localization + paged Options ===');
  const { context, page } = await newPage(browser, 'language', { width: 1280, height: 720 });
  await page.goto(`${BASE}/?qa=1&seed=42&quality=high${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(450);

  let st = await getState(page);
  check(
    st.languagePreference === 'auto' &&
      st.locale === 'en' &&
      (await page.evaluate(() => document.documentElement.lang)) === 'en' &&
      ((await page.textContent('.title-lang-btn')) ?? '').trim() === 'English',
    'fresh English device defaults to Auto and shows English on the title globe button',
  );

  await page.getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await page.waitForTimeout(160);
  const panelFit = await page.evaluate(() => {
    const el = document.querySelector('.options-panel');
    return { h: el.offsetHeight, sh: el.scrollHeight, ch: el.clientHeight, vh: innerHeight };
  });
  check(
    ((await page.textContent('.page-current')) ?? '').trim() === 'Gameplay' &&
      ((await page.textContent('.options-overlay .value-btn')) ?? '').includes('Auto (English)') &&
      panelFit.sh <= panelFit.ch + 1 &&
      panelFit.h <= panelFit.vh,
    `Options opens on Gameplay as single-column rows that fit without scrolling (${panelFit.h}/${panelFit.vh} px)`,
  );

  // arrow page switcher
  const arrows = page.locator('.options-overlay .page-arrow');
  check((await arrows.count()) === 2, 'Options uses a pair of arrow buttons instead of tab headers');
  await arrows.last().click();
  await page.waitForTimeout(140);
  check(
    ((await page.textContent('.page-current')) ?? '').trim() === 'Display & Audio' &&
      (await page.locator('.options-overlay .seg-btn[data-quality]').first().isVisible()) &&
      !(await page.locator('.options-overlay .seg-btn[data-difficulty]').first().isVisible()),
    'next arrow shows Display & Audio and hides Gameplay rows',
  );
  await arrows.first().click();
  await page.waitForTimeout(140);
  check(
    ((await page.textContent('.page-current')) ?? '').trim() === 'Gameplay' &&
      (await page.locator('.options-overlay .seg-btn[data-difficulty]').first().isVisible()),
    'previous arrow returns to Gameplay',
  );

  // picker opens from Options language row
  await page.locator('.options-overlay .value-btn').click();
  await page.waitForTimeout(120);
  const pickerButtons = await page.locator('.language-picker-overlay .lang-btn').allTextContents();
  check(
    (await page.locator('.language-picker-overlay').isVisible()) &&
      (await page.locator('.language-picker-overlay .lang-btn.on').getAttribute('data-lang')) === 'auto' &&
      pickerButtons.some((t) => t.includes('Auto (English)')) &&
      pickerButtons.some((t) => t.includes('English')) &&
      pickerButtons.some((t) => t.includes('简体中文')) &&
      pickerButtons.some((t) => t.includes('Bahasa Melayu')) &&
      (await getState(page)).languagePickerOpen,
    'Language row opens the picker with Auto (English), English, 简体中文 and Bahasa Melayu',
  );
  await page.locator('.language-picker-overlay .lang-btn[data-lang="zh"]').click();
  await page.waitForTimeout(260);
  st = await getState(page);
  check(
    st.languagePreference === 'zh' &&
      st.locale === 'zh' &&
      (await page.evaluate(() => document.documentElement.lang)) === 'zh-CN' &&
      ((await page.locator('.options-overlay h2').textContent()) ?? '').trim() === '选项' &&
      ((await page.textContent('.page-current')) ?? '').trim() === '玩法' &&
      ((await page.textContent('.options-overlay .value-btn')) ?? '').trim().includes('简体中文') &&
      (await page.evaluate(() => localStorage.getItem('hamster-ball-lang'))) === 'zh' &&
      (await page.locator('.options-overlay').isVisible()) &&
      !(await page.locator('.language-picker-overlay').isVisible()),
    'choosing 简体中文 switches the whole Options panel live, closes the picker and persists zh',
  );
  await shot(page, 'options-language-zh.png');
  await page.locator('.options-overlay .panel-actions .btn.primary').click();
  await page.waitForTimeout(180);
  const zhMenu = (await page.locator('.title-screen .menu-buttons .btn').allTextContents()).map((t) => t.trim());
  check(
    zhMenu.join(',') === '开始比赛,帮助,选项' &&
      ((await page.locator('.tagline').textContent()) ?? '').includes('仓鼠') &&
      ((await page.textContent('.title-lang-btn')) ?? '').trim() === '简体中文',
    'title menu, tagline and globe button are localized after switching to Chinese',
  );
  const zhTitleText = ((await page.locator('.game-title').textContent()) ?? '').replace(/\s+/g, '');
  const zhTitleA = ((await page.textContent('.game-title .title-a')) ?? '').trim();
  const zhTabTitle = await page.title();
  check(
    zhTitleText === '仓鼠球' && zhTitleA === '仓鼠' && zhTabTitle === '仓鼠球',
    `Chinese title shows 仓鼠球 only and the tab title matches (${zhTitleText} · ${zhTabTitle})`,
  );
  const zhLegendCopy = ((await page.locator('.title-screen .legend').textContent()) ?? '').replace(/\s+/g, ' ');
  check(
    zhLegendCopy.includes('全屏') && !zhLegendCopy.includes('FPS'),
    'Chinese title legend maps F to 全屏',
  );
  await shot(page, 'title-zh.png');

  // globe button on the title opens the picker directly, without entering Options
  await page.locator('.title-lang-btn').click();
  await page.waitForTimeout(120);
  const zhPickerLabels = await page.locator('.language-picker-overlay .lang-btn').allTextContents();
  check(
    (await page.locator('.language-picker-overlay').isVisible()) &&
      !(await page.locator('.options-overlay').isVisible()) &&
      (await page.locator('.language-picker-overlay .lang-btn.on').getAttribute('data-lang')) === 'zh' &&
      zhPickerLabels.some((t) => t.includes('自动（English）')),
    'title globe button opens the language picker directly and Auto resolves the English device',
  );
  await shot(page, 'language-picker-zh.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  check(
    !(await page.locator('.language-picker-overlay').isVisible()) &&
      !(await page.locator('.options-overlay').isVisible()),
    'Escape closes the language picker opened from the title',
  );

  // reload persistence
  await page.reload({ waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(420);
  st = await getState(page);
  check(
    st.languagePreference === 'zh' &&
      st.locale === 'zh' &&
      (await page.evaluate(() => document.documentElement.lang)) === 'zh-CN' &&
      ((await page.locator('.title-screen .menu-buttons .btn').first().textContent()) ?? '').trim() === '开始比赛',
    'saved Chinese preference persists across reload',
  );

  // Auto returns to following the device language (English) and persists auto
  await page.locator('.title-lang-btn').click();
  await page.waitForTimeout(120);
  await page.locator('.language-picker-overlay .lang-btn[data-lang="auto"]').click();
  await page.waitForTimeout(260);
  st = await getState(page);
  check(
    st.languagePreference === 'auto' &&
      st.locale === 'en' &&
      (await page.evaluate(() => document.documentElement.lang)) === 'en' &&
      ((await page.locator('.title-screen .menu-buttons .btn').first().textContent()) ?? '').trim() === 'START MATCH' &&
      (await page.evaluate(() => localStorage.getItem('hamster-ball-lang'))) === 'auto',
    'choosing Auto follows the English device and persists auto',
  );

  // URL override wins on boot, then a manual pick clears it
  await page.goto(`${BASE}/?qa=1&seed=42&quality=high&lang=zh${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(420);
  st = await getState(page);
  check(
    st.languagePreference === 'zh' &&
      st.locale === 'zh' &&
      new URL(page.url()).searchParams.get('lang') === 'zh' &&
      ((await page.locator('.title-screen .menu-buttons .btn').first().textContent()) ?? '').trim() === '开始比赛',
    '?lang=zh overrides the saved Auto preference on boot',
  );
  await page.locator('.title-screen .menu-buttons .btn').nth(2).click(); // 选项
  await page.waitForTimeout(160);
  await page.locator('.options-overlay .value-btn').click();
  await page.waitForTimeout(120);
  check(
    (await page.locator('.language-picker-overlay .lang-btn.on').getAttribute('data-lang')) === 'zh' &&
      (await page.locator('.language-picker-overlay .lang-btn[data-lang="auto"]').textContent()).includes('自动（English）'),
    'URL override shows 简体中文 active and Auto still resolves the English device',
  );
  await page.locator('.language-picker-overlay .lang-btn[data-lang="auto"]').click();
  await page.waitForTimeout(260);
  st = await getState(page);
  check(
    st.languagePreference === 'auto' &&
      st.locale === 'en' &&
      !new URL(page.url()).searchParams.has('lang') &&
      (await page.evaluate(() => localStorage.getItem('hamster-ball-lang'))) === 'auto' &&
      ((await page.locator('.options-overlay h2').textContent()) ?? '').trim() === 'OPTIONS',
    'choosing Auto clears the ?lang= override and saves auto',
  );
  await page.locator('.options-overlay .panel-actions .btn.primary').click();
  await page.waitForTimeout(160);

  // Malay: pick from the title globe, verify live switch, options wording, compact fit and persistence.
  await page.locator('.title-lang-btn').click();
  await page.waitForTimeout(120);
  const msPickerLabels = await page.locator('.language-picker-overlay .lang-btn').allTextContents();
  check(
    msPickerLabels.some((t) => t.includes('Bahasa Melayu')) &&
      (await page.locator('.language-picker-overlay .lang-btn[data-lang="ms"]').count()) === 1,
    'language picker includes a Bahasa Melayu entry',
  );
  await page.locator('.language-picker-overlay .lang-btn[data-lang="ms"]').click();
  await page.waitForTimeout(280);
  st = await getState(page);
  const msMenu = (await page.locator('.title-screen .menu-buttons .btn').allTextContents()).map((t) => t.trim());
  const msTitleText = ((await page.locator('.game-title').textContent()) ?? '').replace(/\s+/g, ' ').trim();
  check(
    st.languagePreference === 'ms' &&
      st.locale === 'ms' &&
      (await page.evaluate(() => document.documentElement.lang)) === 'ms' &&
      (await page.title()) === 'Bola Hamster' &&
      msMenu.join(',') === 'MULA MAIN,BANTUAN,TETAPAN' &&
      ((await page.locator('.tagline').textContent()) ?? '').includes('empat ekor hamster') &&
      ((await page.textContent('.title-lang-btn')) ?? '').trim() === 'Bahasa Melayu' &&
      msTitleText === 'BOLA HAMSTER' &&
      (await page.evaluate(() => localStorage.getItem('hamster-ball-lang'))) === 'ms' &&
      !(await page.locator('.language-picker-overlay').isVisible()),
    `choosing Bahasa Melayu switches the title live and persists ms (${msTitleText} · ${msMenu.join(',')})`,
  );
  await shot(page, 'title-ms.png');
  await page.locator('.title-lang-btn').click();
  await page.waitForTimeout(140);
  const msAllLabels = await page.locator('.language-picker-overlay .lang-btn').allTextContents();
  check(
    (await page.locator('.language-picker-overlay .lang-btn').count()) === 4 &&
      (await page.locator('.language-picker-overlay .lang-btn.on').getAttribute('data-lang')) === 'ms' &&
      msAllLabels.some((t) => t.includes('Auto (English)')),
    'Malay picker shows four entries with Bahasa Melayu active and Auto resolving the English device',
  );
  await shot(page, 'language-picker-ms.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(140);

  await page.locator('.title-screen .menu-buttons .btn').nth(2).click(); // TETAPAN
  await page.waitForTimeout(180);
  const msGameplay = {
    title: ((await page.locator('.options-overlay h2').textContent()) ?? '').trim(),
    page: ((await page.textContent('.page-current')) ?? '').trim(),
    diffLabel: ((await page.locator('.options-overlay .opt-label').first().textContent()) ?? '').trim(),
    diffButtons: (await page.locator('.options-overlay .seg-btn[data-difficulty]').allTextContents()).map((t) => t.trim()).join(','),
    langValue: ((await page.locator('.options-overlay .value-btn').textContent()) ?? '').trim(),
  };
  check(
    msGameplay.title === 'TETAPAN' &&
      msGameplay.page === 'Permainan' &&
      msGameplay.diffLabel === 'Kesukaran' &&
      msGameplay.diffButtons === 'MUDAH,BIASA,SUSAH' &&
      msGameplay.langValue === 'Bahasa Melayu',
    `Malay Options shows TETAPAN / Permainan / Kesukaran and the active language (${msGameplay.page} · ${msGameplay.diffButtons})`,
  );
  await page.locator('.options-overlay .page-arrow').last().click();
  await page.waitForTimeout(160);
  const msDisplay = {
    page: ((await page.textContent('.page-current')) ?? '').trim(),
    labels: (await page.locator('.options-overlay .opt-page:not([hidden]) .opt-label').allTextContents()).map((t) => t.trim()).join(','),
    values: (await page.locator('.options-overlay .opt-page:not([hidden]) .seg-btn').allTextContents()).map((t) => t.trim()).join(','),
  };
  check(
    msDisplay.page === 'Paparan & Audio' &&
      msDisplay.labels === 'Kualiti,Bunyi,Papar FPS' &&
      msDisplay.values === 'TINGGI,RENDAH,ON,OFF,ON,OFF',
    `Malay Display & Audio uses Kualiti / Bunyi / Papar FPS with ON/OFF (${msDisplay.labels} · ${msDisplay.values})`,
  );
  await shot(page, 'options-ms.png');
  // Compact phone layout: Malay labels must still fit without scrolling at 844×390.
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(220);
  await page.locator('.options-overlay .page-arrow').first().click();
  await page.waitForTimeout(160);
  const msPhoneFit = await page.evaluate(() => {
    const el = document.querySelector('.options-panel');
    return { h: el.offsetHeight, sh: el.scrollHeight, ch: el.clientHeight, vh: innerHeight };
  });
  check(
    ((await page.textContent('.page-current')) ?? '').trim() === 'Permainan' &&
      msPhoneFit.sh <= msPhoneFit.ch + 1 &&
      msPhoneFit.h <= msPhoneFit.vh,
    `Malay Options fits without scrolling on 844×390 (${msPhoneFit.h}/${msPhoneFit.vh} px)`,
  );
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(160);
  await page.locator('.options-overlay .panel-actions .btn.primary').click();
  await page.waitForTimeout(160);

  // Reload persistence for Malay, then return to Auto (English) for the remaining flows.
  await page.reload({ waitUntil: 'load' });
  await waitGame(page);
  await page.waitForTimeout(420);
  st = await getState(page);
  check(
    st.languagePreference === 'ms' &&
      st.locale === 'ms' &&
      ((await page.locator('.title-screen .menu-buttons .btn').first().textContent()) ?? '').trim() === 'MULA MAIN',
    'saved Malay preference persists across reload',
  );
  await page.locator('.title-lang-btn').click();
  await page.waitForTimeout(120);
  await page.locator('.language-picker-overlay .lang-btn[data-lang="auto"]').click();
  await page.waitForTimeout(280);
  st = await getState(page);
  check(
    st.languagePreference === 'auto' &&
      st.locale === 'en' &&
      ((await page.locator('.title-screen .menu-buttons .btn').first().textContent()) ?? '').trim() === 'START MATCH',
    'choosing Auto from Malay returns to the English device',
  );

  // Live language switch from pause keeps the match paused and resumes cleanly.
  await page.goto(`${BASE}/?qa=1&seed=42&stage=pantry-press&quality=high${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(page);
  await waitScreen(page, 'countdown', 5000);
  await skipCountdown(page);
  await page.waitForTimeout(250);
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(180);
  await page.locator('.pause-buttons').getByRole('button', { name: 'OPTIONS', exact: true }).click();
  await page.waitForTimeout(180);
  await page.locator('.options-overlay .value-btn').click();
  await page.waitForTimeout(120);
  await page.locator('.language-picker-overlay .lang-btn[data-lang="zh"]').click();
  await page.waitForTimeout(280);
  const pausedZh = await getState(page);
  const roundChip = ((await page.textContent('.round-chip')) ?? '').trim();
  check(
    pausedZh.paused &&
      pausedZh.screen === 'playing' &&
      pausedZh.locale === 'zh' &&
      (await page.locator('.options-overlay').isVisible()) &&
      (await page.locator('.pause-overlay').isVisible()) &&
      ((await page.textContent('.options-overlay .panel-actions .btn.primary')) ?? '').trim() === '完成' &&
      roundChip.includes('回合'),
    `switching language from pause keeps the match paused with rebuilt HUD/Options (${roundChip})`,
  );
  await page.locator('.options-overlay .panel-actions .btn.primary').click();
  await page.waitForTimeout(160);
  const pausedAfterClose = await getState(page);
  check(
    pausedAfterClose.paused &&
      !(await page.locator('.options-overlay').isVisible()) &&
      (await page.locator('.pause-overlay').isVisible()),
    'closing Options returns to the paused overlay',
  );
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(420);
  const resumedZh = await getState(page);
  check(
    !resumedZh.paused && resumedZh.tick > pausedZh.tick,
    'match resumes cleanly after the live language switch',
  );
  const zhCardNames = (await page.locator('.hud .card-name').allTextContents()).map((s) => s.trim()).join(',');
  check(zhCardNames === '啃啃,饼干,团子,花生', `HUD score cards use localized hamster names (${zhCardNames})`);
  await shot(page, 'gameplay-zh.png');
  await page.evaluate(() => window.__hamsterBall.setTime(0.05));
  await waitScreen(page, 'roundResults', 6000);
  await page.waitForTimeout(250);
  const zhResultNames = (await page.locator('.round-results .result-name').allTextContents()).map((s) => s.trim());
  const zhResultHeader = ((await page.locator('.round-results .result-row.header .col-name').textContent()) ?? '').trim();
  const zhResultSet = [...zhResultNames].sort().join(',');
  const expectedZhSet = ['啃啃', '饼干', '团子', '花生'].sort().join(',');
  check(
    zhResultHeader === '仓鼠' && zhResultSet === expectedZhSet,
    `round results use localized hamster names and header (${zhResultHeader}: ${zhResultNames.join(',')})`,
  );
  await shot(page, 'round-results-zh.png');
  await context.close();

  // Device locale zh-CN on a fresh profile resolves Auto to Chinese.
  const zhDevice = await newPage(browser, 'language-zh-device', { width: 1280, height: 720 }, { locale: 'zh-CN' });
  await zhDevice.page.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { get: () => ['zh-CN', 'zh'] });
    Object.defineProperty(navigator, 'language', { get: () => 'zh-CN' });
  });
  await zhDevice.page.goto(`${BASE}/?qa=1&seed=42&quality=high${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(zhDevice.page);
  await zhDevice.page.waitForTimeout(420);
  const zhSt = await getState(zhDevice.page);
  check(
    zhSt.languagePreference === 'auto' &&
      zhSt.locale === 'zh' &&
      (await zhDevice.page.evaluate(() => document.documentElement.lang)) === 'zh-CN' &&
      ((await zhDevice.page.textContent('.title-lang-btn')) ?? '').trim() === '简体中文',
    'Auto follows a zh-CN device locale on a fresh profile',
  );
  await zhDevice.context.close();

  // Device locale ms-MY on a fresh profile resolves Auto to Malay.
  const msDevice = await newPage(browser, 'language-ms-device', { width: 1280, height: 720 }, { locale: 'ms-MY' });
  await msDevice.page.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { get: () => ['ms-MY', 'ms'] });
    Object.defineProperty(navigator, 'language', { get: () => 'ms-MY' });
  });
  await msDevice.page.goto(`${BASE}/?qa=1&seed=42&quality=high${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(msDevice.page);
  await msDevice.page.waitForTimeout(420);
  const msSt = await getState(msDevice.page);
  check(
    msSt.languagePreference === 'auto' &&
      msSt.locale === 'ms' &&
      (await msDevice.page.evaluate(() => document.documentElement.lang)) === 'ms' &&
      ((await msDevice.page.textContent('.title-lang-btn')) ?? '').trim() === 'Bahasa Melayu',
    'Auto follows a ms-MY device locale on a fresh profile',
  );
  await msDevice.context.close();

  // Unsupported device locale falls back to English for Auto.
  const frDevice = await newPage(browser, 'language-fr-device', { width: 1280, height: 720 }, { locale: 'fr-FR' });
  await frDevice.page.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { get: () => ['fr-FR', 'fr'] });
    Object.defineProperty(navigator, 'language', { get: () => 'fr-FR' });
  });
  await frDevice.page.goto(`${BASE}/?qa=1&seed=42&quality=high${QA_SCALE_PARAM}`, { waitUntil: 'load' });
  await waitGame(frDevice.page);
  await frDevice.page.waitForTimeout(420);
  const frSt = await getState(frDevice.page);
  check(
    frSt.languagePreference === 'auto' &&
      frSt.locale === 'en' &&
      (await frDevice.page.evaluate(() => document.documentElement.lang)) === 'en',
    'Auto falls back to English for an unsupported device locale',
  );
  await frDevice.context.close();
}

// ---------------------------------------------------------------- main
async function main() {
  const startedAt = Date.now();
  const onlyArg = process.argv.slice(2).find((a) => a.startsWith('--only='));
  const onlyFilter = (onlyArg ? onlyArg.slice('--only='.length) : process.env.HB_QA_ONLY ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const wants = (name) => onlyFilter.length === 0 || onlyFilter.some((f) => name.toLowerCase().includes(f));
  if (onlyFilter.length) console.log(`[qa] only flows matching: ${onlyFilter.join(', ')}`);

  await startServer();
  const browser = await chromium.launch({ args: QA_SOFTWARE ? [] : QA_GL_ARGS });
  try {
    console.log('\n=== WebGL backend ===');
    const backend = await webglBackend(browser);
    console.log(`  WebGL: ${backend.renderer || 'unavailable'}`);
    if (QA_SOFTWARE) {
      console.log('  HB_QA_SOFTWARE=1: software WebGL allowed; GPU flags disabled');
    } else {
      const hardware = backend.ok && !/swiftshader|llvmpipe|software/i.test(backend.renderer || '');
      if (!hardware) console.log('  Hint: set HB_QA_SOFTWARE=1 to run QA with software WebGL.');
      check(hardware, `Chromium WebGL uses hardware acceleration (${backend.renderer || 'unavailable'})`);
    }

    if (wants('desktop-high')) await desktopRun(browser, 'high', true);
    if (wants('desktop-low')) await desktopRun(browser, 'low', false);
    if (wants('language')) await languageRun(browser);
    if (wants('quality')) await qualityRun(browser);
    if (wants('match-setup')) await matchSetupRun(browser);
    if (wants('pwa')) await pwaRun(browser);
    for (const q of ['high', 'low']) {
      for (const stageId of STAGES) {
        if (wants(`stage-${stageId}-${q}`)) await stageRun(browser, q, stageId);
      }
    }
    if (wants('mobile')) await mobileRun(browser);
    if (wants('gamepad')) await gamepadRun(browser);
  } finally {
    await browser.close();
    stopServer();
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\n================ QA summary ================');
  console.log(`checks: ${results.length} total, ${results.length - failed.length} passed, ${failed.length} failed`);
  console.log(`screenshots: ${screenshots.length} written to docs/qa/`);
  console.log(`duration: ${((Date.now() - startedAt) / 1000).toFixed(1)} s | QA render scale: ${QA_SCALE}`);
  if (errors.length) {
    console.error(`console/page/request errors (${errors.length}):`);
    for (const e of errors) console.error('  ' + e);
  } else {
    console.log('console/page/request errors: none');
  }
  if (badRequests.length) {
    console.error(`non-local network requests (${badRequests.length}):`);
    for (const r of badRequests) console.error('  ' + r);
  } else {
    console.log('non-local network requests: none');
  }
  if (failed.length) {
    console.error('failed checks:');
    for (const f of failed) console.error('  - ' + f.label);
  }
  const ok = failed.length === 0 && errors.length === 0 && badRequests.length === 0;
  console.log(ok ? 'QA RESULT: PASS' : 'QA RESULT: FAIL');
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  stopServer();
  process.exit(1);
});
