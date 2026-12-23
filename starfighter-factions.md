# Starfighter modes: how the faction table is built

The table is `SF_FACTIONS` and `SF_SOURCES` in `public/js/game/sffactions.js`. This page says why it has the shape it has.
The table itself says which ships and craft each faction has. To add a mod, follow `starfighter-mods.md`.

## The idea

A mode never asks for a ship by name. It asks for a **slot**: Fleet Battle asks a side for its `capital`, Deep Strike for its
`station`, Flash Action for its `escortFrigate`. A faction **row** says which ships fill each slot, and each game or mod
(a **source**) gives the row its own ships.

So the Galactic Empire plays the same way in the base game and in Thrawn's Revenge. Only the ships behind its slots change.

- **A row is a faction, not an engine name.** In Fall of the Republic the engine's "Rebel" is the Confederacy and its
  "Empire" the Republic. Each source maps its engine names to rows.
- **A slot is a class.** Its ships are chosen by size, hull and role, not by the mod's category. A Victory never fills a
  capital slot, and an ISD never fills a cruiser slot. Fall of the Republic calls the Venator a frigate. It is a capital
  ship here.
- **A slot can hold a few ships,** with weights and caps. A roll uses the battle's own random numbers, so every player's
  page agrees. Most slots list one to four ships, with about two thirds of the weight on the best-known one, so the fleet
  looks like that faction's.
- **Corvettes roam or hold a course.** Fleet Battle works out which from each ship's speed and turning, and a row can name
  the ones that go the other way. `starfighter-mods.md` has the rule.
- **A faction is offered only when it is whole:** every slot filled, and enough different craft to choose from. Any other
  faction is hidden in the Starfighter menus.

## Ship slots

| Slot | What it is | Used for |
|---|---|---|
| `command` | A super-heavy flagship that dwarfs the rest | Fleet Battle's command ship. A row can go without one. |
| `dreadnought` (optional) | Between the capitals and the command ships | Fleet Battle, in some capitals' places |
| `capital` | The battle-line ship | Flash Action's and Deep Strike's flagship, and Fleet Battle's line |
| `cruiser` | A heavy warship below the line | Deep Strike's cruisers, and Fleet Battle's heavy lanes |
| `heavy` (optional) | The heavy lanes, where they differ from `cruiser` | Fleet Battle |
| `frigate` | A general frigate | Flash Action's objectives |
| `escortFrigate` | An anti-fighter escort | Escorts in every mode |
| `carrier` | A fighter carrier | Fleet Battle |
| `corvette` | A light raider or gunship | Flash Action's raiders, and Fleet Battle's corvettes |
| `convoy` | A transport | Deep Strike's convoy |
| `station` | The faction's Tech 5 Starbase | Deep Strike |

## Craft

Every faction has 2 multirole, 2 interceptor, 2 bomber and 2 hero craft. A heavy fighter with torpedoes counts as a
bomber.

| Tier | Craft |
|---|---|
| Free | 2 multirole, 1 interceptor, 1 bomber |
| Elite | 1 interceptor, 1 bomber |
| Hero | 2 ace squadrons, or lone hero freighters or gunships |

- **All craft share one stat scale.** Each has an archetype, with the hull, shields, speed, guns and ordnance of the base
  game craft of its role. A small `tweak` keeps two craft of one archetype apart. A mod's own numbers aren't used: Thrawn's
  Revenge's fighters have 10 to 30 hull and would be gone in a second or two.
- **The archetype sets the squadron's size,** one to seven craft. Mods often fly twelve, which would slow the battle
  down and break its balance.
- **When a faction has too many craft,** the most iconic for the role comes first, then the one most different from the
  others, then the one that fits the era.

## Ships

Ships are drawn at their real length, slowed to the base game's pace, and given hull, shields, hardpoint health and gun
range by class. A ship keeps its own guns, and stays a little stronger or weaker than its class's middle ship. Each mod is
balanced within itself.

## Stand-ins

| Faction | Slot or place | Stand-in |
|---|---|---|
| Rebel Alliance, base game | `escortFrigate` | CR90 |
| Rebel Alliance, base game | `carrier` | Nebulon-B |
| Galactic Empire, base game | `carrier` | Acclamator, which carries fighters |
| Mandalorians, Battlefront Commander GCW | `carrier` | Sabaoth frigate |
| Hutt Cartels, Fall of the Republic | Second Hero | A gunship. The mod has one fighter Hero. |
| Republic Hardliners, Clone Wars Holdout Factions | `carrier` | Acclamator, which carries fighters |
| Empire of the Hand, Thrawn's Revenge | Craft | Craft the mod defines and leaves out of its build list |
| UNSC and Covenant, Humanity's Retaliation | Heroes and some second craft | Named aces: stronger copies of the mod's own craft |

## Factions that aren't offered

- **Hapes Consortium,** Thrawn's Revenge: one fighter and one bomber. Its other craft are versions of the same fighter.
- **Yuuzhan Vong,** Remake 5.0: three squadrons and no Hero craft.
- **The Republic and the Separatists,** Remake 3.5: the mod defines their units, but its skirmish doesn't offer them. Clone
  Wars Holdout Factions doesn't work over 3.5 either.
- **The base game's factions under Remake.** Remake replaces the base game's units, so it has rows of its own.
- **Factions a submod adds,** unless the submod has rows of its own, as Clone Wars Holdout Factions does. The parent
  mod's factions are used.
