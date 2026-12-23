# Starfighter modes: adding support for a mod

This guide is for adding an Empire at War mod to Flash Action, Fleet Battle and Deep Strike. Four mods are supported:
**Thrawn's Revenge** (TR, Workshop `1125571106`), **Fall of the Republic** (FotR, Workshop `1976399102`),
**Empire at War Remake 4.0** (EaWR, Workshop `1770851727`), and **Star Wars Battlefront Commander GCW** (BFC, Workshop
`2712013423`).

Read these as well:

- `starfighter-hud.md` has the rules for every word a player reads.

Where this guide and the design notes differ, follow the code. Unless a path is given, files are in `public/js/game/`,
and commands run from the repo root. Numbers are the code's current values. Check the named constant before tuning.

## Working rules

- **Change as little as possible.** Limit a fix to the mod, mode, craft or target that needs it. Check who else it
  touches: the base game, the other mods, AI and human pilots, and joined pages. Plain RTS must not change.
- **Prefer the mod's own content** and rules players can see. Don't add hidden multipliers or immunities.
- **Classify by what a thing is**, not by its category or build cost. Where the code still matches names, check every
  new name against the patterns.
- **Keep the simulation deterministic.** Use `simRandom`, and never let the local camera or viewer affect it.
- **Measure before tuning**, one change at a time. A headless battle can't check rendering, cockpits or readability.
- **Mods run scripts.** A unit's `Lua_Script` runs in the page but not in a headless battle (see Read the mod's
  scripts). When the page and a headless run disagree, suspect a mod script first.
- **Type data is shared.** One squadron or craft can be in several faction rows, and marks such as `_sfArch` and
  `_sfKind` go on its shared type. Give it the same kind, archetype, size and tweak in every row of a source. An
  archetype is set again by each row, so the last wins. A kind stays as the first row set it.

## 1. Detect the mod and map its factions

| Task | Where |
|---|---|
| Register the mod: `label`, `marker`, `speedScale`, `modelMetres`, `lengths`, `factions` | `SF_SOURCES` in `sffactions.js` |
| Find the mod in play | `sfSource()` |
| Turn an engine faction name into a row | `sfIdentity()` |
| Give a row its ships and craft for this mod | `SF_FACTIONS[row].sources[<Workshop id>]` |
| Give a new row callsigns: 16, none repeated | `CALLSIGNS`, then the row's `callsigns` |
| Give a row its announcer: the base game's `RHD`, `EHD` or `UHD` lines | the row's `officer` |

### The marker

`sfSource()` takes the last supported mod on the active content list whose `marker` type exists. If there is none, it
looks for any source's marker. This order matters: a mod can be on the list without its files being loaded.

- Pick a type only this mod has. TR uses `Nssis_Squadron_Buildable`, and FotR uses `Hyena_Squadron_Buildable`.
- Check that the base game and every other source lack it. A submod can carry its parent's marker. Test load orders
  with both, and decide whether it is the same source.

### The factions

- **Map every faction you offer by its full engine name, in capitals.** Match `factionName`, not its display text.
- **Names can stand for different factions.** In FotR, `REBEL` is the Confederacy (`CIS`) and `EMPIRE` is the Republic.
  In TR, `REBEL` is the New Republic. Reuse a row only for the same faction, or it gets the wrong name, callsigns,
  music and briefing.
- **Unlisted names fall through.** `sfIdentity()` tries the exact name, then any mapped name inside it, then the base
  game's words, then the Rebellion. Without exact entries, a name containing `EMPIRE` would resolve to the Empire.
- **A row without ships for this source** gets a stand-in fleet (the row's base-game ships if it has any, otherwise the
  base Rebels) and is marked `unsupported`. That stops a crash, but it isn't support.

### When a faction is refused

`sfFactionOffer(faction)` returns `{ ok, missing }`. It refuses a faction when any of these is true:

- its row has no entry for the active source;
- a slot has no type that exists (except `command`, when the row has `noCommand: true` or no `command` list);
- its roster lacks two multirole, two interceptor, two bomber or two hero craft (`SF_FIGHTER_KINDS`). Roster entries
  whose type doesn't exist don't count.

The check doesn't prove that models, weapons, AI squadrons, `roles` or battles work. TR's Hapes Consortium has no row:
it has one distinct fighter and one bomber, and near-copies would not give pilots a real choice.

**A refused faction is hidden in the Starfighter menus.** `sfFactionsOf(list)` keeps only the factions that pass
`sfFactionOffer()`. The skirmish lobby (`lobby.js`) and the multiplayer setup (`multiplayer.js`) offer only those when a
Starfighter mode is chosen. Other modes still offer every faction. If no faction in the list passes, as with a mod the
table doesn't know, all of them are offered. `sfPicks()` swaps a side's pick that isn't offered for one that is (not the
other side's, if it can avoid it), for the lobby and for `?sfmode=` links in `main.js`.

### Read the mod's content

Start from each station's `Tactical_Buildable_Objects_Multiplayer`, then follow every type it leads to:

- **Wrappers.** Look through `Skirmish_*` types, `*_Buildable` squadrons, companies (`Company_Units`) and variants
  (`Variant_Of_Existing_Type`). Use the type that spawns correctly. That can be a wrapper, because it can hold the
  right skirmish values.
- **Things to leave out.** Drop spawners, such as FotR's one-hull `Flagship_*` units, and ground `*_Team` and
  `*_Company` entries.
