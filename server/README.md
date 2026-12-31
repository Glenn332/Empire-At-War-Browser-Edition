# Dedicated server

Hosts multiplayer games without a page, a player or a graphics card. Players find and join it as any other game: in the
game list, with its join code or through an invite link. It needs Node 24 or newer and a copy of the game.

For players there is a [guide](https://playeaw.com/dedicated-server) (`public/dedicated-server.html`), which has the zip to
download. This page has the details.

**From the zip** (the same one for every system): install Node, unpack it and run `start.bat`, or `sh start.sh` on Linux and macOS.
The first start makes a `server.json`. Set `gameFolder` in it and start again. It keeps itself up to date (see below).

**From the source**:

```bash
npm install
node server/dedicated.mjs --config server.json
```

`npm run build:server` makes the zip, in `dist-server`. `npm run build:prod` and the Pages workflow also put one on the site
they build, as `server/EmpireAtWarServer.zip`, with the `channel` of that site in its example settings.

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
| `channel` | `stable` or `nightly`: which players the server is for (stable). See below |
| `mods` | mod folders, the one that wins last. Players need the same mods |
| `game` | `space`, `land`, `control`, `campaign`, `battlefront-space`, `battlefront-land`, `battlefront-planetary` or `planetary` |
| `maps` | map files, or campaign names, played in turn. A part of a name is enough. A name that is not there lists what is |
| `name`, `password`, `welcome` | what the room is called, what gets a player in, and a line said to everyone who joins |
| `adminPassword` | makes the players who know it admins of the server (see below). At least 8 characters, without spaces |
| `adminAddress` | the IP address, or a list of them, admins may log in from. Any if left out |
| `slots` | the seats: `"open"`, `"easy"`, `"medium"`, `"hard"`, or `{ "kind": "open", "team": 1, "faction": "Empire" }`. One open seat for each player of the map if left out |
| `teamFactions` | the faction of each team |
| `settings` | the options of the room, such as `credits`, `popCap`, `fog`, `cheats`, `tech`, `maxTech`, `autoResolve`. The log names those the game does not have |
| `conquestBattles` | how a campaign fights its battles: `normal`, `battlefront-land`, `battlefront-space`, `battlefront` (both), `battlefront-planetary` or `planetary`. If left out a new campaign is `normal` and one that goes on stays as it is |
| `modeOptions` | the options of the game modes. See below |
| `minimumPlayers` | the game starts once this many are in and all of them have accepted (1) |
| `hotJoin` | players may join a game that is running (true) |
| `listed` | shown in the game list (true) |
| `resultsSeconds` | how long the results stay before the room opens again (20) |
| `emptyMinutes` | how long a campaign, or a battle with `hotJoin` off, goes on with nobody in it (5) |
| `shutDownWhenEmpty` | stop the server once everyone has left a campaign for `emptyMinutes` (false) |
| `autosaveMinutes` | a campaign is saved this often, in minutes (10). 0 for no autosaves |
| `autosaveKeep` | how many autosaves are kept. A new one takes the place of the oldest (3) |
| `resume` | go on with the campaign that was running when the server starts again (true) |
| `directLinks` | players may connect to the server directly instead of through the lobby (true) |
| `port` | the UDP port for direct links, shared by all players. Any free one if left out |
| `code` | the join code. One is made up and kept if left out |
| `lobby` | another lobby service than the game's own |
| `version` | the version players have, for a server that runs from the source (see below). A server from the zip that has it keeps the build of the zip |
| `dataFolder` | where saves and the join code are kept (`dedicated-data`) |

## Stable and nightly

Stable (playeaw.com and the desktop app as it is installed) and nightly (nightly.playeaw.com, or the app switched to it)
are different builds with a lobby each. Players of one never see the games of the other, so a server is for one of them:

- As it starts, the server from the zip asks the site of its `channel` for the build players have there, and gets it if it
  is another one. Builds are kept in `builds`. Where the site cannot be reached it goes on with the last one.
- While it runs it asks again every ten minutes, and changes to a newer build once nobody is in it. A conquest is saved
  first and goes on from there. Until then players of the newer build cannot get in.
- A build that needs a newer Node than the computer has is not taken. The log says which one to install.
- A server that fails six times in a row is tried again after ten minutes, with a newer build if there is one by then.
- After changing `channel`, start the server again. For both, run two servers with their own folders.
- A server from the source runs what is checked out, whatever `channel` says.

## Mods

`mods` takes the folders of the mods, each the one with `Data` in it. For a mod of the Steam workshop that is the folder
with its number:

```json
{
  "gameFolder": "D:/Steam/steamapps/common/Star Wars Empire at War",
  "mods": ["D:/Steam/steamapps/workshop/content/32470/1125571106"],
  "game": "campaign"
}
```

- For a submod give the mod it builds on first and the submod last. The last one wins.
- Players need the same mods in the same order. The game list shows them which, and turns away who has others.
- The maps and campaigns of the mod can be used in `maps`. For a list of them, give a name that is not there.
- With no `maps` a `campaign` server opens the first campaign there is. For mods like Thrawn's Revenge that is the menu
  of the mod, where the players pick the conquest.
- One server runs one set of mods. For another set start another server, with its own `dataFolder`.
- Copy the mod folders over to a rented server, together with the game. Keep them at the version players have: the
  workshop updates theirs by itself, and not the copy.

## Options of the game modes

`modeOptions` has the options a hosting player finds under Options, Tweaks, by the name of their mode:

```json
{
  "game": "battlefront-land",
  "modeOptions": { "battlefront": { "landTickets": 300, "soldiers": 80, "vehicles": "unlimited", "landOverlord": true } }
}
```

- The [guide](https://playeaw.com/dedicated-server#options-battlefront) lists those of Battlefront. They also hold for the
  Battlefront battles of a campaign.
- They are read from the modes and mod scripts of the game data (`Data/XML/Modes`, `Data/XML/ModScripts`), so those of a mod
  work too. `Land_Tickets` is `landTickets` or `Land_Tickets`. Numbers are as the Tweaks show them, and words such as `off`
  and `unlimited` work where the Tweaks show them.
- A name or value that is not there stops the server, with a list of what is.
- Options that belong to one player, such as those of the mouse and the camera, stay theirs.
- On the command line: `--modeOptions '{"battlefront":{"soldiers":80}}'`.

## How it plays

- The server runs the battle or the galaxy and the players are sent what happens. It has no seat, and shows up as a
  spectator.
- A computer player takes a team nobody is on. With `hotJoin` a player can take over from it later.
- After a battle everyone is back in the room, with the next map. A campaign that ends closes the room, which opens again
  with the same code.
- The game runs in a process of its own. After a crash it starts again by itself. The lobby holds the old room for about
  45 seconds, so that long is the wait. A campaign goes on from its last autosave.

## When everyone has left

- A battle with `hotJoin` on goes on: the computer plays every side until somebody joins, or until the battle is decided.
  The next map follows. A battle with `hotJoin` off ends after `emptyMinutes`.
- A campaign is saved as the last player leaves. Unless somebody comes back within `emptyMinutes` it ends there: with
  `shutDownWhenEmpty` the server stops, and without it the room opens again to go on from that save. With `resume` on, a
  server you start again goes on from it too.
- A player who is connected counts as there, also while they do nothing.
- Battles are not saved, only campaigns. A battle fought in a campaign is not in its saves: the campaign goes on from
  before it.

## Admins

Set `adminPassword`, join the server as a player and open the console with `` ` ``:

```
admin login <password>
admin help
```

| Command | |
|---|---|
| `admin players` | who is connected, with their numbers and addresses |
| `admin pause`, `admin resume`, `admin speed 2` | holds the game, lets it go on, sets how fast it runs |
| `admin kick <number or name>` | sends a player away. They may come back |
| `admin ban <number or name>`, `admin bans`, `admin unban <number>` | keeps a player out for good, lists who is, and lets one in again |
| `admin say <text>` | tells everyone something |
| `admin end` | ends the battle: everyone goes back to the room, with the next map |
| `admin save` | saves the campaign now |
| `admin shutdown` | saves the campaign and stops the server |
| `admin logout` | gives up being an admin |

- In battles and on the galaxy map the game's own pause and speed controls work for an admin too.
- The password is always needed. `adminAddress` only narrows down where it is taken from, and needs `directLinks`: the
  server does not see the address of a player who comes in through the lobby. For a player on your own network that is
  their address there.
- The password itself is never sent. After a few wrong ones a player has to wait.
- Being an admin ends when the player leaves. When the last one does, the game goes on at its normal speed.
- A ban holds for everyone at that address, and is kept in `dataFolder`. A lobby service from before bans does not tell
  players apart: with one, a ban only works on players who connect directly.

## Good to know

- Players must have the same version, game data and mods as the server. A server from the source calls its version `dev`.
  To serve players of the released game it has to be the same revision, with `version` set to theirs.
- Players connect to the server directly where they can, and through the lobby service where they cannot. The log says which.
  Whoever is let in directly can see the address of the server. Set `directLinks` to false to hide it.
- Behind a router or a firewall, set `port` and let that UDP port through. Every server on the machine needs its own.
- Direct links use the optional package `node-datachannel`. The zip has it for Windows, macOS and
  Linux with glibc, on x86-64 and ARM64. Where it is missing the server goes on without direct links, and the lobby
  passes the game traffic on.
- The lobby lists only a few games for one address.
- Only an admin can pause a game or change its speed.
- A campaign that goes on from a save cannot be joined while it runs.
- One server is one room. Start another with its own `dataFolder` for more. Expect 1 to 2 GB of memory each, and more
  with large mods.

## Changing the server

The server has no version of its own: it is part of the build of the game, and a new build reaches every server that
updates itself. An owner downloads the zip once, so these have to stay as they are:

- `package/start.mjs`, `start.bat` and `start.sh` are never updated. `start.mjs` only runs `package/starter.mjs` of the
  newest build there is, or that of the zip where it fails. What finds, gets and starts a build can be changed there.
- `run({ home, args })` of `starter.mjs`, with its answer, and its place in the build.
- `server/latest.json` and the zip on the site: older servers read them to get the next build.
- The settings. A new one needs a value for when it is left out, and one that gets another name goes on working under the
  old one, as a server does not start with a setting it does not know.

To ask for a newer Node, change `engines` in `package/package.json`. Servers with an older one stay on their build, which
players cannot join then, until their owner installs it.

## How it works

| File | |
|---|---|
| `package/` | what the zip adds: the start scripts, the example settings, and `starter.mjs`, `channel.mjs` and `unpack.mjs`, which get the build of the channel and run it |
| `updates.mjs`, `nodeversion.mjs` | tells a running server about a newer build, and whether its Node can run it |
| `dedicated.mjs` | starts `host.mjs`, and starts it again when it ends |
| `host.mjs`, `config.mjs`, `storage.mjs` | one run of the server, its settings, its files |
| `room.mjs`, `games.mjs`, `catalog.mjs` | the room: seats, start, results; the kinds of game; the maps and campaigns there are |
| `modeoptions.mjs` | the options of the game modes, put where a page keeps them |
| `match.mjs`, `launch.mjs`, `frameboot.mjs` | one game, from its setup to its end |
| `frames.mjs`, `realm.mjs` | the windows a game opens (a campaign and its battles, the two fronts of a planet), each with globals and modules of its own |
| `runtime.mjs`, `standins.mjs`, `headlesshost.mjs` | what the game expects of a page, a screen and speakers |
| `directlinks.mjs`, `systemparts.mjs` | direct links to the players, and the part of their library for this system |
| `admins.mjs`, `bans.mjs`, `gameclock.mjs` | what admins may do, who is kept out, and the pause and speed of the running game |
| `gamefiles.mjs`, `threads.mjs`, `workerthread.mjs`, `libraries.mjs` | the game's files, its worker threads and its libraries in Node |

The rules are the game's own: the classes in `public/js/game/` run here as they do in a page, and what a room starts is put
together by `public/js/game/matchsetup.js` for both. `node tools/test-dedicated-server.mjs` plays every kind of game once.
