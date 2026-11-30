# 《一路向晚》工程架构 · Architecture contract

> 这份文档是所有模块之间的契约。写任何模块之前先读它；改契约要同步改这里。
> This is the contract between modules. Read it before writing one; change it here when you change it in code.

## 0. The look in one paragraph

Hand-painted animated-film backgrounds, drawn in code: few flat tones, brush dabs instead of noise, painted shadows
with clean edges, heaped white cumulus, far mountains painted once, everything lit by ONE palette per hour
(`src/render/hours.js`). People and everything the hero touches are **cel** (two flat tones + an inked line); the
scenery is **paint**. Colours are **linear floats, authored as they should be seen** (the final grade leaves values
below 0.62 untouched). Reference notes on the original look (healing / painted-valley, Patch, MIT/CC0) are in
`D:/00-Workspace/Projects/_ref/notes/*.md` — palettes and shader maths there are verified against the source.

## 1. Platforms and the one renderer

- three.js **r162** (pinned, the last release with WebGL1). One renderer for web, Electron and WeChat.
- **GLSL ES 1.00 style only** (`attribute`/`varying`/`texture2D`/`gl_FragColor`); three converts to ES 3.00 on WebGL2.
  Never `glslVersion: GLSL3`, never `texelFetch`, `textureLod`, integer/bit ops, `uvec`. Loops need constant bounds.
  `fwidth`/`dFdx` need `derivatives: true` in `makeMaterial`.
- **Tiers** (`engine.tier`):
  - `A` desktop WebGL2 + half-float targets: scene → HDR MSAA target (alpha = id) → final pass (ink, Kuwahara on
    high, grade). Materials output linear colour + alpha id via `outColor(col, id)`.
  - `C` forward (WebGL1, WeChat, phones): no render target; `FORWARD` is defined; `outColor` finishes the colour
    itself. The hero's line is an inverted hull in this tier.
- **Quality** (`engine.quality`): `{ name: high|medium|low, grass, flowers, trees, fluff, shadowDetail, paint, ... }`
  — multipliers 0..1 for densities. Read them; never hard-code desktop densities.

## 2. Hard rules (break one and something breaks on some platform)

1. **No built-in three materials** (`MeshBasic/Standard/Sprite/Points/Line…Material`). Every material comes from
   `makeMaterial(ctx, {...})` (`src/render/materials.js`), which links the shared field uniforms BY REFERENCE and the
   tier defines, and prepends `GLSL_COMMON` (`src/render/glsl.js`).
2. **Never `material.clone()`** (it deep-copies uniforms and disconnects them from the hour). Make materials once
   per module at creation time and share them; per-object variation goes in vertex attributes or instance attributes.
3. **No sRGB-tagged textures, no image files.** Textures are generated in code (`DataTexture`, or a 2D canvas from
   `ctx.platform.createCanvas(w,h)`), RGBA, power-of-two if repeat-wrapped or mipmapped.
4. **Fragment output**: opaque → `gl_FragColor = outColor(applyFog(col, vWorld), ID)`;
   additive → `glowOut(col, a)` with `blendPresets(THREE).ADD`; see-through → `mixOut(col, a)` with `.MIX`.
   These keep the alpha ids intact in tier A.
5. **Alpha ids** (`ALPHA` in glsl.js): hero parts 0.03–0.21; cel props `PROP` 0.24 / pickups `PICKUP` 0.27 (inked);
   `DONE` 0.4 (never brushed: houses, signs, far things); `PAINT` 1.0 (scenery the brush may paint). Cut-out foliage
   uses `discard` and writes `PAINT` — never write a coverage value into alpha.
6. **World-space patterns repeat at powers of two.** In shaders use `wxz(vWorld)` (world xz minus `uWorldShift`, a
   multiple of 2048 m) for any noise/pattern, with scales that divide 2048 (`noiseAt(p / 32.0)`, `vnoiseW(p/64, 32)`).
6b. Positions themselves stay absolute (float32 is fine for runs of tens of km).
7. **No per-frame allocations** in update paths (reuse vectors/arrays). No per-chunk material creation.
8. **Precompile**: every material × object kind (Mesh / InstancedMesh / Points…) must be on screen during boot
   compile. At module creation call `ctx.warm(tinyObject)` once per combination (removed after boot).
9. **Time-slice heavy work**: chunk/segment building is a generator (`function*`) — `yield` every ~0.5 ms of work.
10. **Platform**: no `document`, `window`, `performance`, `Image`, `fetch` in `src/` outside `src/platform/`. Clock:
    `ctx.platform.now()` (ms). Canvas: `ctx.platform.createCanvas()`.
