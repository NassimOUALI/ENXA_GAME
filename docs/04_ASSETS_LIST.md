# Assets you need to provide

Legend: **[YOU]** = only you can provide it (real campus capture). **[FREE]** = can come from free libraries
(Quixel Megascans / Fab, Poly Haven, Kenney, Mixamo, Sketchfab CC0, freesound.org, OpenGameArt).
**[MAKE]** = model/create it yourself in Blender or with AI-assisted tools.
Priority: P0 = needed for the vertical slice, P1 = full game, P2 = polish.

Put everything in a `References/` folder using the naming `ZONE_Subject_Angle_###.jpg`
(e.g. `ADMIN_Facade_Front_001.jpg`, `COURTYARD_Floor_Tile_Closeup_003.jpg`).

---

## 1. Campus reference capture [YOU]: the most important part

To make the school "look exactly like the real one", Claude and you need real data.

| # | What | How | Priority |
|---|---|---|---|
| 1.1 | **Satellite / top-down image** of the whole campus | Google Earth Pro → save image at max resolution; also a screenshot with the scale ruler visible | P0 |
| 1.2 | **Campus plan / floor plans** of each building (all floors) | Ask administration / evacuation plans on the walls (photograph them) | P0 |
| 1.3 | **Measurements**: building lengths, floor height, door width/height, window size, stair step height, corridor width | Laser meter or tape; or count tiles (measure one tile) | P0 |
| 1.4 | **Facade photos**: every building, every side, straight-on + 45° | Midday, overcast if possible (no harsh shadows), 50 % overlap | P0 |
| 1.5 | **Interior photos**: entrance hall, corridors, amphitheatres, classrooms, library, cafeteria, admin hall | Wide angle from each corner + centre | P0 |
| 1.6 | **Department rooms**: mechanical workshop/machines, finance/trading room, computer labs + server room, electronics labs, BTP labs + any construction zone | Same as 1.5 + close-ups of characteristic equipment | P1 |
| 1.7 | **Texture close-ups** (flat, 90°, ~1 m from surface) | Walls, plaster, floor tiles, zellige, doors, wood, metal railings, ground/asphalt, curbs, roof | P0 |
| 1.8 | **Signs & logos**: school name sign, room numbers, building letters, directional signs | Straight-on photos (for decals). Check you're allowed to use the ENSA logo; otherwise make a parody logo | P1 |
| 1.9 | **Vegetation**: palm trees, shrubs, grass areas, their positions | Photos + mark positions on the satellite image | P1 |
| 1.10 | **Photogrammetry scans** of 3–5 hero props (entrance sign, a bench, a statue/fountain, a machine) | Polycam / RealityScan / Scaniverse on phone, 60–150 photos each | P2 |
| 1.11 | **360° panoramas** of courtyard + entrance | Phone panorama mode or Google Street View photo sphere | P2 |
| 1.12 | **Sky & light references**: sunrise/sunset over campus, night lighting | Photos at different times for lighting mood | P2 |
| 1.13 | **Ambient audio recordings**: courtyard, cafeteria, corridor, workshop machines, call to prayer in the distance | Phone voice recorder, 1–2 min each, no talking | P2 |

> Tip: also take a short **walk-through video** of the full campus route (entrance → each building).
> It's the best reference for proportions and lighting.

---

## 2. Environment 3D assets

| Asset | Source | Priority |
|---|---|---|
| Terrain + roads, parking, sidewalks, curbs | [MAKE] from satellite image | P0 |
| Modular building kit: walls, floors, ceilings, windows, doors, columns, stairs, railings, roof edges | [MAKE] in Blender matching your measurements | P0 |
| Each building assembled (Admin, Amphis, Classroom blocks, Library, Cafeteria, Labs, Workshops) | [MAKE] from kit | P0–P1 |
| Main entrance gate + school sign | [MAKE] / scan | P0 |
| Classroom props: desks, chairs, whiteboard, projector, teacher desk | [FREE] + retexture | P0 |
| Amphitheatre seating | [MAKE] | P1 |
| Cafeteria: counter, tables, coffee machine, food displays, tea glasses, teapot | [FREE]/[MAKE] | P0 (shop) |
| Library: shelves, books, reading tables | [FREE] | P1 |
| Mechanical: lathe, milling machine, CNC, workbench, tools, overhead crane, hydraulic press, conveyor | [FREE]/[MAKE] | P1 |
| Finance: trading screens, ticker displays, office desks, safes | [FREE]/[MAKE] | P1 |
| Software/Data: PCs, server racks, cables, network switches, screens | [FREE] | P1 |
| Electronics: oscilloscopes, soldering stations, breadboards, PCBs, antennas, transformer box | [FREE]/[MAKE] | P1 |
| BTP: scaffolding, cement mixer, tower crane, concrete blocks, rebar, theodolite, safety barriers | [FREE] | P1 |
| Vegetation: palm trees (date + Washingtonia), argan tree, bushes, grass | [FREE] (SpeedTree / Megascans) | P1 |
| Street furniture: benches, bins, lamp posts, bike rack, cars in parking | [FREE] | P1 |
| Director's office (Escher-style version of admin building) | [MAKE] (reuse kit, distorted) | P1 |
| Cyberspace version of campus (wireframe material) | [MAKE] shader on existing kit | P1 |
| Skybox / HDRI (clear Moroccan sky, sunset, stormy night) | [FREE] Poly Haven | P0 |

