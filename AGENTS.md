# AGENTS.md — Hamster Ball implementation reference

Maintainer reference: architecture map, contracts, rendering rules, gameplay systems, final tuning table, debug hooks and known limitations.

## Stack and commands

- Vite + TypeScript (strict) + Three.js. No UI framework. Runtime dependency: `three`.
- Dev dependencies: `typescript`, `vite`, `@types/three`, `vitest`, `playwright` (QA only).
- Deploy: `.github/workflows/pages.yml` builds and deploys `dist/` to GitHub Pages on push to `main`; `vite.config.ts` sets `base: './'` so the bundle works from a project subpath.
- `npm run dev` / `npm run build` / `npm run preview` / `npm test` / `npm run qa` (`qa` needs a prior `npm run build`). `npm run build` runs `tsc --noEmit`, `vite build`, then `node scripts/build-sw.mjs` to write `dist/sw.js`.
- Fully offline runtime: no CDN, no remote fonts, no network requests (enforced by the QA script). After the service worker installs, the built game also boots offline.

### Pinned tool versions

All tool versions are exact (no ranges) in their config files:

| Tool | Version | Pinned in |
|---|---|---|
| Node.js | 26.15.1 | `mise.toml` (also `engines.node >= 22` in `package.json`) |
| npm | 11.21.3 | `packageManager` in `package.json` |
| three | 0.188.0 | `package.json` dependencies |
| @types/three | 0.188.0 | `package.json` devDependencies |
| typescript | 5.9.3 | `package.json` devDependencies |
| vite | 8.4.6 | `package.json` devDependencies |
| vitest | 5.1.2 | `package.json` devDependencies |
| playwright | 1.64.1 | `package.json` devDependencies (matches cached Chromium 1248 / 156.0.8078.4) |

`package-lock.json` locks the full transitive tree. Run `npm ci` for an exact install.

## Architecture map

```
index.html               canvas + #ui root + style.css link
src/main.ts              URL options (?stage, ?seed, ?quality, ?touch, ?qa, QA-only ?scale), bootstrap, debug hook install, production service-worker registration
src/app/game.ts          renderer/scene wiring, fixed-step loop, screen state machine, input merge, debug hooks
src/app/title-scene.ts   title backdrop: turntable + four idling hamster balls + props
src/core/config.ts       shared tuning numbers, difficulty table, stage ids, rotation, storage keys
src/core/version.ts      app version + build id from Vite defines, display label formatter
src/i18n/en.ts           English message catalog (source of truth for keys and placeholders)
src/i18n/zh.ts           Simplified Chinese catalog typed against every English key
src/i18n/index.ts        t()/translate()/formatMessage(), hamsterName(id), locale state + document.lang/document.title, Auto/locale resolution, stored preference + ?lang override helpers
src/env.d.ts             Vite client types + __APP_VERSION__ / __BUILD_ID__ globals
src/core/match-settings.ts  MatchSettings type, defaults/limits, validation/persistence, stage-order builder
src/core/math.ts         clamp, lerp, damp, easing, 2D vector helpers
src/core/rng.ts          mulberry32 RNG class (state exposed for snapshots) + seed hashing
src/core/types.ts        InputState, BallSnapshot, KOCause
src/core/input.ts        KeyboardState, inputToWorld / worldToInput (camera-relative mapping)
src/core/gamepad.ts      pure gamepad mapping (standard mapping, deadzone, edges) + GamepadSource poller
src/core/adaptive-resolution.ts  frame-time EMA controller for the low-quality 3D drawing-buffer scale (active-play guardrails)
src/core/collision.ts    circle/rounded-rect SDFs, closest point on segment
src/core/visual-quality.ts  high/low presets, quality storage/precedence, ?quality / ?touch resolution
src/core/roster.ts       Nibbles / Biscuit / Mochi / Peanut (colour, icon shape, personality; English names are stable identifiers)
src/actors/hamster/physics.ts    BallState, applyControl (move/slip/dash), collidePair (impulse, stun, lastTouch)
src/actors/hamster/model.ts      procedural flat-shaded hamster in a gacha capsule, rolling, counter-rotation, face swaps
src/actors/hamster/controller.ts PlayerController: keyboard + joystick + gamepad + dash buffers -> InputState
src/actors/hamster/ai.ts         BotController: 3 personalities, difficulty tuning, escape simulation
src/round/sim.ts         MatchSim: fixed-step world, timer ticks, KOs, respawns, standings, snapshots
src/round/scoring.ts     creditForKO, sortStandings, matchWinner
src/round/respawn.ts     chooseRespawnPoint
src/stages/stage.ts      StageLike contract, SimContext, HazardEvent, StageVisual
src/stages/registry.ts   the only module importing stage folders; createStage(id, seed), listStages()
src/stages/README.md     stage contract + per-stage summary
src/stages/pantry-press/ config.ts, hazards.ts (schedule + fixedUpdate), visuals.ts, stage.ts
src/stages/counter-push/ config.ts, hazards.ts, visuals.ts, stage.ts
src/stages/sunflower-spin/ config.ts, hazards.ts, visuals.ts, stage.ts
src/rendering/palette.ts      the limited palette (pure data) + shadeHex/mixHex
src/rendering/materials.ts    cached flat Lambert + basic materials, shared vertex-coloured flat Lambert, shared-material tracking
src/rendering/canvas-textures.ts  offscreen-canvas floor patterns, blob shadow, stripe pattern
src/rendering/props.ts        procedural prop factories (jars, cup, spoon, basil, sunflower, ...)
src/rendering/static-batch.ts  merges static flat-coloured props into vertex-coloured meshes per angular quadrant
src/rendering/environment.ts  sky dome (vertex colours) + hemisphere light + shadow-casting sun
src/rendering/camera.ts       CameraRig: smoothed framing camera, title orbit, shake
src/rendering/effects.ts      pooled flat-graphic particles (discs, rings, stars, confetti)
src/rendering/dispose.ts      subtree disposal that skips shared materials
src/audio/engine.ts       AudioEngine: lazy AudioContext, music/SFX buses, song scheduler, ducking, mute
src/audio/sfx.ts          pure SFX parameter builders + SfxPlayer synthesis
src/audio/music/compiler.ts   song format, validation, compilation (pure)
src/audio/music/songs.ts      five data-only song definitions
src/ui/dom.ts             DOM/SVG helpers, shape icons, hazard pictograms
src/ui/hud.ts             HUD: timer, 4 score cards, dash ring, toasts, hint
src/ui/screens.ts         localized title (+ version badge + globe language button), match setup sheet, two-page single-column options panel (arrow page switcher, language value button), shared language picker sheet, install help sheet, stage intro, countdown, results, help, pause overlays; destroy() allows live rebuilds
src/ui/style.css          Papercraft Toy-Box UI stylesheet (linked from index.html)
src/mobile/joystick.ts    VirtualJoystick (pointer events + resting ghost pad), MobileControls (DASH + pause), rotate gate
src/mobile/fullscreen.ts  Fullscreen API helpers (request/exit/toggle/change, landscape lock attempt)
src/mobile/install.ts     InstallManager: beforeinstallprompt deferring, appinstalled/standalone watch, platform steps
tests/                    Vitest suites (14 files, 120 tests)
scripts/qa.mjs            Playwright smoke test + screenshots into docs/qa/
scripts/build-sw.mjs      post-build generator for dist/sw.js (precache list + content-hash cache version)
docs/qa/                  56 generated QA screenshots (README embeds title-high.png)
public/og-image.jpg       1200x630 JPEG link-preview card (copied to dist root by Vite)
public/manifest.json      PWA manifest (fullscreen display_override + standalone fallback, landscape, sky theme, 192/512 any + 512 maskable PNG icons)
public/favicon.ico        rendered capsule-ball favicon (16/32/48 PNG entries) + public/icons/*.png (16/32, 180 apple-touch, 192/512 any, 512 maskable)
.github/workflows/pages.yml  GitHub Pages build + deploy workflow
LICENSE                  MIT license (Copyright (c) 2026 Edison Chong)
```

