# ENXA GAME: *The Fight for Agadir*

A 3D browser game set on a recreation of the ENSA Agadir campus. Director Malakar has turned the students into
the **Graded**, and you, the one first-year who missed his welcome meeting, have to fight your way through the
campus to stop him.

**Play it here: [nassimouali.github.io/ENXA_GAME](https://nassimouali.github.io/ENXA_GAME/)**

The in-game text is in French.

## The game

- Survive waves of Graded students across the campus, and face corrupt teachers as bosses.
- Earn dirhams and spend them in the campus shops, and pick a perk after each wave.
- Walk into the library (Médiathèque) and the amphitheatre, which are separate interior maps.
- Play alone or online:
  - **Coop**, 1 to 4 players against the waves. Downed players can be revived by a teammate.
  - **PvP**, 2 to 4 players, every student for themselves. The first to 10 K.O. wins.

The full story, characters and item list are in [`docs/`](docs/README.md).

### Controls

| Key | Action |
|---|---|
| ZQSD / WASD | Walk |
| Shift | Run |
| Space | Jump |
| Left click | Hit |
| Mouse / click | Camera |
| Mouse wheel | Zoom |
| E | Use |
| Tab | Bag |
| 1 to 4 | Eat or drink from the bag |
| P | Pause |

On phones and tablets the game shows touch controls.

## Running it locally

You need [Node.js](https://nodejs.org/) 22 and [Git LFS](https://git-lfs.com/) (the 3D models, images and audio are
stored with LFS).

```bash
git lfs install
git clone https://github.com/NassimOUALI/ENXA_GAME.git
cd ENXA_GAME
npm install
npm run dev
```

Then open the address Vite prints (usually http://localhost:5173).

### Multiplayer

The Coop and PvP rooms run on a small server in [`party/`](party/index.ts), built on Cloudflare Workers with
Durable Objects. To play online locally, start it in a second terminal:

```bash
npm run party
```

It listens on port 8787, and the game connects to it on the same host by default. To point the game at a deployed
server instead, set `VITE_PARTYKIT_HOST` when building.

### Other scripts

| Command | What it does |
|---|---|
| `npm run build` | Typecheck and build the game into `dist/` |
| `npm run preview` | Serve the built game |
| `npm run typecheck` | Typecheck only |
| `npm run party:deploy` | Deploy the multiplayer server to Cloudflare |

## Tech stack

- [React](https://react.dev/) with [react-three-fiber](https://r3f.docs.pmnd.rs/) and
  [drei](https://github.com/pmndrs/drei) for the 3D scene
- [Rapier](https://rapier.rs/) physics through `@react-three/rapier`
- [Zustand](https://zustand.docs.pmnd.rs/) for game state
- [Vite](https://vite.dev/) and TypeScript
- Cloudflare Workers ([PartyServer](https://github.com/cloudflare/partykit)) and `partysocket` for multiplayer

## Project layout

| Folder | What is in it |
|---|---|
| `src/game/` | The 3D world, player, enemies, waves, combat, perks and networking |
| `src/ui/` | Menus, HUD, shops, inventory and other screens |
| `shared/` | Game modes and the network protocol, used by both the game and the server |
| `party/` | The multiplayer server |
| `public/` | Models and UI images served as they are |
| `docs/` | Game design: story, items and assets list |

## Contributing

Want to help? Read **[CONTRIBUTING.md](CONTRIBUTING.md)**: how to set up the project, test your change, and get it
into the game.

In short: work goes on a branch, then into `dev` by pull request, then into `main`. Every pull request must pass
`npm run build`, and every push to `main` deploys the game to GitHub Pages.
