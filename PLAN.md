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
- [x] localStorage persistence for difficulty, mute, FPS toggle, match settings and fullscreen-prompt dismissal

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
- [x] Vitest suites: physics, collision, scoring, match, match settings, stages, AI, audio, gamepad, adaptive resolution, static batching, determinism (102 tests across 12 test files)
- [x] `scripts/qa.mjs` Playwright smoke + screenshots at high and low quality (266 checks, 49 screenshots)
- [x] Review screenshots, fix visible problems, re-run to green
- [x] Final docs (README, AGENTS, PLAN) and tuning table

## Post-milestone additions
- [x] Gamepad support (standard mapping, dead zone, edge-triggered dash/pause, menu confirm) + unit tests
- [x] GitHub Pages workflow (`.github/workflows/pages.yml`), data-URI favicon, README deployment notes
- [x] QA gamepad section with a stubbed Gamepad API (116 checks, 44 screenshots)
- [x] FPS counter toggle (title/pause buttons, F key, persisted) + longer 6 s stage-intro card
- [x] Fullscreen prompt on touch devices, FULLSCREEN/EXIT buttons, landscape lock attempt + QA checks
- [x] Open Graph / Twitter link-preview metadata + 1200×630 og-image.jpg; README embeds the main-menu screenshot
- [x] Player-following 21.5 m gameplay camera with 5 m rim-inset look target
- [x] Rendered capsule-ball favicon and PWA icons (sky badge), web app manifest, build-generated offline service worker
- [x] Menu rework: shared Options panel (title START MATCH/HELP/OPTIONS; pause RESUME/OPTIONS/QUIT; segmented difficulty, sound, FPS, fullscreen)
- [x] In-app INSTALL APP entry (deferred beforeinstallprompt + Android/iOS steps sheet) and menu/install QA checks
- [x] Match Setup sheet opened by START MATCH: rounds 1–10, round time 30–180 s, arena pool toggles; persisted settings, custom stage order and per-match round ticks
- [x] Match settings unit tests and QA coverage (custom 1-round 30 s Sunflower Spin match, persistence, gamepad setup navigation)
- [x] Static prop batching (stage + title props merged into vertex-coloured spatial batches) with deterministic before/after pixel verification
- [x] Adaptive-resolution guardrails: active-play-only scaling, CPU-stall/hysteresis handling, native-locked high quality
- [x] Mobile resting joystick ghost pad (dashed bottom-left hint, hidden while dragging, reduced-motion fallback) + QA checks and screenshot
- [x] MIT license (`LICENSE`, `package.json` license field, README License section)