## Fixed-step simulation

- `FIXED_DT = 1/60`. `Game` accumulates frame time and runs up to 5 fixed steps per frame; rendering interpolates ball positions with `alpha = accumulator / FIXED_DT`.
- All timers are integer ticks: round clock (default 3600 = 60 s; per-match setting 30–180 s = 1800–10800 ticks), countdown (180), respawn delay (96), invulnerability (60), dash duration (11 motion ticks), dash cooldown (90), stun (12), KO credit window (180 = 3.0 s, inclusive).
- `MatchSim.roundTicksTotal` holds the configured round length (default 3600 ticks); `setupRound()` sets `roundTicksLeft = roundTicksTotal` and `setTime()` clamps to it. `stageOrder.length` is the number of rounds in the match (default 6).
- Per playing step, in order: (1) timers + respawns, (2) ball–ball collisions in id order (de-overlap, impulse, stun, `lastTouch` refresh for both), (3) player/bot inputs → `applyControl` (dash trigger, accel, slip decay, excess-speed bleed), (4) integrate positions, floor support check, falls (`y < -3.0` queues a KO), (5) `stage.fixedUpdate(dt, t, ctx)`, (6) resolve all queued KOs in ball-id order (credit + score + event), (7) decrement round clock; at 0 → `phase = 'roundOver'` and no further steps.
- Round ends exactly after `roundTicksTotal` playing ticks (3600 by default). Hazard schedules advance only during play (`t = playTick * FIXED_DT`). Scoring is ignored outside `phase === 'playing'`.
- KO credit: `creditForKO(lastTouch, ballId, tick)` returns the last *other* ball that touched the victim within the previous 180 ticks. Hazard hits (rams, sweeper arms, floor drag) never write `lastTouch`.
- Respawn: 96 ticks after elimination, at the spawn point maximizing minimum distance to active rivals (ties → earliest index), with 60 ticks of invulnerability. While invulnerable a ball cannot be eliminated and is clamped inside the floor footprint.
- Determinism: all gameplay randomness uses seeded `RNG` instances (match, bots, stages). `MatchSim.getSnapshot()` returns JSON-serializable state including `rng.state` and stage hazard state; tests assert identical snapshots for identical seed + inputs.

## Screen state machine (`Game`)

`title → stageIntro → countdown → playing → roundResults → (next stageIntro | matchResults) → title`, with pause/help overlays freezing the sim over `countdown`/`playing`.

- Title: 3D title scene, START MATCH, HELP, OPTIONS, and a globe **language button** top-right showing the resolved native language (`English` / `简体中文`) that opens the shared language picker directly. START MATCH opens the MATCH SETUP sheet (shared render over the title): rounds stepper 1–10 (default 6), round time stepper 30–180 s in 15 s steps (default 60), arena toggle chips for Pantry Press / Counter Push / Sunflower Spin (at least one selected; the last selected chip is locked), PLAY and BACK. Settings persist in localStorage `hamster-ball-match` (JSON, validated/normalised on load), update immediately, are reused by REMATCH, and are editable only from the title. The shared OPTIONS panel (opened from the title OR pause) keeps the original single-column rows and uses a fixed two-page `← Page name →` arrow switcher, so it never scrolls: **Gameplay** has Difficulty EASY / NORMAL / HARD (persisted in `hamster-ball-difficulty`) and Language (value button opening the language picker); **Display & Audio** has Quality HIGH / LOW (persisted in `hamster-ball-quality`), Sound ON / OFF (`hamster-ball-mute`) and Show FPS ON / OFF (`hamster-ball-fps`). Below both pages are FULLSCREEN (when supported), INSTALL APP (only when installable; see PWA), DONE and the `v<version> · <build>` line. Keyboard M and F still toggle sound and FPS. The title bottom-right shows the same version badge. Selecting Quality applies live (rebuilds renderer/canvas + visuals, preserving sim/pause state) and removes any `?quality=` URL override. Enter/Space opens Match Setup from the title and starts the match when Match Setup is open. On touch devices a "Play fullscreen?" prompt (dismissal persisted in `hamster-ball-fullscreen-ask`) is shown above the title until answered. Pause menu: RESUME, OPTIONS, QUIT TO TITLE.
- Language and localization: `src/i18n` holds typed English + Simplified Chinese catalogs (`en` is the key/placeholder source of truth; `zh` is `Record<MessageKey, string>`), a tiny `{placeholder}` interpolator and no runtime dependencies. Preference is `auto | en | zh` (persisted in `hamster-ball-lang`; default `auto`). Resolution: valid `?lang=en|zh` override → stored preference → `navigator.languages` in order (`zh*` → `zh`, `en*` → `en`) → English fallback; selecting a language persists the preference and clears `?lang=`; selecting Auto resumes following the device locale. All screens, HUD, toasts, stage names/blurbs/mechanisms (live getters on the stage object), the title lockup (`title.nameA`/`title.nameB`), hamster display names (`hamsterName(id)` → `hamster.nibbles`…`hamster.peanut`), install steps, match setup and mobile controls/rotate gate use `t()`; install and rotate copy embed `{name}` from `app.name`. Changing language replays the Screens DOM with a fresh localized instance, re-applies persisted control state, restores title/pause/options visibility and refreshes HUD/mobile/rotate gate while preserving the paused simulation; `document.documentElement.lang` and `document.title` (`app.name`) are kept in sync. Telemetry/debug strings, `ROSTER[].name` identifiers and key caps stay English; the static PWA manifest name and HTML `<title>`/OG tags stay Hamster Ball until the app boots.
- Gamepad (polled once per frame in `Game.pollGamepad`): in play left stick / D-pad → `PlayerController.setGamepad`; A or RT → dash (edge, same 0.12 s buffer as touch/Space); Start = open Match Setup on title, start from Match Setup, skip intro, pause/resume. Menus (title, match setup, options panel, language picker, install help sheet, help, pause, match results, fullscreen prompt) are navigable: stick / D-pad moves a `.pad-focus` highlight over the visible buttons (with 380 ms/170 ms stick repeat), A confirms the highlighted button, B goes back (closes language picker/install sheet/setup/options/help, resumes from pause). Switching Options pages rebuilds the focus list while keeping focus on the arrow. A confirm never also buffers a dash. The screen is captured at entry so one press never triggers two actions. P/Esc closes the language picker, install sheet, Match Setup or options panel before pausing/resuming; title confirm shortcuts are blocked while the picker is open.
- Stage intro card: 6 s, skippable with any key/click after 0.2 s.
- Countdown: 3-2-1-GO with beeps (180 ticks), GO banner hides after 0.75 s or when the round ends.
- Playing: HUD updates each frame; P/Esc pause; H help; R instant restart; M mute; F toggles the FPS counter (also on the title and pause menus; persisted); T telemetry. `visibilitychange` auto-pauses. The FPS counter is a small monospace readout in the bottom-left corner, refreshed 4 times per second from the smoothed frame rate. In fullscreen during active play, the mouse cursor hides after 1.5 s of pointer inactivity (`CURSOR.idleHideSeconds`) and returns on any pointer movement or press; pause, help, menus, results and windowed play keep it visible.
- Round results: sorted by round score, next-arena preview (or FINAL ROUND notice on the last round), SPACE/click or auto-advance after 6 s.
- Match results: winner banner or DRAW, final table, REMATCH (resets scores, reuses the saved match settings, straight to round 1 countdown) and TITLE.
- `?stage=<id>` boots straight into a match starting at that stage (countdown, no title/intro); unknown ids fall back to `pantry-press`. `rotationStartingAt` rotates the 6-round order from that stage.

