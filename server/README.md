# Dedicated server

Hosts multiplayer games without a page, a player or a graphics card. Players find and join it as any other game: in the
game list, with its join code or through an invite link. It needs Node 24 or newer and a copy of the game.

```bash
npm install
node server/dedicated.mjs --config server.json
```

A small `server.json`:

```json
{
  "gameFolder": "C:/Games/Star Wars Empire at War",
  "name": "Friday night server",
  "game": "space",
  "maps": ["_MP_SPACE_ALDERAAN", "_MP_SPACE_KUAT"]
}
```

Every setting can also be given on the command line, as `--name value`. `--maps` and `--mods` can be repeated. Paths in
the file count from the folder the file is in.

| Setting | |
|---|---|
| `gameFolder` | the installed game (required) |
| `mods` | mod folders, the one that wins last. Players need the same mods |
| `game` | `space`, `land`, `control`, `campaign`, `battlefront-space`, `battlefront-land`, `battlefront-planetary` or `planetary` |
| `maps` | map files, or campaign names, played in turn. A part of a name is enough. A name that is not there lists what is |
| `name`, `password`, `welcome` | what the room is called, what gets a player in, and a line said to everyone who joins |
| `slots` | the seats: `"open"`, `"easy"`, `"medium"`, `"hard"`, or `{ "kind": "open", "team": 1, "faction": "Empire" }`. One open seat for each player of the map if left out |
| `teamFactions` | the faction of each team |
| `settings` | the options of the room, such as `credits`, `popCap`, `fog`, `cheats`, `tech`, `maxTech`, `autoResolve` |
| `minimumPlayers` | the game starts once this many are in and all of them have accepted (1) |
| `hotJoin` | players may join a game that is running (true) |
| `listed` | shown in the game list (true) |
| `resultsSeconds` | how long the results stay before the room opens again (20) |
| `emptyMinutes` | how long a game nobody is in goes on (5) |
| `autosaveMinutes`, `autosaveKeep` | how often a campaign is saved and how many saves are kept (10, 3) |
| `resume` | go on with the campaign that was running when the server starts again (true) |
| `directLinks` | players may connect to the server directly instead of through the lobby (true) |
| `port` | the UDP port for direct links, shared by all players. Any free one if left out |
| `code` | the join code. One is made up and kept if left out |
| `lobby` | another lobby service than the game's own |
| `version` | the version players have, for a server that runs from the source (see below) |
| `dataFolder` | where saves and the join code are kept (`dedicated-data`) |

## How it plays

- The server runs the battle or the galaxy and the players are sent what happens. It has no seat, and shows up as a
  spectator.
- A computer player takes a team nobody is on. With `hotJoin` a player can take over from it later.
- After a battle everyone is back in the room, with the next map. A campaign that ends closes the room, which opens again
  with the same code.
- The game runs in a process of its own. After a crash it starts again by itself. The lobby holds the old room for about
  45 seconds, so that long is the wait. A campaign goes on from its last autosave.

## Good to know

- Players must have the same version, game data and mods as the server. A server from the source calls its version `dev`.
  To serve players of the released game it has to be the same revision, with `version` set to theirs.
- Players connect to the server directly where they can, and through the lobby service where they cannot. The log says which.
  Whoever is let in directly can see the address of the server. Set `directLinks` to false to hide it.
- Behind a router or a firewall, set `port` and let that UDP port through. Every server on the machine needs its own.
- Direct links use the optional package `node-datachannel`. Where it is not installed the server goes on without them.
- The lobby lists only a few games for one address.
- Nobody can pause a game or change its speed: those are the host's.
- A campaign that goes on from a save cannot be joined while it runs.
- One server is one room. Start another with its own `dataFolder` for more. Expect 1 to 2 GB of memory each, and more
  with large mods.

## How it works

| File | |
|---|---|
| `dedicated.mjs` | starts `host.mjs`, and starts it again when it ends |
| `host.mjs`, `config.mjs`, `storage.mjs` | one run of the server, its settings, its files |
| `room.mjs`, `games.mjs`, `catalog.mjs` | the room: seats, start, results; the kinds of game; the maps and campaigns there are |
| `match.mjs`, `launch.mjs`, `frameboot.mjs` | one game, from its setup to its end |
| `frames.mjs`, `realm.mjs` | the windows a game opens (a campaign and its battles, the two fronts of a planet), each with globals and modules of its own |
| `runtime.mjs`, `standins.mjs`, `headlesshost.mjs` | what the game expects of a page, a screen and speakers |
| `directlinks.mjs` | direct links to the players |
| `gamefiles.mjs`, `threads.mjs`, `workerthread.mjs`, `libraries.mjs` | the game's files, its worker threads and its libraries in Node |

The rules are the game's own: the classes in `public/js/game/` run here as they do in a page, and what a room starts is put
together by `public/js/game/matchsetup.js` for both. `node tools/test-dedicated-server.mjs` plays every kind of game once.
