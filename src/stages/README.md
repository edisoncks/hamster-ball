# Stages

A stage is a self-contained folder that owns its layout, hazard schedule,
`isDangerous` test, spawn points, tuning numbers and visuals. Shared code
(`src/round`, `src/app`, `src/actors`) never imports a stage folder directly.
`src/stages/registry.ts` is the only place that imports the three stages.

## Contract (`StageLike` in `stage.ts`)

| Member | Purpose |
|---|---|
| `id`, `name`, `blurb`, `mechanism`, `accent` | Identity and UI copy. `mechanism` is one sentence for the intro card. `accent` is the stage's palette hex. |
| `floorContains(x, z)` | True while a ball centre at (x, z) is supported. Leaving it starts the fall. |
| `edgeDistance(x, z)` | Metres to the nearest edge, positive inside. Used by AI edge avoidance. |
| `spawnPoints` | Four balanced spawn points, 90° apart, at least 3 m from every hazard at t = 0. |
| `isDangerous(x, z, t)` | Pure function of play time t. Must agree with `fixedUpdate` hit tests. |
| `fixedUpdate(dt, t, ctx)` | Hazard state machine, called once per fixed tick during play. Reads `time`, `tick` and `getBalls()` from `SimContext`, and acts only through it: `eliminate(id, cause)`, `setVelocity(id, vx, vz, { cancelDash? })`, `emit(event)`. |
| `createVisual(scene, quality)` | Builds the diorama and returns `{ update(dt, t), dispose() }`. Static opaque props are merged into vertex-coloured spatial batches with `mergeStaticByQuadrant`; moving groups and transparent overlays stay separate. |
| `getDebugState()` | JSON-serializable hazard state for snapshots. |

`createStage(id, seed)` in `registry.ts` constructs a fresh stage instance per
round with a seeded RNG, so hazard schedules are reproducible and reset every
round. Unknown ids fall back to `pantry-press` through `resolveStageId`.

## Stage summaries

- **pantry-press** — circular chopping block, radius 15 m. Three rolling-pin
  crush zones on a 6.5 m ring, 120° apart, zone radius 2.2 m. Cycle 4.5 s:
  warn 1.1 s (red ring, growing shadow), slam 0.35 s (pin drops from y = 8 to
  0.6, crush at the end), lift 0.6 s. Seeded shuffle never repeats a zone.
- **counter-push** — rounded square stone counter, 30 × 30 m, corner radius
  3 m. Four piston rams on the mid-edges (6 m wide, reaching 10 m inward).
  Cycle 5.0 s, alternating N+S (cycle A) and E+W (cycle B): warn 0.8 s, punch
  0.3 s (inward launch at 37 m/s toward the opposite edge, dash cancelled), retract 0.6 s.
- **sunflower-spin** — round turntable, radius 14.5 m, rotating at 0.22 rad/s
  with floor velocity coupling 1.2 s⁻¹. Two opposite sweeper arms (13 m long,
  0.6 m thick, 0.8 m high) rotate at 1.05 rad/s. Arm contact sets velocity to
  the arm surface velocity plus 3 m/s outward along the arm. Sweeper contact is
  a hazard contact, not a ball touch; it never rewrites `lastTouch`.
