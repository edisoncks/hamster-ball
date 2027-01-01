# Hamster Ball

A cosy, toy-box 3D sumo arena brawler for the browser. One human hamster in a rolling ball takes on three AI hamsters. Push rivals off the stage or into a hazard to score. By default rounds last 60 seconds and a match is six rounds across three stages; both are configurable in Match Setup. One winner.

Everything you see is procedural geometry and canvas-painted floor patterns. Everything you hear is synthesized at runtime with the Web Audio API. The game loads no image or audio files at runtime (the bundle contains only the rendered favicon/PWA icons and the social preview card in `public/`). It is installable as a PWA and plays offline after the first load.

![Hamster Ball title screen](docs/qa/title-high.png)

## Quick start

```bash
npm ci             # exact install from the pinned lockfile
npm run dev        # local dev server
npm run build      # typecheck + production build into dist/ (also writes the service worker)
npm run preview    # serve the built game offline
npm test           # Vitest unit tests (125 tests)
npm run qa         # Playwright smoke test + screenshots (run `npm run build` first)
```

Requires Node.js 22 or newer (pinned to 26.15.1 in `mise.toml`).

## How to play

- **Move** — WASD or arrow keys (camera-relative: up moves up-screen).
- **Dash** — Space. One burst per press (17 m/s for 0.18 s), 1.5 s cooldown, 1.5× hit power. The ring around your icon (and on the DASH button on mobile) shows the cooldown.
- **Pause** — P or Esc. **Restart match** — R. **Help** — H. **Mute** — M. **Fullscreen** — F (when the browser supports it). **Telemetry overlay** — T. **FPS counter** — the Show FPS selector in OPTIONS on the title or pause menu (the choice is saved).
- **Gamepad** (standard mapping) — in play: left stick or D-pad moves (camera-relative), A or RT dashes, Start pauses/resumes. On menus (title, match setup, options panel, language picker, install steps, help, pause, match results, fullscreen prompt): left stick or D-pad moves a highlighted selection, A confirms the selected button, B goes back. Start opens Match Setup on the title, starts from Match Setup, skips intros and pauses/resumes during play.

Push rivals over the rim or into a stage hazard. When a ball is eliminated, the last hamster that touched it within the previous 3 seconds earns +1. No touch, no point. Eliminated hamsters respawn after 1.6 s with 1 second of invulnerability (blinking). Heavy hits above 9 m/s stun both balls briefly.

By default a match is 6 rounds of 60 s across all three arenas, rotating Pantry Press → Counter Push → Sunflower Spin twice. Before starting, **START MATCH → MATCH SETUP** lets you change the number of rounds, the round time, and which arenas are in the pool. Highest total wins; a tie is a DRAW.

## Stages

| Stage | Setting | Mechanism |
|---|---|---|
| **Pantry Press** | A round chopping-block table (r 15 m) | Three rolling pins crush marked zones (r 6.5 m, radius 2.2 m) on a 4.5 s cycle. Red warning ring for 1.1 s, then the pin slams. |
| **Counter Push** | A square stone counter (30 × 30 m) | Piston rams punch in from the edges on a 5 s cycle, alternating north/south and east/west. A hit launches you across the counter at 37 m/s — body-block rivals into a lane. |
| **Sunflower Spin** | A rotating sunflower turntable (r 14.5 m) | The floor spins and drags rolling balls tangentially while two sweeper arms circle the hub, shoving anything they touch outward. You can slip around the arm tips at the rim. |

## Hamsters

| Name | Colour | Icon | Style (CPU) |
|---|---|---|---|
| **Nibbles** | Amber | Star | You! |
| **Biscuit** | Orange | Circle | Aggressive: chases the nearest rival, dashes when a push would send it toward an edge. |
| **Mochi** | Cream | Triangle | Cautious: holds the middle, strong edge avoidance, strikes when a rival is near an edge. |
| **Peanut** | Hazelnut | Square | Opportunist: hunts the rival nearest an edge, unpredictable dashes. |

Difficulty (EASY / NORMAL / HARD) changes reaction time, edge margin, aim error, prediction and mistake chance; the choice is saved in `localStorage`.

## UI and options

