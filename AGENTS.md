# AGENTS.md — Hamster Ball implementation reference

This file is the maintainer reference: architecture map, contracts, rendering rules, gameplay systems, tune table, debug hooks and known limitations. It is updated as milestones land.

## Stack and commands

- Vite + TypeScript (strict) + Three.js. No UI framework. Runtime dependency: `three`.
- Dev dependencies: `typescript`, `vite`, `@types/three`, `vitest`, `playwright` (QA only, pinned to 1.64.1 for the cached Chromium build).
- `npm run dev` / `npm run build` / `npm run preview` / `npm test` / `npm run qa`.
- Fully offline runtime: no CDN, no remote fonts, no network requests.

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
index.html            canvas + #ui root + style.css link
src/main.ts           bootstrap, URL options, debug hook install
src/app/game.ts       scene wiring, fixed-step loop, screen state machine
src/core/             config (tuning), math, rng (mulberry32), input, collision helpers, types, visual-quality, roster
src/actors/hamster/   physics, model (procedural hamster + ball), controller, ai
src/round/            sim (fixed-step world), scoring, respawn
src/stages/           stage contract, registry, README, three stage folders
src/rendering/        palette, materials, effects, camera, environment, props, canvas-textures
src/audio/            engine (Web Audio graph + mixer), sfx (pure param builders + players), music/ (compiler + songs)
src/ui/               dom helpers, hud, screens, style.css
src/mobile/           joystick, rotate-gate
tests/                Vitest suites
scripts/qa.mjs        Playwright smoke test + screenshots
docs/qa/              generated QA screenshots
```

*(Filled in as milestones land: exact module responsibilities, contracts, tuning table, debug hooks, known limitations.)*

## Decisions recorded

- **Integer-tick timing.** Round timer, countdown, invulnerability, dash, stun, respawn and the 3.0 s KO credit window are all counted in fixed ticks (60 Hz) to keep boundary behaviour exact and deterministic. Times exposed to UI/audio are seconds.
- **Stage schedule is a pure function of time.** Each stage precomputes its hazard schedule from a seeded RNG at construction, so `isDangerous(x, z, t)`, the sim's `fixedUpdate` and the visual all agree without shared mutable state.
- **`edgeDistance(x, z)` added to the stage contract.** The AI needs the distance to the nearest edge for edge avoidance and spawn selection; each stage computes it analytically (circle or rounded-rectangle SDF).
- **Rounded 3D look without textures.** All 3D materials are flat-shaded Lambert/Basic. The only canvas textures are the arena floor patterns and the low-quality blob shadow.
- **No post-processing.** Tone mapping is `NoToneMapping`; colour space is sRGB; the vignette is a CSS overlay.