- **Content missing from build lists.** Look for defined craft too. The Empire of the Hand needed some of these.
- **Squadrons.** Read every `Squadron_Units` line and every distinct craft in the squadron, not only the leader.
- **Categories.** FotR's Venator and Providence are `Frigate`. TR can file an MC80 as `Frigate` with a capital
  `Ship_Class`. Compare hull length, role, hull and shields, and guns. Some mods also give corvettes `FIGHTER_LOCOMOTOR`
  in `<SpaceBehavior>` so they bank in RTS (Battlefront Commander GCW's `Corellian_Corvette`). In Starfighter modes
  `sim.js` (`sfShipOnFighterLocomotor()`, used by `Unit.isFighter` and `spawn()`) treats `CORVETTE`, `FRIGATE`, `CAPITAL`
  and `SUPER` categories as ships: no fighter, spawned alone rather than in a squadron of one, so the mode can place
  them (Humanity's Retaliation's Covenant CRS). Plain RTS stays unchanged.
- **Energy damage.** In the Starfighter modes only an ion shot (`Projectile_Disables_Engines_When_Power_Drained`, or
  `ION` in its name) drains a starfighter's power. Humanity's Retaliation's Covenant plasma cannons do energy damage,
  and UNSC craft carry 500 power, which soaked up nearly half of every Covenant hit: UNSC won every Flash Action.
- **Very large Starbases.** A unit lists enemies within its longest gun's reach of its middle. A Starbase lists them
  within that reach of any part of its hull (`scanRange()` in `scanjobs.js`): Humanity's Retaliation's Covenant
  Starbase is wider than its guns reach.

### Read the mod's scripts

A mod's units can carry a `Lua_Script` (`Data/Scripts/GameObject/`, with its libraries in `Data/Scripts/Library/`).
These run in every battle in the page, Starfighter modes included. A headless battle (`tools/`, balance runs) does not
run them, so anything a script does shows only in the browser.

- **List them.** For every ship, craft and station the faction rows use, note its `Lua_Script` and read the script and
  the libraries it loads. Search them for calls that move, spawn, remove or change a unit: `Teleport`,
  `Teleport_And_Face`, `Spawn_Unit`, `Create_Generic_Object`, `Despawn`, `Change_Owner`, `Hide`, `Override_Max_Speed`,
  `Set_Cannot_Be_Killed` and the like.
- **The mode places its ships.** In the Starfighter modes a script cannot move, hide or jump a ship the mode placed,
  or change whether it can be hurt, fire or launch fighters (`u.sfSlot` or `u.sfStation`: `modeOwns()` in `scripts.js`,
  used by `place()`, `Hide`, `Cinematic_Hyperspace_In`, `Cancel_Hyperspace`, `Make_Invulnerable`, `Prevent_All_Fire`
  and `Set_Garrison_Spawn`). Humanity's Retaliation's layer script turns each ship off and on again, which would
  make the Hangar ship mortal. Remake's `liblayerz.lua` teleports every capital ship onto
  its own height layers just after it spawns. Without this guard it squashes a Fleet Battle's stacked fleets into one
  band about 500 high, with ships inside each other, and only in the page.
- **Bookkeeping units.** Some scripts and `Destruction_Survivors` add invisible units for the strategy game's
  economy (Remake's `*_Death_Penalty_Dummy`, `DUMMY_STARSHIP`). The Starfighter modes have no credits: such a unit
  must not spawn or become a target (`kill()` in `sim.js` skips `DUMMY_STARSHIP` survivors).
- **Check in the page.** Run the mode in the browser with `?nosfthread`, reading the battle from the page
  (`window.game.world`). A battle flown alone otherwise runs on its own thread (`sfbattlelink.js`), and the page holds
  only a copy of it, as a joined page does. Compare with a headless run of the same seed: positions and heights of ships,
  units that appear or vanish, owners and speeds. A difference is a script, or something else that only the page
  does.

### A mod that replaces the base game's units

Some mods overwrite the base game's unit files instead of adding beside them. Remake 4.0 does: its `Star_Destroyer` and
`Victory_Destroyer` carry Remake's stats, and the base Rebels' `Calamari_Cruiser`, `Home_One` and
`Alliance_Assault_Frigate` don't exist under it. With such a mod loaded, **base-game rows can't be fielded intact**:
they lose slots, so `sfFactionOffer()` refuses them or they fall back to stand-ins. Give the mod its own source entry for
every faction it offers, and don't promise mixed games of base factions against the mod's.

`fleetOf()` drops a missing type when its slot has another that exists. If none exist, it keeps the written list and
the offer check refuses the faction. So one misspelt variant can go unnoticed. The mod test checks every ship left
**after** that filtering, so also check each name in your row directly with `db.type(name)`.

## 2. Fill the slots and choose the craft

### Ship slots

Every slot in `SF_SLOTS` needs a ship, except `command` when the row has `noCommand: true`:

| Slot | Put here | Check |
|---|---|---|
| `command` | Super-heavy Fleet Battle flagships, far larger than the line | Each needs more than 2.5 times the hull area (length times width) of the largest `capital`. If none qualify, set `noCommand: true`. |
| `capital` | The main battle-line ships | Flash Action and Deep Strike flagships, and Fleet Battle's line |
| `cruiser` | Heavy warships below the line | Check their guns and firing arcs. |
| `frigate` | General frigates | Flash Action objectives |
| `escortFrigate` | Anti-fighter escorts | They must be able to hit craft. |
| `carrier` | Fighter carriers | If another class stands in, say so in a comment. |
| `corvette` | Light raiders and gunships | `roles` picks from these; see below. |
| `convoy` | Transports | Deep Strike's six transports: check their hulls and models. |
| `station` | The faction's Tech 5 Starbase | Measure each one; see sections 3 and 9. |

- **Lists and weights.** Entries look like `['Type', 2]`, and `pickShip()` rolls with `simRandom`. Keep each list to
  one class and usually one to four ships. `fleetTypes()` lists everything that could be rolled so it can be loaded
  first. It includes command ships only for Fleet Battle.
- **Fleet Battle heavy lanes (`heavy`).** A row may also set an optional `heavy` list for Fleet Battle's heavy lanes
  when they differ from `cruiser` (for example, FotR Republic puts Venators alongside Victories and Dreadnaughts). Every
  ship in `heavy` must also appear in one of the row's slots; `fleetOf()` filters missing entries the same way it
  filters slots.
- **Dreadnoughts (`dreadnought`, optional, Fleet Battle only).** Battlecruisers and dreadnoughts between the
  capitals and the command ships. `dreadnoughts: [fewest, most]` says how many Fleet Battle fields in its capitals'
  places, and one leads the fleet where the map has no room for a command ship. A row without them fields capitals
  there. Every ship listed must exist; check its length against the capitals and the command ships.
- **Caps.** An entry may carry a third number, the most of that ship one side fields in a Fleet Battle:
  `['Bellator_Star_Dreadnought', 1, 1]` for a ship the faction had few of.
- **Losses.** Fleet Battle's loss budget (`LOSS_BUDGET` in `sffleetbattle.js`) counts a ship by its slot class: flagship,
  iconic and dreadnought ships count as capitals, heavy and frigate ships as line ships. A ship in the wrong slot
  changes which losses it can take.
- **Roles.** `roles.raider` picks Flash Action's raiders, and `roles.line` picks Fleet Battle's smallest line ship. If
  they are left out, the first and last corvette are used. The offer check doesn't check either, so make sure both
  exist.
- **Corvettes in Fleet Battle.** Fleet Battle's roaming corvettes and focus-fire corvettes are not rolled from
  `corvette` alone. `corvetteSplit()` in `sffleet.js` pools every ship in `corvette` and `escortFrigate` whose
  `CategoryMask` includes `Corvette`, and ranks them by `Max_Speed` times `Max_Rate_Of_Turn`, compared only within that
  faction's own pool. The nimblest half roams, plus any ships that tie with the last of that half. A ship in those slots
  that isn't a corvette, such as a frigate escort, stays in the slot you gave it. Corvettes come one at a time, never
  in pairs. So check the mod's speed and turn values, not just which slot you put a corvette in. If a heavy ship
  (Hammerhead, Tartan) ends up roaming while a light one (CR90, Raider) holds back, the mod's own data says it is the
  nimbler ship. Call `corvetteSplit()` on each faction's fleet to see the result. Flash Action
  and Deep Strike still use the slots as written.
- **Faction names.** `label` is the normal name. Add `short` when the HUD needs a shorter one, such as `Separatists`.

### The Hangar

Each row needs **2 multirole, 2 interceptor, 2 bomber and 2 hero** craft. That makes eight roster entries:

| Tier | Craft | Cost |
|---|---|---|
| Free | 2 multirole, 1 interceptor, 1 bomber | `bp: 0` |
| Elite (`elite: true`) | 1 interceptor, 1 bomber | `ELITE_BP_COST`: 500 |
| Hero (`hero: true`) | 2 heroes | `HERO_BP_COST`: 2,200, or `HERO_FREIGHTER_BP_COST`: 2,800 for a freighter or gunship |

The offer check counts only `kind`. Check the tier, cost, `elite` and `hero` fields yourself.

**Write each `desc` from the craft as it flies, not from its name or the mod's text.** Its archetype and `markCraft()`
change what it has: a `bomber` archetype has shields and a dorsal auto-turret, a `heavyBomber` has shields, an `interceptor` with
`Shield_Points` becomes `shieldedInterceptor`, and a craft with no ordnance gets a linked or ion alternate fire
(`altFireOf()` in `sfaltfire.js`). Check shields, guns, ion cannons, torpedoes or missiles (and how many), alternate fire
and auto-turret against `test-sf-altfire.mjs` and `crafts.mjs` before writing it. Adding Remake found eleven
descriptions that left something out. If there are too many
craft, choose by what is iconic, then different, then right for the era.

### Named aces

A mod with too few hero craft, or one whose hero squadron shares its craft with a free one, can fill the gap with a
**named ace**: a stronger copy of a craft that already exists. List it in the source's `aces` in `SF_SOURCES`:

```js
aces: { HR_Noble_Six_Squadron: { from: 'B312_Squadron' } }
```

`ensureAces()` in `sffactions.js` builds the squadron from its `from` squadron with `db.derive()`, and gives it its
own copy of each craft, named `<ace>__<craft>`. The copy is needed because a squadron's craft types are shared: the
first `kind` that `markCraft()` sets on a type wins, and the last archetype does, so a hero copy that shared the free
craft's type would turn the free craft into a hero. Give `count` to fly the ace with more craft than its squadron has (its last craft repeated): Master Chief's Broadsword
and the two Covenant lances fly four. Use the ace's name in the roster, `crafts` and the AI lists like
any other squadron, and give it an archetype, a `tweak` and a `size` there. The copy keeps the model, guns and
engines, so the Hangar card, cockpit and scale come from the original craft. Humanity's Retaliation uses six.

AI craft come from `aiFighters` and `aiBombers`. Pick different jobs, and include every squadron in them in `crafts`,
even one that isn't in the Hangar. `markCraft()` marks an AI-only fighter as multirole and an AI-only bomber as bomber.

### Archetypes

`row.crafts[squadron].arch` picks one of `SF_ARCHETYPES` in `sfdefs.js`:

| Archetype | Profile | Craft | Use |
|---|---|---:|---|
| `light` | `light` | 7 | Light, unshielded fighters |
| `multirole` | `xwing` | 5 | General fighters |
| `interceptor` | `interceptor` | 5 | Interceptors; see below |
| `shieldedInterceptor` | `awing` | 5 | Set automatically for shielded `interceptor` craft |
| `heavy` | `tiedefender` | 3 | Heavy fighters that count as bombers |
| `bomber` | `ywing` | 3 | Bombers |
| `heavyBomber` | `bwing` | 3 | Heavily armed bombers |
| `heroAce` | `hero_xwing` | 6 | Ace squadrons |
| `heroFreighter` | `falcon` | 1 | Lone hero freighters |
| `heroGunship` | `slave1` | 1 | Lone hero gunships |

- **Key `crafts` by squadron name**, the same key the roster and AI lists use. The archetype also goes to every distinct
  type in the squadron. For a lone craft, use its own name.
- **Kind and archetype are separate.** `kind` decides the Hangar rule and whether a craft is a bomber
  (`isBomberType()`). `arch` decides its stats and squadron size. A `heavy` craft usually has `kind: 'bomber'`.
- **Always write `interceptor`, not `shieldedInterceptor`.** `markCraft()` changes it when the squadron or any of its
  craft has `Shield_Points`. An Elite interceptor without a `tweak` gets at least 38 shields, at least 4 shield regen
  and 10% more gun damage.
- **Use `tweak` for a small, visible difference**, with fields from `STARFIGHTER_PROFILES`. A custom tweak replaces
  the automatic Elite bonus, so include what the Elite should keep.
- **Use `missiles: n` for a craft that carries concussion missiles its archetype lacks**, such as
  `TIE_Raptor_Squadron_Buildable: { arch: 'interceptor', missiles: 6 }`. `setCraftArchetype()` gives it the A-wing
  profile's missile fields (`canTorp`, `ordnanceKind`, lock time, reload and damage) with `torpMax: n`. It goes on top
  of any tweak, including the automatic Elite bonus. A craft whose profile carries no ordnance, and whose
  hardpoints fire no torpedoes or missiles, gets an alternate fire from its guns instead (see section 5).
- **Never rely on a craft's name for its profile.** Without an archetype, `starfighterProfileForType()` tries name
  patterns that can match the wrong craft. A fighter that matches nothing flies as an X-wing, with **one console
  warning per type**. No warning doesn't prove the profile is right: another pattern may have matched.

`squadSizeFor()` applies these sizes. A `size` in `crafts` overrides the archetype's size. Squadrons of more than seven
craft with no archetype drop to three (bombers) or five (others). Smaller squadrons keep their size. Without trimming,
TR and FotR's 12-craft squadrons slow the host, enlarge snapshots and break the balance.

**Trimming keeps the first craft listed and never adds any.** Check which craft remain in mixed or escort squadrons.
If the squadron is smaller than its archetype's size, that larger number is never reached. Check `Squadron_Offsets`
too. TR TIEs are stacked by height (`Squad.stacked`), so code that flattens them makes squadmates overlap.

## 3. Set the scale

Ships and craft are drawn at real size: `UNITS_PER_METRE` is 1.68. Fleet ships, but not craft, shrink evenly on maps
with a short side under 9,200 units (`sfMapFit()`).

### Fleet ships and stations

`sfShipScale()` uses the first value it finds:

1. `SHIP_LENGTH_M[type.name]` in `sfshipscale.js`.
2. `type._sfLengthM`, from the row's `lengths` or the source's. If both name a ship, the row wins.
3. `type._sfModelMetres`: model length × `Scale_Factor` × `modelMetres`.

- **Reused names:** `SHIP_LENGTH_M` comes **before** the mod. A mod's `Empire_Star_Base_5` is drawn 1,800 m long, and
  its `Rebel_Star_Base_5` 1,400 m, whatever its row says. If the mod needs another length, make the lookup know its
  source. Don't change the base game's value.
- **Use `lengths` in the source** for hulls that several factions fly, and in the row for hulls only it flies. Lengths
  go on shared types, so rows must not give one type different lengths.
- **Use `modelMetres` only for a mod built to scale.** Measure several craft, frigates and capitals before picking it.
  TR and FotR use 2, and their craft mostly measure right. TR's largest ships are about two-thirds of real size, so
  their lengths are listed. FotR lists the ships in its slots. Mark an estimated length in a comment.
- **Estimating a length the mod doesn't give.** Work out the mod's own metres per model unit from ships with known
  lengths in that mod (an ISD at 1,600 m, a Victory at 900, an MC80 at 1,200, a Nebulon-B at 300...), take the median,
  and multiply each unknown ship's model length (`rawY`) by it. Remake measures about 2.2 m a unit. Prefer a canon
  length where one exists. Write the source beside each value, and mark estimates with `// *`.
- **A ship with no length** falls back to its older size class, and a structure keeps its EaW size. Neither is checked
  against real sizes.
- **Include whatever is left after a ship or station dies.** Check each `Death_Clone` too: its type can need its own
  length. The base game's station wrecks have theirs in `SHIP_LENGTH_M`. The supported mods' stations mostly use
  explosions or shared wrecks, so don't assume the station's length carries over.

**Measure drawn length** along the model's `y` axis, which points forward:

```text
drawn metres = (box.max.y - box.min.y) * unit.scale / 1.68
```

Divide by `sfMapFit(world)` as well if the map is small enough to shrink ships. Use the spawned unit's `model.box` and
`scale`, not its radius. Check its width and height too: fins, effects or an odd model can make the box misleading.

### Craft

`sfCraftScale()` first looks up `Space_Model_Name` in `CRAFT_SIZE_M`. An entry gives a size in metres and the axis it
is measured on. Choose the axis that matches the published size. TR's B-wing is modelled on its side, so it uses `z`.
Without an entry, a craft uses `Scale_Factor` × `modelMetres`, or its EaW size if the source has no `modelMetres`.

`sfCraftBall()` then sets how near a shot must pass to hit: the craft's longest side, between 14 and 26 units, or 55%
of that side if that is larger. A mod's craft with `modelMetres` instead takes the sphere of the base craft of its role
(`SF_BALL` and `sfRoleBall()` in `sfdefs.js`), widened to half its longest side when it is longer, so a
mod's craft is as easy to hit as the base craft it stands in for.
`sfCraftSize()` sizes the engine glow. Don't change either rule just to fix a wrong
model size.

Upstream's Space Battlefront has a "Fighter size" setting (`world.craftScale`, `craftScaleFor()` in `sim.js`). It is off in
the Starfighter modes, so don't rely on it to fix a craft's size.

Run the scale test below. It compares craft with known sizes, checks every fleet ship has a length, and checks command
ships. Add the new mod to it, with expected sizes for its best-known craft.

## 4. Set the speed

- **Fleet ships:** set `SF_SOURCES[id].speedScale` by comparing ships of the same class with the base game. FotR uses
  0.45, because its ships are about 2.2 times as fast, and TR uses 0.4. `markShips()` marks each slot type and
  `spawnCapital()` multiplies its `maxSpeed` and `accel`. The role's own scale comes next, then
  `limitShipHandling()`, which caps speed and turning by length.
- **Check turns as well as speed.** `speedScale` doesn't change turning. No ship should make quick RTS turns, including
  corvettes. Test every role, because Deep Strike's targets and Fleet Battle's ships also follow set courses.
- **Craft:** `normalizeFighterStats()` sets their speed from their profile. Don't apply `speedScale` to craft.
  `sfEffSpeed` sets how fast a craft flies, and `speedScale` in its **profile** is part of its handling. It is a
  different value from `SF_SOURCES[id].speedScale`.

The mod test expects each `flagship` to have a speed scale between 0 and 1, but not 1. If a new mod already flies at
the right pace, correct that assertion. Don't choose the wrong value to pass the test.

## 5. Check weapons and engines

### How shots look and move

| What | Rule | Check |
|---|---|---|
| Fleet guns and impacts | `sfWeaponVfx()`: how much larger the ship is drawn than in the RTS (1 to 5 times), times the gun's `WEAPON_CLASSES` value (0.5 to 2) | Classes come from **projectile names**. A name that matches nothing gets 1. |
| Fleet ships' lasers | Drawn at the mode's `shipLaserSize` (`MODE_RULES`): 0.85 in Fleet Battle, 1 elsewhere | Dense crossfire is still readable. |
| Fast craft guns | `gunSpeed()` uses 11 for lasers and 25 for ion cannons when a projectile's `Max_Speed` is over 25. `boltSize()` draws them 1.6 times as large. | Both the HUD and the AI lead correctly. |
| Fleet missiles and torpedoes | `boltSize()` draws them at 70% size on top of the fleet-gun scale. `armOrdnance()` sets how they fly. | They don't dwarf craft. |

`WEAPON_CLASSES` uses the **first** pattern that matches, so `HEAVY` can match before `LIGHT`. Check every projectile
that can fire, including ability shots, against that order. The `sfordnance.js` constants set all ordnance speeds and
homing.

**Muzzle bones and flashes.** For fighters with no gun hardpoints (`Projectile_Types`), models often put primary lasers
on `MuzzleA_*` and torpedo/missile tubes on `MuzzleB_*` or `MuzzleC_*` (GCW's `X-Wing`, `A-Wing`, `Z-95`, `TIE_Fighter`,
and Remake's `X-Wing`). In Starfighter modes `modelMuzzles()` in `sim.js` uses `MUZZLEA_*` bones when present (falling
back to all `MUZZLE*` / `FP_*` otherwise), leaving plain RTS unchanged. **Muzzle flashes**
(`Projectile_Object_Creation_Particle`) can fill the cockpit view. `Renderer.made()` hides any that start near the camera
in first person. Check every craft in the cockpit and from outside.

**Check on both renderers.** The WebGPU backend skips a `ShaderMaterial` that has no WGSL version in `public/js/gpu`.
WebGL can look right while WebGPU shows nothing. In WebGPU, check that `game.renderer.unsupported` is empty.
Also check textures, damage decals, distant models and the minimum size of hyperspace effects on screen.

### Engines

`craftEngines()` in `sfengines.js` reads a craft's engine points from its model:

1. Engine particle effects, named for an engine or starting with `pe_`.
2. Corners of a hidden mesh named for an engine.
3. Visible glow meshes. Both supported mods light many of their engines this way.

Missing effects are ignored. If nothing is left, `engineNozzlesForUnit()` uses the model's entry in `MODEL_NOZZLES`,
then its profile's `fallbackNozzles`. Check the points, whether left and right match, and any S-foil movement (note that
a sideways-modelled asymmetric craft such as GCW's `rv_bwing.alo` legitimately has its engine block offset from the
geometric center of its T-wing). Running lights, panels and effects that aren't engines can look like engines. Add an
exception for one model only when it needs it.

In these modes `render.js` moves mod engine effects **with the craft**, not behind it. It recognises names containing
`engine` or starting with `pe_`. It sizes them by `0.4 + 0.65 × speed/max speed`, with the speed ratio capped at 1.3.
The pilot's own effects are replaced by plumes, so check your craft, other craft, a boost and a stop. An unusual effect
name can miss these rules.

## 6. Balance craft, guns and ships

### Put craft on one scale

`normalizeSquadStats()` calls `normalizeFighterStats()`, which replaces the mod's RTS stats:

| Stat | Profile field | Result |
|---|---|---|
| Hull, shields, regen | `sfHull`, `sfShield`, `sfShieldRegen` | Each craft's own values. In a hero squadron, wingmen get 35% of the leader's. |
| Speed | `sfEffSpeed` and the profile's `speedScale` | `(144 × 1.25 × sfEffSpeed / 5.6) / speedScale` |
| Guns | `laserDmg`, `fireCd` | The base damage and timing; see below. |
| Ordnance | `torpMax`, `torpCapDmg`, `torpReload` | The number carried, damage to ships and reload time; see below. |

Craft shields recharge only after `SF_SHIELD_PAUSE` (3 s) without a hit. Retest shields and regen together.
`normalizeLaunched()` puts later launches and joined pages' copies on the same scale. Any new way to launch craft must
call it.

Check the resulting profile as well as the craft's name and description. Current examples:

| Archetype | Hull / shields / regen | Damage per shot | Seconds between shots | Torpedoes or missiles |
|---|---|---:|---:|---:|
| `light` | 72 / 0 / 0 | 3.9 | 0.135 | 0 |
| `multirole` | 70 / 35 / 4 | 4.15 | 0.15 | 6 |
| `interceptor` | 54 / 0 / 0 | 3.75 | 0.115 | 0 |
| `shieldedInterceptor` | 45 / 35 / 4 | 3.85 | 0.115 | 6 |
| `heavy` | 80 / 65 / 5 | 4.4 | 0.14 | 10 |
| `bomber` | 70 / 40 / 4 | 6.2 | 0.32 | 12 |
| `heavyBomber` | 80 / 65 / 5 | 8.0 | 0.28 | 18 |

These are starting values. How many muzzles a craft has, how linked guns fire, accuracy, damage type and gun heat all
change the result. Measure whole squadrons as well as single craft.

### Match AI and player guns

Player and AI guns use the same damage, range and speed for the craft. `launch()` still applies the damage type and
armour. AI guns fire in linked pairs on every difficulty, at most at a player's rate (`sfAiGunWait()`). Easier pilots
fire more slowly, using `fireScale`: 0.78 on Easy, 0.65 on Medium and 0.5 on Hard. Difficulty must not change a craft's
damage.

- **Check both kinds of gun.** Craft with their own gun use `fireFighterSingle()`. Craft whose guns are hardpoints,
  including most mod craft, go through `fireAiHardpointLasers()` to reach it. If AI used the mod's raw hardpoint
  damage, its craft would be almost harmless while players in the same craft were not.
- **Check every damage type against every armour type.** The same damage can mean very different results. `Damage_AWing`
  is treated as `Damage_Fighter` for craft guns, because the game's table has it do double damage to craft hulls. Make changes like that only in these
  modes, and only for the weapon at fault.
- **Check ion weapons.** Against a hull, an ion-only craft can do no damage. `sfIonOnly()` covers craft whose guns are
  all ion hardpoints: they fire lasers as their main guns, ion cannons as alternate fire, and no torpedoes or missiles.
  Test a target with shields and one without. A mix of weapons or an unusual name may not match.
- **Check all firing paths:** muzzles, reach, linked fire, AI, players and turrets. A hero gunship can have good player
  guns while its AI can't aim them.
- **Check where AI guns can point.** An AI craft fires only when its target's lead is inside its type's fire cone
  (`Turret_Rotate_Extent_Degrees` and `Turret_Elevate_Extent_Degrees`; most base craft have 20° and 40°, the TIE
  Interceptor 45°). Craft whose guns are hardpoints use the same cone, capped at 45° (`craftConeOf()` in `sim.js`), so
  a mod's 360° entry doesn't let a fighter shoot backwards. A narrower cone than the base craft of its role means far
  fewer shots: compare shots a second per craft with the base game's (FotR craft fired half as often as base craft
  while they had a 9° cone).