- Title: **START MATCH**, **HELP**, **OPTIONS**, plus a globe language button in the top-right corner. START MATCH opens the **MATCH SETUP** sheet: rounds 1–10 (default 6), round time 30–180 s in 15 s steps (default 60) and arena toggles for Pantry Press / Counter Push / Sunflower Spin (at least one, default all three), then PLAY or BACK. Choices are saved in `localStorage` and reused by REMATCH; the selected arenas repeat in canonical order. The shared OPTIONS panel (open from the title or pause menu) keeps the original single-column rows and splits them across two fixed pages with `← Page name →` arrows: **Gameplay** (Difficulty EASY / NORMAL / HARD and Language) and **Display & Audio** (Quality HIGH / LOW, Sound ON / OFF and Show FPS ON / OFF). No scrolling is needed even on small landscape screens. FULLSCREEN (when supported), INSTALL APP (when installable) and DONE stay below both pages, followed by the `v<version> · <build>` line. Quality changes apply live and persist; see Rendering and performance below. Pause menu: **RESUME**, **OPTIONS**, **QUIT TO TITLE**. Enter or Space opens Match Setup, then starts the match from it. The small badge in the bottom-right of the title screen shows the same version label.
- **Language** — English, Simplified Chinese and Bahasa Melayu are included. A fresh profile starts on **Auto**: it uses the first supported language in the browser's language list (`zh-*` → 简体中文, `ms-*` → Bahasa Melayu, `en-*` → English) and falls back to English for unsupported locales. The title globe button opens the language picker directly, so players who cannot read the English menu can switch without finding OPTIONS first; the Options → Gameplay → Language row opens the same picker. Choosing English, 简体中文, Bahasa Melayu or Auto applies live without reloading, updates the title (仓鼠球 in Chinese, two-tone characters without an English wordmark; Bola Hamster in Malay with the BOLA HAMSTER wordmark), the four hamster names (啃啃 / 饼干 / 团子 / 花生; Gigi / Biskut / Mochi / Kacang), the tagline, Options/HUD/stage text, the browser tab title and `document.documentElement.lang`, and persists in `localStorage` under `hamster-ball-lang`; explicit choices stop following the device until Auto is chosen again. Malay copy uses familiar game wording (ON/OFF, Dash, Gamepad, Papar FPS, Menu Utama, Jeda, Tetapan, Mula Main) rather than literal OS terms.
- URL options:
  - `?stage=<id>` — boot straight into a stage (`pantry-press`, `counter-push`, `sunflower-spin`; unknown values fall back to `pantry-press`). Round 1 starts there, then the match continues through the selected arena pool.
  - `?seed=<n>` — deterministic run (same seed and inputs give the same match).
  - `?quality=low|high` — force a quality preset for that load (overrides the saved choice; touch devices default to low). Changing quality in OPTIONS clears this override and saves the new choice.
  - `?lang=en|zh|ms` — force English, Simplified Chinese or Bahasa Melayu for that load (overrides the saved language preference). Choosing a language in the picker clears this override and saves the choice.
  - `?touch=1|0` — preview the mobile UI on desktop, or force keyboard layout on a touch device.
  - `?qa=1` — enable the debug hooks (`window.__hamsterBall`) used by the QA script (the debug snapshot includes `languagePreference`, `locale` and `languagePickerOpen`). QA-only `?scale=<0.25..1>` multiplies the WebGL drawing-buffer ratio (0.5 halves it) for fast logic runs; screenshots temporarily set it back to 1, which keeps the selected quality's DPR.
- Mobile: play in landscape. A dynamic virtual joystick appears where you touch the left half of the screen, and a dashed resting ghost pad sits bottom-left when idle as a hint for where to drag; a DASH button with a cooldown ring and a pause button sit on the right. Portrait shows a rotate gate. On touch devices the game asks **"Play fullscreen?"** on the title screen every launch so the browser address bar stops eating the screen; **FULLSCREEN / EXIT FULLSCREEN** live in the OPTIONS panel on the title and pause menu. "NOT NOW" hides the prompt for that session only (no preference is saved) and the prompt asks again on the next launch. On mobile and touch browsers the prompt always shows on launch whenever the Fullscreen API exists — display mode (standalone or fullscreen), `fullscreenEnabled`, and touch-mode detection do not suppress it, so a home-screen shortcut that still shows system bars asks too and one tap on GO FULLSCREEN removes them. It is skipped only when the Fullscreen API is unavailable. During fullscreen play the mouse cursor hides after 1.5 s of inactivity and comes back as soon as the mouse moves.

## Tips

- A clean dash hit knocks a rival about 9 metres — enough to eject from well inside the rim. Dash from the centre side of your target.
- Body-checking a rival near the edge walks it outward; you do not need a dash to finish a wobbling opponent.
- On Pantry Press, watch the pin's growing shadow and leave the zone before the slam; the pin hits at the end of the descent.
- On Counter Push, rams only shove — they never score by themselves. The point goes to whoever touched the victim last.
- On Sunflower Spin, the arms are solid: you cannot pass through them, but you can go around the tips or let an arm carry you to the rim.

## Rendering and performance

Static stage and title props are merged into a few spatial vertex-coloured batches, keeping the same geometry, shadows and colours with far fewer draw calls. High quality always renders the 3D view at its DPR-capped resolution (up to 2× the device pixel ratio); low quality can step down only after sustained slow frames during visible, focused, active play (never on menus, pauses or CPU stalls).

The **Quality** segments in OPTIONS → **Display & Audio** (or `?quality=high|low`) choose the preset: HIGH uses DPR up to 2, MSAA, a 2048² shadow map, full particles and props; LOW caps the buffer at 1280×720, disables MSAA, uses a 1024² shadow map with blob shadows on balls, ×0.45 particles and ×0.55 decorative props. Switching applies immediately from the title or pause menu without losing match state.

## Commands and checks

