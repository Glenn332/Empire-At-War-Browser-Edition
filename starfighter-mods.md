# Starfighter modes: adding support for a mod

This guide is for adding an Empire at War mod to Flash Action, Fleet Battle, Deep Strike and Flight Academy, and for
keeping that support right when the mod or the modes change. These mods are supported:

| Mod | Workshop ID | Short name here |
|---|---|---|
| Thrawn's Revenge | `1125571106` | TR |
| Fall of the Republic | `1976399102` | FotR |
| Empire at War Remake 4.0 | `1770851727` | Remake |
| Clone Wars Holdout Factions, over Remake 4.0 | `2794270450` | CWH |
| Empire at War Remake 3.5 | `2894927178` | Remake 3.5 |
| Star Wars Battlefront Commander GCW | `2712013423` | GCW |
| Awakening of the Rebellion | `1397421866` | AotR |
| Humanity's Retaliation (Halo) | `1886416517` | HR |

Remake 5.0 (`3689306867`) is set up and tested here but not supported yet: its source has `soon: true`, so the menus
say so before they open.

Start with the [checklist](#checklist). Each step names the section that explains it. Two other files matter:

- `starfighter-factions.md`: why the faction table is built as it is.
- `starfighter-hud.md`: the rules for every word a player reads.

Unless a path is given, files are in `public/js/game/` and commands run from the repo root in Git Bash. Where a number
here differs from the code, the code is right: look up the constant named beside it.

**Words used here.** A *source* is a supported game or mod, keyed by its Workshop ID (`base` for the base game). A
*row* is a faction in the faction table. A *slot* is a job a ship does for its faction, such as `capital`. A *craft* is
one starfighter. A *profile* is the set of flight, gun and hull numbers a craft flies with.

## Working rules

- **Change as little as possible.** Limit a fix to the mod, mode, craft or target that needs it. Check who else it
  touches: the base game, the other mods, AI and human pilots, and joined pages. The strategy game's own battles must
  not change: test `world.starfighterMode` before changing shared code.
- **Put a mod's data in its `SF_SOURCES` entry or its rows.** Don't test for a Workshop ID in the middle of the code.
- **Prefer the mod's own content** and rules players can see. Don't add hidden multipliers or immunities.
- **Classify by what a thing is**, not by its category or build cost. Where the code still matches names, check every
  new name against the patterns.
- **Keep the simulation deterministic.** Use `simRandom`, and never let the local camera or viewer affect it.
- **Measure before tuning**, one change at a time.
- **Know what a headless run can't show.** It draws nothing and runs none of the mod's scripts. Check looks, sound and
  scripts in a browser.
- **Type data is shared.** One squadron or craft can be in several rows, and marks such as `_sfArch` and `_sfKind` go
  on its shared type. Give it the same kind, archetype, size and tweak in every row of a source. The last row's
  archetype wins, and the first row's kind stays.
- **Keep game and mod files out of the repo.** Use the files of the mod the player has installed.

## 1. Add the source and map its factions

### Everything a mod can need, and where it goes

"Must" means the mod isn't finished without it. The others are only for a mod that needs them.

| What | Where | Needed |
|---|---|---|
| The source: `label`, `marker`, `speedScale`, `modelMetres`, `factions` | `SF_SOURCES` in `sffactions.js` | Must |
| Each faction's ships and craft | `SF_FACTIONS[row].sources[<Workshop ID>]` in `sffactions.js` | Must |
| A new row's `label`, `callsigns` and `officer` | The row, and `CALLSIGNS` in `sffactions.js` | Must for a new row |
| A new row's adjective for briefings | `SF_ADJECTIVES` in `sfbriefing.js` | Must for a new row |
| Real sizes of craft whose models aren't to scale | `CRAFT_SIZE_M` in `sfshipscale.js` | Must where wrong |
| Ship guns against craft, by class | `GUNS` in `sfshipguns.js`, then measured shares in `sfshipfit.js` | Must |
| Deep Strike balance | `DS_MOD` in `sfdeepstrike.js` | Must |
| A cockpit for every craft | `CRAFT` in `sfcockpitvariants.js` | Must |
| Music | `SF_THEMES`, `SF_OPENING` and `SF_HERO_THEMES` in `sfmusic.js` | Must for a new row |
| Flight Academy's sides and craft | `ACADEMY` in `sfacademy.js` | Should |
| Hardcore's name in the mod's style | `NAMES` in `sfhardcore.js` | If the mod renames the AI difficulties |
| Voices and end lines the mod's data gets wrong | `VOICE_OF`, `OWN_END` in `sfvoice.js` | If wrong |
| The mod in the tests | The ID lists in `tools/` ([section 15](#15-tests)) | Must |
| The mod in the list of supported mods | The playtest site's `README.md`, and the table above | Must |

A source can also set these fields. Each is described where it is used:

| Field | What it does | Section |
|---|---|---|
| `kin` | The supported source this one is a relative of: another version of the mod, or a submod's parent | [below](#relatives-submods-and-other-versions) |
| `lengths` | Ship lengths in metres, for hulls several factions fly | [3](#3-set-the-scale) |
| `aces` | Named aces made from craft the mod has, or a squadron with another of its craft in the lead | [2](#2-fill-the-slots-and-choose-the-craft) |
| `icons` | A Hangar picture for a craft whose `Icon_Name` the mod has no file for: `{ 'MISSING.TGA': 'ITS_OWN.TGA' }` | [2](#2-fill-the-slots-and-choose-the-craft) |
| `gunLooks` | A craft whose bolts are drawn as another shot's | [5](#5-check-shots-gun-sounds-and-engines) |
| `shotStyles`, `hitFlashes` | How shots made of particles are drawn, and the light where they land | [5](#5-check-shots-gun-sounds-and-engines) |
| `craftLooks`, `effectScale` | A craft's hull tone and engine colour, and lights drawn smaller | [5](#5-check-shots-gun-sounds-and-engines) |
| `craftHitMax` | The most one hit from a ship takes from a craft | [7](#7-balance-the-ships) |
| `slipspace` | Ships and craft arrive and leave through a portal | [9](#9-check-arrivals-collision-and-maps) |
| `skies` | The mod's own skies, one to a map | [9](#9-check-arrivals-collision-and-maps) |
| `weaponClasses` | How heavy a ship's shots are drawn | [5](#5-check-shots-gun-sounds-and-engines) |
| `gunSounds` | A sound for a gun whose own is missing | [5](#5-check-shots-gun-sounds-and-engines) |
| `gunTints`, `backdropSpread`, `backdropNear` | The background battle | [5](#5-check-shots-gun-sounds-and-engines) |
| `gunsAtCraft` | Lets ship guns the mod keeps off craft fire at them | [7](#7-balance-the-ships) |

### The marker

`sfSource()` takes the last supported mod on the active content list whose `marker` type exists. If there is none, it
looks for any source's marker, in table order. A mod can be on the list without its files being loaded, so the marker
decides.

- Pick a type only this mod has. Run the audit script below for the base game and each installed mod: each must print
  its own source.
- A submod can carry its parent's marker. Test load orders with both.

### The factions

- **Map every faction you offer by its full engine name, in capitals.** Match `factionName`, not its display text. A
  faction missing from `factions` is refused, even if a similar name would resolve.
- **Engine names can stand for other factions.** In FotR, `REBEL` is the Confederacy (`CIS`) and `EMPIRE` is the
  Republic. Reuse a row only for the same faction, or it gets the wrong name, callsigns, music and briefing.
- **A new row needs an announcer.** `officer` is the base game announcer (`RHD`, `EHD` or `UHD`) whose lines play
  where the mod's faction has none.
- **A new row needs 16 callsigns, none repeated.** `callsignAt()` makes more when a side flies more than 16 squadrons.

`sfFactionOffer(faction)` returns `{ ok, missing }`. It refuses a faction when any of these is true:

- its engine name isn't in the source's `factions`, or its row has no entry for this source;
- a slot has no type that exists. `command` is skipped when the row has `noCommand: true` or no `command` list;
- its roster has fewer than two multirole, two interceptor, two bomber or two hero craft that exist.

**A refused faction is hidden** in the Starfighter menus and offered in every other mode. Refuse a faction that has
too few different craft. TR's Hapes Consortium has one fighter and one bomber, and near copies aren't a real choice.

The check doesn't prove that models, weapons, AI squadrons, `roles` or battles work. It also misses a misspelt name:
`fleetOf()` drops a missing type when its slot has another that exists. So also check each name in your row against
the audit's output, below.

### Read the mod's content

Start from each station's `Tactical_Buildable_Objects_Multiplayer`, then follow every type it leads to:

- **Wrappers.** Look through `Skirmish_*` types, `*_Buildable` squadrons, companies (`Company_Units`) and variants
  (`Variant_Of_Existing_Type`). Use the type that spawns correctly. That can be the wrapper, which may hold the right
  skirmish values.
- **Things to leave out.** Drop spawners, such as FotR's one-hull `Flagship_*` units, and ground `*_Team` and
  `*_Company` entries.
- **Content missing from build lists.** Look for defined craft too. TR's Empire of the Hand needed some of these.
- **Squadrons.** Read every `Squadron_Units` line and every distinct craft in the squadron, not only the leader. The
  pilot flies the first craft listed.
- **Corvettes sold in squadrons.** Remake 3.5 and 5.0 build their corvettes in twos and threes. A slot needs the ship
  itself, which is the name in `Squadron_Units`, not the squadron.
- **Categories.** Compare hull length, role, hull, shields and guns, not `CategoryMask`. FotR's Venator is a
  `Frigate`.

Save this script outside the repo as `mod-audit.mjs`. It has two uses, both after the source is in `SF_SOURCES`:

- **With a faction's engine name** it lists every ship and squadron the mod gives that faction, to choose from.
- **Without one** it lists the ships and craft in your rows, with their four hardest-hitting shots, abilities, script
  and break-up model. It flags what later sections tell you to fix: `NO SOUND`, `NO COLOUR`, `NO SIZE OR MODEL`, `NO
  TYPE` and `MISSING`.

```js
// node mod-audit.mjs <repo folder> <Workshop ID, or base> [engine faction]   (set SWR_GAME and SWR_WORKSHOP first)
// (a submod with its parent: parent+submod)
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [repo, id, only] = process.argv.slice(2),
  load = file => import(pathToFileURL(path.join(path.resolve(repo), file)).href);
const { openGame } = await load('tools/megfs.mjs'),
  { installMegFetch } = await load('tools/megfetch.mjs');
installMegFetch(openGame(process.env.SWR_GAME, id === 'base' ? [] : id.split('+').map(i => path.join(process.env.SWR_WORKSHOP, i))));
const { db, loadGameData } = await load('public/js/gamedata.js');
await loadGameData();
const F = await load('public/js/game/sffactions.js');
const playable = [...db.factions.values()].filter(f => f.bool('Is_Playable')).map(f => f.name);
console.log('source:', F.sfSource(), '| playable factions:', playable.join(', '));

function show(name) {
  const t = db.type(name);
  if (!t) return console.log(name, 'MISSING');
  const guns = new Map();
  const add = (shot, damage, sound) => {
    const p = db.type(shot),
      flags = [];
    if (!p) flags.push('NO TYPE');
    else if (!p.num('Projectile_Length', 0) && !p.str('Space_Model_Name')) flags.push('NO SIZE OR MODEL');
    if (!db.sfx.has(sound.toUpperCase())) flags.push('NO SOUND');
    if (/LASER|_TL_|_LC_/i.test(shot) && !/ION/i.test(shot) && !F.gunColour(shot)) flags.push('NO COLOUR');
    guns.set(shot, { damage: damage || p?.num('Projectile_Damage', 0) || 0, flags: flags.join(', ') });
  };
  for (const h of t.list('HardPoints').map(n => db.hardpoint(n)))
    if (h?.str('Fire_Projectile_Type')) add(h.str('Fire_Projectile_Type'), h.num('Projectile_Damage', 0), h.str('Fire_SFXEvent'));
  for (const shot of t.list('Projectile_Types')) add(shot, 0, t.str('SFXEvent_Fire'));
  const abilities = t.sub('Unit_Abilities_Data').flatMap(a => a.all('Unit_Ability')).map(a => a.val('Type').trim());
  console.log(name, '| abilities', abilities.join(' ') || '-', '| script', t.str('Lua_Script') || '-', '| break-up', t.list('Death_Clone')[1] || '-');
  const rows = [...guns].sort((a, b) => b[1].damage - a[1].damage);
  for (const [shot, g] of rows.filter(([, g], i) => i < 4 || g.flags)) console.log('   ', shot, g.damage, g.flags);
}

if (only) {
  for (const t of db.types.values()) {
    const units = t.list('Squadron_Units');
    if (!t.list('Affiliation').some(a => a.toUpperCase() === only.toUpperCase())) continue;
    if (units.length) console.log('squadron', t.name, '|', [...new Set(units)].join(' '), units.length);
    else if (t.str('Space_Model_Name') && t.list('HardPoints').length)
      console.log('ship', t.name, '|', t.str('CategoryMask'), '| hull', t.num('Tactical_Health', 0), 'shields', t.num('Shield_Points', 0), 'speed', t.num('Max_Speed', 0));
  }
} else
  for (const faction of Object.keys(F.SF_SOURCES[F.sfSource()].factions)) {
    const offer = F.sfFactionOffer(faction),
      fleet = F.fleetForFaction(faction),
      squadrons = [...fleet.roster.map(r => r.key), ...fleet.aiFighters, ...fleet.aiBombers];
    console.log(`\n== ${faction} is ${F.sfIdentity(faction)}: ${offer.ok ? 'offered' : offer.missing.join('; ')}`);
    const craft = squadrons.flatMap(k => db.type(k)?.list('Squadron_Units') || []);
    for (const name of new Set([...F.fleetTypes(fleet, { command: true }), ...craft])) show(name);
  }
```

`Proj_DUMMY_BONE` and `Proj_Facing_Dummy` are helpers that only aim, so their flags don't matter. `fleetOf()` drops a
misspelt ship before the audit sees it. Compare the printed ships with your row, slot by slot.

### Read the mod's scripts

A unit's `Lua_Script` (`Data/Scripts/GameObject/`, with libraries in `Data/Scripts/Library/`) runs in the page, in
Starfighter battles too. A headless battle doesn't run it. When the page and a headless run of the same seed disagree,
suspect a script first.

1. Read each script the audit lists, and the libraries it loads. Search for calls that move, spawn, remove or change a
   unit: `Teleport`, `Teleport_And_Face`, `Spawn_Unit`, `Create_Generic_Object`, `Despawn`, `Change_Owner`, `Hide`,
   `Override_Max_Speed`, `Set_Cannot_Be_Killed` and the like.
2. Know what is already stopped. A script can't move, hide or jump a ship the mode placed, or change whether it can be
   hurt, fire or launch fighters (`modeOwns()` in `scripts.js`). Remake's `liblayerz.lua` would otherwise move every
   capital ship to its own height layer and squash a Fleet Battle flat. Anything else a script does still happens.
3. Know which scripts never run. A script whose name begins with `Reinforce` doesn't run for a ship or station the mode
   places: Remake 3.5's Viscount and its Starbases each call a fleet of their own (`noReinforcements()` in
   `sfstats.js`). A script that spawns ships under another name needs adding there.
4. Look for invisible bookkeeping units, from scripts or `Destruction_Survivors`. One must not spawn or become a
   target. `kill()` in `sim.js` skips survivors with the `DUMMY_STARSHIP` behaviour.
5. Check in the page. Open the mode with `?nosfthread&seed=N` and read `window.game.world` in the console. Without
   `nosfthread` the battle runs on its own thread and the page holds only a copy. Compare ship positions and heights,
   owners, speeds, and units that appear or vanish with a headless run.

### A mod that replaces the base game's units

Remake overwrites the base game's unit files instead of adding beside them, so base-game rows lose slots under it.
Give such a mod its own source entry for every faction it offers. Don't promise games of base factions against the
mod's.

### Relatives: submods and other versions

A submod turned on with its supported parent needs no work. The Starfighter modes play the parent's set-up: the
parent's rows and roles, craft on the modes' stat curve, and ships as the loaded files have them. Factions the submod adds
are hidden, and the lobby names the submod (`sfSubmods()`). Give a submod its own entry only when it should field
ships or factions of its own, as CWH does. A parent loaded from a plain folder, with no Workshop ID, still works but its submods
aren't named.

Give a relative of a supported mod a source with `kin` set to that mod's ID, and write down only what differs:

- **Rows.** A field a row leaves out is the kin's. `crafts` and `lengths` add to the kin's, entry by entry.
  `rosterSwaps: { 'Kin_Key': { key: 'New_Key' } }` changes the fields given of one Hangar entry. A faction the relative
  offers still goes in its own `factions`.
- **Tables keyed by source** (`GUNS`, `DS_MOD`, `ACADEMY`, music, voices, Hardcore names, gun shares) fall back on the
  kin's. Read such a table with `sfOwn(TABLE)`, never with `TABLE[sfSource()]`, or a relative silently loses its
  parent's tuning. `sfKin()` lists the chain, and `sfIsRemake()` asks about the family.
- **The marker** must be a type its kin doesn't have. The kin's marker may exist in the relative too: `sfSource()` then
  takes the relative, whatever the load order and even for a Workshop ID the table doesn't know.
- **A row's `label` and `short`** give the side the mod's own name (CWH's Republic is the Republic Hardliners).

Check what a relative renamed: a slot drops a missing name without a word. The audit prints `MISSING` for squadrons, but
only your own comparison of the two mods finds a ship.

**A submod works over the version it was made for.** Its files replace the parent's by name, so over another version
whole unit files vanish. CWH over Remake 3.5 loses 1,655 types, and Zann loses most of its craft. Load both together,
and check that every side is still offered.

## 2. Fill the slots and choose the craft

A faction's entry for one source has this shape. The names here are Awakening of the Rebellion's, cut short:

```js
[AOTR]: {
  capital: [['R_MC80_Liberty', 2], ['R_MC80a_Alliance', 1]], // and every other slot
  roles: { raider: 'R_Corellian_Gunship', line: 'R_Marauder_Cruiser' },
  aiFighters: ['R_X_Wing_S', 'R_A_Wing_S'],
  aiBombers: ['R_Y_Wing_S'],
  roster: [{ key: 'R_X_Wing_S', kind: 'multirole', name: 'X-wing', role: 'Fighter', desc: '...', bp: 0 }], // eight of these
  crafts: { R_X_Wing_S: { arch: 'multirole' } }, // every squadron in the roster and the AI lists
  lengths: { R_MC80_Liberty: 1200 }
}
```

### Ship slots

Every slot in `SF_SLOTS` needs a ship, except `command`:

| Slot | Put here | Check |
|---|---|---|
| `command` | Fleet Battle's super-heavy flagships | Each has more than 2.5 times the hull area (length times width) of the largest `capital`. If none do, set `noCommand: true`. |
| `capital` | The main battle-line ships | Also Flash Action's and Deep Strike's flagship. The first one listed is the row's best-known ship: it leads the fleet and shows most in the background battle. |
| `cruiser` | Heavy warships below the line | Also Deep Strike's cruisers. Check guns and firing arcs. |
| `frigate` | General frigates | Flash Action's objectives |
| `escortFrigate` | Anti-fighter escorts | They must be able to hit craft. |
| `carrier` | Fighter carriers | If another class stands in, say so in a comment. |
| `corvette` | Light raiders and gunships | See Corvettes below. |
| `convoy` | Transports | Deep Strike's six transports |
| `station` | The faction's Tech 5 Starbase | See [section 11](#11-walk-through-deep-strike). |

Optional fields of a row, for Fleet Battle:

| Field | What it does |
|---|---|
| `heavy` | The ships of the heavy lanes, where they differ from `cruiser`. Each must also be in a slot. |
| `dreadnought` | Battlecruisers and dreadnoughts, between the capitals and the command ships |
| `dreadnoughts: [fewest, most]` | How many of them take capitals' places. The default is `[1, 1]`. |
| `evenCraft` | 0 to 1. Flies fewer AI squadrons for a row whose squadrons are bigger than its enemy's: that share of the way to equal craft in a Fleet Battle, all the way in a Deep Strike. FotR's Confederacy has 0.5. |
| `backdropFame: { ship: n }` | How often a ship shows in the background battle |

- **Entries** look like `'Type'`, `['Type', 2]` (twice as likely) or `['Type', 1, 1]` (at most one a side in a Fleet
  Battle). Keep each list to one class and usually one to four ships.
- **`roles.raider`** picks Flash Action's raiders and **`roles.line`** Fleet Battle's smallest line ship. Without
  them, the first and last corvette are used. The offer check doesn't check either, so make sure both exist.
- **Corvettes in Fleet Battle.** Each has one job. A roaming one flies about the battle and makes the focus-fire runs.
  A holding one flies a course with the fleet. `corvetteJobs()` in `sffleet.js` takes every ship in `corvette`, and each
  in `escortFrigate` whose `CategoryMask` includes `Corvette`, and ranks them by `Max_Speed` times `Max_Rate_Of_Turn`
  within that faction. A ship with at least 85% of the best score roams, and the others hold. If all are that nimble,
  the row's `line` ship holds. Check the result against what each ship is: a CR90 or Raider roams, and a Tartan or
  Hammerhead holds. Where the mod's numbers say otherwise, name the ship in `roles`: `roam: [...]` or `hold: [...]`. A
  ship in `hold` isn't counted when the best score is found. Run `tools/test-sf-corvettes.mjs`. Flash Action and Deep
  Strike use the slots as written.
- **The slot decides which losses a ship can take** in Fleet Battle (`LOSS_BUDGET` in `sffleetbattle.js`) and which
  class it is matched to ([section 7](#7-balance-the-ships)).
- **`short`** is the row's shorter name for the HUD, such as `Separatists`.

### The Hangar

Each row needs eight roster entries:

| Tier | Craft | Cost |
|---|---|---|
| Free | 2 multirole, 1 interceptor, 1 bomber | `bp: 0` |
| Elite (`elite: true`) | 1 interceptor, 1 bomber | `ELITE_BP_COST`: 500 |
| Hero (`hero: true`) | 2 heroes | `HERO_BP_COST`: 2,200, or `HERO_FREIGHTER_BP_COST`: 2,800 for a freighter or gunship |

The offer check counts only `kind`. Check the tier, cost, `elite` and `hero` yourself. If there are too many craft,
choose by what is iconic, then different, then right for the era.

AI squadrons come from `aiFighters` and `aiBombers`. Pick different jobs, and give every squadron in them a `crafts`
entry, even one that isn't in the Hangar. A strike flies only bombers that cost no Battle Points, if the row has one.

**Write each `desc` from the craft as it flies**, not from its name or the mod's text. Check shields, guns, ion
cannons, ordnance and its count, alternate fire and auto-turret. Check the alternate fire against the table in
[section 6](#alternate-fire). A `bomber` archetype has shields and a dorsal auto-turret whatever the mod's craft has.

### Archetypes

`row.crafts[squadron].arch` picks one of `SF_ARCHETYPES` in `sfdefs.js`:

| Archetype | Craft | Hull / shields / regen | Damage a shot, seconds between | Ordnance | Use |
|---|---:|---|---|---:|---|
| `light` | 7 | 72 / 0 / 0 | 3.9, 0.135 | 0 | Light, unshielded fighters |
| `multirole` | 5 | 70 / 35 / 4 | 4.15, 0.15 | 6 torpedoes | General fighters |
| `interceptor` | 7 | 54 / 0 / 0 | 3.75, 0.115 | 0 | Unshielded interceptors |
| `shieldedInterceptor` | 5 | 45 / 35 / 4 | 3.85, 0.115 | 6 missiles | Set for you; don't write it |
| `heavy` | 3 | 80 / 65 / 5 | 4.4, 0.14 | 10 torpedoes | Heavy fighters that count as bombers |
| `bomber` | 3 | 70 / 40 / 4 | 6.2, 0.32 | 12 torpedoes | Bombers |
| `heavyBomber` | 3 | 80 / 65 / 5 | 8, 0.28 | 18 torpedoes | Heavily armed bombers |
| `heroAce` | 6 | 480 / 120 / 8 | 6.3, 0.13 | 8 torpedoes | Ace squadrons |
| `heroFreighter` | 1 | 800 / 350 / 14 | 8.7, 0.19 | 10 missiles | Lone hero freighters |
| `heroGunship` | 1 | 920 / 230 / 15 | 10.5, 0.22 | 12 missiles | Lone hero gunships |

An entry in `crafts` can also have:

| Field | What it does |
|---|---|
| `size` | Craft in the squadron, in place of the archetype's |
| `tweak` | A small, visible difference: any fields of `STARFIGHTER_PROFILES` |
| `missiles: n` | `n` concussion missiles for a craft its archetype gives none |
| `profile` | Another profile to fly on, by its key in `STARFIGHTER_PROFILES` |
| `as` | For `heroAce`: the class it flies as (`multirole`, `interceptor`, `heavy` or `bomber`, `HERO_ACE_CLASS`) |

- **Key `crafts` by squadron name**, the same key the roster and AI lists use. For a lone craft, use its own name. The
  archetype goes to every distinct type in the squadron.
- **Always write `interceptor`.** `markCraft()` changes it to `shieldedInterceptor` when the squadron or any of its
  craft has `Shield_Points`.
- **`kind` and `arch` are separate.** `kind` fills the Hangar rule and says what counts as a bomber. `arch` sets the
  numbers. A `heavy` craft usually has `kind: 'bomber'`.
- **A `tweak` replaces the automatic Elite bonus.** An Elite interceptor without one gets at least 38 shields, at
  least 4 regen and 10% more gun damage. Include what the Elite should keep.
- **A craft with no archetype is matched by name**, often wrongly. One that matches nothing flies as an X-wing, with
  one console warning. No warning doesn't prove it matched the right one.
- **Trimming keeps the first craft listed and never adds any**, except that a named hero pilot (`Is_Named_Hero`)
  listed after the wingmen is kept and put first. Check which craft remain in mixed or escort squadrons. TR's TIEs are
  stacked by height (`Squad.stacked`). A squadron whose craft would overlap launches in the modes' own pairs instead
  (`spreadSquad()` in `sfsquadlayout.js`).

### Heroes

- **The Hero floor.** Each Hero's leader gets guns at least 1.3 times those of the side's best other craft, and at
  least 4 times the hull and shields of its toughest (`HERO_FLOOR` in `sffactions.js`). It is applied for you. Wingmen
  get 35% of the leader's hull and shields.
- **Named aces.** Where a mod has too few heroes, or its hero squadron shares its craft with a free one, list an ace
  in the source's `aces`. `ensureAces()` builds it with craft types of its own, so its marks don't change the free
  craft. `count` gives it more craft than the squadron it copies:

  ```js
  aces: { HR_Noble_Six_Squadron: { from: 'B312_Squadron' }, HR_Chief_Broadsword_Squadron: { from: 'Broadsword_Squadron', count: 4 } }
  ```

  Then use the ace's name like any other squadron, in the roster, `crafts` and the AI lists.
- **The wrong craft in the lead.** The pilot flies the first craft in `Squadron_Units`. An ace with `lead` puts another of
  the squadron's craft first, and keeps the craft themselves: `{ from: 'Black_Squadron', lead: 'TIE_Advanced' }`.
- **The two Heroes must fly differently.** Give two `heroAce` squadrons of one row different `as` classes.
- **Two checks don't read the roster's `hero: true`.** Evasion in `sim.js` looks at `Is_Named_Hero`, the `SPACEHERO`
  category and name patterns. The afterburner's class (`boostClassOf()`) is a Hero's when the row gives the craft
  `kind: 'hero'`, or its name has `VADER`, and otherwise goes by profile.

Check each Hero's leader and wingmen, then guns, abilities ([section 8](#8-audit-every-ability)), boost, cost, team
limit, cooldown, arrival, name, music and respawn. Check what happens when the leader dies first.

## 3. Set the scale

Ships and craft are drawn at real size: `UNITS_PER_METRE` is 1.68. Fleet ships, but not craft, shrink evenly on maps
with a short side under 9,200 units (`sfMapFit()`).

**Fleet ships and stations.** `sfShipScale()` uses the first length it finds:

1. `SHIP_LENGTH_M[type.name]` in `sfshipscale.js`, the base game's.
2. The row's `lengths`, then the source's.
3. Model length × `Scale_Factor` × the source's `modelMetres`.

- **Reused names take the base game's length.** A mod's `Empire_Star_Base_5` is drawn 1,800 m long and its
  `Rebel_Star_Base_5` 1,400 m, whatever its row says. If the mod needs another length, make the lookup know its
  source.
- **Use `modelMetres` for a mod built to scale.** Measure several craft, frigates and capitals before picking it. TR,
  FotR, GCW, AotR and HR use 2 and Remake 2.2. List the ships that come out wrong in `lengths`.
- **Prefer a canon length.** For a ship with none, take the mod's median metres per model unit from ships you know,
  and multiply. Write the source beside each value and mark an estimate with `// *`.
- **Lengths go on shared types**, so rows must not give one type different lengths.
- **A ship with no length at all** falls back to its strategy-game size class.

To read the drawn lengths in a battle, open it with `?nosfthread` and run this in the console. The model's `y` axis
points forward. On a map small enough to shrink ships, divide by `sfMapFit()` too.

```js
window.game.world.units.filter(u => u.model).map(u => [u.type.name, Math.round(((u.model.box.max.y - u.model.box.min.y) * u.scale) / 1.68)]);
```

Check width and height as well. Fins or effects can make the box misleading.

**A break-up model (`Death_Clone`) is drawn in proportion to its ship**, by the two types' `Scale_Factor`. Destroy one
of each ship in the browser. If the pieces jump in size, the mod's two models are on different scales.

**Craft.** `sfCraftScale()` looks up `Space_Model_Name` in `CRAFT_SIZE_M`: a size in metres and the axis it is
measured on. Choose the axis that matches the published size. TR's B-wing is modelled on its side, so it uses `z`.
Without an entry, a craft uses `Scale_Factor` × `modelMetres`.

How near a shot must pass to hit (`sfCraftBall()`, `sfRoleBall()`) and the engine glow (`sfCraftSize()`) follow from
the size. Don't change them to fix a wrong size.

**Check:** `node tools/test-sf-scale.mjs <ID>`, with sizes you know added for the mod's best-known craft.

## 4. Set the speed

- **Ships.** Set the source's `speedScale` by comparing ships of the same class with the base game's: TR and HR 0.4,
  FotR 0.45, Remake 0.55, AotR 0.75, GCW 0.85. The mode's own scale and `limitShipHandling()`, which caps speed and
  turning by length, come after it.
- **Turning isn't changed by `speedScale`.** Watch every role turn, corvettes too. None should turn as quickly as in
  the strategy game.
- **Craft take their speed from their profile.** `speedScale` in a craft's profile is a different value. Don't use the
  source's for craft.

The mod test expects each flagship's speed scale to be above 0 and below 1. If a mod already flies at the right pace,
change the test, not the value.

## 5. Check shots, gun sounds and engines

Check everything in this section on **both renderers** (WebGPU and WebGL) and from both views (cockpit and outside).

### Which bolt is drawn

| Shot | What is drawn | How to tell it is wrong | Where to fix it |
|---|---|---|---|
| Has a model | The mod's own model | It is a dot, a dark ball or a cloud that falls behind the shot | `shotStyles`, below |
| A craft's laser with a core under 0.8 units across | The modes' own bolt: `threadBolt()` in `sfbolts.js` decides, from the model's narrowest core × its scale | Bolts can't be seen from another craft, or one mod's look unlike the rest | `THREAD` in `sfbolts.js`, only if every mod still looks right |
| Has no model | The modes' own bolt (`sfShot()` in `sfrender.js`): a beam, or a dart if `Projectile_Custom_Render` is 2, and an ion ball for an `ION` name | A fat bolt | Its size, see below |
| A shot its source styles | What `shotStyles` says, near and far (`sfshotstyles.js`): streak, glow, muzzle flash, trail | The mod's particles still show, or trail behind the shot | `shotStyles: [[/NAME/i, { color, len, width, glow }]]`, colours from 0 to 1, first match |

- **A style** can also have `core` (the white middle of its light), `muzzle`, `trail`, and `wake`, which lights the whole
  line from gun to target. A faction's engine name as a field, such as `EMPIRE: { ... }`, gives that side a style of its
  own. The comment at the top of `sfshotstyles.js` describes each field. `hitFlashes: [[/NAME/i, { size, secs, color }]]`
  is matched to the name of the mod's hit effect, not of the shot.
- **Bullets** get `tracer: { wide, long, rounds, apart, stray }` in place of `len`, `width` and `glow`: a thin white-hot
  streak. A light at a bullet's head looks like an orb from behind, which is where the pilot is. `rounds` draws several
  bullets for each shot of a fast gun. The extra ones are only seen, so damage and rate of fire stay the same. Keep `long`
  shorter than the space between bullets, or the stream looks like a laser. Add `sparks` to its `hitFlashes` entry.
- **A shot with no size** (`Projectile_Width`, `Projectile_Length`) gets 3 × 10, or 1 × 4 when it has a
  `Projectile_Custom_Render`. That is far wider than the base game's fighter bolts. It matters only where the modes' own bolt
  is drawn. A shot drawn in a thin laser's place is made narrower and shorter for this (`THREAD_WIDE`, `THREAD_LONG`).
- **Ship-sized muzzle flashes.** FotR and TR put a turbolaser's flash on fighters' guns. Effects named `_GROUNDFLASH`
  or `_TURBOFLASH` (`SHIP_FLASH` in `sfbolts.js`) aren't drawn on craft. If a craft's gun lights up several lengths of
  it, look for another name of that kind in the shot's model.
- **In the pilot's own cockpit** a flash at the gun isn't drawn at all (`made()` in `render.js`), and a wide glow
  starts only once the bolt is clear.
- **Fighters fire from `MUZZLEA_*` bones** when their guns aren't hardpoints and the model has them (`modelMuzzles()`
  in `sim.js`), and otherwise from every `MUZZLE*` and `FP_*` bone. Torpedo tubes are often on `MUZZLEB_*`.

### Shot colours

`gunColour()` in `sffactions.js` reads a gun's colour from its model's name first, then the shot's: words such as
`GREEN` and `BLUE`, or endings such as `_G`, `_R2` and `_B`. The model's name wins because some shots are named for
one colour and drawn in another. It reads only names with `LASER`, `_TL_`, `_LC_` or `MASER`, and never ion.

- **Wrong if** the audit says `NO COLOUR`, or a bolt's light or its far streak differs from the bolt.
- **Fix** the pattern in `GUN_COLOURS`, after checking the other mods' names against it.
- **A craft in the enemy's colour.** `gunLooks: { 'CRAFT-NAME': ['its shot', 'the shot to draw'] }` changes only the
  look.

The background battle fires in each side's own colour, the most common among the guns of its `capital`, `cruiser` and
`frigate` ships (`fleetGunColours()`). If both sides have the same, the second takes its next one. For a mod whose
guns aren't lasers, set `gunTints: { other, empire }`, each `[r, g, b, style]` from 0 to 1. Style 1 fires tracers and
shells, 2 plasma. `backdropSpread` sets the background battle further off for a mod with much longer ships, and
`backdropNear` keeps at least that many of its near ships as full models.

### Size and speed of shots

- **Ship guns** are drawn as much larger as the ship is (1 to 5 times), times the gun's class (`sfWeaponVfx()`). The
  class comes from the shot's name, first match in `WEAPON_CLASSES` in `sfshipscale.js`, so `HEAVY` can match before
  `LIGHT`. A name that matches nothing gets 1. Use the source's `weaponClasses`, which is read first, for a mod with
  other names or with shots that fill the view. HR's plasma beams are at 0.12.
- **Craft guns** faster than the base game's (`Max_Speed` over 25) fly at 11, or 25 for ion, and are drawn 1.6 times
  as large (`gunSpeed()`, `boltSize()`). Whatever aims a gun must call `gunSpeed()`.
- **Ships' missiles and torpedoes** are drawn at 70% of that size. `sfordnance.js` sets every missile's and torpedo's
  speed and homing.

### Gun sounds

| Problem | What happens | Fix |
|---|---|---|
| A gun's sound is a voice line (HR's Sabre names its attack call) | It is dropped: events marked as voice, and samples in a `Voice` folder or ending `_ENG.wav` | `gunSounds` |
| A gun names no sound, or one the mod doesn't have | A craft's gun takes the source's `gunSounds`, first match by shot name. A ship's gun takes another gun's of its kind (`sfShipSound()`), and then the source's `gunSounds`. Helper guns that only aim stay silent. | `gunSounds: [[/SHOT/i, 'Unit_Ion_Fire']]` |
| The event exists but its sample files don't | Silence | Check that each sample file exists in the mod or the base game. |
| A sound fades within a few ship lengths | It is carried as far as the base game's (`sfGunReach()`) | None needed |

A torpedo or missile never takes its craft's `SFXEvent_Fire`, which is its guns'. `sfOrdnanceSound()` uses the
hardpoint's sound, then the shot's, then `Unit_Torpedo_Fire` or `Unit_Missile_Fire`.
**Check:** `node tools/test-sf-weapon-sounds.mjs <ID>`.

A ship's guns sound deeper the bigger the ship is (`sfGunPitch()` in `sfvoice.js`), from 1.12 for a small one to 0.7.
That applies only to sounds the base game gives every ship, such as `Unit_Turbo_Fire`. A sound the mod made for one
ship keeps its pitch.

**Check** by listening: fire every Hangar craft's guns and ordnance, and stand near each ship class in a battle.

### Engines

`craftEngines()` in `sfengines.js` reads a craft's engine points from its model, taking the first of these it finds:

1. Engine effects: names with `engine`, `thrust` or `exhaust`, or starting `pe_`, or with `eng` as a word of its own,
   such as `P_Eng_XG1`. Others are listed in `OTHER_ENGINE_EFFECTS`.
2. The corners of a hidden mesh named for an engine.
3. Visible glow meshes that face backwards and aren't a large part of the craft.

If nothing is left, `engineNozzlesForUnit()` in `sfdefs.js` uses the model's entry in `MODEL_NOZZLES`, then its
profile's usual pattern. Add the model to `OVERRIDE_NOZZLES` as well when it has engine points and they are wrong.

- **Wrong if** a plume floats beside the hull, comes from a running light, is missing on one side, or stays put when
  the S-foils move. The profile's usual pattern is the most common cause: an X-wing's four engines on another shape.
  `test-sf-engines.mjs` fails an engine point more than 12% of the craft's length off its hull. A TIE whose model says
  nothing of its engines gets two in the middle of its back.
- **Fix** with a `MODEL_NOZZLES` entry: `[x, y, z]` in the craft's own frame (x forward, y left, z up), one for each
  pair.
- **A craft modelled on its side**, such as GCW's B-wing, has its engines off the middle. That is right.
- **Ships and craft that light their own engines.** A visible, additive mesh named for an engine is a model's own
  glow, so the modes' own isn't added to it (`ownEngineGlow()` in `render.js`). If an engine is lit twice, or not at all,
  check that mesh's name and shader.

Engine effects move with the craft, and grow with its speed. Check at a stop, at full speed and in a boost.

**Check:** `node tools/test-sf-engines.mjs <ID>`, with engine counts added for the best-known craft.

### Pictures and materials

Check textures, damage decals, far models and Hangar pictures. A craft with no Hangar picture needs `icons`. In
WebGPU, `game.renderer.unsupported` in the console must be empty: see [New
materials](#new-materials-workers-and-files).

A craft lit to plain white, or hidden by its own running lights, needs `craftLooks` (by model file: `tone`, `fill`, `glow`,
`engine`) or `effectScale` (by effect name, a share of its size).

## 6. Balance the craft

### One stat scale

`normalizeFighterStats()` in `sfstats.js` replaces the mod's hull, shields, regen, speed, guns and ordnance with the
profile's. The table in [Archetypes](#archetypes) has the numbers. Shields come back only after 3 seconds without a
hit (`SF_SHIELD_PAUSE`). Any new way to launch craft must go through `normalizeLaunched()`.

These things still come from the mod, so compare them with the base craft of the same role:

- **The number of muzzles and the damage type.** Check each damage type against each armour type. The base game's
  `Damage_AWing` does double damage to craft hulls, so it is treated as `Damage_Fighter` here.
- **The fire cone** (`Turret_Rotate_Extent_Degrees`, `Turret_Elevate_Extent_Degrees`), capped at 45° for craft whose
  guns are hardpoints. An AI craft fires only when its target's lead is in the cone. FotR's craft had 9° and fired
  half as often as base craft.
- **The turn rate**, which the AI's turning is scaled against.
- **How the AI flies it.** `shipRoleProfile()` in `sfpilotadapter.js` picks interceptor, fighter or bomber from the
  type's name and category. FotR's Vulture flies as a fighter, though it stands in for the TIE Fighter, an
  interceptor.

The AI pilots themselves are in `pilotai/`. That folder imports nothing from outside it, and `sfpilotadapter.js` is
its only link to the game. A mod should need no change there.

### Player and AI guns

Both do the same damage at the same range and speed. AI guns fire in linked pairs, at most at a player's rate, and
slower on easier difficulties (`fireScale` in `sfdifficulty.js`). Difficulty must never change damage. Test all of
these:

- craft with guns of their own, and craft whose guns are hardpoints, as most mods' are. They fire through different
  code. Raw hardpoint damage would make AI craft almost harmless;
- an ion-only craft (`sfIonOnly()`) against a bare hull. It fires a laser as its main gun and ion as alternate fire;
- a hero gunship flown by the AI: its guns must be able to aim.

On Easy and Medium, an enemy chased by a person stays ahead at the pilot's own pace in long slow turns (`chaseGap` and the
other `chase` values in `sfdifficulty.js`). A mod needs nothing set up. **Check:** you can catch and hit each enemy craft
from the slowest Hangar craft.

### Torpedoes and missiles

- **The profile decides what a craft carries**, not the mod's hardpoints. FotR's Tri-fighter has a launcher and
  carries nothing, because the base interceptor carries nothing. Give ordnance with an archetype, a `tweak` or
  `missiles: n`. A profile with `canTorp` and `torpMax` 0 carries six. An ion-only craft carries none.
- **The shot comes from the mod** where a hardpoint fires one of the right kind, by its name (`TORPEDO` or `MISSILE`),
  and otherwise from the base game. A mod that replaces the base game's units may not have its stock shots (Remake
  doesn't). Name one of the mod's own in `stockOrdnance()` in `sfordnance.js`, or those craft never fire.
- **Torpedoes and bombs go through shields. Missiles and rockets don't.** `craftShields()` in `sfordnance.js` decides
  by the shot's name, for every craft's shot. Ships' ordnance keeps the mod's setting.
- **Missiles need no lock.** One flies straight and tracks only what is within 6 degrees of dead ahead (`TRACK`). A
  torpedo homes only after a lock.
- **Damage before armour:** a torpedo does 45 to a craft and a missile 42. Against ships both do the profile's
  `torpCapDmg`, and a torpedo does 220 to a target without hardpoints.
- **Strikes are evened out** outside Deep Strike. `strikeWeight()` compares craft × `torpCapDmg` ÷ `torpReload` with
  200 and keeps the result between 0.6 and 2.

The description, the weapon word, the flight, the damage and the count must agree. The words are in
`starfighter-hud.md`.

### Alternate fire

`altFireOf()` in `sfaltfire.js` works it out from the craft, so a mod needs nothing set up:

| Craft | Alternate fire |
|---|---|
| Carries torpedoes or missiles | Those |
| No ordnance, some ion cannons | An **ion shot** from them. Its main guns are its other guns. |
| No ordnance or ion cannons | A **linked shot**: all its guns at once |

Both are charged: hold for up to 1.2 s. Let go at once and it does 35% of its damage, with 35% of its heat and size. A
full linked shot does 32, shared between its bolts, every 5 s for 35% heat. A full ion shot does 24 every 6 s for no
heat (`ALT_FIRE`).

In the Starfighter modes only an ion shot drains a craft's power: `ION` in its name, or
`Projectile_Disables_Engines_When_Power_Drained`. Other energy weapons do plain damage.

If one side's fighters all have a linked shot and the other's all carry ordnance, compare each side's share of damage
from it. In the base game it is 15 to 30% of the TIEs' damage to craft. Far more means their main guns fire too
seldom. **Check:** `node tools/test-sf-altfire.mjs <ID>`.

### What balanced looks like

Compare craft within one mod, because damage and armour types differ between games. Use several seeds and swap sides.
Use the base game as the yardstick: over a five-minute Fleet Battle on Hard its two sides lose fighters at about the
same rate. A mod whose sides lose two to one is out of balance, even when every stat matches.

| Measure | Good | Look into it if |
|---|---|---|
| Whole squadrons | Hull plus shields, and damage, are close for the same tier | One is weak in one and not better at another job. |
| Shots a second, per craft type | Close to the base craft of that role | One fires far less. Check its cone, its muzzles and its turn rate. |
| Losses, by side and craft type | Spread over the types | One type takes most of them. |
| Difficulty | Damage taken rises from Easy to Hard | AI damage passes a player's in the same craft. |
| Deaths | Each has a hit or a crash behind it | Some have no cause. |

## 7. Balance the ships

### One scale by role and class

`normalizeCapitalStats()` in `sfstats.js` sets hull and shields by the role a ship is spawned in:

| Role | Hull / shields |
|---|---|
| `flagship` | 9,000 / 4,500 |
| `capital` | 6,000 / 3,000 |
| `frigate` | 3,200 / 1,400 |
| `raider` | 780 / 360 |
| `escort` | 620 / 360 |
| `convoy` | 1,100 / 500 |

Only ships with shields get shield values, except transports, which always do. Hardpoint health is first scaled by the
same share as the hull, between 0.55 and 1.4. Deep Strike then adds its own values.

`sfshipguns.js` then matches each ship to its class, so a frigate is about as dangerous in one mod as in another. A
ship keeps its own guns, and stays up to 25% (`SPREAD`) stronger or weaker than its class's middle ship in its own
mod.

| Class (`shipClass()`) | Shield recharge a second | Hardpoint health | Longest gun's reach | Gun damage a second to a circling craft |
|---|---:|---:|---:|---:|
| `flagship`: roles `flagship` and `capital` | 14 (13 in Deep Strike) | 440 | 2,500 | 10 |
| `cruiser`: role `frigate`, ship in the `cruiser` slot | 13 | 320 | 2,200 | 9 |
| `frigate`: any other `frigate` | 8 | 260 | 1,900 | 8 |
| `corvette`: role `escort` | 5 | own | 1,400 | 33 |
| `raider` | 4 | own | 1,400 | 15 |
| `station` | 37 | own | own | 15 |
| `transport`: role `convoy` | own | own | own | 4 |

- Shorter guns are scaled by the same share as the longest. A ship's missiles reach at most 1,050.
- **Every Starbase has 88,200 hull and 22,000 shields** (`STATION`), whatever its mod gives it.
- **What craft weapons do to ships** is one table by class for every mod (`ARMOR`). Ion cannons, rockets and bombs use
  the mod's own damage table.

`damageScale()` in `sfmode.js` then scales each hit by the mode:

| Hit | `MODE_RULES` field | Flash Action | Fleet Battle | Deep Strike |
|---|---|---:|---:|---:|
| Ships on ships | `shipVsShip` | 0.12 | 0.05 | 0.12 |
| Set pieces on craft | `setPieceVsFighter` | 1 | 0.38 | 1 |
| Strike bombers' ordnance on ships | `strikeVsShips` × `strikeWeight()` | 1.85 | no strikes | set shares, see section 11 |

Look for an existing scale before adding one, and don't make the same correction twice.

### Ships and guns that kill in one hit

A mod's big guns are made for hulls ten or more times these. HR's Super MAC does 65,000 damage and its Infinity's
75,000, where the base game's turbolasers do 15 to 20.

**A capital ship lost to one hit.** Weapons can't take a Fleet Battle set piece below 15% of its hull (`HULL_FLOOR` in
`sffleetbattle.js`): the mode decides which ships are lost. Flash Action's and Deep Strike's ships have no such floor,
apart from Deep Strike's target. To find the guns that can do it:

1. Run the audit and read the top shot of each ship.
2. Multiply its damage by the mode's `shipVsShip`, and by the armour factor: `db.damageMod(damage type, armour type)`,
   1 if the table has none.
3. Compare with the target's shields and hull above. With an armour factor of 1, a hit over about 27,000 destroys a
   frigate's hull in Flash Action, 50,000 a `capital`'s and 75,000 a `flagship`'s.
4. Watch the biggest gun hit each class in a battle. Volleys count: several barrels can land together.

If one does, move the ship to a slot the mode doesn't use, such as `command`, or put a lower limit on that gun for
that source, in the Starfighter modes only.

**A craft lost to one hit.** The lightest has 54 hull and no shields. Three things keep ship guns below that:

- **A measured share** in `SHIP_GUN_FIT`. It is keyed by class and ship (`flagship:Star_Destroyer`), and one ship can
  be in two classes: Fleet Battle fields the `cruiser` slot in its heavy lanes with the role `capital`, so as class
  `flagship`. A ship with no share for the class it flies in uses `GUNS`, times a rating kept within 3 times of the
  class's middle ship. For a mod with very large guns that is still a kill at one hit.
- **The stray cap.** A gun that can't aim at craft (`Fire_Category_Restrictions`) can still hit one in its way. It
  then does no more than the ship's heaviest gun that can aim at craft (`strayCapVsFighter()`).
- **No superlasers.** `SUPER_LASER` is off in every mode.

A share evens out damage a second, not one hit. Set the source's `craftHitMax: { gun, ordnance }` for a mod with guns
that fire seldom and hard. HR uses 24 and 40. The lightest craft has 54 hull. Check each ship's hardest gun as well as
its average. Missiles have no share at all.

**Check:** `node tools/test-sf-stray-cap.mjs <ID>` and `node tools/test-sf-superlaser.mjs <ID>`, then fly close to
each capital ship and command ship in a Fleet Battle and look for deaths from full health.

### Measure the guns

A relative of a supported mod skips the first step: `fit` writes down only the ships its kin doesn't have, brought to
what its kin's do. Otherwise, first give the mod a row in `GUNS`, with every class. Empty objects are enough to start. Then:

```bash
node tools/sf-measure-guns.mjs measure <Workshop ID>   # writes sf-guns/gunhit-<ID>.json
node tools/sf-measure-guns.mjs fit                     # writes public/js/game/sfshipfit.js; other games keep their entries
```

It circles each ship with one AI fighter in Flash Action and Deep Strike. The tool's header lists its settings. Its
`CRAFT` table names the fighter for each mod. Without an entry it uses the first multirole craft in the roster.

- **Measure Fleet Battle's own ships too:** add `MODES=fleet_battle`. It covers command ships, dreadnoughts, and
  cruisers as class `flagship`. With `FILL=1`, `fit` adds only the ships the table lacks.
- **A ship that measures 0** has no gun that may fire at craft, or none that reaches. If the mod keeps nearly all its
  guns off craft, set the source's `gunsAtCraft: true` and measure again. If its guns reach less than 500, use `HUG=1
  ORBIT=150`. Some transports have no such gun, and stay harmless.
- **Measure again** whenever the mod, a slot or a line-up changes.
- **A hardpoint's `inaccuracy` is a Map** of category to distance. Build a new Map to change it. `Math.max()` on the
  Map itself gives `NaN`, and no scatter at all.

**Check:** `node tools/test-sf-shipmatch.mjs <ID>` spawns every fleet ship and checks its class match.

### Mode rules

`MODE_RULES` in `sfmode.js` has one row for each mode, and shared code reads it through `this.rules`. Change a value
there instead of testing `this.kind` in shared code. What only one mode does is in that mode's own methods, which the
row's hooks call. The comment above the table describes each field. Every field that a row's `state` or `side` returns
must also be declared for the network ([section 13](#13-check-multiplayer-and-new-code)).

## 8. Audit every ability

Starfighter modes run most of the strategy game's abilities. These are the special cases:

| Ability or effect | In Starfighter modes |
|---|---|
| `TRACTOR_BEAM`, `LEECH_SHIELDS`, `SUPER_LASER` | Off (`SF_OFF_ABILITIES` in `abilities.js`) |
| `LUCKY_SHOT` | Off on ships. A **Critical Strike**, or a Hero's, does as much as two proton torpedoes. |
| `SENSOR_JAMMING` | Protects the jammer's own team in range from locks and homing, if it has an `Effective_Radius` |
| `LASER_DEFENSE` | Can't shoot down a craft's torpedoes or missiles fired at a ship. It can stop ships' ordnance fired at craft. |
| Hero self-heal | At most 50% of the craft's hull over its life. Recognised by a heal that names only the craft's own type. |
| Ship repair | Off in Deep Strike and Flight Academy for heals that leave out craft, and for a ship that mends itself (`shipRepair`) |
| Hero combat bonuses | Help only the hero's own squadron |
| Absorb Blaster, Redirect Blaster | Do nothing in space |
| `REPLENISH_WINGMEN` | On. Wingmen come back while the leader lives. |
| Fleet Battle set pieces | Active and passive `TRACTOR_BEAM`, `ENERGY_WEAPON`, `LEECH_SHIELDS`, `SUPER_LASER` and `LASER_DEFENSE` are removed. |

**Hero abilities** are set off with the Hero Ability key, and only the squadron's leader has them. Every Hero has at
least one:

- **`sfherokits.js`** lists what each Hero has, by game and roster key. A kind written by name alone is the mod's own and
  keeps the mod's name, sound and effect. One of ours is `{ k, label }`. A Hero that is not listed keeps the kinds
  below that its mod gives it, or gets Rapid Fire.
- **`SF_HERO_RULES`** in `sfheroabilities.js` limits each kind for every mod, and says what it does.
- **`sfherofx.js`** draws each kind and `sfherosound.js` makes the sounds, on every page. The battle writes what is on in
  the Hero's `sfHeroOn` mark. It draws nothing itself, as it usually runs on a thread with no renderer or sound.

| Kind | Limit | Kind | Limit |
|---|---|---|---|
| `INVULNERABILITY` | 4 s, every 90 s | `SF_CLUSTER` (Cluster Missiles) | 8 missiles, 14 damage each, 4 at one craft |
| `POWER_TO_WEAPONS` | 8 s, 1.6 times the fire rate | `SF_TRACTOR` (Tractor Beam) | 3.5 s, every 75 s; only what is ahead, within 1,200 |
| `TURBO` | 5 s, 1.5 times the speed | `SF_FOCUS` (Concentrate Fire) | 6 shots, 18 damage each |
| `STEALTH` | At most 20 s, ends on firing | `SF_EVADE` (Evasive Maneuvers) | 6 s, 1.6 times the turn |
| `HARMONIC_BOMB` | 150 damage within 400 | `SF_SHIELD` (Boost Shield Power) | 6 s, every 75 s, 12% of shields a second |
| `SENSOR_JAMMING` | At most 15 s | `SF_BUZZ` (Buzz Droids) | 8 s, every 75 s, 6 damage a second |
| `CORRUPT_SYSTEMS` | At most 8 s; only what is ahead, within 1,200 | `SF_CLOUD` (Particle Cloud) | Hangs 9 s, 60 damage to one craft |
| `LUCKY_SHOT` | Range 1,500, half a second of aim | | |

The rest return after 60 s or the mod's own time, whichever is longer.

- **Pick what the craft carries**, or what the mod already gives the Hero. Use the game's or mod's name for it.
- **Give the target a way out** by flying, and say it in `WAY_OUT` in `sfherohud.js` if the ability takes hold of one
  craft.
- **A side's two Heroes** need different abilities.
- A script that sets off an ability doesn't run in tests.

For each craft, ship and station the audit lists:

1. Read its abilities, passives, heals and bonuses, with inherited types and units its abilities launch.
2. Try each in all three modes, as the user and as the target, on the host and on a joined page. It must affect only
   the right allies and give its target a warning they can act on.
3. Look for mass heals, self-destructs, spawned squadrons, superweapons, immobilising effects and unlimited damage. An
   ability turned off can leave a passive form running.
4. Keep, limit or turn off each one. Use `SF_OFF_ABILITIES` only for what suits every mod. Add a test, and a comment
   saying why.

**Check:** `node tools/test-sf-hero-abilities.mjs <ID>`.

## 9. Check arrivals, collision and maps

### Arrivals

- **Real sizes.** `hullOf()` measures a model before its ship spawns, so every ship that can appear must be in
  `fleetTypes()`. One that isn't can't be placed properly.
- **Clear space.** `placeHull()` keeps 140 units between hulls and `clearOfHazards()` avoids rocks, nebulae, storms
  and structures. If nothing is clear, the first place is used, so a successful spawn doesn't prove the space was
  clear. `exact: true` skips both checks: anything new that uses it must prove its space is clear.
- **Nothing in a planet.** Ships are lifted above the planet or moon below them in every mode (`floorAt()` in
  `sffloor.js`, `mapFloors()` in `sffleetbattle.js`), and low background planets are moved down. A planet whose top is
  4,000 or more above the middle of the map (`FLOOR_TOP_MAX`) is skipped. Look for those among the mod's low-orbit
  planets (`LowOrbit_*`, Remake's `AAA_Planet_*_low_light`).
- **The jump.** Every ship and squadron arrives with the same streak of light, flash, sound and shake. Check that it
  suits the longest and shortest hull. A jumping ship's place is `hyper.tx/ty`, not where it is drawn.
- **Slipspace portals.** A source with `slipspace` has none of that: its ships push slowly through a solid portal, bow
  first (`sfslip.js` has the rules, `sfslipspace.js` the look), and its pilots ride another tunnel. Give each engine
  faction `{ rim, width, deep, folds }`: the rim's colour and width, the colour inside, and how bright its folds are.
  Only the part of a ship that is through can be seen, hit or fire. Code that waits for a ship to come in or leave must
  ask `travelOf()` (`sfarrival.js`), since a long ship takes up to 13 seconds. **Check:** `node tools/test-sf-slipspace.mjs <ID>`.
- **Cutscenes.** A Fleet Battle's opening and ending work out their shots from the ships' hull boxes (`sfshots.js`), so
  a mod needs no shots of its own. A model far smaller than its box will look small or off to one side.
- **Nothing in battle moves without a jump,** and arrivals must not look like a line or a synchronised group.
- **Later squadrons** use `safestPoint()`, `launchPoint()` and `wavePoint()`. Never drop one into a fight or a hull.

**Check:** `SWR_MOD="$SWR_WORKSHOP/$ID" node tools/test-starfighter-arrivals.mjs`, then watch each mode's opening from
both sides.

### Collision

- **Shots and craft meet different shapes** (`collmesh.js`). Shots hit the collision meshes and hardpoints
  (`collisionOf()`). Craft, the chase camera and torpedo cover meet everything a pilot can see (`solidOf()`). If a
  mod's collision mesh doesn't fit its hull, shots pass through parts a craft bumps into, or hit empty space.
- **AI craft steer round a ship** by its sphere and by its hull box (`avoidHulls()` in `pilotai/steering.js`), with a
  margin of 65 units. The box counts only when half the hull's length is more than its `hitRadius`. Look at long
  hulls: ends, sides, above and below.
- **A crash destroys any craft,** human or AI, by the speed it hits at (`sfcrash.js`). Many crashes on one hull mean
  the AI can't see part of it.
- **Real gaps are allowed.** The base game's Executor has some, and flying through them isn't a bug. A point inside
  the hull box can be open space, so test against the solid mesh.
- **Map decorations.** `placeScenery()` in `public/js/main.js` makes reachable, opaque decorations solid.
  `In_Background` objects, glows, and objects reaching 12,000 units or more aren't. AI craft avoid them by their outer
  sphere only, so watch some fly through every hollow dock.
- **Models in several parts.** Look for visible parts with nothing to collide with, above all on stations.

**Check:** `node tools/test-sf-crash.mjs <ID>`. Then fly into every hull, station, rock and rotated decoration.

### Maps

`SF_MODES` in `sfmodes.js` decides which maps fit:

| Mode | Map rule |
|---|---|
| Flash Action | Long side at most 20,200 units |
| Fleet Battle | Short side at least 12,000 |
| Deep Strike | Short side at least 8,000. Larger maps use the middle 12,200 by 12,200 (`sfModeArea()`). A Ground Base raid has its own maps (`LAND_MAPS`). |

TR's and FotR's maps are 15,200 to 22,400 wide. Check that each mode has maps to offer, and play the smallest, a usual
one and the largest. Look for ships, transports and craft that start inside an asteroid field, a huge rock or a dock.

Command ships come only when both sides have one that fits the map at real size, every other ship still has a lane,
and the factions differ. A missing command ship can be right: check its size before changing the row.

### Mod skies

`skies: [['Sky_Type', brightness]]` puts the mod's own skies on its maps, chosen by the map's name so every player sees
the same. The map's lights stay. Without it, a battle is fought under the map's own sky and lights. Look at every map
from inside the battle:

- **Too bright.** Shots, far ships and the HUD must stand out. A sky made for a camera looking down can hide them.
- **A glow or ring that turns as the craft rolls.** Suns, planet glows and black holes have flat pictures that face
  the camera. These modes keep them upright to the world (`updateBillboards()` in `model.js`). One that still turns,
  or that is seen edge on, has another `billboard` value on its bone.
- **Black corners or seams**, above all looking straight up or down, where the strategy game never does.

## 10. Check damage, fires and wrecks

Ships in a Fleet Battle wear down as the battle goes on, burn, and leave wrecks. A mod needs nothing set up, but it
all sits on the mod's models:

| What | How it works | How to tell it is wrong | Where to look |
|---|---|---|---|
| Fires and smoke | Placed on the hull's own triangles, larger ones more often (`sfdamage.js`, drawn by `sffx.js`) | A fire floats beside the hull, or burns on something invisible | The model has a solid mesh that isn't its hull: `solidOf()` in `collmesh.js` |
| Impacts | A splash on shields, fire and sparks on the hull, sized by the gun's class | Tiny on a big gun, or as large as the ship | `weaponClasses` (section 5) |
| Wrecks | A lost ship, but not a command ship or dreadnought, stays as a drifting, falling hull. At most six at once (`sfwrecks.js`). | Its windows or engines still glow | `WRECK_LIGHTS` in `render.js` hides only glowing meshes with names such as `LIGHT`, `ENGINE` or `HANGAR`. The mod's have another name. |
| Break-up models | `Death_Clone` replaces the ship with pieces, tinted in its side's colour | It comes out grey, or another size than the ship | The mod's model has no part for the side's colour, or another scale. A wreck belongs to no side, so it never has the colour. |
| The corvette push | A corvette rams a capital ship into another (`sfpush.js`), by real contact between hulls | The hulls sink into each other, or meet at nothing | Collision (section 9) |

Watch a full Fleet Battle on each side, long enough to see ships lost from every slot. `tools/test-sf-damage.mjs` and
`tools/test-sf-fx.mjs` check the shared rules, not a mod's models.

## 11. Walk through Deep Strike

| Target (`variant`) | What must work |
|---|---|
| Flagship (`capital`) | Two cruisers, a moving target on a clear course, key systems, then the hull |
| Starbase (`station`) | Two cruisers, a real-size station, key systems, then the hull |
| Convoy (`convoy`) | Two escorts, three rear transports, then three front ones, on a clear course |
| Ground Base (`ground`) | Four anti-aircraft guns, two shield generators, then the command center, on a planet |

Test every offered faction as the defender with each target, and every ship in the slot's list. A `cruiser` slot with
nothing usable means a raid with no cruisers. A `convoy` slot whose first ship doesn't exist means the flagship is
raided instead.

### How a raid runs

- Neither side has a Hangar ship, and craft can't repair or re-arm.
- The attackers' bombers come only as strikes: the first after 30 s, then every 80 s. A commander can hold one back
  for 12 s. What is left of a strike jumps out after 68 s. Against a Flagship or Starbase it jumps in within 6,600
  units of its target (`DS_STRIKE_FROM`), so a slow bomber can still use its torpedoes.
- The first two phases have 300 s each, the last 360 s. A missed phase costs 15 tickets and gives 210 s more.
- The target's hull can't go below a floor until the last phase, so a raid can't be won early. Losing hardpoints
  doesn't destroy it. In the last phase it is hit as one hull.
- If the raid fails, the raiders jump out, then the convoy. If the last clock runs out, the target escapes.

### Ground Base

This raid is fought over one of the game's land maps (`LAND_MAPS` in `sfland.js`), drawn larger. The base belongs to the
side that defends it. `BUILT` in `sflandbase.js` lists, for each faction's identity, the land models of its gun,
generator, command center and side buildings, and the game's building with that model is used. A faction with no row
gets the buildings named the way the base game names them (`..._Anti_Aircraft_Turret`, `Power_Generator`,
`..._Command_Center`) with the faction in their `Affiliation`. A game that lacks any of the three isn't offered the raid
(`raidReady()`), nor is one that has none of the maps in `LAND_MAPS`. That list has every game's maps, and each game
offers those it has.

- **Give each new faction a row in `BUILT`.** Several of a mod's building types often share one model, so go by the
  model, not the type's name. Where a side has no gun of its own that turns, use the nearest thing it has.
- **Mods with their own land maps need some added to `LAND_MAPS`.** Pick maps about 5,000 units or more from the middle
  to each edge once drawn larger, with hills to fly low over, open ground for the base, and few towers more than 240
  units tall. AI craft fly over anything lower and round the rest. Play each map you add and watch for craft that hit it.

- **Check every faction as the defender.** Look at which gun, generator and command center it has.
- **The gun must move.** Its type needs a `Turret_Bone_Name` and `Barrel_Bone_Name` its model really has, with the muzzle
  bones on the barrel. A gun without them never fires. Watch one follow a craft that circles it, and one that flies low.
- **The guns and generators are made larger** when the game's own are small targets (`wide` in `RAID.stages`,
  `sflandraid.js`).
- **The shield over the command center** is as large as the building needs, up to `RAID.dome.most` (a larger building is
  drawn smaller to fit), and uses the textures of the mod's own base
  shield. Nothing gets through it until both generators are gone, and any craft that touches it is destroyed.
- **The raid's numbers** (hulls, tickets, gun damage) are in `RAID`. They are shared by every mod, but for the attackers'
  tickets: `RAID.attackers` can give each pair of factions its own, so each attacker wins about half its raids. Its keys
  are the factions' identities (`REBELLION`, `CIS`), and `any` is for the pairs without a number. Give every measured raid its own seed: a
  seed that favours one side does so on every map. Count from the tickets a raid starts with, not the 20 it earns.
- **If an attacker's fair number of tickets is far from the others', change its buildings.** `RAID.tough` makes them
  tougher or weaker for a pair of factions. Raids get much longer with it: at 1.8 the base game's Rebels rarely win. A
  raid should start with more tickets than a missed stage costs (15), and most should end within about 12 minutes.
- **Ground pictures without smaller copies are filled in.** Remake keeps many at 2048 only, and the land game's ground draws
  those as plain grey. `sflandtex.js` makes the copies when the map loads.
- **An anti-aircraft gun is as dangerous in every mod.** Its shots fly at one speed (`GUN.speed`) and do the same damage,
  whatever the mod's own bolts do. Craft are still hit more often in some mods. Set the mod's `RAID.flak` so that a
  fighter lasts 45 to 65 seconds within one gun's reach, as in the base game.
- **Very large maps are drawn smaller.** Land is spread to twice its size, but never past `LAND.widest`, or raids take
  too long to fly and more craft hit the ground. Remake's maps are the only ones this changes.
- **Pieces of streams and small falls are left out** when they are only a sheet of moving water (`isSheet()`,
  `sflandthings.js`): spread out, they would lie about as white ribbons.
- **The ground is smoothed before it is used** (`sflandshape.js`): nothing is steeper than `SHAPE.steep`, thin fins and
  small islands go, and shores get a beach and shallows. What is drawn and what craft hit are the same ground.
- **Everything is set down on that ground** (`sflandseat.js`): low things lean with the slope, tall ones are let down
  until nothing hangs, the ground is levelled under buildings, and what can't fit is left out.
  `test-sf-ground-raid.mjs` has the limits. Trees and buildings in a mod's own `W_Props...` types count too.
- **Skies with a black haze are skipped** if the map has others: it stands as a dark band under a bright sky.
- **The land past the map's edges** is made by `sflandbeyond.js` from what the map has: its ground textures, trees, rocks
  and ruins, and lakes and rivers only if it has water. Look at a new map from high up and out over each edge.
- **A ground battle is shown below** (`sflandfight.js`): two firefights, a few burning wrecks and a walker outside the
  edge. It uses the ground vehicles in the two factions' own companies, and is only drawn: nothing in it can be hit, and
  the battle doesn't know of it. A side with no fitting vehicles gets no fight. When a faction has two or fewer that fit
  by the base game's rule, a wider one also takes guns on hardpoints and shots that are models, as most mods have.
  `?nofight` leaves it all out.
- **City maps** need a row in `CITIES` (`sflandcity.js`), which carries their streets on past the edge.

`?sfmode=deep&dsvariant=ground&dsmap=DANTOOINE` starts one, and `test-sf-ground-raid.mjs` checks the base game's.

### Cruisers and key systems

- **Cruisers.** `screenType()` looks in `cruiser`, `frigate`, `escortFrigate`, then `corvette` for a ship no longer
  than 40% of the target. If none fit, it takes the smallest. Check that its guns can bear on craft around it.
- **Key systems.** `markSystems()` uses destroyable hardpoints: shield generators and engines on a flagship, shield
  generators and fighter bays on a Starbase. If there are fewer than two, it adds the toughest weapon hardpoints until
  there are two.
- **Every system must be reachable.** It needs health, a marker and a place on the visible hull. A missing bone can
  put it at the ship's centre. Check that bombers hit each one and that it can be destroyed.
- **Stations differ.** TR's Empire of the Hand station has no generator or fighter bay. Weapon systems will do. If
  there are none, choose another station. Don't invent a hidden hardpoint.
- **A system with no mesh of its own** still takes hits that land within 150 units of it (`DS_NEAR_SYSTEM`).

### Balance

Give the mod a row in `DS_MOD` in `sfdeepstrike.js`. A source with no row uses the shared values, which suit the base
game only. HR first shipped without one, and its attackers won none of 18 raids. Never change a shared constant for
one mod.

Copy another mod's row and fill in every field: a row replaces the shared values whole, so a field left out has no
value.

| `DS_MOD` field | What it sets | Without a row |
|---|---|---|
| `tickets`, `stationTickets`, `convoyTickets` | The attackers' tickets against each target | 56, 58 for a Starbase |
| `attackers` (optional) | Any of the tickets, `intercept`, `strike`, `stationGuns` or `flagshipGuns` (`gunsScale` against a Starbase or a Flagship) for one attacking faction, by its identity (`EMPIRE: { stationTickets: 68 }`). A faction or field left out uses the row's. Use `stationGuns` when one side's Starbase has far more guns than the other's: GCW's and AotR's Empire Starbases shot down over 100 craft a raid, the Rebels' under 10. Use `flagshipGuns` the same way: the base game's Empire Flagship shot down under one craft a raid, so its guns do three times as much to Rebel raiders (0.9). `strike` here changes only the shares it names, for a faction whose bombers mostly get shot down on the way (the Remake's Rebels against a Flagship). | `DS_ATTACKERS` |
| `gunsScale` | Damage of the target's and cruisers' guns to craft | 0.3 (`DS_GUNS_SCALE`) |
| `escortGuns` | The same for a convoy's escorts | 0.2 |
| `intercept` | How much harder defenders hit a convoy strike's bombers | 1.77 |
| `strike` | The share of each objective one whole strike destroys: `cruiser`, `escort`, `transport`, `systems`, `stationSystems`, `capital`, `station` | `DS_STRIKE`: 0.8, 1.08, 1.01, 0.9, as `systems`, 0.8, 0.44 |

A strike does its share whatever its squadron size, and each bomber uses its part in two hits. Armour doesn't change
that unless it brings the hit to zero. The shot's name must contain `TORP`, `MISSILE`, `ROCKET` or `BOMB`. A pilot
flying a bomber counts as one of the strike's.

Other shared values, for judging a result:

| Rule | Value |
|---|---|
| Flagship target | Hull × 10.5, shields × 2.2, key systems × 6 |
| Cruisers | Hull and shields × 1.5 |
| Transports and escorts | Hull and shields × 3.65 and × 2.5 |
| Hull floors | Target 85%, then 70%. Closed transports 85%, then 60%. |
| Craft on the target and cruisers, outside strikes | 65% |
| Craft on transports | 90% from a bomber, 60% from others |
| Ship guns on craft, by range | Full to 900 units, down to 15% at 2,000 |

**Aim for each faction to win about half the raids it attacks in**, on each target: 40 to 60% over 30 or more AI raids
a faction (the maintainers have a probe for this, see [section 15](#15-tests)). An average of 50% can hide one faction
winning nearly all of its raids and the other none. Look for the cause before changing tickets: strikes that don't
reach the target, bombers shot down on the way, or bigger squadrons on one side. More tickets can't win a raid that
runs out of time. Small changes to transports swing a convoy. Then fly
each target as attacker and defender, to a win and a loss, with a phase failed and retried.
`?sfmode=deep&dsvariant=station&dsrole=defend` picks the target and side.

## 12. Finish what pilots see and hear

### Cockpits and cameras

- **Give every craft its own `CRAFT` entry** in `sfcockpitvariants.js`, by the craft's name in capitals, not its
  squadron's. Include escorts and mixed squadrons. Without one, `cockpitFor()` guesses from the name, then from the
  archetype and side. The test checks only each squadron's lead craft.
- **A new cockpit style** needs its ID in `COCKPITS`, its design in `sfcockpitthemes.js` and a screen in `SCOPES` in
  `sfcockpitscopes.js`. Check which target wireframe `modelFor()` picks.
- **Take real screenshots**, then fly, aim, boost, jump and look around. The hull must not block the view. The scope
  must work with the HUD off and match the HUD's lead ring. On a craft with missiles, the violet missile marker must
  show too.
- **All ten views.** C switches chase and cockpit. Holding N with 1 to 3 gives chase, cockpit and hull, and with 4 to
  9 and 0 the cinematic cameras (`cinePose()` in `sfchase.js`). They are placed from the craft's model box, so an odd
  model can put one inside the hull. The craft must be whole and in view, in flight and turning, on a wide screen too.

### Names and text

- **Use the mod's own names.** `displayName()` in `sfnotices.js` uses `Text_ID`, then a cleaned-up type name. Players
  must never see `Skirmish_` or `_Buildable`.
- **Use one faction name everywhere:** Hangar, HUD, scoreboard and results.
- **Check the Hangar's colour and monogram.** `factionTheme()` in `sfhangar.js` reads the engine's faction name, so
  FotR's Confederacy (`REBEL`) gets the Rebels'.
- **Read the briefings.** A row's adjective must work in "an ... convoy" and "the ... fleet". Read all three modes,
  each Deep Strike target from both sides, a map with no planet name, and a faction against itself.
- **Hardcore's name.** If the mod renames the AI difficulties, add a name in the same style to `NAMES` in
  `sfhardcore.js`. Otherwise it shows as "Hardcore AI".
- **Follow `starfighter-hud.md`** for everything else.

### Flight Academy

`ACADEMY` in `sfacademy.js` gives each source the two sides and the craft of the first lessons. Without a row, the
mod's first faction flies its first free craft against its second. Add a row when that is a poor first craft. These
are picked by rule from the roster, and a row can name others:

| Field | Who it is | Picked by rule |
|---|---|---|
| `side`, `enemy`, `craft` | The pilot's side, the other side (engine names) and the craft | The first two factions, the first free craft |
| `hero` | The Hero the pilot flies: name one, so the lesson stays the same when the roster changes. The Millennium Falcon if the mod has it, else one with an ability that protects it | One with `INVULNERABILITY`, then the one with the most key abilities |
| `villain` | The enemy Hero, named too: Darth Vader, else one that uses its ability on the pilot | The first with a key ability |
| `roles` | The craft of Fighter Types | The first free craft of each kind |
| `target` | The target ship | The first ship with a gun that can be shot off, looking in `frigate`, `escortFrigate`, `cruiser`, `corvette`, `capital`, then `carrier`. In a mod whose guns can't be shot off, the first ship with guns, and the lessons make them destroyable. |

- **The drone** is the first `aiFighters` type the game has. It has its archetype's hull and speed, not the
  mod's, and flies at 60% speed. If one shot destroys it, or it can't be caught, its squadron has no archetype.
- **Lessons are skipped** when the craft lacks what they teach: S-foils or an ability. A craft with no torpedoes or
  missiles learns its linked or ion shot in their place. Choose a first craft with S-foils and ordnance if you can.
- **The texts name what the craft has.** Print and read them all, for wrong weapon words, ability names in the mod's
  coding, and a target ship that isn't what the card says: `SHOW=1 node tools/test-flight-academy-games.mjs <ID>`.
- **A part with no craft** shows as "(None)" in the menu.

The tests run without the mod's scripts, so also fly each part in the browser:
`play.html?autostart&sfmode=academy&part=basic` (then `heroes`, `types` and `practice`).

### Hardcore

Hardcore works in every mod. About four blaster hits on a bare hull destroy a fighter, and five a bomber (`HARDCORE`
in `sfhardcore.js`). `boostClassOf()` decides which is a bomber. Any craft's shields are down after five (`shieldHits`; at
0 they take the damage they do on any difficulty). Fly one battle with each faction and count.

### Music and voices

- **Music.** Add a row's themes to `SF_THEMES` in `sfmusic.js`, its battle pieces to `SF_OPENING` and its Heroes' to
  `SF_HERO_THEMES`. Without them, the row uses its `base` themes or the faction's own music. Name only files the game
  or the mod has. A missing file is skipped, but a list with none left is silent. General battle music must not play a
  faction's or Hero's theme.
- **Calls.** `playCall()` in `sfui.js` plays the faction's own event for a call, or else a stand-in every game has,
  read by the faction's announcer. TR and FotR define few of the events, so they hear stand-ins. Play with the HUD
  hidden and check that you hear a lost squadron, strikes, Heroes, victory near, the last minute, and a craft on your
  tail.
- **Voices the mod gets wrong.** `VOICE_OF` gives a craft with no voice another craft's. `OWN_END` gives a side that
  borrows another's announcer its own end lines. A recording named for the other result is never played.
- **Engine loops, launches, hyperspace and deaths:** listen near and far.

### Controls

A mod needs no key set-up. In a Starfighter battle the strategy game's keys and mouse do nothing.
`tools/test-sf-keys.mjs` checks this.

## 13. Check multiplayer and new code

Adding only table data needs no new code here. Both pages must have the same mod files and load order, because marks
such as `_sfArch` and `_sfLengthM` are worked out on each page. A joining page with other data is turned away.

One host runs the battle. `sfnethost.js` runs it, `sfnetclient.js` updates joined pages, `sfnetwire.js` lists what is
sent, and `sfnet.js` joins them.

### New fields and methods

| You add | Do this | What happens if you don't |
|---|---|---|
| An `sf*` field on a ship or squadron | Declare it in `SHIP_MARKS` in `sfmarks.js`, with a description and `SENT` or `HERE` | `test-sf-net-wire.mjs` fails |
| A field on the mode, a side or a pilot | Add it to `SENT.mode`, `SENT.side` or `SENT.pilot` in `sfnetwire.js`, or to `MODE_SKIP` | It isn't sent, and the host's console warns once |
| An `sf*` field on a hardpoint, player, world or page | List it in `tools/test-sf-net-wire.mjs` | The test fails |
| A unit mark that doesn't start with `sf` | Add it to `FLAG_KEYS` and `SENT.unit` | It isn't sent |
| A simulation method a joined page must run | Add it to `COPY_RUNS` in `sfnetclient.js`, only if it changes nothing the host decides | It does nothing there, and the console says so |
| A change to the layout of shots, controls, snapshots or roster rows | Raise `SF_NET_FORMAT` in `sfmodes.js` | Old and new pages misread each other |

- A mode, side or pilot field over 16,384 characters, or a unit mark over 512, isn't sent. A squadron's own fields
  never are.
- The host checks everything a joined page sends: type, size, rate, range, owner and timing. A send must never throw
  into the simulation.

A solo battle uses the same path: it runs on its own thread and the page holds a copy. So a field that isn't sent is
missing in solo battles too, and `?nosfthread` hides the mistake.

### New materials, workers and files

- **A new `ShaderMaterial` needs a WebGPU twin** in `public/js/gpu/` with the same `name`. The modes' shot material `sfBolt`
  is in `sfbolts.js` and its twin in `gpu/programs-sf.js`. Change both together. Without a twin, WebGL looks right and
  WebGPU draws nothing. Check that `game.renderer.unsupported` is empty.
- **A worker can't `import 'three'` by name.** It has no import map, so the thread fails to start and only
  `?nosfthread` works. Code the battle or background threads load must import
  `../../vendor/three/build/three.module.js`, or not use it. That goes for anything `sim.js`, `sfmode.js` or
  `sffactions.js` imports.
- **A new file must be named by a file the page loads**, in quotes. The folder build leaves out anything it can't find
  that way.

### Test a match

Play a full mod match in two browser windows through the normal menus. Watch the host's console for warnings. Check
launches, deaths, hero wingmen, abilities, strikes, objectives, the result and the next match on both pages, joining
late, and the host leaving. Far and large ships must move smoothly. `test-sf-net.mjs` uses base-game battles, so it
doesn't prove a mod's fields arrive.

## 14. Check the mod in each build

| Build | Can it play your mod? |
|---|---|
| The local server: `node server.mjs --mod "<mod folder>"` | Yes. `--mod` can be given more than once. |
| The folder build, inside another Browser Edition site | Yes, when the mod is on that site's mod list. The two share the list. |
| The public playtest site | Only once your support is merged there. Players then add the mod's folder on the start page. |

Every build plays Forces of Corruption. A mod made for the original game without the expansion can't be supported.

The folder build is made with `node tools/build-mod.mjs`, which writes `dist/mods/starfighter`. It must be served from
a folder named `mods`, and it opens on Starfighter Command's own screen. `--list` prints the files left out. After
adding a file, run the build and check that the file isn't on that list, then run `node tools/test-sf-mod-build.mjs`.

## 15. Tests

Adding a source doesn't make every test run it. Add the mod's ID to the list in each of these files in `tools/`. All
take the ID as an argument, and run every listed, installed mod without one:

| Test | Also add |
|---|---|
| `test-sf-factions-mods.mjs` | The factions to refuse |
| `test-sf-scale.mjs` | Known craft sizes |
| `test-sf-engines.mjs` | Engine counts for known craft |
| `test-sf-cockpits.mjs` | Names, cockpits, music and briefings |
| `test-sf-corvettes.mjs`, `test-sf-weapon-sounds.mjs` | |
| `test-sf-altfire.mjs`, `test-sf-ordnance.mjs`, `test-sf-crash.mjs` | |
| `test-sf-shipmatch.mjs`, `test-sf-stray-cap.mjs`, `test-sf-superlaser.mjs` | |
| `test-sf-hero-abilities.mjs`, `test-flight-academy-games.mjs` | |
| `test-sf-slipspace.mjs` (only a mod with `slipspace`) | |

Also add faction checks to `test-sf-factions.mjs` for reused names. A new test that reads game files should use
`tools/megfetch.mjs`.

```bash
export SWR_GAME="<Steam>/steamapps/common/Star Wars Empire at War"
export SWR_WORKSHOP="<Steam>/steamapps/workshop/content/32470"
export ID="<Workshop ID>"

# The new mod
for t in factions-mods scale engines cockpits altfire ordnance crash shipmatch stray-cap superlaser hero-abilities \
         corvettes weapon-sounds; do
  node tools/test-sf-$t.mjs "$ID" || echo "FAILED: $t"
done
node tools/test-flight-academy-games.mjs "$ID"
SWR_MOD="$SWR_WORKSHOP/$ID" node tools/test-starfighter-arrivals.mjs

# Shared rules (most use the base game)
for t in sf-factions starfighter-mode deep-strike sf-ground-raid sf-laser-defense sf-keys sf-hardcore sf-net-wire sf-net \
         academy-parts sf-sound sf-bolts sf-backdrop sf-damage sf-fx sf-pilotai-core sf-thread module-graph sf-mod-build; do
  node tools/test-$t.mjs || echo "FAILED: $t"
done
SF_LOSE=1 node tools/test-sf-net.mjs                # drops one message in 40

npm test                                            # everything
npm run test:without-game                           # only what needs no game files
```

- **Read the output.** The lists leave out mods that aren't installed, so a pass may not have run yours.
- **Run the same test on unchanged code** before calling a failure new. Some tests expect the game folder beside the
  repo, whatever `SWR_GAME` says.
- **After changing shared code**, run the first group with no ID, for every mod.
- **Run one long test at a time.**

In a browser: `?sfmode=flash`, `bf2` or `deep` picks the mode, `?autostart` starts at once, `?seed=N` fights the same
battle again, and `?nosfthread` runs it on the page. Run automated browsers with `--mute-audio` unless you are
checking sound.

The maintainers also have headless probes that aren't in the repo, for balance over many battles. Ask for them, or
write a small script with the audit's set-up and the battle set-up in `tools/test-sf-ordnance.mjs`. Save the code
version, mod version and settings with every result, and don't compare results from different code versions.

## Checklist

Do the steps in order. A step is done when its check passes.

1. **Record the starting point.** Write down the mod's version, Workshop ID and load order. Run the shared tests on
   the unchanged code, so you can tell new failures from old ones. ([15](#15-tests))
2. **Add the source.** Pick a marker, map the factions, and give the source a `GUNS` row and a `DS_MOD` row. The audit
   script prints the right source, for this mod and for each other one. ([1](#1-add-the-source-and-map-its-factions))
3. **Read the content.** List build lists, wrappers, squadrons, ships, stations, heroes and scripts. Read every script
   a fielded unit names. ([1](#read-the-mods-content))
4. **Fill the rows.** Every slot, `roles`, eight Hangar craft, AI squadrons and `crafts`. The audit prints no
   `MISSING` and says `offered` for each faction, and every ship in the row is in its output.
   ([2](#2-fill-the-slots-and-choose-the-craft))
5. **Add the mod to the tests.** `test-sf-factions-mods.mjs` passes. ([15](#15-tests))
6. **Size everything.** `test-sf-scale.mjs` passes, and no break-up model jumps in size. ([3](#3-set-the-scale))
7. **Set the pace.** No ship outruns or out-turns the base game's of its class. ([4](#4-set-the-speed))
8. **Check shots, sounds and engines.** Every flag in the audit is fixed or explained. Every craft's bolts, flashes,
   colours, sounds and plumes look right in both views and both renderers. `test-sf-engines.mjs` passes.
   ([5](#5-check-shots-gun-sounds-and-engines))
9. **Check the craft.** Descriptions match what flies. Squadrons of one tier are close in strength. The altfire,
   ordnance and crash tests pass. ([6](#6-balance-the-craft))
10. **Check the ships.** Guns are measured. Nothing kills a capital ship or a craft in one hit. The shipmatch,
    stray-cap and superlaser tests pass. ([7](#7-balance-the-ships))
11. **Audit the abilities,** active and passive, in every mode. ([8](#8-audit-every-ability))
12. **Check the space.** Arrivals, every giant hull, every map size, decorations and skies.
    ([9](#9-check-arrivals-collision-and-maps))
13. **Check damage and wrecks** over a full Fleet Battle. ([10](#10-check-damage-fires-and-wrecks))
14. **Walk through Deep Strike:** every faction × three targets, then tune `DS_MOD` until each target is close to
    even. ([11](#11-walk-through-deep-strike))
15. **Finish the player's view.** Cockpits, ten cameras, names, briefings, Hardcore, music and voices. Fly all four
    parts of Flight Academy. ([12](#12-finish-what-pilots-see-and-hear))
16. **Check multiplayer** with two windows, and the rules for any code you added.
    ([13](#13-check-multiplayer-and-new-code))
17. **Check the builds,** if you added files. ([14](#14-check-the-mod-in-each-build))
18. **Run every test** in section 15. Look into each failure, skip and warning.
19. **Play full matches.** Every mode as each offered faction. Between them, cover the three Deep Strike targets, both
    attacking sides, all Hangar craft and each difficulty.
20. **Update the docs.** Add the mod to `README.md`, to the table at the top of this guide, and to
    `starfighter-factions.md` with its stand-ins and estimates. Change this guide if you found a rule wrong.