## Stage contract (`StageLike`)

`id, name, blurb, mechanism, accent, spawnPoints, floorContains(x,z), edgeDistance(x,z), isDangerous(x,z,t), fixedUpdate(dt,t,ctx), createVisual(scene,quality), getDebugState()`.

- Stages act on the sim only through `SimContext`: `eliminate(id, cause)`, `setVelocity(id, vx, vz, { cancelDash? })`, `emit(hazardEvent)`, `getBalls()`. Queued eliminations ignore invulnerable, unsupported or already-queued balls.
- `isDangerous(x, z, t)` is a pure function of play time derived from the precomputed seeded schedule, so AI, hit tests and visuals agree.
- `createVisual` builds the diorama and returns `{ update(dt, t), dispose() }`. Visual time `t` follows a fractional play-time tick.
- Stage-specific numbers live in each stage's `config.ts`; `createStage(id, seed)` in `registry.ts` is the only importer of stage folders.

### Stage mechanics (final)

- **Pantry Press** — circular table r = 15 m. 3 crush zones at r = 6.5 m, 120° apart, zone radius 2.2 m. 4.5 s cycle (270 ticks): warn 1.1 s, slam 0.35 s (pin drops y 8 → 0.6, crush test at the end = tick 87), lift 0.6 s. 64-cycle seeded shuffle never repeats a zone. Spawns at r = 9.5 m, 45° offset from zones.
- **Counter Push** — rounded square 30×30 m, corner radius 3 m. 4 rams on the mid-edges (width 6 m, height 0.9 m, reach 10 m). 5.0 s cycle (300 ticks), alternating cycles: N+S, then E+W. Warn 0.8 s, punch 0.3 s (linear sweep inward; each ball launched once per ram per cycle inward at 37 m/s, dash cancelled; the launch clears the 30 m counter so lane hits ring out off the opposite edge), retract 0.6 s. Hit lane half-width 3.55 m (ram half 3 + ball radius). Spawns at (±8.5, ±8.5).
- **Sunflower Spin** — round turntable r = 14.5 m. Floor ω = 0.22 rad/s, velocity coupling 1.2 s⁻¹ toward `ω × r` for grounded balls rolling at or below top speed (launched balls keep momentum). Two opposite arms from the hub: length 13 m, thickness 0.6 m, height 0.8 m, ω = 1.05 rad/s. While a ball overlaps the arm rectangle (|perp| ≤ 0.85 m, |s| ≤ 13.55 m) its velocity is forced **every tick** to arm surface velocity + 3 m/s outward along the arm (dash cancelled), so the arm is solid and balls cannot cross the arm line; the `sweep` sound/effect event is throttled to once per 12 ticks per ball. Arms leave a ~0.95 m rim lane around each tip. Spawns at r = 9.5 m, 45° offset from the arms at t = 0.

## Ball physics (final tuning table)

| Metric | Value |
|---|---|
| Fixed simulation rate | 60 Hz |
| Ball radius | 0.55 m |
| Top speed | 8.5 m/s |
| Acceleration | 24 m/s² |
| Rolling resistance (no input, ≤ top speed) | 7 m/s² |
| Excess speed decay (> top speed, e.g. dash/hit momentum) | 20 m/s² |
| Lateral slip decay | 8 s⁻¹ |
| Dash speed / duration / cooldown | 17 m/s / 0.18 s (11 ticks) / 1.5 s from press |
| Dash collision multiplier | 1.5× |
| Dash buffer (human input) | 0.12 s |
| Ball–ball restitution | 0.70 |
| Heavy-hit stun | 0.2 s (12 ticks) when closing speed > 9 m/s (both balls) |
| Gravity / kill plane | −22 m/s² / centre y < −3.0 |
| Round length / countdown | 60 s default (3600 ticks); 30–180 s selectable / 3 s (180 ticks) |
| Respawning delay / invulnerability | 1.6 s (96 ticks) / 1.0 s (60 ticks) |
| KO credit window | 3.0 s (180 ticks, inclusive) |
| Match length | 6 rounds default (1–10 selectable); selected stage pool repeated in canonical order (default 1-2-3-1-2-3) |
| Stage 1: zones / ring / zone radius | 3 / 6.5 m / 2.2 m |
| Stage 1: cycle / warn / slam / lift | 4.5 s / 1.1 s / 0.35 s / 0.6 s (pin 8 → 0.6) |
| Stage 2: cycle / warn / punch / retract | 5.0 s / 0.8 s / 0.3 s / 0.6 s |
| Stage 2: ram width / reach / shove | 6 m / 10 m / 37 m/s inward |
| Stage 3: floor angular speed / coupling | 0.22 rad/s / 1.2 s⁻¹ |
| Stage 3: sweeper angular speed / arm length / thickness / height | 1.05 rad/s / 13 m / 0.6 m / 0.8 m |
| Stage 3: arm contact push | surface velocity + 3 m/s outward along the arm |
| AI reaction time E/N/H | 0.30 / 0.20 / 0.10 s |
| AI edge margin E/N/H | 1.0 / 1.4 / 1.8 m |
| AI aim error E/N/H | 0.35 / 0.18 / 0.06 rad |
| AI lookahead E/N/H | 0.1 / 0.25 / 0.4 s |
| AI mistake chance E/N/H | 0.12 / 0.05 / 0.01 |
| Camera FOV / pitch | 42° / 52° |
| Camera follow | 21.5 m behind the player ball, look target ≥ 5 m inside the rim, target smoothing 6.5 s⁻¹ |
| Title orbit | radius 14.2 m, height 6.3 m, 0.12 rad/s |
| Stage intro / results auto-advance / GO banner / hint | 6 s / 6 s / 0.75 s / 10 s |
| High quality | DPR cap 2, antialias on, shadow map 2048, particles ×1, prop density 1 |
| Low quality | DPR cap 1.5, budget 1280×720, antialias off, shadow map 1024, blob shadows, particles ×0.45, prop density 0.55 |

