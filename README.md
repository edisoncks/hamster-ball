# Hamster Ball

A cosy, toy-box 3D sumo arena brawler for the browser. One human hamster in a rolling ball takes on three AI hamsters. Push rivals off the stage to score. Rounds last 60 seconds. Six rounds, three stages, one winner.

Everything you see is procedural geometry and canvas-painted floor patterns. Everything you hear is synthesized at runtime with the Web Audio API. No image files, no audio files, no network requests.

## Quick start

```bash
npm install
npm run dev        # local dev server
npm run build      # typecheck + production build into dist/
npm run preview    # serve the built game offline
npm test           # Vitest unit tests
npm run qa         # Playwright smoke test + screenshots (run `npm run build` first)
```

## How to play

- **Move** — WASD or arrow keys (camera-relative).
- **Dash** — Space. One burst per press, 1.5 s cooldown. During the dash you hit 1.5× harder.
- **Pause** — P or Esc. **Restart match** — R. **Help** — H. **Mute** — M. **Telemetry** — T.

Push rivals over the rim or into a stage hazard. When a ball is eliminated, the last hamster that touched it within the previous 3 seconds earns +1. If nobody touched it, nobody scores. Eliminated hamsters respawn after 1.6 s with 1 second of invulnerability.

Matches are 6 rounds of 60 s. Stages rotate Pantry Press → Counter Push → Sunflower Spin, twice. Highest total wins. Ties are a DRAW.

## Stages

| Stage | Setting | Mechanism |
|---|---|---|
| **Pantry Press** | A round chopping-block table | Three crushing rolling pins drop on a 4.5 s cycle. Watch the red warning ring and the growing shadow. |
| **Counter Push** | A square stone counter | Piston rams punch in from the edges on a 5 s cycle, alternating north/south and east/west. They shove, they do not crush. |
| **Sunflower Spin** | A rotating sunflower turntable | The floor spins and drags your ball with it, while two sweeper arms sweep around the hub. |

## UI and options

- Title: START MATCH, DIFFICULTY (EASY / NORMAL / HARD), HELP, MUTE.
- URL options: `?stage=<id>` (boot into a stage), `?seed=<n>` (deterministic run), `?quality=low|high`, `?touch=1|0`, `?qa=1` (debug hooks + QA mode).
- Mobile: play in landscape. A virtual joystick appears on the left half of the screen and a DASH button with a cooldown ring sits at the bottom right.

## Controls legend

```
Move   WASD / Arrow keys      Dash   Space
Pause  P / Esc                Restart match  R
Help   H                      Mute   M
```

## Credits

Built with Vite, TypeScript (strict) and Three.js. All art, audio and code are original and procedural.
