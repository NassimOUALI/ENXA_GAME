# TODO: Médiathèque and map travel

The first trip should be **campus courtyard → library reading room → campus courtyard**. Use the existing [Médiathèque exterior](./src/game/CampusBuildings.tsx), not a second library building.

- [ ] **Build the library interior as a separate, walkable map.** Match the reference photo: a high cream ceiling with inset lights, round ivory columns, tall windows with sheer curtains, and rows of long study tables with metal legs and reddish-brown chairs. Include the wood tabletop and open laptop from the foreground. Leave clear aisles between the tables.
- [ ] **Make travel zones reusable.** Placing a zone should mean choosing its location, destination map, and arrival position and direction. Walking into the visible marker should trigger travel automatically, without pressing a key. The GTA: San Andreas reference is for how it works; give the marker its own ENSA design.
- [ ] **Design a loading screen.** Show the destination name, cover the map change, and reveal the new scene only when the player can safely stand and move there.
- [ ] **Connect the library door.** Put the first marker directly in front of the courtyard-facing Médiathèque door. Put a return marker inside by the exit. Spawn the player clear of the opposite marker so standing still never sends them straight back.
- [ ] **Playtest and commit.** Walk and sprint through the entrance, explore the room, then exit and repeat. Check the loading screen in both directions, camera clearance near walls, and that the existing campus controls and faster dev movement still work. Run `npm run build` and commit the verified changes.

**Photo reference on this PC:** `%APPDATA%\Code\User\workspaceStorage\vscode-chat-images\image-1796861664608.png` (portrait photo taken from a library study table).