- **Aim errors miss; they don't hold fire.** A shot goes when the true lead is in the cone. The pilot's error is then
  added: an AI shot at another AI craft misjudges the lead by up to its skill's `leadError` (Easy 1.4, Medium 1.0, Hard
  0.6, Hardcore 0.45, as a share of the lead), and shots at a human pilot spread by `scatterVsPlayer`. The lead is
  worked out at the bolt's real speed in these modes (fighter guns fly 1.55 times their RTS speed), for the AI's own
  aim (`unitProjectileSpeed()`) as well as `launch()`.
- **Turn rate and AI style still come from the mod.** An archetype sets a craft's hull, shields, speed and guns, but the
  AI's turning is scaled against the craft's own `Max_Rate_Of_Turn`, and `shipRoleProfile()` picks how its pilot
  flies (interceptor, fighter or bomber) from its name. FotR's Vulture droid flies as a fighter, while the TIE
  Fighter it stands in for flies as an interceptor. In FotR this changed the losses only a little, but check both for
  a new mod.

### Check torpedoes and missiles

- **What a craft carries.** In the Starfighter modes `sim.js` gives a craft ordnance only if its profile has
  `canTorp`, as the base craft of its role does. A torpedo or missile hardpoint on the mod's model gives it none (FotR's
  Tri-fighter carries none, as the base game's interceptor carries none). Outside these modes a hardpoint still does.
  A profile with `canTorp` and `torpMax` 0 carries **six**. To give a craft ordnance, give it a profile that carries
  it: an archetype, a `tweak`, or `missiles:` in its `crafts` entry. An ion-only craft (`sfIonOnly()`) carries none.
- **Match the weapon and the words.** `ordnanceKind` chooses torpedoes or missiles. For a craft's **launcher** (fired
  by a pilot or by AI through `sim.js`), a torpedo craft matches a hardpoint whose projectile name contains `TORPEDO`,
  and falls back to `Proj_Ship_Proton_Torpedo_Light` or `Proj_Ship_Proton_Torpedo` when it has none (including mod craft
  whose XML only lists `Proj_Ship_Proton_Rocket`). A missile craft matches `MISSILE`, falling back to
  `Proj_Ship_Concussion_Missile`, `Proj_Ship_Concussion_Missile_Bossk` or `Proj_Ship_Proton_Torpedo_Light`. Follow
  `starfighter-hud.md`'s weapon words in Hangar descriptions and HUD text: `blasters` for a craft's main weapons,
  `torpedo` for its tracking anti-ship weapon (including mod proton rockets), `missile` for concussion
  missiles, `bomb` for mod proton bombs, and `ship weapons` for fleet ships. The description, flight, damage and count
  must all agree.
- **Torpedoes and bombs go through shields, missiles and rockets don't.** `craftShields()` in `sfordnance.js` decides
  this by projectile name for every craft's torpedo, bomb, missile or rocket, whatever the game's data says. It covers
  shots from a plain hardpoint too, such as a mod's wrist rockets (`Proj_Wrist_rocket`) or speeder bombs
  (`Proj_Speeder_Bomb_Concussion`): `armOrdnance()` and `launchPoint()` in `sim.js` both use it. Ships' ordnance, and
  every shot outside the Starfighter modes, keep the game's setting.
- **Missiles need no lock.** A missile flies straight, and tracks only what is within 6 degrees of dead ahead (`TRACK` in
  `sfordnance.js`), from a pilot or an AI pilot. A pilot's torpedo homes only after a lock (two seconds on a craft, the
  profile's `torpLockTime` on a ship); without one it is dumbfire.
- **A locked hit damages the locked system.** A homing torpedo fired at a locked hardpoint hits that hardpoint. A
  missile fired with a hardpoint locked carries it (`lockHp`) and damages it if it hits that ship, wherever it lands.
