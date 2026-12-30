# Hamster Ball — Build Plan

Milestone checklist. Updated as work progresses.

## Phase 0 — Docs and scaffold
- [x] `PLAN.md`, `README.md`, `AGENTS.md` skeletons
- [x] `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`
- [x] Dependencies installed (`three`, `typescript`, `vite`, `@types/three`, `vitest`, `playwright@1.64.0`)

## M1 — Loop, physics, camera, one arena
- [ ] Core utilities: config, math, seeded RNG, input, collision, visual quality, roster
- [ ] Ball physics at fixed 60 Hz (move, slip, dash, fall, gravity, kill plane)
- [ ] Ball–ball collision with restitution, de-overlap, lastTouch refresh, heavy-hit stun
- [ ] Stage contract + registry + Pantry Press geometry and spawn points
- [ ] Renderer base: sky dome, hemisphere + sun light, palette, flat materials
- [ ] Procedural hamster-in-ball model with rolling and counter-rotation
- [ ] Smoothed gameplay camera that frames active balls; title orbit camera
- [ ] Game loop with fixed-step accumulator, interpolation, input wiring

## M2 — Scoring, respawns, round timer, match flow, HUD
- [ ] KO resolution: 3.0 s lastTouch credit, hazard KOs, no self-fall points
- [ ] Respawn after 1.6 s at safest spawn point, 1.0 s invulnerability
- [ ] 60 s round timer in fixed ticks, freeze scoring at time-up
- [ ] 6-round match rotation, totals, winner/draw
- [ ] HUD: timer, score cards, round counter, stage name, dash ring, +1 toasts

## M3 — Bots
- [ ] Three personalities (aggressive, cautious, opportunist), same input interface
- [ ] Difficulty tuning EASY/NORMAL/HARD, persisted in localStorage
- [ ] Edge avoidance, hazard avoidance via `isDangerous`, dash decisions, mistakes

## M4 — Three stages
- [ ] Pantry Press: rolling-pin crush zones on 4.5 s cycle
- [ ] Counter Push: alternating N/S and E/W piston rams on 5.0 s cycle
- [ ] Sunflower Spin: rotating floor coupling + two sweeper arms
- [ ] Registry, `?stage=` selection with fallback, per-stage palette accents

## M5 — UI screens and persistence
- [ ] Title, stage intro, countdown, round results, match results
- [ ] Help overlay, pause overlay, difficulty cycle, mute toggle
- [ ] localStorage persistence for difficulty and mute

## M6 — Visual polish
- [ ] Papercraft dioramas for all three stages + title turntable
- [ ] Hamster face swaps (wide eyes near edge, X eyes on KO), squash and stretch
- [ ] Flat-graphic particle effects and pooled confetti
- [ ] Shadow setup high/low, blob shadows on low, camera shake

## M7 — Procedural audio
- [ ] Web Audio engine with music/SFX buses, mute, ducking
- [ ] Synthesized SFX set (rolling, impacts, dash, hazards, KOs, UI, fanfare)
- [ ] Data-only song definitions + compiler + tiny synth sequencer
- [ ] Five loops: title, three stage themes, results

## M8 — Mobile, quality, accessibility
- [ ] Virtual joystick, DASH button with cooldown ring, pause button
- [ ] Portrait rotate gate, `?touch=1|0` overrides
- [ ] Quality presets high/low, adaptive buffer resolution
- [ ] Reduced motion support, colour-blind icon shapes

## M9 — Tests, QA script, review, docs
- [ ] Vitest suites: physics, collision, scoring, match, stages, AI, audio, determinism
- [ ] `scripts/qa.mjs` Playwright smoke + screenshots at high and low quality
- [ ] Review screenshots, fix visible problems
- [ ] Final docs (README, AGENTS, PLAN) and tuning table