## 3. Characters

| Asset | Notes | Source | Priority |
|---|---|---|---|
| Player student (male + female), rigged | Customisable: hair, clothes, backpack | [FREE] base (Mixamo / MakeHuman / Ready Player Me-style) + [MAKE] outfits | P0 |
| Pixel the drone | Small, expressive, emissive eye | [MAKE] | P0 |
| Hajja Fatima | Cafeteria keeper, NPC | [MAKE]/[FREE] base | P0 |
| "Graded" students (3–4 variants) | Base students + glowing blue grid eyes | [FREE] base + shader | P0 |
| 5 Teacher bosses | Pr. Ferrouk (mech-suit), Pr. Lahlou (trader), Pr. Bitar (code avatar), Pr. Benammar (electric), Pr. Hajar (construction) | [MAKE] — **fictional faces, do not model real staff** | P0 (first boss) / P1 |
| Director Malakar, 2 forms (human-ish + true form) | | [MAKE] | P1 |
| Enemies: gear drones, animated lathe, short-sellers, invoice golem, bug swarm, firewall sentinel, Arduino-bots, spark wisps, concrete golem, scaffold crawler | | [MAKE]/[FREE] | P1 |
| Shopkeepers (6) + generic student NPCs | | [FREE] | P1 |

## 4. Animations [FREE: Mixamo, then retarget]

Idle, walk, run, sprint, dodge roll, jump, fall, land, light attack combo (3 hits), heavy attack, charged attack,
block, hit react, death, use item / drink, throw, interact/open door, talk gestures, sit (NPCs), boss-specific attacks
[MAKE], victory pose.

## 5. Items (from `03_items.json`)

For each of the 52 items:
- **2D icon** 256×256 PNG, transparent background → `Icons/<item_id>.png` (P0 for shop items)
- **3D model** for weapons, equipment that shows on the character (helmets, vests, boots, gloves) and throwables
  (P1). Consumables can stay icon-only + a generic pickup model.

## 6. VFX

Hit sparks, slash trails, shockwave, freeze/coolant cloud, electric arcs + chain lightning, EMP pulse, data/glitch
particles, coins burst, cement splash, dust/debris, heal/buff auras (one colour per rarity), corruption (red ink /
burning paper), level-up, boss phase transition, Director portal. Source: [FREE] (Kenney particle pack, three.quarks examples) + [MAKE] (sprite sheets / shaders in Three.js).

## 7. UI / 2D

| Asset | Priority |
|---|---|
| Game logo + title screen background (campus at sunset) | P0 |
| HUD: HP / Energy / Stress bars, ability icons, DH counter, ECTS bar, minimap frame | P0 |
| Shop UI (per-shop theme colour), inventory grid, equipment paper-doll | P0 |
| Dialogue box + character portraits (player, Pixel, Fatima, 5 teachers, Director) | P0 |
| Minimap / map texture (from satellite image, stylised) | P1 |
| Fonts: one display font + one readable font with **Latin + Arabic** support (e.g. Cairo, Tajawal, Noto Sans Arabic) | P0 |
| Loading screens (one per chapter), boss title cards | P2 |
| Rarity frames (common → legendary colours from the JSON) | P0 |

## 8. Audio

- **Music**: main menu theme, campus exploration (day), tension (corrupted zones), shop/cafeteria theme, 5 boss themes
  (one per branch: industrial, jazzy-financial, synthwave, electro, heavy percussion), Director final theme
  (orchestral + Gnawa/Amazigh influence), ending theme. [FREE] (CC-BY music) or commissioned.
- **SFX**: footsteps per surface (tile, concrete, grass, metal), attacks per weapon, hits, UI clicks, buy/sell
  cash sound, item use per category (eat, drink, throw, deploy), doors, machines, electricity, servers hum,
  boss voice grunts.
- **Voice (optional)**: short barks for Pixel, Fatima, bosses (Darija / French / English).

## 9. Text / data (already partly done)

- [x] `02_STORY.md` story
- [x] `03_items.json` items + shops
- [ ] Dialogue scripts per chapter (Claude can write them, in French / English / Darija)
- [ ] Enemy stats JSON (`enemies.json`) and boss phases JSON (`bosses.json`): ask Claude to generate them in the same format
- [ ] Quest list JSON (`quests.json`)
- [ ] Localisation tables (FR / EN / AR)

## 10. Tools to install

**Node.js LTS + npm**, **Vite + React + Three.js (React Three Fiber)** (the game stack), **Blender 4.x** (glTF export), **gltf-transform CLI**
(`npm i -g @gltf-transform/cli`, for Draco/Meshopt + KTX2 compression), **Git + Git LFS** (GitHub repo for versioning),
VS Code, Chrome/Edge DevTools + the Three.js editor (threejs.org/editor) to inspect GLB files, **GIMP or Krita** (textures/icons),
optional: Substance Painter or ArmorPaint, Polycam / RealityScan (phone), Audacity, Google Earth Pro.

---

## Legal / ethics checklist

- All teachers and the Director are **fictional**: invented names, invented faces. Never use real staff names,
  photos or likeness (this is satire, and it should not target real people).
- Ask permission before photographing inside labs/offices, and blur any people in reference photos.
- Get permission from the school before using the official **ENSA logo/name** in a public release (or use a
  parody name such as "ENSA-G" for distribution).
- Check the licence of every free asset (CC0 / CC-BY → credit list in the game's credits).