- **A hit near a key system with no mesh damages it.** A craft's shot that strikes a Deep Strike target, neither aimed
  at a hardpoint nor striking one, damages the nearest live key system within `DS_NEAR_SYSTEM` (150 units) of where it
  lands, if that system has no collision mesh of its own to hit (`systemNear()`). Before the last phase only: then the
  target is hit as one hull (`sfNoHp`).
- **Unguided ordnance does damage by what it hits.** A pilot's dumbfire torpedo or missile carries three damages
  (`byHit` in `sim.js`): one for a craft, one for a ship with hardpoints and one for a target without. A torpedo does
  `torpFighterDamage` (45 on every difficulty) to a craft, `torpCapDmg` to a ship and 220 to a target without
  hardpoints. A missile does `MISSILE_FIGHTER_DAMAGE` (42) to a craft and `torpCapDmg` to anything else.
- **Fired at a target**, a torpedo does 45 to a craft, from a pilot or an AI pilot, and an AI pilot's missile does 42.
  Against ships, ordnance uses `torpCapDmg`, and a pilot's torpedo does 220 to a target without hardpoints. All of
  these come before the damage type and armour.
- **Outside Deep Strike**, `strikeWeight()` evens out bomber strikes. It compares craft × `torpMax` × `torpCapDmg` with
  8,000, then keeps the result between 0.6 and 2. Make sure those fields match what the craft really carries.

### Alternate fire

Every craft has an alternate fire (right click, or RB). `altFireOf()` in `sfaltfire.js` works it out from the craft's
own weapons, so a mod's craft need nothing set up:

| Craft | Alternate fire |
|---|---|
| Carries torpedoes or missiles | Its torpedoes or missiles |
| Its only guns are ion cannons (`sfIonOnly()`) | An **ion shot**. Its main guns fire a laser instead: the first non-ion gun in its `Projectile_Types`, else the base game's small laser cannon (`sfMainLaser()`). It carries no ordnance. |
| No ordnance, and some ion cannons | An **ion shot** from its ion cannons. Its main guns are its other guns only. |
| No ordnance and no ion cannons | A **linked shot**: all its guns at once |

`ALT_FIRE` sets each shot: total damage shared between its bolts (one a muzzle, at most `MOST_BOLTS`, 4), seconds until
it is ready again, heat and bolt size. The linked shot does 32 every 5 s and adds 35% heat. The ion shot does 24 every
6 s and adds no heat. AI pilots use both: an ion shot only at a target with shields or at a ship, and a linked shot only
when the heat suits the pilot. The Hangar lists a craft's alternate fire in place of its ordnance. Check the result for
every craft with `tools/test-sf-altfire.mjs`, and make sure the roster's `desc` matches it.

**Compare each side's share of damage from alternate fire.** In the base game the TIEs' linked shot is about 15-30% of
their damage to craft, and the Rebels' torpedoes and missiles, seldom fired at craft, much less. A side whose fighters
all have a linked shot, against one whose fighters all carry ordnance, gains more when main guns fire less often: in
FotR the CIS's Vulture droid and Tri-fighter (linked shot) against the Republic's Z-95, ARC-170 and V-wing (ordnance).
When craft fired too seldom, the linked shot was half the Vulture's damage. Measure guns and alternate fire separately.

### Mode rules

`MODE_RULES` in `sfmode.js` has one row for each mode. Code the modes share reads it through `this.rules`.
What only one mode does is in that mode's own methods, which the row's hooks call. Change a mode's value here rather
than testing `this.kind` in shared code.

| Field | What it sets |
|---|---|
| `opening`, `openingWave` | Seconds of opening cutscene, and how many AI squadrons each side opens with |
| `phase`, `phaseTime` | The phase a battle starts in, and its clock (0: none) |
| `matchTime` | The battle's clock (0: none). The `timeWinner` hook decides who wins when it runs out. |
| `waveEvery`, `waveMost` | Seconds between checks for AI squadrons to replace, and how many come in at once |
| `launchGap` | How far from enemy craft squadrons try to jump in |
| `strikes`, `strikeTime`, `strikeHold`, `strikeSteady`, `strikeLeaves` | Whether there are bomber strikes, how long one lasts, the longest a commander may hold one back, whether their timer runs on while one is still out, and whether one out of time jumps out |
| `strikeVsShips`, `shipVsShip`, `setPieceVsFighter` | Damage scales (see "Balance fleet ships") |
| `shipRepair` | Whether ships with a repair ability mend other ships |
| `spreadFire` | Whether set pieces keep their big guns for ships and spread them over several |
| `blockedLooksAgain` | Whether a ship's gun with a hull in its way looks for another target at once |
| `shipLaserSize` | How big ships' laser bolts are drawn |
| `canRearm` | Whether pilots can repair and re-arm |
| `hangarMatters` | Whether losing the Flagship's hangar slows its side's respawns |
| `holdsFormation`, `creeps` | Whether ships hold a formation (false: they fly lanes), and whether they close slowly with corvettes orbiting |
| `shipMarkers` | Whether frigates and capital ships are marked as objectives |
| `state` | A function returning the mode's own fields, put on the mode as a battle starts |
| `side` | A function returning each side's own fields, put on each side's entry in `teamState` |

The hooks take the mode first: `setup`, `launch`, `launched`, `step`, `afterKill`, `hitScale`, `timeWinner`,
`launchPoint`, `wavePoint`, `heroMoment` and `ending`. Every field that `state` or `side` returns must also go on a
`SENT` list or `MODE_SKIP` in `sfnetwire.js` (see section 11).

### Balance fleet ships

`normalizeCapitalStats()` sets these hull and shield values by role:

| Role | Hull / shields |
|---|---|
| `flagship` | 9,000 / 4,500 |
| `capital` | 6,000 / 3,000 |
| `frigate` | 3,200 / 1,400 |
| `raider` | 780 / 360 |
| `escort` | 620 / 360 |
| `convoy` | 1,100 / 500 |

`hpScale` changes frigate and escort values, and raider shields. Other roles keep the mod's hull. Only ships with
shields get shield values, except convoy ships, which always do. Deep Strike then adds its own values.

Hardpoint health is first scaled by the same share as the hull, kept between 0.55 and 1.4. `matchShip()` then sets
shield recharge, hardpoint health and gun range by class (see "Ship balance per game"). A ship's missiles reach at most
1,050 whatever their class.

`damageScale()` in `sfmode.js` scales hits by the mode's row of `MODE_RULES` (see "Mode rules" above):

| Hit | Field | Flash Action | Fleet Battle | Deep Strike |
|---|---|---:|---:|---:|
| A strike's bombers on ships | `strikeVsShips`, times the bomber's `strikeWeight()` | 1.85 | 1.85 | 0 (off) |
| Ships on ships | `shipVsShip` | 0.12 | 0.05 | 0.12 |
| Set pieces on craft | `setPieceVsFighter` | 1 | 0.38 | 1 |
| Craft on ships, and ships on craft | the `hitScale` hook | none | none | `deepStrikeHitScale()` |

Fleet Battle has no strike events (`strikes: false`), so its `strikeVsShips` is never used. Look for existing scales
like these first, and don't apply the same correction twice.

### Ship balance per game

`sfshipguns.js` matches fleet ships by class across games, so a frigate is about as dangerous and as tough in one mod
as in another. Each game is balanced only within itself, and a mod keeps its own loadouts: every ship keeps its own
guns and stays stronger or weaker than its class's middle ship in its own game, by up to `SPREAD` (25%).

`shipClass()` gives each fleet ship a class from its role: the flagship and capital slots are `flagship`; the frigate
slot is `cruiser` or `frigate` by the slot the ship fills; escorts are `corvette`; convoy ships are `transport`; the
Starbase is `station`. Hangars have none.

| Class | Shield recharge (a second) | Hardpoint health | Longest gun's reach | Gun damage to a circling fighter (a second) |
|---|---:|---:|---:|---:|
| Flagship | 14 (13 in Deep Strike) | 440 | 2,500 | 10 |
| Cruiser | 13 | 320 | 2,200 | 9 |
| Frigate | 8 | 260 | 1,900 | 8 |
| Escort corvette | 5 | own | 1,400 | 33 |
| Raider | 4 | own | 1,400 | 15 |
| Starbase (Deep Strike) | 37 | own | own | 15 |
| Convoy transport | own | own | own | 4 |

- **`matchShip()`** sets recharge, hardpoint health and range as a ship spawns (`MATCH`). Range is set on the guns:
  the longest gun reaches the class's range and every other weapon is scaled by the same share, so shorter guns stay
  shorter. A ship whose longest weapon is a missile still has its longest *gun* brought to the class's range.
- **The Starbase** has one value in every game: 88,200 hull, 22,000 shields and 37 a second (`STATION`, `matchStation()`).
- **Gun damage to craft** (`gunsVsFighter()`, used by `damageScale()`) is measured, not worked out. `SHIP_GUN_FIT` in
  `sfshipfit.js` holds each ship's share, by game (`base`, TR `1125571106`, FotR `1976399102`, HR `1886416517` and the rest) and `class:type`,
  including `station` and `transport` entries. A ship not listed there falls back to `GUNS` (which has a row per game
  and class, including `transport`), times how its weapons compare with the class's middle ship (`gunRating()`), kept
  within 3× (`FIT_MAX`). Measure a new mod, and re-measure whenever a mod's fleet line-ups or slots change (see
  "Measure it").
- **Scatter at craft** (`scatterVsFighter()`) widens or tightens a class's shots at fighters, from `GUNS`. Escort
  corvettes miss craft by at least `ESCORT_SCATTER` (14) in `sffleet.js`. A hardpoint's `inaccuracy` is a Map
  of category to distance: build a new Map to change it, since `Math.max()` on the Map itself gives `NaN` and no scatter.
- **What craft weapons do to ships** (`pilotArmor()`, from `ARMOR`) is one table by class for every game, by weapon:
  lasers, a bomber's torpedo (`heavy`), any other craft's torpedo (`light`) and missiles, each against hull and shields.
  Ion cannons, rockets and bombs use the game's own damage table. Deep Strike's `strikeHit()` uses the same values.
- **A ship with no guns that can hit craft** (some transports) stays harmless: a share can't give it any.

`tools/test-sf-shipmatch.mjs` spawns every fleet ship in each installed game and checks recharge, hardpoint health and
gun range are within `SPREAD` of their class, missiles keep their reach, measured ships use their measured share,
craft weapons against each class and the Starbase.

### Measure it

The headless balance probes **aren't in the repo**: they are the maintainers' own tools. Steps that name one
(`crafts.mjs`, `dps.mjs`, `dsobj.mjs`, `coll.mjs` and the rest) are done by the maintainers when a mod is added; a
modder can skip them, or write a small script with the same setup. They share a `boot.mjs` that loads the game, adds
`MOD` if set, and imports code from `ROOT`. `boot.mjs` lists the mods and factions it knows, so **add the new mod to
`GAME` and `FACTIONS`**. Otherwise it is treated as FotR. It imports `tools/megfs.mjs` from its own fixed path, which
`ROOT` doesn't change.

To measure a mod's ships for `SHIP_GUN_FIT`, use `tools/sf-measure-guns.mjs`, which **is in the repo**. The mod must
already be in `SF_SOURCES` and have a row in `GUNS`.

```bash
node tools/sf-measure-guns.mjs measure <Workshop id>   # or base; writes sf-guns/gunhit-<id>.json
node tools/sf-measure-guns.mjs fit                     # writes public/js/game/sfshipfit.js from sf-guns/
```