11. Keep the **road the lightest value** and **obstacles readable** at every hour, including night.

## 3. Coordinates

- three.js Y up, metres. The road never heads south: headings `0` north (−Z), `1` east (+X), `-1` west (−X).
- Track coordinates: `s` along a stretch (`Segment`), `x` lateral (+ right), `y` up. `seg.frame(s, x, out)` →
  `{px, py, pz, tx, tz, nx, nz, yaw, grade}` (world position on the road surface, tangent, right, three.js yaw).
- **The hero's model faces −Z** (local +X right, +Y up). `group.rotation.y = pose.yaw` points it along the road.
- Lanes are at `x = -1.8, 0, +1.8` (`CFG.laneW`); the walkable road is `|x| ≤ CFG.pathHalf` (3.5 m).
- The sun's azimuth is fixed (`SUN_AZ`, ahead-right of north); the hour changes only its elevation and colours.

## 4. The world pipeline

```
Game (src/core)  --events-->  World (src/render/world/index.js)
  Track (segments, forks)        Roads (live stretches, nearest queries)
  Spawner (entities per stretch) Terrain (height + paint masks + features)
  Runner (sim)                   Streamer (chunks 128 m + stretches; time-sliced jobs)
                                 modules: ground, road, vegetation, scenery, props, fx; sky; hero; camera
```

- **Terrain** `ctx.terrain.sample(x, z, out)` → `{ y, roadY, growth, flowers, dry, wet, water, dist, lat, s, seg,
  zone, blocked }`. `heightAt(x,z)`, `free(x,z,r)`. Features: `terrain.addFeature({ segId, minX,minZ,maxX,maxZ,
  apply(x,z,out) })` — register them in `planSegment` (long before land near them is built).
- **Chunk grid** (left by the ground module on each chunk): `chunk.grid = { n, step, x0, z0, heights (stride 3, y at
  k*3+1), paint (growth, flowers, dry, wet per vertex), water, heightAt(x,z), paintAt(x,z,out4) }` — read it instead
  of sampling the terrain again.
- **Module hooks** (all optional) — register with `world.use(module)` (vegetation/scenery/props are pre-wired):

| hook | when | notes |
|---|---|---|
| `planSegment(seg, plan)` | a stretch is planned (~1 km ahead) | register terrain features; stash data in `plan` |
| `buildSegment(seg, plan)` | the stretch comes within ~320–380 m | generator or function; return `{dispose()}` or an Object3D (added to `ctx.worldGroup` by you) |
| `dropSegment(seg, plan)` | the stretch is far behind | free what `buildSegment` didn't return |
| `buildChunk(chunk)` | a 128 m chunk comes within the radius | add to `chunk.group` (disposed with the chunk) |
| `update(dt)` | every frame (streamer) | |
| `frame(dt, {pose, runner, ground})` | every frame after the camera | per-frame visuals |
| `onEvent(type, payload)` | every game event | |
| `entAdd(seg, list)` | entities added mid-run (sky motes) | props only |
| `reset()` | a new world | |

- **Game events** (`game.events.on(type, fn)`, `'*'` for all): `world`, `worldEnd`, `segAdd`, `segRemove`,
  `entAdd`, `state {from,to}` (boot→title→intro→run⇄pause→ending→over), `zone {zone, first}`, `lane {dir}`,
  `nudge {dir}`, `jump`, `slide`, `land {air}`, `turn {dir, from, to}`, `collect (entity)`, `power {power, time, e}`,
  `powerEnd {power, broken?, replaced?}`, `lanternLit (entity)`, `lanternDim (entity)`, `stumble {cause, e}`,
  `hatBack`, `shielded {cause, e}`, `brush {cause, e}`, `crash {cause, e}`, `hour {target}`, `hint {kind, dir}`,
  `milestone {dist}`, `over (result)`.