## AI (`BotController`)

- Bots return the same `InputState` as the human controller; never touch physics directly. Decisions refresh every `reaction` seconds; the dash flag lasts one tick.
- Target selection: aggressive → nearest rival; opportunist → rival nearest an edge; cautious → rival near an edge within 13 m, otherwise holds a ring at radius 2.4–4.6 m around the centre (never the hub, where arms always cross).
- Steering: push from the centre side of the target; otherwise swing around to the inside.
- Candidate scoring (16 directions): goal alignment, edge penalties at predicted positions, hazard checks at now / +0.08 s / +0.15 s / +0.22 s / +0.35 s / +0.55 s / +0.82 s / +1.1 s using `isDangerous`, plus a stickiness bonus for the previous direction.
- When currently inside a hazard, a 24-direction forward simulation (1.2 s, real accel/slip/bleed model) picks the earliest safe exit that stays on the floor and does not re-enter; bots commit to it and do not dash.
- Dash decisions need: cooldown ready, clearly centre-side right now (current radial geometry), aligned, target within ~3.9 m of its predicted position, target near an edge (< 8.5 m) or its exit path outside the floor, and a clear dash corridor ahead (edge margin 0.7, no hazard at arrival time). Opportunist adds reaction-scaled random dashes.
- Mistakes rotate the chosen direction by 60°–120° with probability `mistake`.

## Rendering rules (Papercraft Toy-Box)

- Flat-shaded `MeshLambertMaterial` everywhere (`flatShading: true`) and unlit `MeshBasicMaterial` for telegraphs/particles. No textures in 3D except procedural canvas floor patterns (wood planks, kitchen tiles, sunflower pattern), the low-quality blob shadow and the stripe pattern helper. No shaders, no post-processing, `NoToneMapping`, sRGB.
- **Static batching.** Stage visuals and the title backdrop collect their static opaque flat-coloured props (jars, cups, basil, bowls, plates, eggs, sunflowers, bushes, fence pickets/rails, counter housings, title props) and merge them with `mergeStaticByQuadrant` into up to four angular chunks per shadow-flag bucket. Meshes are baked to container space with a vertex-coloured flat Lambert material (`vertexFlatMat`), preserving triangles, normals, linear material colours, cast/receiveShadow flags and spatial frustum culling. Transparent overlays, textured floors, moving groups (turntable, arms, pins, rams, balls) and the hamster models stay separate; merged meshes set `matrixAutoUpdate = false`. Draw calls: title shadow 52 → 8, Pantry Press shadow 40 → 10, Sunflower Spin shadow 171 → 27; colour pass drops by the number of visible prop meshes now replaced by chunks.
- Palette defined once in `src/rendering/palette.ts`: paper `#FFF3E0`, sky `#BFE3F2`, wood `#D9A066`, terracotta `#E07A5F`, leaf `#7FB069`, sunflower `#F2C14E`, ink `#2D3142`, hazard `#E63946`, dash `#3BCEAC`; ball colours Nibbles `#F4A259`, Biscuit `#E76F51`, Mochi `#F6E7CB`, Peanut `#9C6644`. Stage accents: terracotta (Pantry Press), stone (Counter Push), sunflower (Sunflower Spin).
- Lighting: one hemisphere light + one shadow-casting directional sun over a gradient sky dome built from vertex colours. Shadow camera ±22 m, shadow map 2048 (high) / 1024 (low). Low quality uses blob shadows under balls.
- Hamster + gacha capsule: 20×12 translucent roster-tinted clear plastic sphere (opacity 0.28) with a clear snap seam (centre band + two lip rims), two snap tabs, clear pole caps and one unlit gloss highlight; the roller group accumulates roll rotation (`ω = |v| / R`), while the hamster counter-rotates to stay upright, leans into speed, yaws toward heading, swings pivoting limbs in a run cycle, bobs, wiggles ears and tail, blinks about every 3.8 s, squashes on impacts, and swaps faces (big glossy bead eyes with catchlights → wide eyes + open mouth near an edge → X eyes on KO). Design A: round ears with pink inners, cream cheeks + muzzle, pink nose, buck teeth, two whiskers per side, head tuft, cream belly patch and paws.
- Effects: pooled discs/stars/confetti (billboards) + flat rings + flour puffs; counts scale with quality; reduced-motion trims bursts and disables confetti and camera shake.
- Camera: smoothed gameplay follow on the player-controlled ball (index 0) at a fixed 21.5 m, 52° pitch; near the rim the look target is pulled inward along the stage `edgeDistance` gradient to stay 5 m inside the edge, so the player sits slightly off-centre and the arena stays framed. Short decaying shake (events: slams, rams, heavy hits, KOs, sweeps). Title: slow orbit.
- `#ui` is promoted to its own compositing layer (`transform: translateZ(0)`) so DOM text always renders above the WebGL canvas in small viewports with software compositing.

## Audio

- Lazy `AudioContext` created on the first gesture; unlock/resume is retried on pointerdown/pointerup/touchstart/touchend/click/keydown and resumes from any non-running state (suspended/interrupted). The music scheduler only schedules while the context is running and re-anchors on `statechange → running`, so audio starts cleanly even when the first resume is delayed by autoplay rules. Master gain → `musicBus` (0.52, ducks to ×0.35 on results/pause/help) + `sfxBus` (0.9); mute persisted under `hamster-ball-mute`.
- SFX (synthesized in `SfxPlayer`): rolling rumble (looping filtered noise driven by player speed), impact thump (velocity-pitched), dash whoosh, countdown beeps + GO, KO pop + cheer, respawn chime, crusher creak/tick + slam thud, ram hiss + clank, sweep whoosh, turntable hum (two detuned oscillators, lowpass), time-up horn, UI click, winner fanfare.
- Music: five data-only songs compiled by `compileSong` and played by a look-ahead note scheduler (0.25 s window, 55 ms timer). Voices: oscillator + envelope for pitched notes, noise/oscillator drum voices keyed by MIDI number (36 kick, 37 rim, 38 snare, 42 hat, 45/48/50 toms, 46 open hat).
- Songs: `title` (Toy-Box Sunrise, 96 bpm), `pantry-press` (Pantry Pizzicato, 112 bpm), `counter-push` (Counter March, 120 bpm), `sunflower-spin` (Sunflower Carousel Waltz, 150 bpm 3/4), `results` (Paper Crown, 100 bpm).
- `validateSong` checks bpm 40–220, bar/step structure, note ranges 36–96, no note crossing the loop boundary, gain/velocity ranges. SFX parameter builders (`impactParams`, `dashParams`, …) are pure functions.