`measure` holds each fleet ship still against one AI fighter that circles it 500 out from its hull and can't be
killed, twice around from five starting angles, in Flash Action and in Deep Strike (for the Starbase and transports).
It records the gun damage a second. One sample point around a ship isn't enough: where the fighter is relative to the
guns can change the result twofold. `fit` averages each ship's runs, brings each class to its target in the table
above and keeps each ship within `SPREAD` of its class's middle ship. Games with no file in `sf-guns/` keep their
entries. `SWR_GAME`, `SWR_WORKSHOP`, `OUT`, `CRAFT`, `ORBIT`, `ORBITS`, `STARTS` and `MODES` change the defaults (see the
tool's header). Re-measure after the mod updates its ships.

**Check which guns may fire at craft.** Many mods stop a ship's heavy guns from firing at craft
(`Fire_Category_Restrictions`), so only its point defence counts against a fighter, and `matchShip()` shortens that
point defence along with the ship's other guns. A ship that measures 0 keeps its unscaled guns. Humanity's
Retaliation's Covenant ships carry two to ten pulse lasers that reach under 300 once matched, so nearly all measure
0, even with the fighter hugging the hull (`HUG=1 ORBIT=150`). For such a mod, set `gunsAtCraft: true` on its
`SF_SOURCES` entry: in the Starfighter modes its ships' guns may then fire at fighters and bombers
(`freeGunsAtCraft()` in `sfshipguns.js`, from `matchShip()` and `matchStation()`), so the fit can bring each ship to
its class's threat. Torpedoes and missiles keep their restrictions. Measure after setting it.

In Git Bash, from the probe folder:

```bash
export SWR_GAME="<Steam>/steamapps/common/Star Wars Empire at War"
export MOD="<Steam>/steamapps/workshop/content/32470/<Workshop id>"
export ROOT="file:///<repo>/public/"          # keep the last slash; escape spaces as %20

node crafts.mjs                               # squadron sizes, stats and ordnance
node dps.mjs                                  # player and AI gun damage against hull and shields
PREY="<squadron>,<squadron>" ME="<squadron>" node duel.mjs   # shots landed while chasing AI craft
FACS="<faction>,<faction>" SEEDS=1,2,3 node dura.mjs         # Flash Action survival, kills and damage
FACS="<faction>,<faction>" node faother.mjs   # Flash Action deaths with no recent hit
FACS="<faction>,<faction>" node fa.mjs        # whole Flash Action battles
FACS="<faction>,<faction>" node fb.mjs        # whole Fleet Battles
```

Unset `MOD` for the base game. Check each script's supported settings first: some base-game defaults aren't in a mod.
`dps.mjs` also takes `ONLY` and `SECS`. Run one probe at a time at low priority. Save the code version, mod version,
settings and output with every result. Don't compare results from different code versions.

| Result | Good sign | Look into it if |
|---|---|---|
| Single craft | Similar craft have a clear job and similar strength. | Elite equals free, or shields, regen or ordnance are missing. |
| Squadrons | Compare total hull plus shields **and** total damage. | A squadron is weak in one without being better at another job. |
| `dps` | Player values suit each craft's job. AI values rise with difficulty and stay at or below a player's. | Hull or shield damage is zero without explanation, or one firing path is far too strong or weak. |
| `duel` | Each difficulty gives suitable chances to land shots. | Targets are nearly always, or almost never, possible to hit. |
| `dura` | Survival, kills and damage make sense for both sides when they swap. | A side wins mainly through survival, or craft live or die very differently. |
| `faother` | No deaths without an explained cause. | Craft die to something besides hits or crashes. |
| Whole battles | Every stage, objective and unit type matters, over enough seeds. | One side keeps winning, targets never die, or ships make nearly all the kills. |
| Per craft in a Fleet Battle | Shots a second, hits a shot, damage a hit, kills and losses close to the base craft of the same role. | One craft type takes most of a side's losses, or fires far less often than its base counterpart. |

**Take your own baselines** on the unchanged code, with the base game and the existing mods, before you tune. Matching
squadrons, such as a seven-ship TIE Fighter wing and a five-ship X-wing flight, should come out close in total hull
plus shields and in total damage, not equal for every archetype. AI damage should rise with difficulty and stay below a
player's in the same craft. Damage types and armour make the games differ, so compare craft **within one mod**.

**Use the base game as the yardstick.** Over a five-minute Fleet Battle on Hard, the base game's two sides lose
fighters at about the same rate (roughly 150-260 each, over seeds 501-503). A mod whose sides lose two to one is out of
balance even if every craft's stats match its archetype. Count fighter losses per side and per craft type, the time
each type spends in the battle (craft-seconds), and kills by type: a side with fewer craft in the air loses more of
them, and the gap grows as the battle goes on.

Short or single-seed runs mislead. Swap sides and use several seeds. Run 30 or more AI battles before deciding on
convoy balance: small changes to transport health can swing it. If flight behaviour changes, also check straight-flight
windows and test in the game. Easy should leave longer windows, Medium fair ones, and Hard short, rare ones.

## 7. Audit every ability

Starfighter modes still run most RTS abilities. These are the special cases:

| Ability or effect | In Starfighter modes |
|---|---|
| `TRACTOR_BEAM`, `LEECH_SHIELDS` | Off (`SF_OFF_ABILITIES`). A pilot can't see them coming. |
| `LUCKY_SHOT` | Normally off: the base game's does 9,600 damage. A **Critical Strike** works, at the strength of two proton torpedoes (`SF_CRIT_TORPEDOES`), before target-specific damage rules. `sfCritical()` recognises it by a `GUI_Activated_Ability_Name` ending in `_Critical_Strike`. |
| `SENSOR_JAMMING` | Protects the jammer's own team in range from locks and homing, if it has an `Effective_Radius`. In the RTS, it marks enemy units. |
| `LASER_DEFENSE` | Can't shoot down a craft's torpedoes or missiles fired at a ship. Deep Strike's `sfLoad` bombers and remote shots are also safe. It can still stop ships' ordnance fired at craft. |
| Hero self-heal | Can restore at most 50% of a craft's maximum hull over its life. `sfSelfHeal()` recognises a heal that names only the craft's own type and no categories. |
| Ship repair | Off in Deep Strike for area heals that don't include craft (`sfNoRepair()`). Craft can still be repaired. |
| Hero combat bonuses | Help only the hero's own squadron, even when several units can give the bonus. |
| Absorb Blaster, Redirect Blaster | Do nothing in space. Only ground combat (`land.js`) handles them. |
| `REPLENISH_WINGMEN` | **On.** `updateSquad()` brings wingmen back while the leader lives. `normalizeLaunched()` sets their stats. |
| Fleet Battle set pieces | Both active and passive forms of `TRACTOR_BEAM`, `ENERGY_WEAPON`, `LEECH_SHIELDS`, `SUPER_LASER` and `LASER_DEFENSE` are removed. Other passives stay. |

For each Hangar craft, AI craft, ship and station:

1. List its `Unit_Abilities_Data`, passives, heals and combat bonuses. Check inherited types, **every squadron member**
   and units its abilities launch.
2. Record who can use each ability (AI, player or automatic), plus its targets, range, duration, recharge, damage,
   passives, visuals and sounds.
3. Try it in all three modes, as the user and as the target, on the host and on a joined page. Check that it works
   through shields as intended, affects only the right allies, and has a warning the target can react to.
4. Decide whether it stays as it is, is limited, or is turned off. Put new mode-wide blocks in `SF_OFF_ABILITIES` only
   when they suit **every** mod. Otherwise limit them to the mode, craft or ability at fault. Add a test and a
   comment saying why.

**Matching an engine handler doesn't make an ability safe.** Check for mass heals, stealth, self-destructs, spawned
squadrons, superweapons, immobilising effects and unlimited damage. Turning off a visible active ability can leave a
hidden passive form running. Never let a player's craft use an ability such as an ion shot unless the player chose it.

## 8. Check spawning, hyperspace and collision

### Spawning and jumps

- **Use real sizes.** `hullOf()` measures a model **before** its ship spawns, so `fleetTypes()` must include every ship
  that can appear. Otherwise its model may not be loaded, and `placeHull()` can't place it properly. If it finds no
  clear place, `placeHull()` uses the first one, so a successful spawn doesn't prove the space was clear.
- **Check ships and obstacles separately.** `placeHull()` keeps 140 units between ship hulls. `clearOfHazards()` avoids
  rocks, nebulae, storms and structures. Moving a ship out of one can put it in the other. Check the final hull box,
  including its width and height, against ships, stations, rocks, scenery and the map edge.
- **Be careful with `exact: true`.** It skips both checks. Fleet Battle uses it for clear lanes, and Deep Strike for
  cruisers with their own placement. Anything new must prove its space is clear.
- **Check the whole jump.** `jumpIn()` staggers arrivals, and `clearArrivals()` moves AI craft out of the way before a
  large ship arrives. A jumping ship's place is `hyper.tx/ty`, not its drawn position. Check the lane, the arrival
  point, the exit and any new ship for the right streak, flash, sound and shake. Arrivals must not look like a line or
  a synchronised group. Nothing already in battle may move without a jump.
- **Keep ships out of planets and big scenery.** Fleet Battle lifts ships above planets and moons below the battle
  (`mapFloors()` in `sffleetbattle.js`, `floorAt()` in `sffloor.js`), but skips a planet whose top is `FLOOR_TOP_MAX` (2,000)
  or more above zero. Low-orbit planets in the mods (`LowOrbit_*`, Remake's `AAA_Planet_*_low_light`) can reach higher.
  Flash Action and Deep Strike spawns aren't lifted above planets, and their placement doesn't always avoid
  `Asteroid Field*` cover volumes. Check every map of the mod for ships, transports and fighters that start inside a
  planet, an asteroid field, a huge asteroid or a dock.
- **Use the launch helpers** for later squadrons: `safestPoint()`, `launchPoint()` and `wavePoint()`. Never drop a
  squadron into a fight or a hull.

### Collision

- **Shots and craft meet different shapes.** In `collmesh.js`, `collisionOf()` is a model's collision meshes (shield
  meshes left out), and `solidOf()` is every solid surface a pilot can see: the visible hull plus any collision shells,
  without hidden meshes, shadows, light cards, blast decals, shields, stealth meshes or `_ALT` meshes. Shots hit
  `collisionOf()` and the hardpoints' attached meshes (`meshStep()`). A craft striking or sliding along a hull, the
  chase camera and torpedo cover use `solidOf()` of a ship's model, or `collisionOf()` when it has none
  (`meshStepNormal()`). If a model's collision mesh doesn't match its visible hull, shots pass through parts a craft
  bumps into, or hit empty space. Check every craft, ship, station and rock. A box or sphere might pass a test but feel
  wrong in the cockpit.
- **Avoidance and collision are separate.** `bigShipObstacles()` finds stations and large objects for the AI to avoid.
  On long hulls, a sphere doesn't reach the ends or sides. `hullBoxAvoid()` uses `hitA`, `hitB`, `hitC` and `hitZ`
  (half length, width and height, and height offset) with a 65-unit margin. It applies only when half the hull's
  length is more than its `hitRadius`. Check both ends and sides, above and below, turns, tight gaps, altitude limits
  and pursuits.
- **Check that craft are really inside.** A point inside the hull box may still be in open space. Test it against the
  solid mesh. The base game's Executor has real gaps, and flying through them is **not** a bug. Keep intentional gaps
  in new hulls, and check that AI doesn't get stuck in solid parts.
- **Check decorations in a browser.** `placeScenery()` in `public/js/main.js` adds reachable, opaque decorations to
  `world.sfScenery`. `sceneryStepNormal()` then uses their full 3D position, rotation and size. `In_Background` objects,
  glows without an opaque surface, and objects that reach 12,000 units or more aren't solid. Headless probes usually
  skip `placeScenery()`, so fly into rotated and off-centre decorations to check them.
- **Check docks and gantries.** A craft may fly through a dock's open bay, but not through its struts. AI craft avoid
  scenery by its outer sphere only, so once inside a hollow dock they don't see the struts. Fly a few AI squadrons
  through every dock on the mod's maps (The Maw has eight) and count how often they cross the solid mesh.
- **Check models made of several parts.** Include hardpoints, and look for visible parts with no mesh to collide with,
  especially on stations. Keep the visible shape and the collision shape in step.

`tools/test-starfighter-arrivals.mjs` checks arrivals and some overlaps, and Deep Strike has the separate checks below.
The `coll.mjs` probe reports which solid objects have meshes and how often AI craft are inside them. Its settings are
`FACS`, `SECS`, `SEED` and `MAPN`. Neither replaces a browser check of decorations.

### Maps

`sfModeFitsMap()` and `SF_MODES` in `sfmodes.js` decide which maps fit:

| Mode | Map rule |
|---|---|
| Flash Action | Any size |
| Fleet Battle | Short side at least 12,000 units |
| Deep Strike | Short side at least 8,000. Larger maps use at most the middle 12,200 by 12,200 units (`sfModeArea()`). |

TR and FotR maps are 15,200 to 22,400 units wide. **A maximum size could hide every map in a mod.** Check the map
list, the active area and real play on the smallest, usual and largest maps, for every hull. Each side's fleet anchor
is at most 6,500 units from the centre (`SF_MAX_SPAN`). Fleet Battle's lanes and moving targets have their own
layouts.

Command ships can be rolled only if both fit the map at real size **and** every other Fleet Battle ship still has a
lane. Both factions need one, and a faction doesn't get command ships against itself. Among those that fit, the roll
chooses from the longest and any at least 75% as long (`COMMAND_SHARE`). A missing command ship can be right, so check
its size before changing the row. Check stations at full size too, even if their models look small in the RTS.

#### Billboards on map scenery

Some map objects (suns, planets' glows, black holes, nebulae) carry **billboards**: flat pictures in the model that
turn to face the camera, so a flat glow or ring always looks round. The RTS camera never rolls, so the game turns
them with the screen. A starfighter's camera banks and rolls, so in these modes `updateBillboards()` in `model.js`
keeps them upright to the world instead (`level`); otherwise a glow or ring round a planet or black hole spins as the
pilot turns. Fly past every map's scenery and roll the craft; a glow that still turns with the view, or one seen edge
on, needs its billboard mode checked (the model's bone `billboard` value; 6 is the sun glow).

## 9. Walk through Deep Strike

Test every **offered** defending faction with each target:

| Target (`variant`) | What must work |
|---|---|
| Flagship (`capital`) | Two cruisers, a moving target and a clear course, key systems, then the hull |
| Starbase (`station`) | Two cruisers, a real-size station, key systems, then the hull |
| Convoy (`convoy`) | Two escorts, three rear transports, then three front transports on a clear course |

Test every target in a slot's list, not only the first or the one a seed picks. The flagship and starbase use two
cruisers (`DS_CRUISERS`), and the convoy has six transports (`DS_TRANSPORTS`). If its first convoy type doesn't exist,
a convoy raid falls back to the flagship. **If `cruiser` has no usable type, a raid has no cruisers.**

### How a raid runs

- **No Hangar ships.** Neither side has one. The raiders jump in at a launch point inside their edge of the battle
  (`DS_LAUNCH_IN`, and to one side of a Starbase), and the defenders launch from their own side.
- **No re-arming or repair.** `canRearm` is false, so a pilot's torpedoes and missiles last until they are shot down.
  The HUD shows an empty count without `(HANGAR)`.
- **Strikes are events.** The attackers' bombers come only as strike events, the first after 45 s and then every 90 s
  (`DS_STRIKE_FIRST`, `DS_STRIKE_EVERY`). Their timer keeps running while one is out, so a strike held back doesn't put
  off the next. A commander may hold one back for at most 12 s (`DS_STRIKE_HOLD`). A strike lasts 78 s (`DS_STRIKE_TIME`), then what is left of it jumps out. A bomber
  that has used its share of the work leaves sooner.
- **Hull floors.** Until the last phase the target's hull can't be brought below its floor (`sfHullFloor`), so a raid
  can't be won early by ignoring the objectives. The target's `hpDies` is off, so losing hardpoints doesn't destroy
  it. In the last phase it is hit as one hull (`sfNoHp`). See "Health and damage" for the values.
- **The convoy jumps out at the end.** If the raid is defeated, the raiders jump out squadron by squadron and then the
  transports and escorts left jump out, the leading transport first. If the last phase's clock runs out, the convoy
  (or a Flagship target) is at its jump point: the defenders win, and it jumps out with the ships left beside it.

### Screens and key systems

- **Cruisers:** `screenType()` checks `cruiser`, `frigate`, `escortFrigate`, then `corvette`. It rolls from the first
  slot with a ship no longer than 40% of the target (`DS_SCREEN`). If none fit, it uses the smallest. Check the model,
  size, guns and arcs. `cruiserFacing()` turns a cruiser when fewer than half of its guns can bear.
- **Key systems:** `markSystems()` uses **destroyable** hardpoints whose kinds match its patterns: shield generators
  and engines on a flagship, and shield generators and fighter bays on a starbase. If it finds fewer than two, it adds
  the toughest weapon hardpoints until there are two, or none are left.
- **Check hardpoint types, not names.** A system needs health, a working destruction path, a marker, and a place on
  the visible hull. A missing bone can put it at the ship's centre. Check that bombers can reach every system, and that
  losing a linked hardpoint doesn't cause a problem.

**Stations differ greatly.** These are XML hull and shield values, and hardpoint **types**. Not every listed hardpoint
is destroyable, so use the probe to find the final key systems:

| Source and station | Hull / shields | Shield generators | Fighter bays |
|---|---:|---:|---:|
| Base game, all three factions | 7,000 / 9,000 | 1 | 1 |
| TR New Republic, Corporate Sector | 33,000 / 33,000 | 0 | 3 |
| TR Empire and the warlords using its station; Hutts | 41,000 / 42,000 | 0 | 1 |
| TR Empire of the Hand | 28,500 / 33,000 | 0 | 0 |
| FotR Confederacy | 19,800 / 20,000 | 0 | 1 |
| FotR Republic, Hutts | 21,000 / 22,000 | 0 | 3 |

Don't expect every station to have a shield generator. Weapon systems can be enough if they can be destroyed and
attacked. If not, choose better objectives or a different station. Don't invent a hidden hardpoint.

### Health and damage

| Rule | Current value |
|---|---|
| Flagship | Usual flagship hull × 10.5. If shielded, shields × 2.2. |
| Starbase | Its **own mod hull** × 4.2. Its shields aren't scaled. |
| Cruisers | Usual frigate hull × 1.5. If shielded, shields × 1.5. |
| Transports / convoy escorts | Usual hull and shields × 3.65 / 2.5 |
| Flagship key systems | Health × 6. Starbase systems keep their own health. |
| Flagship / starbase hull floor | 85% in phase 1, 70% in phase 2, and 0.2% in phase 3. Reaching the last floor wins. |
| Transports not yet open to attack | At least 85% hull in phase 1, or 60% in phase 2 |
| Last convoy transport | Reaching 0.2% hull wins. |
| Craft's hits on the target and its cruisers, besides strike torpedoes | 45% (`DS_PILOT_SCALE`) |
| Craft's hits on transports | 90% from a bomber, 60% from any other craft |
| Strike bombers' other hits on objectives | 10% (`DS_STRIKE_GUNS`) |
| Target's, cruisers' and transports' guns on craft | 60% (`DS_GUNS_SCALE`); convoy escorts' 35% (`DS_ESCORT_GUNS`) |
| Ships' guns on craft, by range (besides convoy escorts) | Full out to 1,200 units, falling to 25% at 2,400 and beyond (`DS_FLAK_*`) |
| Defenders' craft on a convoy strike's bombers | Twice as hard (`DS_INTERCEPT`) |

`spawnStation()` doesn't use `normalizeCapitalStats()`. **Large mod station values are then multiplied**, so one
station can take far longer to destroy than another. Strikes do a share of the target's health, but pilots' normal hits
don't. Compare the time to win for **each faction and source**, with and without strikes.

The main target's `hpDies` is turned off, so destroying its hardpoints doesn't destroy it. Never let an early hardpoint
loss skip the hull floor or a stage. `DS_STRIKE` gives a **whole strike's** share when every bomber uses its full
share of the work:

| Objective | Share |
|---|---:|
| Cruiser | 72% |
| Convoy escort or transport | 105% |
| Key systems, together | 55% |
| Flagship / Starbase | 42% / 36% |

`strikeHit()` shares this work between bombers, however many craft or torpedoes the squadron has. Each bomber uses its
share in two torpedo or missile hits (`DS_STRIKE_HITS`), and any unused work is lost if it is shot down. If a torpedo
doesn't go through shields, the target's maximum shields are added to the health its share is based on. Armour and
damage type don't change the planned share, **unless** they reduce the hit to zero. Check that the projectile name
contains `TORP`, `MISSILE`, `ROCKET` or `BOMB`, and that the hit counts for the active phase. Other hits from strike
bombers do 10% damage to Deep Strike's main targets, cruisers, escorts and transports (`DS_STRIKE_GUNS`).

Also check pilots' damage to targets, ships' damage to craft, how convoy bombers and escorts survive, and flak near and
far (`DS_FLAK_*`). Check an unwon phase, its retry and a late win too. Don't change one mod's balance by changing a
shared Deep Strike constant. Use a narrow station or faction rule if only one needs it.

### Walk through every stage

Run `dsobj.mjs` for **all offered factions × all three targets**. It checks the cruisers or escorts, systems or
transports, model and hull, system positions, changes of phase, and the winner. It stops any battle that has no target
and reports if another target was chosen.

```bash
node dsobj.mjs | tee dsobj.log
grep -E 'FAIL|NOTE' dsobj.log
```

With no `FACS`, the probe uses only factions in `boot.mjs` that pass `sfFactionOffer()`, so add the new mod there and
check the summary: the number of raids should be **offered factions × 3**. Look into every `FAIL`, even though it
**doesn't change the exit code**. A `NOTE` means another target was used, so that row and target still needs checking.

The probe uses one seed, makes forced kills and runs at most one faction against each defender. **It doesn't prove
that every roll, attack or balance works.** It also destroys **four** transports in phase 2, although the objective is
the three rear ones. Test the normal sequence separately. For every target in the slots' lists, check its hull,
systems, course, time to win, objectives in fog, jump or arrival of help, and ending in a real battle. Test wins and
losses, missed phases, both sides attacking, and real bomber strikes.

## 10. Finish what pilots see and hear

### Cockpits

`cockpitFor()` in `sfcockpitvariants.js` checks, in order:

1. `CRAFT[craft type]`, using the **individual craft's** capitalised name, not its squadron's.
2. Name patterns, which can wrongly match a similar name.
3. Archetype or kind, and affiliation.

Give **every** craft an exact `CRAFT` entry, including escorts and mixed squadrons. Use a suitable `COCKPITS` style. If
a new style is needed, add its ID to `COCKPITS`, its design in `sfcockpitthemes.js`, and a screen in `SCOPES` in
`sfcockpitscopes.js`. Check which target wireframe `modelFor()` chooses too. The cockpit test checks only each squadron's
lead craft, so check every other distinct craft.

Take a real screenshot, then fly, aim, boost, jump and look around. Check that the hull or dashboard doesn't block
the view, the scope matches the HUD's lead ring, and muzzle flashes don't fill the view. Check that the scope works
with the HUD off. Automated checks don't prove that a pilot can see or use it.

The cockpit screens show the lead marker on every difficulty, Hardcore included, so check it there too. A craft
with missiles left also shows the missile lead marker, a violet diamond, on the HUD and on every screen (Hardcore
keeps only the screens'). It follows the missile `sim.js` fires for the craft, so check it on each missile craft.

### Cameras

Pilots have ten views: C switches between chase and cockpit, and holding N with a number picks one of the others (1-3:
chase, cockpit and hull; 4-0: the cinematic cameras in `CINE_SHOTS` in `sfcinecams.js`). A controller steps through
them with LB and the D-pad's left and right. `cinePose()` in `chaseview.js` places each one from the craft's model box,
so a mod needs no camera setup, but an odd model can put a camera inside the hull or show only part of the craft.

Check every distinct craft in all ten views, with real screenshots, in flight and while turning. The craft must be in
view and whole, the camera must not sit inside it, and the reticle must stay on the craft's line of fire. The under
camera (4) tilts to fit the screen's height, so check it at a wide screen size too.

### Names and text

- **Use the mod's own names.** `displayName()` in `sfnotices.js` uses `Text_ID`, then a cleaned-up type name. Fix
  missing text or add a clear exception. Don't show `Skirmish_` or `_Buildable`. Hangar `name`, `role` and `desc`
  come from the roster, so check each claim against what the craft does.
- **Use one faction name everywhere.** Check `label`, `short` and `callsigns` in the Hangar, HUD, scoreboard and
  results. The Hangar's colour and monogram come from `factionTheme()` in `sfhangar.js`, which reads the **engine
  faction name**. FotR's Confederacy (`REBEL`) therefore gets the Rebels' orange and `REB`. Check both for each faction.
- **Write the briefing.** Add an adjective for each new row to `SF_ADJECTIVES` in `sfbriefing.js`. It must work in
  "an ... convoy" and "the ... fleet". Check Flash Action, Fleet Battle, and Deep Strike's three targets on both
  sides, with and without a planet name. Also check a faction fighting itself. Flight Academy's loading text and title
  name no place, so a mod adds nothing there; `tools/test-sf-cockpits.mjs` checks this.
- **Name Hardcore in the mod's style.** A mod that renames the AI difficulties (Remake's "AI on Kolto", "AI on Spice"
  and "AI on Death Sticks") gets a Hardcore name in the same style in `NAMES` in `sfhardcore.js` ("AI on Glitterstim").
  Without one it shows as "Hardcore AI". Check the name in the battle setup and in the server list's AI column.
- **Follow `starfighter-hud.md`.** Put a message in one place. Keep banners short, menus in normal sentences, numbers
  true to the code, and weapon words consistent (`blasters`, `torpedo`, `missile`, `bomb`, `ship weapons`, `LINKED SHOT`
  and `ION SHOT`).

### Controls

In a Starfighter battle the RTS's keys and mouse do nothing, in flight or out of it. `keyDown()` in `ui.js` sets
`flightOnly` and stops every RTS key there (camera, selection, groups, speed, HUD toggle, direct control and the rest).
`mouseDown()` returns before any RTS handling when no craft is being flown. The flight keys, Escape (the menu), pause
(the scoreboard while held) and chat still work. A mod needs no key setup. `tools/test-sf-keys.mjs` checks this.

### Flight Academy

Flight Academy flies one craft per game against one ship of the other side (`ACADEMY` in `sfacademy.js`: the two
faction-table keys and the craft's type). A mod with no entry flies its first faction's first free Hangar craft against
its second faction. Add an entry when that craft is a poor first craft (an interceptor with no torpedoes skips the
torpedo lesson, and a craft with no S-foils skips that one). The target ship is the enemy's `frigate` slot. The drone is
its first `aiFighters` type. Check that the lessons name the right keys and that every lesson can be finished in that
craft, including the cinematic camera lesson (done on the first cinematic camera picked).

The four parts are rows of `ACADEMY_PARTS` in `sfacademyparts.js` (name, craft, target ship, whether controls are
locked) and their lessons are in `sfacademylessons.js`. The menu, the end screen and the order all follow those rows. A
part a game has no craft for shows as "(None)" in the menu and is left out of the end screen. The Hero, the enemy Hero
and the craft of Fighter Types are picked by rule from the mod's roster. Name others in its `ACADEMY` row with `hero`,
`villain`, `roles` and `target`. A lesson for something the craft or the pilot's controls lack is skipped, so read the
texts for each mod: `SHOW=1 node tools/test-flight-academy-games.mjs <mod id>` prints them.

`tools/test-academy-parts.mjs` checks the parts, menu and end screen without game files.
`tools/test-flight-academy.mjs` runs Basic Training in the base game, and `tools/test-flight-academy-games.mjs` flies
every part in the base game and each installed mod. Both run with no mod scripts, so also fly each part in the browser:
`play.html?autostart&sfmode=academy&part=heroes` (or `types`, `practice`).

### Hardcore

Hardcore is the hardest AI difficulty of Flash Action, Fleet Battle and Deep Strike (`sfhardcore.js`). The AI flies the
`hardcore` row of `sfdifficulty.js`: the same knobs as Hard, with quicker reactions and tactics, and no stat changes.
Every pilot, human and AI, flies under its rules:

- A blaster hit on a craft's bare hull takes at least a set share of it: about four hits down a fighter, five a bomber
  (`HARDCORE`). `boostClassOf()` decides which is a bomber, so check each craft's class.
- A crash at half the craft's deadly speed or more destroys it (`crashTakes()` in `sfcrash.js`).
- The HUD has no lead marker (the cockpit screens keep theirs), no "enemy on your six" warning, no minimap and a
  shorter radar.

A mod needs no setup beyond a name (see Names and text). Fly a Hardcore battle with each offered faction and check
that its bombers take five hits and its other craft four.

### Heroes

The roster controls which heroes appear and what they cost, but two checks don't use its `hero: true` field:

- **Evasion:** `sim.js` checks `Is_Named_Hero`, the `SPACEHERO` category or name patterns for each craft.
- **Afterburner:** `boostClassOf()` checks the profile and Vader's name. `heroAce`, `heroFreighter` and
  `heroGunship` use hero profiles.

A mod's hero squadron can be larger than the Starfighter modes fly (`squadSizeFor()` cuts 12 to 6), and mods list the
named pilot (`Is_Named_Hero`) **after** the wingmen. The cut keeps the named pilot and puts it first, as the leader.
`tools/test-sf-ordnance.mjs` checks every hero squadron in each installed game for this.

Check every hero's leader and wingmen, then their stats, guns, abilities, boost, cost, team limit and cooldown. Check
their arrival, name, music and respawn. `Squad.heroLead` remembers the leader's type and place so later launches and
joined pages keep the right stats. Check when the leader dies first. Heroes may share a squadron or craft type with
normal units.

### Music, voice and sound

- Add themes for each new row and source to `SF_THEMES` in `sfmusic.js`. `SF_OPENING` lists, by row, the battle
  pieces a faction's pilots hear from the opening cutscene on. A row with none there uses its faction's XML space
  battle music. Use `SF_HERO_THEMES` for heroes. Use only files that come with the game or mod. A missing file is skipped, but a track
  list where every file is missing has no music.
- If a row has no source-specific or `base` themes, `themesOf()` uses its space music from the faction's XML. A row
  from another game can use its `base` themes instead, so check both. General battle music must not play a faction's
  or hero's theme.
- Check voice lines, engine loops, weapons, launches, hyperspace and deaths, near and far, without overlaps. Verify that
  every craft's `SFXEvent_Fire` samples actually exist in the mod or base archives (e.g., GCW's `X-Wing` references
  `R_Fighter_Medium_Laser_03` from Remake XML whose `R_Medium_Laser_3_01..03.wav` files are not shipped in the mod or
  base game). Don't copy mod assets into this repo. Use files from the mod the player has installed.
- **Calls fall back to lines every game has.** `playCall()` in `ui.js` plays the faction's own event for a call if the
  game has it, else the first of a list of stand-ins, where `*` is the faction's announcer (`RHD`, `EHD` or `UHD`, from
  the prefix of any of its announcements: `announcer()`). Thrawn's Revenge and Fall of the Republic define none of
  `Reinforcements_Enroute_SFXEvent`, `SFXEvent_HUD_Advisor_Hint`, `SFXEvent_HUD_Advisor_Urgent` or
  `Reinforcements_Selection_SFXEvent`, so they hear `*_Unit_Destroyed`, `*_Bombard_Incoming`, `*_Bombing_Run_Start`,
  `*_Reinforcements_En_Route`, `*_Enemy_Fleet`, `*_Mission_Updated` and the like. R2's beeps play only for a side whose
  announcer is the Rebels' (`ownCall()`). Check that a new mod's factions have an announcer prefix, and list which
  calls it hears, so players with the HUD hidden still hear what matters: a lost squadron, strikes, Heroes, orders,
  victory near, the clock's last minute and ten seconds, a craft on their tail, leaving the battle and a kill.
- **`sfvoice.js` covers what a mod's data gets wrong.** `VOICE_OF` gives a craft with no voice another craft's
  (Fall of the Republic's Vulpus Squadron speaks as the Belbullab-24). `OWN_END` gives a side whose faction borrows
  another's announcer its own victory and defeat lines (CIS and Republic), and `sfEndLine()` drops any recording named
  for the other result (Fall of the Republic's `Republic_Battle_Lost` holds two victories). Craft voices a mod casts
  on purpose, such as Thrawn's Revenge's Kath Scarlet speaking as Mara Jade, are kept.
- **Music** starts when the loading screen goes, keeps to the Hangar's themes until the opening, fades each new piece
  in, dips under voice lines and fades out at the end of the page's battle (`audio.sfMix`). A Hero's theme plays on
  that Hero's first arrival on a side, after the opening's piece.

## 11. Check multiplayer

Starfighter battles are run by one host. The four files have separate jobs:

| File | Job |
|---|---|
| `sfnet.js` | Joins the parts together and handles setup. |
| `sfnethost.js` | Runs the host's battle, checks joining pages and receives their messages. |
| `sfnetclient.js` | Updates joined pages, including their copies. |
| `sfnetwire.js` | Defines state encoding, ship records and the lists of fields to send. |

- **Both pages need the same data.** They must use the same files and mod order, because marks such as `_sfArch`,
  `_sfLengthM` and `_sfSpeedScale` are worked out **on each page**, not sent. Joining pages are checked against the
  host's game version and data fingerprint. Test players with different mods, mod versions and load orders.
- **Choose whether to send every new field.** `SENT` in `sfnetwire.js` lists all sent fields:
  - `SENT.mode` for fields on the mode;
  - `SENT.side` for each side in `teamState`;
  - `SENT.pilot` for each pilot in `playerState`;
  - `SENT.unit` for ship marks.

  A new mode, side or pilot field must go on the right `SENT` list **or** in `MODE_SKIP`. Otherwise it **isn't
  sent**, and the host's console warns once. Send only what joined pages need. A unit mark that doesn't start with
  `sf` must be in `FLAG_KEYS` and `SENT.unit`.
- **Declare every new `sf*` field on a ship or squadron in `sfmarks.js`.** `SHIP_MARKS` lists each one with a one-line
  description and `SENT` (the host sends it to joined pages) or `HERE` (it stays on the host or on each page). A
  field with no description of its own belongs to the one before it. `SENT.unit` and `FLAG_SKIP` in `sfnetwire.js`
  are built from this table. A squadron's own fields are never sent; only ships' are. `sf*` fields on hardpoints,
  players, the world or the page are listed in `tools/test-sf-net-wire.mjs` instead. That test searches the code for
  every `sf*` field that is set, and fails for one that is declared nowhere, or declared and never set.
- **Let a joined page run only what it must.** A joined page steps its own copy of the battle, but only the
  simulation methods in `COPY_RUNS` in `sfnetclient.js` run there: what shows the battle, or flies the pilot's own
  craft. Any other method does nothing in the copy's step, and the console says so once. Add a new method to
  `COPY_RUNS` only if it changes nothing the host decides. `tools/test-sf-net-wire.mjs` checks that every listed
  method exists, and that a listed method calls nothing that is off unless the test says why.
- **Check the size.** A mode, side or pilot field over 16,384 encoded characters, or a unit mark over 512, isn't sent.
  The host's console warns once. Sending a field doesn't prove that the joined page uses it.
- **Change `SF_NET_FORMAT` when the message layout changes.** It is in `sfmodes.js`. It covers shot
  rows, controls, snapshot records and roster rows. A joining page whose format number differs is turned away. Adding
  only faction data doesn't need a new number.
- **Check late changes.** Test deaths, launches, hero wingmen, abilities, strikes, objectives, results and the next
  match on both pages. The host must decide the result, and all animations must use the same delayed clock. Joined
  pages draw snapshots 0.15 s late, but large and distant ships update only every 0.2 s. Check that they move smoothly
  between updates.
- **Check the amount of traffic.** Run full battles with their largest fleets. More craft, shots or oversized state can
  slow the host or exceed the relay's limits. Also test lost messages, resync, hosts leaving, and players joining late,
  including through the relay. `SF_LOSE=1` makes the network test drop one host-news message in 40.
- **Never trust a joined page.** The host must check the type, size, rate, range, owner and timing of new messages.
  Reject `NaN`, `Infinity`, bad IDs, craft in hyperspace and impossible movement. A send must never throw into the
  simulation loop.

Run `tools/test-sf-net-wire.mjs` and the network test (`tools/test-sf-net.mjs`) after changing messages, fields or
`COPY_RUNS`. The wire test needs no game data. The network test uses base-game battles, so it doesn't prove that a
**mod's** new fields reach joined pages. Test a full mod match in a browser and check the host's console.

## 12. Add the mod to the tests

Adding a source doesn't make every test run it. The Workshop IDs are written into these tests:

| Test in `tools/` | Update or check |
|---|---|
| `test-sf-factions-mods.mjs` | Add the ID to `ids`, plus refused factions. It checks marker, offers, slots, lead-craft archetypes, squadron sizes and flagship scale and speed. |
| `test-sf-scale.mjs` | Add the ID to its `have` list. Add known craft sizes, ship checks and any expected differences. |
| `test-sf-engines.mjs` | Add the ID to its `have` list, and engine counts for its best-known craft. |
| `test-sf-cockpits.mjs` | Add the ID to its loop, plus names, cockpits, music and briefings. |
| `test-sf-crash.mjs`, `test-sf-ordnance.mjs`, `test-sf-altfire.mjs` | Add the ID to each `have` list. |
| `test-sf-factions.mjs` | Add faction-mapping checks, including any reused names. |
| `test-sf-shipmatch.mjs` | Add the ID. It spawns every fleet ship and checks its class match (recharge, hardpoint health, gun range). |
| `test-starfighter-arrivals.mjs` | Nothing to add for a supported source. It reads a full mod path from `SWR_MOD`. |

A new test that reads the game's or a mod's `.MEG` files should use `tools/megfetch.mjs` (`installMegFetch()`) for its
file reads instead of its own copy of that code.
If you change these lists to read their IDs from `SF_SOURCES`, keep the mod-specific checks.

`test-deep-strike.mjs` **only loads the base game**, even with a mod installed, as do `test-sf-net.mjs` and
`test-starfighter-mode.mjs`. They protect the shared rules but can't replace `dsobj.mjs`, mod battles or a browser
check. Read the output too: `have` lists leave out uninstalled mods, so a passing test may not have run yours.

## 13. Step-by-step checklist

1. **Record the starting point.** Write down the game version, mod version, Workshop ID and load order. Run the
   current tests and baseline probes on the **unchanged code**, so you can tell new failures from old ones.
2. **Read its content.** Find its factions, build lists, wrappers, variants, squadrons, ships, stations, heroes,
   projectiles, abilities, wrecks and music.
3. **Choose a unique marker.** Add `SF_SOURCES`, map every offered faction by its exact name, and list those to refuse.
4. **Fill every row.** Choose ships for every slot, set `roles`, the 2/2/2/2 Hangar, AI squadrons, `crafts` and hero
   costs, and `missiles:` where a craft carries missiles its archetype lacks. Check each name and shared type. Check
   that each refused faction is missing from the Starfighter menus, and that each offered one is there.
5. **Measure every size.** Set `modelMetres` and `lengths`, then check craft, ships, stations and wrecks. Watch for
   lengths that use the base game's `SHIP_LENGTH_M`.
6. **Set the fleet pace.** Choose the source's `speedScale`, then test speed **and** turning by role. Check that craft
   use their profile speed.
7. **Check every shot and model.** Check weapon classes, projectile speed and size, firing points, muzzle flashes,
   engines, textures and effects in WebGL **and** WebGPU.
8. **Check the stats.** Check squadrons, shields, regen, guns, damage types, ordnance, hero wingmen and whole fleets.
   The maintainers use `crafts.mjs` and `dps.mjs` (see [Measure it](#measure-it)), then duels and whole battles.
9. **Audit every ability.** Check active and passive forms, squadron members and ability-spawned units in every mode.
10. **Check the space.** Test all supported map sizes, hulls, rocks, jumps, stations and decorations. Run arrival and
    collision checks, then fly around every giant hull.
11. **Walk through Deep Strike.** The maintainers run `dsobj.mjs` for **every offered faction × three targets**. Check its logs and
    raid count, then check every possible target and the real balance.
12. **Finish the player's view.** Check cockpits, scopes, HUD names, descriptions, briefings, callsigns, heroes, music,
    voices, effects and a full Flight Academy run. Check cockpits and all ten camera views with real screenshots,
    and the mod's Hardcore name.
13. **Check multiplayer.** Put each new field on the right `SENT` or skip list, and each new `sf*` ship or squadron
    field in `sfmarks.js`. Add to `COPY_RUNS` only what a joined page must run. Check `SF_NET_FORMAT`, then play a
    full modded match with two pages. Check joining late and the host leaving.
14. **Run every test and probe below.** Add the mod to the hard-coded lists first. Run everything again for the base
    game and **every existing mod** if shared code changed. Investigate every skip, warning, `FAIL` and `NOTE`.
15. **Play full matches.** Play every mode as each offered faction at least once. Between them, cover all three Deep
    Strike targets, both attacking sides, all Hangar craft, every ship choice and each difficulty. Check the result
    screen and the next match.
16. **Update the docs.** Record the mod version, choices, stand-ins, estimates and remaining problems. Update
    this guide if a rule changed. Don't put game or mod assets in the repo.

### Tests

In Git Bash, from the repo root:

```bash
export SWR_GAME="<Steam>/steamapps/common/Star Wars Empire at War"
export SWR_WORKSHOP="<Steam>/steamapps/workshop/content/32470"
export ID="<Workshop id>"

# Base game and shared rules
node tools/test-sf-factions.mjs
node tools/test-starfighter-mode.mjs
node tools/test-deep-strike.mjs
node tools/test-sf-laser-defense.mjs
node tools/test-sf-keys.mjs
node tools/test-sf-hardcore.mjs
node tools/test-sf-net-wire.mjs
node tools/test-sf-net.mjs
SF_LOSE=1 node tools/test-sf-net.mjs

# The new mod
node tools/test-sf-factions-mods.mjs "$ID"
node tools/test-sf-scale.mjs "$ID"
node tools/test-sf-engines.mjs "$ID"
node tools/test-sf-cockpits.mjs "$ID"
node tools/test-sf-crash.mjs "$ID"
node tools/test-sf-ordnance.mjs "$ID"
node tools/test-sf-altfire.mjs "$ID"
SWR_MOD="$SWR_WORKSHOP/$ID" node tools/test-starfighter-arrivals.mjs

# The base game and every installed mod on each test's list, so add the new one first
node tools/test-sf-factions-mods.mjs          # mods only
node tools/test-sf-scale.mjs
node tools/test-sf-engines.mjs
node tools/test-sf-cockpits.mjs
node tools/test-sf-crash.mjs
node tools/test-sf-ordnance.mjs
node tools/test-sf-altfire.mjs
node tools/test-starfighter-arrivals.mjs      # base game; set SWR_MOD for each mod

# Everything, or only tests that don't need a game install
npm test
npm run test:without-game
```

Set `SWR_WORKSHOP` if the game and Workshop folders aren't in the usual Steam layout. Some other tests expect the game
folder beside the repo, whatever `SWR_GAME` says. Before calling a failure new, run the same test on unchanged code.
Run long tests one at a time.

For browser checks, start the server with `SWR_GAME` set and add the mod with `--mod <path>` (see `README.md`). Add
`?seed=N` to the address to fight the same battle each time, and `?nosfthread` to run it on the page. Run automated
browsers with `--mute-audio` unless you are checking sound. Test
multiplayer through its normal menus too. A shortcut such as `?sfhost` or `?sfjoin` can skip part of the normal setup.

### Probes

These are the maintainers' probes (not in the repo; see [Measure it](#measure-it)). They run each at least once for
the new mod:

| Probe | What to check |
|---|---|
| `crafts.mjs` | Squadrons, profiles, stats and ordnance |
| `dps.mjs` | Guns for player and AI craft at each difficulty, against hull and shields |
| `duel.mjs` | How often chased craft can be hit |
| `dura.mjs` | Flash Action survival, kills, damage and morale |
| `faother.mjs` | Unexplained deaths in Flash Action |
| `fa.mjs`, `fb.mjs` | Full Flash Action and Fleet Battle matches |
| `dsobj.mjs` | Every Deep Strike faction and target |
| `coll.mjs` | Solid meshes and AI craft inside them in Fleet Battle |
| `netkeys.mjs` | Fields sent and their sizes, in every mode. Fields on no `SENT` list are missing from its table, so read its console warnings too. |

`dura.mjs` and `faother.mjs` cover Flash Action only. `dsobj.mjs` covers Deep Strike's stages, not its balance. Between
them, the probes, tests and browser matches must cover **every** faction and mode.

## Appendix: what to expect from a mod

These highlights come from scans of **TR 3.3** and **FotR 1.4**. They show the range of content, **not the current
roster or what newer versions contain**. The current rows are in `SF_FACTIONS`.

**TR** had 10 playable factions, and nine have rows. Its Hapes Consortium is refused. The eight factions besides the
New Republic and the Empire each had 5 to 14 squadrons and about 25 ships.

| Faction | Craft found | Ships and heroes found |
|---|---|---|
| New Republic | X-wing, A-wing, E-wing, Defender; B-wing and K-wing | CR90, Corona, Quasar, MC30, MC40, MC80, Dauntless, Majestic, Nebula, Endurance, MC90 and Home One type; Blue and Seer Squadrons, Wild Karrde |
| Empire | TIE Fighter, Interceptor, Defender, Avenger and Hunter; TIE Bomber and Missile Boat | Carrack, Lancer, Strike Cruiser, Victory I/II, Imperial I/II, Tector, Allegiance and Praetor II; 181st (Fel and Stele) and Thrawn's Chimaera |

**FotR** had three playable factions. All three have rows.

| Faction | Craft found | Ships and heroes found |
|---|---|---|
| Republic | ARC-170, Clone Z-95, V-wing, Eta-2, Delta-7 and Torrent; BTL-B Y-wing and NTB-630 | CR90, DP20, Pelta, Arquitens, Acclamator I/II, Victory, Venator, Imperator, Tector, Secutor and Praetor I; Squad Seven, Bravo Squadron, Jedi starfighters and Tarkin's Venator |
| Confederacy | Vulture, Tri-Fighter, Belbullab-22, Mankvim and Nantex; Hyena | Diamond, Hardcell, Munifex, C-9979, Munificent, Recusant, Captor, Providence, Bulwark, Lucrehulk and Subjugator; Grievous's Invisible Hand and Trench's Invincible |
| Hutt Cartels | 18 squadrons, including Kimogila, Scurrg and Dunelizard | About 20 ships |

A build list alone could be wrong in either direction. It could show the wrong wrapper or miss a craft the game can
spawn. Check every type in the game data before adding it to a row.