```
npx tsc --noEmit    # strict typecheck
npm test            # 125 unit tests (Vitest, no browser needed)
npm run build       # typecheck + production bundle + service worker precache
npm run qa          # preview server + Playwright smoke test, saves docs/qa/*.png
node scripts/qa.mjs --only=language,desktop-high   # run selected QA flows only
HB_QA_SOFTWARE=1 npm run qa   # allow software WebGL when no GPU is available
HB_QA_SCALE=1 npm run qa      # disable the QA-only low-res drawing-buffer scale
```

QA launches Chromium with ANGLE's OpenGL/D3D12 backend (`--use-gl=angle --use-angle=gl --ignore-gpu-blocklist --enable-gpu-rasterization`) and checks at startup that WebGL is hardware accelerated; in WSL this uses the Windows GPU through D3D12. Logic flows render the 3D canvas at scale 0.5 (override with `HB_QA_SCALE`), use QA-only hooks to skip countdowns and fast-forward simulation without intermediate frames, and temporarily restore full resolution for screenshots.

Tool versions are pinned exactly in `package.json` (and Node in `mise.toml`).

## Install as an app (PWA)

The built game ships a web app manifest (`public/manifest.json`), rendered capsule-ball icons, and a build-generated service worker (`dist/sw.js`). Open **OPTIONS** on the title screen and tap **INSTALL APP**: browsers that offer installation (`beforeinstallprompt`) get the native install dialog, while Android/iOS browsers without that event show the browser menu steps instead. You can also use the browser's own **Install app** / **Add to Home Screen** action. The manifest requests true fullscreen display (`display_override: ["fullscreen", "standalone"]`, with standalone as the fallback for browsers that cannot hide the status bar), so on Android Chromium the installed app launches in a landscape window without browser chrome or the system status bar. Existing installs may need to be removed and reinstalled to pick up a display-mode change. On iOS, home-screen web apps always show the status bar — that is a platform limitation; Safari also does not support the in-browser Fullscreen API. After the first complete load the installed app boots offline from the service-worker precache. A new deploy refreshes the cache on the next load.

The favicon and app icons are rendered from the game's own 3D hamster ball (Nibbles in the gacha capsule) on a sky-blue badge with an ink outline.

**Brave on Android:** Brave currently installs PWAs as home-screen shortcuts that open inside Brave instead of standalone apps (upstream issue [brave-browser #56133](https://github.com/brave/brave-browser/issues/56133)), and recent Brave builds hide the standalone Install entry. Use Chrome or Edge on Android for a standalone app, or enable `brave://flags/#android-install-any-page-as-diy-app-stopgap` in Brave to restore the install-as-app option.

## Versioning and releases

`package.json` `"version"` is the single source of truth (semantic versioning: PATCH for fixes/docs, MINOR for new features, MAJOR for incompatible changes). At build time Vite injects that version plus a build ID — the first 7 characters of `GITHUB_SHA` in GitHub Actions, or a timestamp for local builds — and the app displays `v<version> · <build>` on the title screen and in the Options panel. `window.__hamsterBall.getDebugState()` also exposes `version` and `build`.

Release checklist:

1. Run the checks: `npx tsc --noEmit`, `npm test`, `npm run build`, `npm run qa` (green, with updated QA screenshots/docs).
2. Bump the version and lockfile without tagging yet (current release: `1.6.0`):
   `npm version patch --no-git-tag-version` (use `minor` or `major` as appropriate; updates `package.json` and `package-lock.json`).
3. Commit the release, including the version bump, docs and QA screenshots, with a Conventional Commit such as `chore(release): v1.6.0` (or include the bump in the feature/fix commit).
4. Tag and push:
   `git tag -a v1.6.0 -m "Hamster Ball v1.6.0"`
   `git push && git push --tags`
5. Watch the Pages workflow (`.github/workflows/pages.yml`): it runs typecheck, tests and build with the commit SHA as the build ID, then deploys `dist/`.
6. Verify the live title/Options label shows `vX.Y.Z · <short sha>` matching the released commit. Returning players with an old PWA cache see the previous version/build label until the new service worker takes over on reload or next launch.

## Deploying to GitHub Pages

The build is fully static and uses relative paths (`base: './'` in `vite.config.ts`), so it works from a project page such as `https://<user>.github.io/hamster-ball/`.

A workflow is included at `.github/workflows/pages.yml`. To publish:

1. Push the repository to GitHub (the default branch is `main`).
2. In the repository settings, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** (or let the workflow's `configure-pages` step enable it).
3. Every push to `main` (or a manual `workflow_dispatch`) runs typecheck, unit tests, build (including `sw.js`), and deploys `dist/`.

The game needs no server, no environment variables and makes no external requests. `?qa=1` debug hooks are inert unless that query parameter is present.

## License

[MIT](LICENSE) © 2026 Edison Chong. Third-party dependencies keep their own licenses (Three.js is MIT).

## Credits

Built with Vite, TypeScript (strict) and Three.js. All art, audio and code are original and procedural. See `AGENTS.md` for the implementation reference and `PLAN.md` for the milestone checklist.
