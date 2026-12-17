# Contributing to ENXA GAME

Thanks for helping. This guide covers how to set the project up, how changes get from your computer into the
game, and the few rules that keep it working for everyone. For what the game is, read the [README](README.md).

## In short

1. Set up the project ([below](#1-set-up)).
2. Make a branch from `dev`.
3. Make your change, then check it with `npm run build` and in the browser.
4. Open a pull request into `dev`. The owner reviews and merges it.

Changes reach players when `dev` is merged into `main`, which deploys the game to GitHub Pages.

## 1. Set up

You need:

- [Node.js](https://nodejs.org/) 22 or newer
- [Git LFS](https://git-lfs.com/): every 3D model, image, sound and font is stored with LFS (see
  [`.gitattributes`](.gitattributes))

```bash
git lfs install
git clone https://github.com/NassimOUALI/ENXA_GAME.git
cd ENXA_GAME
npm install
npm run dev
```

The game opens at http://localhost:5173. If the models look broken or fail to load, the LFS files were not
downloaded: run `git lfs pull`.

If you don't have write access to the repository, [fork it](https://docs.github.com/en/get-started/quickstart/fork-a-repo)
first and open your pull request from the fork.

## 2. How a change gets into the game

```
your branch ──PR──▶ dev ──release PR──▶ main ──▶ GitHub Pages (the live game)
```

- **Branch from `dev`**, never from `main`. Give the branch a short name for what it does: `dodge-roll`,
  `fix-pointer-lock`, `library-lights`.
- **Open your pull request into `dev`.** Nobody can push to `dev` or `main` directly, and only the owner merges.
- **Every pull request must pass the `build` check** (`npm run build` on GitHub). Run it yourself before you push.
- **`main` is what players get.** Every push to `main` deploys the game to GitHub Pages. The owner merges `dev`
  into `main` once a batch of changes has been tried.
- **The multiplayer server deploys separately.** Merging doesn't update it: the owner runs
  `npm run party:deploy`. When a change touches both the server (`party/`, or `shared/`) and the game, the server is
  deployed **first**, so the new game never talks to an old server. Say in your pull request when the server changed.

Keep a pull request to one feature or one fix. Small pull requests get reviewed and merged faster, and are
easier to undo.

### Commits

- Write the message as what the change does for the game, in plain words: "Elites keep their modifier after a
  map change", not "update Enemy.tsx".
- Commit work that builds. If a commit is only a step towards something, say so.

### Pull requests

Say in the description:

- what you changed, and why;
- how you tested it (which screens, which modes, PC or phone, one or two players);
- what still needs a person to check: feel, balance, a real phone, a real two-player game;
- whether the server (`party/`) changed, so it gets deployed first.

Add a screenshot or a short clip for anything visible.

## 3. Run and test locally

### The game

```bash
npm run dev      # the game, with hot reload, at http://localhost:5173
npm run build    # typecheck and build into dist/ (this is what the PR check runs)
npm run preview  # serve the built game, to check the real build
```

### The multiplayer server

Co-op, PvP and the other online modes need the server in [`party/`](party/index.ts). Start it in a second terminal:

```bash
npm run party    # the server at http://localhost:8787
```

The game finds it on the same host by default. To test with two players, open the game in two browser windows
(or one normal window and one private window), create a room in one and join it from the other.

### The owner's dashboard

The anonymous stats dashboard is at http://localhost:8787/admin while the server runs. It needs a password: create
a file `.dev.vars` next to `wrangler.toml` containing `ADMIN_TOKEN=anything` (git ignores this file). The game only
sends stats from the dev server when the URL has `?telemetry`.

### URL flags for testing (dev server only, unless noted)

| Add to the URL | What it does |
|---|---|
| `?debug` | Shows the physics colliders and an FPS counter |
| `?touch` | Shows the phone controls on a computer (also works on the live game) |
| `?play` | Skips the start menu and goes straight into the game |
| `?at=library` | Starts inside a building: `amphi`, `library`, `h`, `f` or `k` |
| `?spawn=490,880&yaw=1.5` | Starts at a pixel of the campus map [`assets/ENSA_MAP.png`](assets/ENSA_MAP.png), facing a direction (radians) |
| `?top` | Shows the whole campus from above |
| `?telemetry` | Sends the anonymous stats from the dev server too |

### Debug handles in the console

On the dev server, the game puts some of its state on `window` so you can check or drive it from the browser
console or a test script. For example `__waves`, `__combat`, `__enemies`, `__player`, `__playerState`, `__camera`,
`__slots` and `__telemetry`. Search the code for `window as unknown as { __` to see them all and what each one holds.

## 4. Common changes

### Items and shops

Items, shops and their effects are data in [`docs/03_items.json`](docs/03_items.json). `npm run dev` and
`npm run build` copy it into `public/data/items.json` (don't edit that copy, it is overwritten).

### A new game mode

Modes are listed in [`shared/modes.ts`](shared/modes.ts). Adding one is meant to be one entry there: the menu
builds its cards and filters from the list, and the server takes its checks from it. The game reads the mode's
**rules** (waves, PvP hits, shops, lives...), never its id. If your mode needs a rule that doesn't exist yet, add
it to `ModeRules` with a value for every existing mode, so the other modes don't change.

### Anything sent over the network

Messages between players and the server are described in [`shared/protocol.ts`](shared/protocol.ts) and checked by
the server in [`party/index.ts`](party/index.ts).

- Players don't all reload at the same time, so an old game and a new game can be in the same room.
  **Add new fields as optional**, and make sure an old game that doesn't know them still works.
- The server must not trust what a game sends: clean and limit every new field there, like the existing ones.

### Stats for the dashboard

The anonymous stats exist to see how the game is played. They are designed so that nothing names a player.

1. Declare the event and its fields in [`shared/telemetry.ts`](shared/telemetry.ts). The server drops anything
   that isn't listed there.
2. Send it from the game with `track('event_name', { ... })` (from [`src/game/telemetry.ts`](src/game/telemetry.ts)).
3. Count it in `count()` in [`party/stats.ts`](party/stats.ts), and show it in [`party/admin.html`](party/admin.html).

Never send a name, a chat message, a room name, an IP address or anything typed by a player. Stats are only sent
when the player leaves "Envoyer des statistiques anonymes" on.

### Images, models and sounds

- They go in `public/` and are stored with Git LFS automatically, by file type. Check with
  `git lfs ls-files` that a new file is listed.
- Keep them small: compress textures, and prefer `.glb` for models.
- Only add things you made or that are free to use (CC0, or a licence that allows it). Write down where each one
  comes from and its licence, and credit the author when the licence asks for it.

## 5. Code style

- TypeScript, React with react-three-fiber, and zustand for state. See the [tech stack](README.md#tech-stack).
- **Keep it simple.** Solve the problem in front of you, with the code that's already there. No new layers,
  frameworks or "in case we need it later" options. A new library needs a good reason (and a small size).
- **Text players see is in French.** Code, comments, commit messages and pull requests are in English.
- Comments explain **why**, in plain words, not what the next line does.
- Follow the style of the file you're in.
- Games are played on phones too: check anything on screen with `?touch` and in a narrow window.

## 6. Bugs and ideas

Open an [issue](https://github.com/NassimOUALI/ENXA_GAME/issues). For a bug, say what you did, what you expected,
what happened, and on which device and browser. A screenshot and the browser console's error help a lot.