## Quality, mobile, accessibility

- Quality precedence: explicit `?quality=low|high` URL override, then saved localStorage `hamster-ball-quality`, then default (touch mode starts low, others high). Choosing quality in OPTIONS persists it, clears any `?quality=` URL parameter and applies live without reloading: renderer/canvas is recreated with the new antialias setting, environment/effects/title/models/current stage visual are rebuilt, adaptive resolution is reinitialised and the drawing buffer is resized, while sim/screen/pause state stay intact. High: DPR cap 2, native buffer, antialias on, shadow map 2048, particles ×1, prop density 1. Low: DPR cap 1.5, drawing-buffer budget 1280×720 (aspect preserved), antialias off, shadow map 1024, blob shadows under balls, particle scale 0.45, prop density 0.55. Gameplay geometry, colliders and hazard visuals are never removed.
- Adaptive resolution (`AdaptiveResolution`, pure and unit-tested): scales only the 3D drawing buffer, and only on low quality — high quality constructs it with `minScale: 1` so it always stays at native resolution. Low quality uses an exponential moving average of frame time: it downscales by 0.15 (min 0.6) only when the average stays above 30 ms (slower than ~33 fps) for 4 s, and steps back up by 0.1 (max 1.0) whenever the average stays below 19.5 ms (faster than ~51 fps, which a normal 60 Hz display satisfies) for 2 s. Samples are accepted only while `active` (countdown/playing, not paused/help, `visibilityState === 'visible'` and `document.hasFocus()`); inactive screens call `reset()`, as do window resize, fullscreen changes and hidden visibility. Stalls longer than 80 ms and frames with more than 8 ms of main-thread work are ignored because resolution cannot fix CPU stalls. In the ~33–51 fps hysteresis band both timers cool down. UI and sim timing are unaffected.
- Mobile: dynamic virtual joystick on the left half (pointer events, dead zone 0.14), DASH button with cooldown ring, pause button, `?touch=1|0` overrides, portrait rotate gate when touch mode is active. While idle during play, a dashed 112 px resting joystick ghost with a faded 54 px knob sits bottom-left (22 px/20 px inset, 2.4 s opacity pulse 0.36↔0.54); it hides while a pointer is down and returns on release, with no text label. Touch devices get a "Play fullscreen?" prompt on the title (GO FULLSCREEN / NOT NOW; "NOT NOW" is stored in `hamster-ball-fullscreen-ask`); FULLSCREEN / EXIT FULLSCREEN live in the shared OPTIONS panel wherever the Fullscreen API is available. During fullscreen play the cursor hides when the pointer rests for 1.5 s (CSS class `cursor-idle` on `<html>`); pointer move/press/wheel resets the idle timer and shows it again. Entering fullscreen also attempts `screen.orientation.lock('landscape')` (ignored if unsupported) and re-runs the size and rotate-gate update.
- Accessibility: distinct icon shapes (star/circle/triangle/square) for colour-blind players, high-contrast ink outlines, focus-visible outlines, `prefers-reduced-motion` disables shake/confetti/idle motion and CSS animations (the joystick ghost becomes static at 0.45 opacity).

## PWA and icons

- **Icons** are rendered from the game's own `HamsterBallModel` (Nibbles in the gacha capsule, high quality, 3/4 front view) on the sky `#BFE3F2` badge with a 6% ink outline and rounded 22% corners. `public/icons/apple-touch-icon.png` (180) is opaque full-bleed sky (iOS applies its own mask); `icon-maskable-512.png` is full-bleed sky with the ball inside the 80% safe zone. `favicon.ico` packs 16/32/48 PNG entries.
- **Manifest** (`public/manifest.json`, `.json` so static hosts serve `application/json` reliably): name/short_name `Hamster Ball`, `display: standalone` with `display_override: ["fullscreen", "standalone"]` so supported browsers launch true fullscreen without the system status bar while unsupported browsers fall back to standalone, `orientation: landscape`, relative `id`/`start_url`/`scope` `./` so it works under the GitHub Pages subpath, `background_color` paper `#FFF3E0`, `theme_color` sky `#BFE3F2`, icons 192/512 `any` + 512 `maskable`. `index.html` also sets favicon links, apple-touch-icon, manifest link, `mobile-web-app-capable`, `apple-mobile-web-app-*` tags.
- **Service worker** (`scripts/build-sw.mjs`): precaches every file in `dist/` plus `./` using relative URLs, cache name `hamster-ball-<sha256 of precached files>`. Install calls `skipWaiting`, activate deletes old `hamster-ball-*` caches and calls `clients.claim`, fetch serves same-origin scope GETs cache-first (navigations map to cached `index.html`). Cache lookups use URL strings rather than `Request` objects because static hosts can send `Vary: Origin`, which would reject a browser Request even when the URL is cached.
- Registered in `src/main.ts` only in production builds (`import.meta.env.PROD`), on window load; registration failures are ignored.
- **In-app install entry.** `InstallManager` defers `beforeinstallprompt` (preventDefault) and the OPTIONS panel shows INSTALL APP when installable: calling `prompt()` inside the click gesture opens the native install dialog and hides the button on acceptance (`userChoice` accepted or `appinstalled`). On Android/iOS browsers that do not fire the event, INSTALL APP closes the panel and opens an install help sheet with platform steps (Android: browser menu ⋮ → Install app / Add to Home screen; iOS: Share → Add to Home Screen). Desktop browsers that never offer installation keep the button hidden; it also hides when the game runs standalone (`display-mode: standalone|fullscreen` or `navigator.standalone`).

## Debug hooks

Installed on `window.__hamsterBall` when `import.meta.env.DEV` or `?qa=1`:

| Hook | Behaviour |
|---|---|
| `getDebugState()` | Full JSON snapshot: screen, paused, helpOpen, difficulty, seed, muted, quality, version, build, touch, roundsTotal, roundLength, setupOpen, matchSettings, languagePreference, locale, languagePickerOpen, phase, stageId/name, roundIndex, roundTime (s), countdown (s), tick, playTick, rngState, scores, roundScores, balls (pos/vel/flags/timers), stage hazard state. |
| `teleport(ballId, x, z)` | Moves a ball in XZ and snaps render interpolation. |
| `setVelocity(ballId, vx, vz)` | Sets horizontal velocity and cancels an active dash. |
| `forceKO(ballId, cause?)` | Eliminates a living, non-invulnerable ball; credit rules apply while playing. |
| `setTime(seconds)` | Sets remaining round time (clamped to 0 and the configured round length). |
| `dash(ballId)` | Starts a dash along the ball's facing if allowed. |
| `listStages()` | `[{ id, name, blurb, mechanism }]` from the registry. |
| `startMatch()` | Restarts a fresh match from the boot/default stage, skipping the intro. |
| `setRenderScale(scale)` | QA-only drawing-buffer scale clamp 0.25–1 (`?scale=` / `HB_QA_SCALE`), returns the previous scale; screenshots restore 1. |
| `skipCountdown()` | QA-only: runs the countdown fixed steps synchronously and switches to `playing`. |
| `fastForward(seconds)` | QA-only: advances active play synchronously (max 30 s) without rendering intermediate frames; stops if the screen changes. |