- **Entities** (`game.entities.get(seg.id)`, sorted by s): `{ id, seg, kind, s, s1?, lane0, lane1, x, y, variant,
  zone, ... }` kinds: `jump`, `slide`, `block`, `gap` (`bridge` lane or −2, `style` ditch|brook|planks), `mote`
  (`taken`), `power` (`power`: glide|magnet|shield|wind), `lantern` (`side`, `lit`), `sign` (`endType`, `labels`).
  Collision geometry is in `src/core/spawner.js` (`GEOM`): visuals must match it (a `jump` is ≤ 0.74 m high; a
  `slide` bar's underside is at 1.12 m; a `block` stands 1.9 m and is impassable).
- **Runner state** for visuals: `game.runner` → `s, x, y, speed, grounded, sliding, slideT, airT, landT, lane,
  laneT, hatOn, hatT, power, powerT, powerDur, shield, carry, lit, alive, cause, stumbleT, turns, lastTurnT, ramp`.
  Interpolated world pose: `game.lerpPose(out)`.
- **Field uniforms** (shared): `uTime, uCamPos, uSunDir (key light), uSunColor, uSkyColor, uBounceColor, uFogColor,
  uFogSunColor, uFogDensity, uFogFar, uNight, uExposure, uWind, uWindScroll, uWorldShift, uWalker, uWalker2,
  uHeroLamp, uLamps[4], uCloudShade, tNoise`; sky colours in `field.skyUniforms`.
  GLSL helpers: `wxz, hash12, hash42, vnoise, vnoiseW, noiseAt, gustAt, openAt, walkerShade, cloudAt, lampLight,
  fogColorAt, applyFog, meadowGreen, meadowLight, meadowTint, celPaint, shadeOf, finish, outColor, glowOut, mixOut`.

## 5. Budgets (per frame, at the stated tier)

| | desktop (A, high) | phone (C, medium) | weak (C, low) |
|---|---|---|---|
| draw calls total | ≤ 400 | ≤ 130 | ≤ 90 |
| triangles | ≤ 1.5 M | ≤ 400 k | ≤ 200 k |
| grass draws / live blades | ≤ 60 / ≤ 90 k | ≤ 30 / ≤ 35 k | ≤ 16 / ≤ 14 k |
| trees (all) draws | ≤ 24 | ≤ 12 | ≤ 8 |
| props + scenery draws | ≤ 120 | ≤ 45 | ≤ 30 |
| fx draws | ≤ 10 | ≤ 5 | ≤ 4 |
| JS per frame (excl. streaming) | ≤ 3 ms | ≤ 4 ms | ≤ 5 ms |
| streaming job budget | 4 ms | 3 ms | 3 ms |

Use instancing (`InstancedMesh` / `InstancedBufferGeometry`) or per-chunk merged geometry. WebGL1 instancing needs
`ANGLE_instanced_arrays` (`engine.caps.instancing`); if false, fall back to merged geometry.

## 6. Running and checking

```bash
node tools/serve.mjs . 5390          # dev server (any free port); open http://127.0.0.1:5390/web/
node --test tests/                   # core tests
node tools/shot.mjs --base http://127.0.0.1:5390/web/ --q "seed=3&autoplay=1&hour=18.5" --size 1280x720 --t 8 --out tmp/x.png
node tools/shot.mjs ... --size 390x844 --dpr 3 --mobile      # a phone (tier C)
```

URL parameters: `seed`, `hour` (force the sky), `autoplay=1` (the bot plays, restarts after a crash), `start=1`,
`quality=low|medium|high`, `fastboot=1`, `debug=1`, `fresh=1` (first-run tutorial), `tutorial=0`.
`window.__td` = `{ engine, game, world, ui, audio, save, stats, errors, params, setBot }`.
The shot tool prints tier, fps, draw calls, triangles, chunks and errors — check them every time.

## 7. Ownership (who edits what)

| area | files |
|---|---|
| core gameplay | `src/core/**`, `tests/**` |
| engine, field, glsl, materials, hours, camera, world backbone | `src/render/{engine,field,glsl,materials,hours,camera}.js`, `src/render/world/{index,roads,terrain,stream,road}.js` |
| hero | `src/render/hero/**` |
| sky | `src/render/sky/**` |
| vegetation + ground paint | `src/render/vegetation/**`, `src/render/world/ground.js` |
| props (gameplay objects) | `src/render/props/**` (replaces `src/render/world/entities.js`) |
| scenery + water | `src/render/scenery/**` |
| effects | `src/render/fx/**` |
| interface | `src/ui/**` |
| audio | `src/audio/**` |
| web build | `web/**`, `tools/build-web.mjs`, `.github/**` |
| desktop | `desktop/**`, `tools/build-desktop.mjs` |
| WeChat | `wechat/**`, `src/platform/wechat.js`, `tools/build-wechat.mjs`, `tools/wx-preview/**` |

If you need a change in someone else's file, keep it minimal and say so in your report.
