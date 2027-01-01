# Hamster Ball — Build Plan

Milestone checklist. All milestones are complete.

## Phase 0 — Docs and scaffold
- [x] `PLAN.md`, `README.md`, `AGENTS.md`
- [x] `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `mise.toml`
- [x] Dependencies installed and pinned to exact versions (`three`, `typescript`, `vite`, `@types/three`, `vitest`, `playwright@1.64.1`)

## M1 — Loop, physics, camera, one arena
- [x] Core utilities: config, math, seeded RNG, input, collision, visual quality, roster
- [x] Ball physics at fixed 60 Hz (move, slip, dash, fall, gravity, kill plane)
- [x] Ball–ball collision with restitution, de-overlap, lastTouch refresh, heavy-hit stun
- [x] Stage contract + registry + Pantry Press geometry and spawn points
- [x] Renderer base: sky dome, hemisphere + sun light, palette, flat materials
- [x] Procedural hamster-in-ball model with rolling and counter-rotation
- [x] Smoothed gameplay camera that frames active balls; title orbit camera
- [x] Game loop with fixed-step accumulator, interpolation, input wiring

## M2 — Scoring, respawns, round timer, match flow, HUD
- [x] KO resolution: 3.0 s lastTouch credit, hazard KOs, no self-fall points
- [x] Respawn after 1.6 s at safest spawn point, 1.0 s invulnerability
- [x] 60 s round timer in fixed ticks, freeze scoring at time-up
- [x] 6-round match rotation, totals, winner/draw
- [x] HUD: timer, score cards, round counter, stage name, dash ring, +1 toasts

## M3 — Bots
- [x] Three personalities (aggressive, cautious, opportunist), same input interface
- [x] Difficulty tuning EASY/NORMAL/HARD, persisted in localStorage
- [x] Edge avoidance, hazard avoidance via `isDangerous`, dash decisions, mistakes
- [x] Escape simulation for hazards; HARD self-KO and danger-cell budgets tested

## M4 — Three stages
- [x] Pantry Press: rolling-pin crush zones on a 4.5 s cycle
- [x] Counter Push: alternating N/S and E/W piston rams on a 5.0 s cycle
- [x] Sunflower Spin: rotating floor coupling + two solid sweeper arms
- [x] Registry, `?stage=` selection with fallback, per-stage palette accents

## M5 — UI screens and persistence
- [x] Title, stage intro, countdown, round results, match results
- [x] Help overlay, pause overlay, difficulty cycle, mute toggle
- [x] localStorage persistence for difficulty, mute, FPS toggle, match settings, quality and language preference (the fullscreen prompt is session-only, not persisted)

## M6 — Visual polish
- [x] Papercraft dioramas for all three stages + title turntable
- [x] Hamster face swaps (wide eyes near edge, X eyes on KO), squash and stretch
- [x] Flat-graphic particle effects and pooled confetti
- [x] Shadow setup high/low, blob shadows on low, camera shake
- [x] Screenshot review passes: fixed title framing, GO banner on results, mobile title compositing

## M7 — Procedural audio
- [x] Web Audio engine with music/SFX buses, mute, ducking
- [x] Synthesized SFX set (rolling, impacts, dash, hazards, KOs, UI, fanfare)
- [x] Data-only song definitions + compiler + tiny synth sequencer
- [x] Five loops: title, three stage themes, results

## M8 — Mobile, quality, accessibility
- [x] Virtual joystick, DASH button with cooldown ring, pause button
- [x] Portrait rotate gate, `?touch=1|0` overrides
- [x] Quality presets high/low, low-quality adaptive buffer resolution with native-locked high quality
- [x] Reduced motion support, colour-blind icon shapes

## M9 — Tests, QA script, review, docs
- [x] Vitest suites: physics, collision, scoring, match, match settings, i18n, visual quality/version, stages, AI, audio, gamepad, adaptive resolution, static batching, determinism (125 tests across 14 test files)
- [x] `scripts/qa.mjs` Playwright smoke + screenshots at high and low quality (354 checks, 59 screenshots)
- [x] Review screenshots, fix visible problems, re-run to green
- [x] Final docs (README, AGENTS, PLAN) and tuning table

## Post-milestone additions

Changes and fixes incorporated after the initial complete version, grouped by area. All are complete.

### Gameplay, physics and stages
- [x] Solid Sunflower Spin sweeper arms: the arm velocity rule (+3 m/s outward) is forced on every overlap tick with dash cancelled, so balls cannot cross the arm line; only the sweep sound/effect event is throttled (12 ticks per ball), leaving a ~0.95 m rim lane around the arm tips.
- [x] Counter Push ram hits launch inward across the counter at 37 m/s instead of outward; dash is cancelled, the launch clears the 30 m counter and rings out off the opposite edge, all within the 3 s KO credit window.
- [x] Match Setup sheet opened by START MATCH: rounds 1–10 (default 6), round time 30–180 s in 15 s steps (default 60), arena pool toggles for Pantry Press / Counter Push / Sunflower Spin (at least one, last selected locked), PLAY/BACK; persisted in `hamster-ball-match`, validated/normalised on load, editable only from the title, reused by REMATCH.
- [x] Per-match stage order and clock: selected arenas repeat in canonical order, `MatchSim.roundTicksTotal` and `stageOrder.length` drive the round clock/round count, `?stage=` forces round 1 only for an unselected boot stage then continues the selected pool; `MatchSim` `setTime` clamps to the configured round length.
- [x] Match settings unit tests and QA coverage: custom 1-round 30 s Sunflower Spin match with `ROUND 1 / 1` HUD, final-round notice, straight to match results, REMATCH reuse, reload persistence and gamepad Match Setup navigation.

### Controls, camera and mobile
- [x] Gamepad support via polling + pure `mapGamepad`: standard mapping, 0.16 dead zone, radial scaling, edge-detected buttons; left stick/D-pad movement, A/RT dash sharing the 0.12 s buffer, Start opens Match Setup / starts from it / skips intro / pauses-resumes; menus use `.pad-focus` highlight with stick repeat, A confirm and B back, and a confirm press never buffers a dash.
- [x] Gamepad unit tests and QA section with a stubbed `navigator.getGamepads()` covering title/menu navigation, Options panel, Match Setup steppers/PLAY, pause menu, stick movement and RT dash (not verified on a physical controller).
- [x] Solid sweeper-arm and mobile joystick wiring fix, plus the first Playwright QA review pass covering all three stages at high/low, mobile preview, overlays and docs.
- [x] Player-following gameplay camera: fixed 21.5 m behind ball 0, look target pulled along the `edgeDistance` gradient to stay 5 m inside the rim, movement damping 6.5 s⁻¹; FOV 42°/pitch 52° and title orbit/shake unchanged.
- [x] Touch fullscreen flow: "Play fullscreen?" prompt on every title launch with session-only NOT NOW (no saved preference), Fullscreen API request/exit/toggle helpers, landscape orientation lock attempt, FULLSCREEN / EXIT FULLSCREEN in the shared Options panel, and size/rotate-gate refresh on fullscreen change.
- [x] Cursor auto-hide: in fullscreen active play (`playing`, not paused/help) the cursor hides after 1.5 s of pointer inactivity (`cursor-idle` class on `<html>`) and returns on pointer move/press/wheel; windowed play, menus, pause, help and results always show it.
- [x] Mobile resting joystick ghost: dashed 112 px bottom-left ghost pad with faded 54 px knob (22 px/20 px inset, no text label), 2.4 s opacity pulse 0.36↔0.54, hidden while dragging and returning on release; static 0.45 opacity under `prefers-reduced-motion`; QA checks idle/hidden/returns plus `mobile-gameplay-idle.png`.

### UI, screens and input
- [x] Menu rework around one shared Options panel: title has START MATCH / HELP / OPTIONS, pause has RESUME / OPTIONS / QUIT TO TITLE; Options panel splits into fixed pages with `← Page name →` arrows: Gameplay (Difficulty EASY/NORMAL/HARD, Language) and Display & Audio (Quality HIGH/LOW, Sound ON/OFF, Show FPS ON/OFF), with FULLSCREEN (when supported), INSTALL APP (when installable), DONE and the version label below; P/Esc closes Match Setup/Options/install sheet before pausing/resuming; gamepad and mouse/keyboard share the same menu path.
- [x] FPS counter readout with toggle (OPTIONS → Display & Audio → Show FPS, persisted in `hamster-ball-fps`), refreshed four times per second; F toggles fullscreen.
- [x] Stage intro extended to 6 s (skippable after 0.2 s) and round results auto-advance at 6 s with a `SPACE or A to continue` hint.
- [x] Audio unlock/resume hardening: AudioContext retries on pointer/touch/click/key gestures and any non-running state (suspended/interrupted); music scheduler only schedules while running and re-anchors on `statechange → running`; audio debug state exposed to telemetry.
- [x] Counter Push help text updated for the 37 m/s inward launch.
- [x] Quality control in the shared Options panel: HIGH / LOW segmented control persisted under `hamster-ball-quality`, applied live from title or pause by rebuilding renderer/canvas + visuals while preserving sim/pause state; precedence `?quality=` URL override > saved choice > touch default (low) / desktop default (high), with manual changes clearing the URL override; unit tests and QA section + options-quality screenshots.
- [x] Options panel Layout B: Sound and Show FPS converted from toggle buttons to ON/OFF segmented rows matching Difficulty/Quality; FULLSCREEN and DONE share the action row, with INSTALL APP joining only when installable; gamepad/desktop QA updated.
- [x] PWA true-fullscreen fix: manifest `display_override: ["fullscreen", "standalone"]` hides the Android status bar in installed apps where supported; existing installs may need reinstall; iOS status bar remains a platform limitation; QA manifest check and docs updated.
- [x] Version tracking and release instructions: `package.json` semver (current 1.6.0), Vite-injected app version + build ID (short `GITHUB_SHA` in CI, timestamp locally), version badge on the title screen and line in Options (`v<version> · <build>`), `version`/`build` in debug state, README release checklist including version bump (`npm version ... --no-git-tag-version`), commit, tag and live verification.
- [x] Custom in-house i18n (no runtime dependency): typed English, Simplified Chinese and Bahasa Melayu catalogs (`src/i18n/en.ts`, `zh.ts`, `ms.ts`, `index.ts`) with placeholder interpolation, key/placeholder parity tests, and live language rebuilds that preserve paused matches. Preference `auto | en | zh | ms` persists in `hamster-ball-lang`; Auto follows supported `navigator.languages` (`zh*` → 简体中文, `ms*`/`msa` → Bahasa Melayu, `en*` → English) and falls back to English for unsupported locales; `?lang=en|zh|ms` boot override is cleared by a manual choice. All screens, HUD, toasts, stage names/blurbs/mechanisms, install steps, match setup and mobile controls/rotate gate are localized; `document.documentElement.lang` and debug snapshot fields (`languagePreference`, `locale`, `languagePickerOpen`) stay in sync.
- [x] Options panel reorganized into fixed pages with no scrolling: original single-column rows return, split into **Gameplay** (Difficulty, Language) and **Display & Audio** (Quality, Sound, Show FPS) with `← Page name →` arrow buttons instead of tab headers; FULLSCREEN / INSTALL APP / DONE / version stay below both pages. Gamepad page switching keeps focus on the arrow; the language row is a full-width value button opening a responsive language picker sheet with Auto, English, 简体中文 and Bahasa Melayu.
- [x] Title-screen language discoverability: a globe button top-right shows the resolved native language name (`English` / `简体中文` / `Bahasa Melayu`) and opens the language picker directly without entering OPTIONS, so non-English players can switch languages before reading the menu. Localized QA flow covers Auto/device locales, unsupported fallback, `?lang=` override, live pause preservation, persistence, title globe entry, page arrows and gamepad navigation.

### Rendering and performance
- [x] Fidelity-preserving static prop batching (`src/rendering/static-batch.ts`): stage and title static flat-coloured props merge into up to four angular chunks per shadow-flag bucket with baked geometry, linear vertex colours, preserved normals/shadow flags and `matrixAutoUpdate = false`; transparent overlays, textured floors, moving groups and hamster models stay separate. Shadow-pass draw calls drop from 52→8 (title), 40→10 (Pantry Press) and 171→27 (Sunflower Spin); colour pass drops where props were visible. Verified with 22 deterministic before/after canvas captures (title high/low/DPR 2, all stages high/low, DPR 2, mobile): only isolated anti-aliased edge pixels differ (≤202 of 921,600 pixels over 0.8%, mean absolute error ≤2.1e-5).
- [x] Adaptive-resolution controller and guardrails: exponential moving average of frame time with jitter/stall filtering and hysteresis; high quality is locked at native drawing-buffer scale 1.0; low quality only downscales by 0.15 (min 0.6) after 4 s above 30 ms while visible, focused and actively playing (countdown/playing, not paused/help), ignores frames with >8 ms main-thread work and stalls >80 ms, resets on resize/fullscreen/hidden/inactive screens, steps back up by 0.1 after 2 s below 19.5 ms, and cools both timers in the 33–51 fps band.

### Presentation, PWA and hosting
- [x] GitHub Pages workflow (`.github/workflows/pages.yml`) with typecheck/tests/build and `dist/` deploy, relative `base: './'`, README deployment notes and initial favicon (later replaced by the rendered capsule-ball favicon and PWA icons).
- [x] Open Graph / Twitter link-preview metadata with absolute canonical `og:url`/`og:image`/`twitter:image` URLs, 1200×630 `public/og-image.jpg` (refreshed after the capsule redesign and menu rework) and README embedding `docs/qa/title-high.png`.
- [x] Hamster + gacha capsule redesign (design A): clear roster-tinted 20×12 capsule shell with centre snap seam, lip rims, snap tabs, clear pole caps and gloss highlight; hamster with round ears/pink inners, cream cheeks/muzzle, pink nose, buck teeth, whiskers, head tuft, cream belly/paws, blink/ear/tail idle motion, lean/squash-stretch and normal/wide-edge/X-KO faces.
- [x] Rendered capsule-ball favicon and PWA icons on the sky badge: `favicon.ico` (16/32/48 PNG entries), 16/32 PNG favicons, opaque 180 apple-touch icon, 192/512 any and 512 maskable icons; `public/manifest.json` `display_override: ["fullscreen", "standalone"]` (true fullscreen when supported, standalone fallback) with relative `id`/`start_url`/`scope`; `scripts/build-sw.mjs` post-build service worker precaches all `dist/` files with a content-hash cache name, cleans old caches, claims clients, maps navigations to cached `index.html`, and matches cache entries by URL string (Vary: Origin fix); production-only registration.
- [x] PWA QA: favicon metadata, manifest/icons/PNG dimensions/multi-size ICO, service-worker activation/precache, zero Chromium installability errors, offline reload booting from cache and an ad-hoc mounted-subpath check.
- [x] In-app INSTALL APP flow: `InstallManager` defers `beforeinstallprompt` and shows INSTALL APP in Options only when installable; prompt runs inside the click gesture for browsers that support it, Android/iOS browsers without the event get the browser-menu steps sheet; entry hides on acceptance/`appinstalled`/standalone display; Brave Android shortcut limitation documented as upstream issue.

### Docs and license
- [x] MIT license: `LICENSE` (Copyright (c) 2026 Edison Chong), `"license": "MIT"` in `package.json`, License section in `README.md` (`"private": true` retained to prevent npm publishing).
- [x] Documentation audit: README, AGENTS, PLAN and `src/stages/README.md` aligned with current controls, quality options, version display/release steps, guardrails, ghost pad, license, persistence, stage contract and counts (currently 125 tests across 14 test files, 354 QA checks, 59 QA screenshots).
- [x] QA acceleration (v1.3.1): Chromium runs with ANGLE/D3D12 hardware WebGL flags in WSL with a startup renderer assertion and `HB_QA_SOFTWARE=1` fallback; QA logic flows use `?qa=1&scale=0.5` (screenshots temporarily restore full scale), QA-only `setRenderScale` / `skipCountdown` / `fastForward` debug hooks remove real-time countdown and hazard waits, and `--only=<flow>` filtering supports targeted runs. Full QA time dropped from ~6 min to ~140 s with much lower average CPU. The QA scale was first applied as a ceiling; v1.5.0 restored it as a multiplier on the preset ratio so production DPR is not capped at 1×.
- [x] Localized title, hamster names and tagline (v1.4.0): Chinese title screen shows 仓鼠球 only (two-tone 仓鼠/球, no English wordmark) via `title.nameA`/`title.nameB` with CJK-tuned size/outline CSS; hamster display names 啃啃 / 饼干 / 团子 / 花生 come from `hamsterName(id)` in HUD cards, results tables, winner banner and KO toast while `ROSTER[].name` stays the English snapshot/test identifier; tagline simplified to “A cosy rolling sumo brawl for four hamsters” / “四只仓鼠的温馨相扑大乱斗”; install/rotate copy uses `{name}` from `app.name` and the browser tab title follows the locale. QA covers the Chinese title/tab title, HUD card names and round-results names, adds `title-zh.png`, `gameplay-zh.png` and `round-results-zh.png`, and stays at ~131 s full run.
- [x] F fullscreen toggle, High-DPI render ratio (v1.5.0): F now toggles fullscreen (title legend/help say “F Fullscreen” / “F 切换全屏”, hidden when unsupported) and the FPS counter is toggled only from OPTIONS → Display & Audio → Show FPS; the drawing-buffer ratio is extracted into `computeRenderRatio()`, which applies the QA scale as a multiplier instead of a cap (production high quality was pinned to 1× DPR), so High renders at 2× DPR and Low at 1.5× on a 3× phone (unit-tested and QA-checked on a simulated 3× phone). Also fixes the OG/Twitter description copy to “four hamsters”.
- [x] Fullscreen prompt on every launch (v1.5.1): removed the saved NOT NOW preference (`hamster-ball-fullscreen-ask`) and the first-tap auto-fullscreen listener; touch devices now see the “Play fullscreen?” prompt on every page launch (skipped when already truly fullscreen or without Fullscreen API) so Brave home-screen shortcut launches can enter fullscreen with one tap on GO FULLSCREEN. QA checks the prompt returning after reload, session-only NOT NOW, and GO FULLSCREEN from the prompt.
- [x] Fullscreen prompt in standalone display (v1.5.2): the prompt previously skipped `display-mode: standalone`, so a Brave home-screen shortcut that opened in standalone display with system bars visible never showed it. The prompt now suppresses only `display-mode: fullscreen` (or an active Fullscreen API element), so standalone launches still ask and GO FULLSCREEN hides the bars; QA adds a stubbed standalone-display launch check.
- [x] Fullscreen prompt robust on home-screen shortcuts (v1.5.3): the prompt showed in a normal Brave tab but still not on a shortcut launch, so all remaining display-mode and capability gates were removed. The prompt now shows on every mobile/touch launch whenever `requestFullscreen`/`webkitRequestFullscreen` exists; display mode, `fullscreenEnabled: false` and missing touch detection no longer suppress it (`isFullscreenSupported()` checks API presence only, and the mobile check also accepts coarse pointer, `maxTouchPoints > 0` or an Android/iOS UA). QA adds a worst-case shortcut check (display-mode fullscreen + standalone + `fullscreenEnabled: false`) and updates the no-Fullscreen-API stub to remove the API itself.
- [x] Bahasa Melayu localization (v1.6.0): third typed catalog `src/i18n/ms.ts` (locale `ms`), language picker 2×2 grid (Auto, English, 简体中文, Bahasa Melayu), `?lang=ms` override and Auto resolution for `ms*`/`msa` device languages. Malay title is Bola Hamster (BOLA HAMSTER wordmark, tab title Bola Hamster) with hamster names Gigi / Biskut / Mochi / Kacang and the tagline “Aksi sumo berguling yang santai untuk empat ekor hamster”. Copy uses familiar game wording instead of literal OS Malay: ON/OFF kept for Sound and Show FPS, Jeda for Paused, Tetapan for Options, Dash, Gamepad, Papar FPS, Menu Utama, Mula Main, Main Semula, Tukar Skrin Penuh, Default, Pusat, Cooldown. Unit tests extend catalog parity, placeholder parity, resolution and overrides to Malay; the QA language flow covers live switching, `<html lang>`, tab title, Malay Options wording, 844×390 no-scroll fit, persistence, ms-MY Auto resolution and new title-ms/options-ms/language-picker-ms screenshots (354 checks, 59 screenshots).