URL options: `?stage=<id>` (forces round 1 there, then continues the selected pool), `?seed=<n>` (or any string, hashed), `?quality=low|high`, `?touch=1|0`, `?qa=1`. Telemetry overlay: `T`.

## Tests and QA

- Vitest (120 tests, 14 files, node environment, no DOM) — adds `i18n.test.ts` (locale resolution for ordered device languages, explicit preferences, stored/URL validation, precedence, English fallback, catalog key/placeholder parity, stage-copy completeness, interpolation, active-locale switching, localized app name/title parts/hamster names), `match-settings.test.ts` (defaults, clamping and 15 s stepping, canonical non-empty stages, corrupt JSON fallback, default rotation parity, selected-pool repetition, start-stage rotation/prepend, exact 30 s = 1800-tick round, setTime clamping, snapshot fields), `gamepad.test.ts` (deadzone, radial clamp, axis inversion, D-pad, edge detection, RT analog threshold, A confirm, B back, Start edge), `visual-quality.test.ts` (quality precedence/defaults/saved fallback/stored validation, version label formatting), `adaptive-resolution.test.ts` (steady 60 Hz holds full resolution, jitter spikes ignored, stalls ignored, inactive frames reset, CPU-bound frames ignored, reset clears timing, 4 s slow hold then floor, 2 s recovery to 1.0, hysteresis cooling, locked 1.0 buffer stays native), `static-batch.test.ts` (merged geometry/colour baking, shadow-flag buckets, untouched transparent/custom meshes, no double-batch, quadrant splitting) to the suites below: physics (accel to top speed, rolling stop, slip decay, dash timing/cooldown/direction, stun, camera-relative input), collisions (impulse/momentum/restitution, de-overlap, lastTouch, dash multiplier, heavy stun), scoring (credit window inclusive/exclusive, self-fall, hazard credit, invulnerability, simultaneous KO determinism), match flow (countdown, exact 3600-tick default rounds, frozen scoring, standings ordering, rotation, winner/draw, respawn delay/spot/invulnerability), stages (contract shape, registry fallback, floor/edge consistency, spawn constraints, all three hazard machines, `isDangerous` consistency, sweeper solidity), AI (input interface, lane escape, HARD self-KO and hazard-cell budgets over 6 rounds), audio (song validation/compilation, SFX builders), determinism (same seed + inputs, bot-driven rounds and full match).
- `scripts/qa.mjs`: starts `vite preview`, launches Chromium with `--use-gl=angle --use-angle=gl --ignore-gpu-blocklist --enable-gpu-rasterization` and asserts at startup that WebGL is hardware accelerated (use `HB_QA_SOFTWARE=1` to allow SwiftShader), renders non-screenshot QA pages at `?scale=0.5` (`HB_QA_SCALE` override; `shot()` temporarily calls `setRenderScale(1)` for full-resolution screenshots), uses `skipCountdown()` and `fastForward()` to avoid real-time waits, and supports `--only=<flow,...>` substring filtering. Fails on any console error, page error, failed request or non-localhost request. Runs desktop flows at high and low quality (Open Graph meta tags + og-image.jpg served, title 3-button menu + globe language button + English tab title and four-hamster tagline, OPTIONS panel opens on Gameplay with `←/→` page arrows and single-column Difficulty/Language rows, switching to Display & Audio, Sound/Show FPS ON/OFF selectors and persistence, Match Setup defaults/BACK/PLAY + screenshots, title theme unlock + note scheduling, FPS toggle via button and F key, stage intro/countdown/HUD/keyboard movement/dash/pause/OPTIONS/help/results/TITLE/REMATCH), a localization + paged Options flow (Auto default on English device, no-scroll panel, arrow page switching, language picker Auto/English/简体中文, live switch to Chinese updates Options/title/HUD/`<html lang>`, Chinese title shows 仓鼠球 only with matching tab title, title globe opens picker directly, Escape closes picker, persistence across reload, Auto follows device and unsupported device falls back to English, zh-CN fresh profile boots Chinese, `?lang=zh` override + choosing Auto clears it, switching language from pause preserves paused state, refreshes HUD card names (啃啃,饼干,团子,花生) and round-results names/header, and resumes cleanly, options-language-zh/language-picker-zh/title-zh/gameplay-zh/round-results-zh screenshots), a Quality/version flow (desktop defaults to HIGH and shows `v<version> · <build>`, Display & Audio page shows HIGH/LOW with native buffer 1440×900, LOW caps at 1152×720 and persists, reload restores LOW, HIGH restores 1440×900, `?quality=low` override + choosing HIGH clears it, switching from pause keeps the match paused and resumes cleanly, options-quality-high/low screenshots), a Match Setup custom-rules flow, per-stage pages at high and low (hazard KO/respawn/ring-out via debug hooks), mobile preview (`?touch=1` no-scroll Options fit on 844×390, fullscreen prompt + NOT NOW persistence + FULLSCREEN/EXIT toggle, resting joystick ghost, joystick/dash/pause, portrait rotate gate, `?touch=0`), a gamepad section with a stubbed `navigator.getGamepads()` (title D-pad navigation, HELP/OPTIONS open + B close, page arrow switching and cycling, difficulty selection, Language value + picker open/B close/d-pad English selection + live Options rebuild, Display & Audio quality/sound/FPS selection, FULLSCREEN/DONE, title language button opening the picker directly, Match Setup steppers/PLAY, pause menu/resume, Start skip/pause/resume, stick movement, RT dash), a PWA section (favicon metadata, manifest/icons/ICO, service worker activation/precache, installability errors = 0, 3-button title menu, paged Options selectors, INSTALL APP native prompt + Android fallback sheet, offline reload), canvas pixel-variance checks; saves 56 screenshots to `docs/qa/`.
- Last QA run: 335/335 checks passed, 56 screenshots, zero console errors, zero non-local requests; full run ~131 s on WSL2 with D3D12 hardware WebGL (previously ~6 min on SwiftShader).

## Decisions recorded

