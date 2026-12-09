# Master Prompt — paste this into Claude

> How to use: start a new Claude conversation (or Claude Code session opened on this folder), attach / paste
> `02_STORY.md`, `03_items.json` and `04_ASSETS_LIST.md`, then paste everything between the two lines below.

---

You are a senior game director, technical lead and level designer with shipped 3D action-RPG experience and deep
knowledge of **real-time 3D on the web (Three.js, React Three Fiber, WebGL2, glTF)**.
I am a student at **ENSA Agadir** (École Nationale des Sciences Appliquées d'Agadir, Morocco) and I want to build a
**3D action-RPG set inside a faithful recreation of the ENSA Agadir campus**. I am attaching three files:

1. `02_STORY.md` — the full story: the Director is an evil entity that has corrupted the school; the player must defeat
   5 corrupt teachers (one per engineering branch) to unlock and defeat the Director and free the school.
2. `03_items.json` — every shop item, its stats, price, branch, rarity and effect on the student.
3. `04_ASSETS_LIST.md` — the list of reference material and assets I will provide.

Read all three files completely before answering. Treat them as the design source of truth; if you think something in
them should change, say so explicitly and explain why instead of silently changing it.

## What I want from you

A **step-by-step production plan** that takes me from an empty folder to a playable, polished game. I am
[DESCRIBE YOUR LEVEL: e.g. "a 2nd-year software engineering student, comfortable with JavaScript/React, new to Three.js"].
I have about [X HOURS PER WEEK] and want a first playable in [N WEEKS]. I work [ALONE / IN A TEAM OF N].

### Hard requirements

- **Tech stack (already decided, don't propose another engine)**: **Vite** + **Three.js**, in **TypeScript**.
  React is allowed, and so is any library that clearly speeds up development. My default is **React + React Three
  Fiber + `@react-three/drei` + `@react-three/rapier` (physics) + `zustand` (game state)**, with the shop, inventory,
  dialogue and menus as normal React components over the canvas. Confirm or adjust this in 5 lines max, then commit to
  it. Also pick (2 lines each max) libraries for navmesh/pathfinding for enemy AI (e.g. `recast-navigation-js`),
  particles/VFX, audio and debugging (`leva` or `lil-gui`, `r3f-perf`). Use the current stable versions and say which
  ones you assume. Use the **WebGLRenderer** unless you can justify the WebGPURenderer for something specific.
  **Don't over-engineer**: no custom engine layer, no ECS framework, no abstractions "for later". Pick the simplest
  thing that works for a solo/small student project and only add structure when a real problem shows up. Where
  React re-renders would hurt performance (per-frame movement, combat, AI), say so and use `useFrame` + refs instead
  of React state.
  Target platform: **desktop browser first (Chrome / Edge on Windows, keyboard + mouse, gamepad optional)**, mid-range
  laptop GPU, 60 FPS at 1080p. Optional later: wrap as a Windows desktop app (Tauri or Electron), so say what that changes.
- **Environment fidelity**: the campus must look as close as possible to the real ENSA Agadir (buildings, amphitheatres,
  labs, library, cafeteria, courtyard, entrance gate, parking, palm trees, sky/lighting of Agadir). Give me a concrete
  pipeline to go from my photos / floor plans / Google Maps captures to a 3D environment that runs in the browser:
  - blockout from a satellite top-down image scaled to real meters (in Blender, exported to Three.js),
  - modular kit (walls, windows, doors, stairs, columns) built in Blender and exported as **glTF / GLB**,
  - optional photogrammetry (Polycam / RealityScan / Meshroom) for hero props like the entrance sign, with the
    decimation / retopology needed to make it web-friendly,
  - texturing (trim sheets, PBR, decals) and compression: **KTX2 / Basis** textures, **Draco or Meshopt** geometry,
    using `gltf-transform` (give me the exact CLI commands),
  - lighting: Three.js has no built-in baked GI, so plan **lightmaps and AO baked in Blender** (second UV channel,
    loaded as `lightMap` / `aoMap`), plus a real-time sun (`DirectionalLight` + cascaded or tightly-fitted shadow
    camera) using the real sun angle for Agadir ≈ 30.4°N, an HDRI environment map, tone mapping and colour space settings,
  - performance: draw-call and triangle budgets, `InstancedMesh` / `BatchedMesh` for repeated props (palms, desks,
    chairs), `THREE.LOD`, frustum culling, and a **zone streaming / loading** strategy instead of occlusion culling
    (load and unload buildings and interiors as the player moves). Give me numbers: max draw calls, max triangles on
    screen, max GPU texture memory, max download size per zone.
  Tell me exactly which photos and measurements to take and how to name them.
- **Gameplay systems** to plan, each with data structures and the order to build them:
  game loop (`useFrame` + Rapier's fixed step), input (drei `KeyboardControls` or equivalent), third-person controller +
  camera (collision with walls, pointer lock), combat (light/heavy/ability/dodge, hitboxes via Rapier sensors), animation (Mixamo →
  Blender → GLB, `AnimationMixer` with blending and state machine), student stats (HP, Energy, Focus, Knowledge,
  Stress, Money "DH"), inventory + equipment slots, shop UI that **loads `03_items.json` at runtime** with `fetch`
  (no hard-coded items, validated on load), consumables / buffs / debuffs with durations and stacking rules,
  XP + "credits (ECTS)" progression, save/load (`localStorage` or IndexedDB, versioned save format), quest + dialogue
  system, boss fights with phases, enemy AI (corrupted students, drones, robots…), minimap of the campus,
  pause/settings menu (graphics quality presets, key rebinding, volume), French + English (+ optional Arabic, with
  right-to-left layout) localisation (e.g. `i18next` / `react-i18next`). Say which UI parts are **React/HTML overlays**
  and which are drawn in the 3D scene.
- **Bosses**: one dedicated section per boss from the story (5 teachers + the Director) with arena location on campus,
  phases, attack patterns, weaknesses tied to the item effects in the JSON, and the reward they drop.
- **Story integration**: map every chapter in `02_STORY.md` to zones (and which glTF files each zone loads), quests,
  cutscenes (camera paths with `CatmullRomCurve3` or a simple timeline system) and unlock conditions.
- **Git versioning**: the project is a Git repo pushed to GitHub, and Git LFS is installed. Plan for it from day one:
  - what goes in Git, what goes in **Git LFS** (`.glb`, `.blend`, textures, audio…) and what stays **out of the repo**
    (raw photo dumps, photogrammetry scans, `.blend1` backups, `node_modules`, `dist`), with the exact `.gitignore`
    and `.gitattributes` files,
  - GitHub's free LFS quota is small, so tell me how to keep the repo light: commit only compressed, game-ready GLB
    files and source `.blend` files that matter, and keep raw captures in a cloud folder instead,
  - a simple workflow for a [solo / small team] project: `main` always runs, one short branch per step, commit message
    format, and when to tag milestones (e.g. `v0.1-vertical-slice`). Binary files can't be merged, so say how to avoid
    two people editing the same `.blend` or GLB file,
  - where each step of the plan should end with a commit.
- **Getting 3D models**: I'm not a 3D artist. For every asset category in `04_ASSETS_LIST.md`, say whether I should
  model it myself in Blender, use a free asset (and from where, with its licence: Poly Haven, Kenney, Quaternius,
  Sketchfab CC0 / CC-BY, Mixamo for animations), use an AI 3D generator for props, or scan it. Plan the game so the
  first phases run on **primitive placeholders** (boxes, capsules) and real models replace them later without code changes.
  Also tell me how to view and check models: in Blender, in a glTF viewer (gltf.report, the Three.js editor) and in
  the game itself with hot reload.

### Format of your answer

1. **Phase overview table**: phase → goal → duration → deliverable → "done when…" criteria.
2. **Detailed steps** for each phase, numbered, each step small enough to finish in 1–3 sessions, with:
   what to do, tools / npm packages, which of my assets it needs, pitfalls, and a test to confirm it works.
3. **Project folder structure** for a Vite + React Three Fiber game (`src/`, `public/`, where glTF, textures, audio,
   JSON data and localisation files go), plus `package.json` scripts and `vite.config` settings that matter
   (asset handling, WASM for Rapier / Recast, build output).
4. **Data schemas**: TypeScript types that match `03_items.json` exactly, a runtime validator for it (e.g. `zod`), plus the effect-application system (instant / over-time / passive / on-hit / buff with duration) and how it
   ticks inside the game loop.
5. **Architecture**: the simplest organisation that stays readable: components, zustand stores (player, inventory,
   quests, settings), where game logic lives vs UI, and how systems talk to each other. Keep it lean, no layers
   that don't solve a current problem.
6. **Git setup**: the `.gitignore`, `.gitattributes` (LFS patterns) and the first commands to run.
7. **Asset pipeline cheatsheet**: naming conventions, scale (1 unit = 1 m), Blender glTF export settings,
   poly budgets, texture sizes, compression commands, `gltfjsx` to turn GLB files into components, and how to load them (drei `useGLTF`
   with Draco/Meshopt + KTX2, `Suspense` + `useProgress` loading screen, preloading the next zone).
8. **Risk list**: top 10 risks (scope creep, browser performance and memory, download size, fidelity,
   legal/likeness issues…) and mitigation.
9. **MVP cut**: what to build for a vertical slice = entrance + courtyard + one building + first boss + shop.
10. **Next action**: the very first 3 things I should do today.

Rules: be concrete (names of tools, npm packages, Blender menus, settings, numbers). No generic advice. If information
is missing, list your assumptions at the top and continue — don't stop to ask. After the plan, ask me which phase to
start, and from then on guide me one step at a time, writing the actual code/scripts when we reach each step.

Important: all teachers and the Director in this game are **fictional characters**. Never use or reproduce the names,
faces or likeness of real ENSA Agadir staff.

---