- **Integer-tick timing.** All timers and windows are integer ticks (60 Hz) for exact boundaries.
- **Stage schedule is a pure function of time.** Seeded schedules are precomputed at stage construction (fresh per round), so `isDangerous(x,z,t)`, `fixedUpdate` and visuals agree.
- **`edgeDistance(x,z)` added to the stage contract.** Each stage computes it analytically (circle or rounded-rectangle SDF) for AI edge avoidance and spawn checks.
- **Excess speed bleeds at 20 m/s² above top speed.** Dash momentum and knockbacks settle back into the controllable top-speed band instead of sliding 20+ m across the arena; rolling resistance stays 7 m/s² for normal rolling.
- **Sunflower floor traction applies while rolling (≤ top speed).** Launched balls keep momentum so dash hits can eject rivals on the spinning stage; rolling balls drift tangentially with the floor.
- **Sweeper arms are solid.** The arm velocity rule is forced on every contact tick (a ball cannot cross the arm line); only the sound/effect event is throttled. Balls can still pass around the arm tips (a ~0.95 m rim lane) and are carried to the rim by the sweep.
- **Flow timers are render-loop timers.** Stage intro (6 s), results auto-advance (6 s) and the GO banner live outside the deterministic sim.
- **`#ui` gets its own compositing layer** to keep DOM text above the WebGL canvas under software compositing.
- **Rounded 3D look without textures.** Only procedural canvas floor patterns and the low-quality blob shadow.
- **No post-processing.** Vignette is a CSS overlay.
- **Gameplay camera follows the player ball.** Fixed 21.5 m distance behind ball 0 with the target smoothed at 6.5 s⁻¹. When the player is within 5 m of the rim, the look target is pulled inward along the `edgeDistance` gradient (numeric, works for every stage shape) so the player sits off-centre and more of the arena stays in frame. Title orbit and camera shake are unchanged.
- **Gacha capsule balls + hamster design A.** The outer shell is a clear roster-tinted plastic capsule (clear snap seam with centre band, lip rims, snap tabs, clear pole caps, one gloss highlight) and the hamster has round ears, glossy catchlights, teeth, whiskers, tuft and cream paws with blink/ear/tail idle motion. This is purely visual: the collider radius (0.55 m), physics, sim and all gameplay code are unchanged.
- **Counter Push rams launch inward.** The visual punch and the shove point the same way: rams sweep inward and balls launch inward at 37 m/s, just above the ram face's ~33 m/s (10 m stroke in 0.3 s) so the ball clears the face. The launch carries a ball ~36 m across the 30 m counter, so a lane hit rings out off the opposite rim, and 37 m/s keeps hit → KO at 1.2–1.8 s, inside the 3 s credit window.
- **Cursor auto-hide is fullscreen-only and driven by the render loop.** `Game.updateCursorIdle` toggles `html.cursor-idle` (`cursor: none !important` on the document subtree) only while fullscreen, `screen === 'playing'`, not paused and help is closed, after 1.5 s without pointer move/press/wheel. Pause/help/menus/results and windowed play always show the cursor.
- **Gamepad support via polling + a pure mapping function.** `mapGamepad` is a pure function tested in Node; `GamepadSource` polls `navigator.getGamepads()` once per frame (standard mapping, 0.16 dead zone, radial scaling, edge-detected buttons). Dash presses share the 0.12 s `PlayerController` buffer. Menu navigation highlights real DOM buttons (`.pad-focus`) and confirms with `button.click()`, so gamepad and mouse/keyboard share one path. No sim changes were needed.
- **Static hosting on GitHub Pages.** `base: './'` keeps asset URLs relative; the included workflow runs typecheck, tests and build, then deploys `dist/`. Rendered favicon/PWA icon files live in `public/` and are referenced with relative URLs (`./favicon.ico`, `./icons/...`, `./manifest.json`) so they resolve under the project subpath.
- **Snapshot favicon + installable PWA.** Favicon and app icons are renders of the in-game capsule ball (Nibbles) on the sky badge (chosen from four preview options). `manifest.json` plus the build-generated `sw.js` precache make the game installable (prefers fullscreen via `display_override`, standalone fallback, landscape) and playable offline after the first load; the worker is registered in production only and matches cache entries by URL string to sidestep `Vary: Origin`. QA checks the manifest, icon dimensions/ICO, service worker activation, zero Chromium installability errors, and an offline reload.
- **Menus reworked around one shared Options panel.** Title has START MATCH / HELP / OPTIONS plus the globe language button; pause has RESUME / OPTIONS / QUIT TO TITLE. The single-column Options rows are split into fixed pages with an arrow page switcher (`← Gameplay →` / `← Display & Audio →`) instead of a scrolling list: Gameplay holds Difficulty + Language, Display & Audio holds Quality + Sound + Show FPS, with FULLSCREEN/DONE/INSTALL APP/version below both. Gamepad focus refresh preserves the arrow when switching pages; mouse/keyboard shortcuts (M/F/H/P) still work and P/Esc closes the picker/options first. Quality changes take effect live by rebuilding renderer context/canvas and visuals; a manual choice clears any `?quality=` URL override.
- **Custom lightweight i18n with Auto default and title-screen discoverability.** English and Simplified Chinese catalogs are typed and bundled (no i18n runtime dependency, offline-safe), with placeholder-parity tests. `Auto` follows the device/browser language when supported and falls back to English; explicit choices persist in `hamster-ball-lang` and stop following the device until Auto is selected again. The globe button on the title screen opens the language picker directly so non-English players can switch without understanding `OPTIONS`; the Options Language row opens the same sheet. Language changes rebuild the localized DOM in place and preserve paused matches, with `document.documentElement.lang` updated. Telemetry/debug strings, `ROSTER[].name` identifiers and key caps stay English.
- **Localized title, hamster names and simpler tagline.** In Chinese the title screen shows 仓鼠球 only (two-tone 仓鼠 in sunflower and 球 in paper via `title.nameA`/`title.nameB`, no English wordmark) with a slightly larger, thinner-outlined glyph treatment for CJK (`html[lang="zh-CN"] .game-title`); English keeps HAMSTER BALL. The four display names come from i18n (`hamster.nibbles` 啃啃, `hamster.biscuit` 饼干, `hamster.mochi` 团子, `hamster.peanut` 花生) through `hamsterName(id)` in HUD cards, round/match results tables, the winner banner and KO toasts; `ROSTER[].name` stays the stable English identifier in snapshots, telemetry and tests. The tagline is simpler in both languages: “A cosy rolling sumo brawl for four hamsters” / “四只仓鼠的温馨相扑大乱斗”. In-app install and rotate copy uses `{name}` from `app.name` (仓鼠球), and `setLocale` also updates `document.title`; the static manifest name and OG/HTML metadata stay Hamster Ball.
- **Match settings are per-match config with unchanged defaults.** `MatchSettings` in `src/core/match-settings.ts` holds rounds (1–10), round length (30–180 s in 15 s steps) and a non-empty subset of `STAGE_IDS`, persisted under `hamster-ball-match` and normalised on load. `buildStageOrder` repeats the selected stages in canonical order, rotates to a start stage, and only forces round 1 for an unselected `?stage=` boot override. `MatchSim` already accepted an arbitrary `stageOrder` (its length is the round count); `roundTicksTotal` (default 3600 ticks) was added for the round clock and `setTime` clamp. Options: `Default 6 rounds/60 s/all arenas`, steppers for range and arena chips with a locked last selection; editable only on the title via Match Setup, reused by REMATCH. The game's `ROUND` constants and all default tests stay unchanged.
- **Install app flow uses beforeinstallprompt + manual steps sheet.** INSTALL APP appears in Options only when `InstallManager` reports installable: the deferred `beforeinstallprompt` event drives the native install dialog where supported (Chrome/Edge/Samsung; Brave builds that support it), while Android/iOS without the event get a short browser-menu steps sheet. It hides on acceptance/`appinstalled`/standalone display and stays hidden on desktop browsers that never offer installation. Brave Android's shortcut-only installs are an upstream limitation (brave-browser #56133), not a manifest or service-worker problem; Chromium's installability audit reports zero errors.
- **QA acceleration on WSL with hardware WebGL + fast-forward hooks.** QA Chromium uses ANGLE's OpenGL backend over WSL's D3D12 path (`--use-gl=angle --use-angle=gl --ignore-gpu-blocklist --enable-gpu-rasterization`), reporting `ANGLE (Microsoft Corporation, D3D12 (NVIDIA GeForce RTX 5060 Ti), OpenGL ES 3.1)` instead of SwiftShader; startup checks the renderer and `HB_QA_SOFTWARE=1` falls back to software WebGL. Logic flows use QA-only `?scale=0.5` (4× fewer pixels), `skipCountdown()` (synchronous countdown steps), `fastForward(seconds)` (synchronous fixed steps without rendering) and `--only=` flow filtering; `shot()` restores full drawing-buffer scale for documentation screenshots and then restores the low scale. Full QA dropped from ~6 min to ~130 s with much lower average CPU.
- **Fidelity-preserving render pass.** Static stage/title props merge into a few vertex-coloured spatial batches (`src/rendering/static-batch.ts`) with the original triangles, linear colours, normals and shadow flags; transparent, textured and moving groups stay separate. High quality locks adaptive resolution at scale 1.0; low quality adapts only during active play, ignores CPU stalls/stalls/long frames, requires 4 s of sustained GPU-bound slowness, recovers after 2 s, and cools timers in the hysteresis band. Verified with 22 deterministic before/after canvas captures (title high/low/DPR 2, all stages, high/low, DPR 2, mobile): differences are isolated anti-aliased edge pixels (at most 202 of 921,600 pixels over 0.8% in a capture; mean absolute error ≤ 2.1e-5), with zero UI or prop changes.
- **Mobile joystick discoverability via a resting ghost pad.** While idle during touch play, a dashed 112 px ghost pad with a faded 54 px knob sits bottom-left (22 px/20 px inset, no text label) and pulses 0.36↔0.54 over 2.4 s; reduced-motion mode holds it static at 0.45. It hides while a pointer is down and returns on release. The active joystick still spawns under the finger anywhere in the left half, so the control location stays flexible without leaving new touch players guessing.
- **MIT license.** `LICENSE` (Copyright (c) 2026 Edison Chong), `"license": "MIT"` in `package.json` and a License section in `README.md`; `"private": true` remains to prevent accidental npm publishing.
- **Version tracking and releases.** `package.json` `version` (currently `1.4.0`, semver) is the source of truth; `vite.config.ts` defines `__APP_VERSION__` and `__BUILD_ID__` (first 7 chars of `GITHUB_SHA` in CI, timestamp for local builds), formatted as `v<version> · <build>` by `src/core/version.ts` and shown on the title bottom-right and Options panel (and in debug state). Release steps in README require bumping the version/lockfile (`npm version patch|minor|major --no-git-tag-version`), committing, tagging `vX.Y.Z`, pushing the tag, and verifying the live label matches the commit short SHA. Imported PWA cache versioning remains the content-hash service worker cache, so stale cached builds identify themselves by their old version/build label.
- **Link previews via absolute Open Graph tags.** `index.html` hardcodes the canonical GitHub Pages URL (`https://edisoncks.github.io/hamster-ball/`) for `og:url`/`og:image`/`twitter:image` and points at `public/og-image.jpg` (1200×630 JPEG, ~100 KB) so WhatsApp and other chat apps render a card; refresh that JPEG from the title screen whenever the look changes. Update those URLs if the site moves to another host.

## Known limitations

- One human + three bots only; there is no local multiplayer or online play.
- `localStorage` persists difficulty, mute, the FPS toggle, match settings, quality, language preference (`hamster-ball-lang`) and fullscreen-prompt dismissal; there are no high-score tables.
- Localization currently covers English and Simplified Chinese only. Unsupported device locales fall back to English under Auto; telemetry/debug strings, `ROSTER[].name` identifiers and key caps are intentionally not translated, and the static PWA manifest name and HTML `<title>`/OG tags stay Hamster Ball (the live tab title follows the locale). Future languages require a new catalog typed against `MessageKey` and picker entry; the language picker grid would need paging/filtering only at much larger language counts.
- Mobile controls (including the resting joystick ghost), the rotate gate and `?touch=1` were verified in desktop Chromium at phone-landscape viewport sizes; they were not tested on a physical touch device.
- Audio is verified structurally (validation/compilation tests, pure builders, zero console errors) — QA runs headless and cannot judge how the mix sounds by ear.
- Automated QA runs on headless Chromium with software WebGL; ad-hoc profiling on the RTX 5060 Ti machine (ANGLE/D3D12 Chromium, 1080p high) measured stable 60 fps in active play, ~480–580 fps uncapped, and the draw-call drops above. Real display/vsync pacing on a physical high-refresh monitor was not tested, and dynamic hazard/model meshes remain unbatched.
- Pi Pocket's built-in Browser panel runs headless Chromium with SwiftShader software WebGL in this environment. Leaving the game open there rasterizes the continuously animated 3D scene on the CPU and can pin all cores even when the page is unattended; navigate away or close the page when done. The RTX profiling above used GPU-enabled Chromium flags instead of the default software fallback.
- On Sunflower Spin's scripts, hard bots get caught by the sweeping arms roughly 8–9 times per bot-round (arms cross the whole disc); static hazards (crush zones, ram lanes) are avoided to under ~1.1% of alive ticks.
- During invulnerability a ball is clamped to the floor footprint with its velocity zeroed at the rim, rather than bouncing off.
- Gamepad support is covered by pure unit tests and a QA run against a stubbed `navigator.getGamepads()`; it was not verified with a physical controller. Standard-mapping pads (Xbox/PlayStation/Switch Pro style) are assumed; `A` is button index 0 and `RT` index 7. Gamepad input alone does not grant browser user activation, so the first audio unlock may require a key press or tap.
- PWA installability is verified by Chromium's installability audit, service-worker/offline QA checks and an ad-hoc mounted-subpath check; the app was not installed on a physical device or added to an iOS home screen. True-fullscreen PWA launch depends on the browser honoring `display_override: fullscreen` (Android Chromium); existing installs may need remove/reinstall to pick up a manifest display-mode change, and iOS home-screen web apps always show the status bar. The install button's native-prompt path is covered in QA with a synthetic `beforeinstallprompt` event and the manual steps sheet with an Android user agent, not on a physical Brave/Android or iOS device. **Brave on Android** currently installs PWAs only as home-screen shortcuts that open inside Brave (upstream open issue brave-browser #56133) and recent builds hide the standalone install option; `brave://flags/#android-install-any-page-as-diy-app-stopgap` restores install-as-app. Offline play requires one complete online load first. Service worker caching is skipped in `npm run dev` (production build only).
