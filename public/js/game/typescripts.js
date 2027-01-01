// The object Types of galaxy scripts: reads what the XML says about types and hardpoints, and makes types of its own for
// this conquest (madetypes.js). A script gets the same objects for types as from the usual functions.
import { db } from '../gamedata.js';
import { abilityDetails, abilityKind, activatedAbilities, baseOf, isMade, isRetired, madeVersion, makeType, removeType, retireType, typeInUse } from './madetypes.js';
import { abilityText } from './abilitytext.js';
import { strategicPower } from './galacticforces.js';
import { spaceHullHealth } from './sim.js';
import { greyedOut } from './cheats.js';
import { availableUnits, productionContext, productionCost, productionTime, structureRequirements } from './galacticproduction.js';

const key = name => String(name ?? '').trim().toUpperCase();
const words = text => text.replace(/\s+/g, '');
const holds = (list, name) => (list || []).some(entry => key(entry) === name);
const affiliated = (type, faction) => type.list('Affiliation').some(name => key(name) === key(faction));

// The list part and the named part of a table that came from Lua.
export const listed = table =>
  !table || typeof table !== 'object'
    ? []
    : Array.isArray(table)
      ? table
      : Object.keys(table)
          .filter(index => /^\d+$/.test(index))
          .sort((a, b) => a - b)
          .map(index => table[index]);
const nameOf = value => value?.__type?.name ?? (value === undefined ? undefined : String(value));
const tagValue = value => (value && typeof value === 'object' && !value.__type ? listed(value).map(nameOf) : typeof value === 'boolean' ? value : nameOf(value));
const tagsOf = table =>
  Object.fromEntries(
    Object.entries(table && typeof table === 'object' ? table : {})
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [name, tagValue(value)])
  );

function definitionOf(table) {
  return {
    name: table.Name,
    base: nameOf(table.Based_On),
    text: table.Text,
    tags: tagsOf(table.Tags),
    parts: listed(table.Hardpoints).map(part => ({ name: part?.Name, base: nameOf(part?.Based_On), tags: tagsOf(part?.Tags) })),
    bones: listed(table.Places).map(place => ({ name: place?.Name, at: [place?.X, place?.Y, place?.Z], yaw: place?.Yaw, pitch: place?.Pitch })),
    ...(table.Abilities ? { abilities: listed(table.Abilities).map(String) } : {}),
    ...(table.Icon_Mark === undefined ? {} : { mark: String(table.Icon_Mark) })
  };
}

const readable = name => name.charAt(0) + name.slice(1).toLowerCase().replace(/_/g, ' ');
const isYes = text => /^(yes|true)$/i.test(String(text).trim());
// What a player can switch on, as a script sees it.
function abilityOf(type, ability) {
  const kind = abilityKind(ability),
    details = abilityDetails(type, ability),
    { label, description } = abilityText(ability, kind, readable(kind));
  return {
    Id: key(type.name) + ':' + kind,
    Kind: kind,
    Effect: [kind, ...ability.all('Mod_Multiplier').map(entry => words(entry.text))].join('|'),
    Has_Details: !!details,
    Name: label,
    Description: description,
    Recharge: ability.num('Recharge_Seconds', 0),
    Duration: ability.num('Expiration_Seconds', 0),
    From_Black_Market: [ability, details].some(node => node && isYes(node.val('Must_Be_Bought_On_Black_Market')))
  };
}

// The types some planet of a player can build now, on the ground or in space.
function buildable(galaxy, player, kind) {
  const found = new Set();
  for (const planet of galaxy.planets) if (planet.owner === player.faction) for (const type of availableUnits(galaxy, planet.index, player.faction, kind)) found.add(type);
  return [...found];
}

// Whether a player has what it takes to know a type: its tech level, and no lock or missing research.
function known(galaxy, player, type) {
  const name = key(baseOf(type).name);
  return (
    affiliated(type, player.faction) &&
    type.num('Tech_Level', 0) <= player.tech &&
    !holds(player.lockedTypes, name) &&
    !greyedOut(galaxy, player, name) &&
    (!type.bool('Build_Initially_Locked') || holds(player.unlockedTypes, name))
  );
}

// Whether a faction could own the structures a type needs, whatever it has built so far.
const obtainable = (faction, type) =>
  structureRequirements(type).every(group =>
    group.some(name => {
      const structure = db.type(name);
      return !structure || !structure.list('Affiliation').length || affiliated(structure, faction);
    })
  );

// What every script can ask of a type by itself.
export const typeFacts = type => ({
  Is_Valid: () => true,
  Get_Name: () => key(type.name),
  Get_Combat_Rating: () => strategicPower(type),
  Get_Score_Cost_Credits: () => type.num('Score_Cost_Credits'),
  Get_Build_Cost: () => type.num('Build_Cost_Credits'),
  Get_Tech_Level: () => type.num('Tech_Level', 0),
  Is_Hero: () => type.bool('Is_Named_Hero') || type.bool('Is_Generic_Hero'),
  Get_Base_Level: () => type.num('Base_Level', 0)
});

const typeOf = value => value?.__type;

// The functions of Types that only read, for scripts on the map and for those that write descriptions (descriptions.js).
export const typeReader = wrapType => {
  const wrap = type => (type ? wrapType(type) : undefined);
  return {
    Find: name => wrap(db.type(String(name ?? ''))),
    Find_Hardpoint: name => wrap(db.hardpoint(String(name ?? ''))),
    Get_Text: (type, tag) => typeOf(type)?.str(String(tag)) ?? '',
    Get_Number: (type, tag, usual) => typeOf(type)?.num(String(tag), Number.isFinite(usual) ? usual : 0) ?? 0,
    Get_Flag: (type, tag) => !!typeOf(type)?.bool(String(tag)),
    Get_List: (type, tag) => typeOf(type)?.list(String(tag)) ?? [],
    Get_Rows: (type, tag) => typeOf(type)?.tuples(String(tag)) ?? [],
    Get_Display_Name: type => (typeOf(type) ? db.t(typeOf(type).str('Text_ID') || typeOf(type).str('Tooltip_Text')) || typeOf(type).name : undefined),
    Is_Category: (type, category) => !!typeOf(type)?.categories().has(key(category)),
    // how much of a kind of damage gets through a kind of armor or shield: 1 is all of it
    Get_Damage_Share: (damage, armor) => db.damageMod(String(damage), String(armor)),
    Has_Behavior: (type, behavior) => !!typeOf(type)?.list('Behavior').some(entry => key(entry) === key(behavior)),
    Get_Hardpoints: type => (typeOf(type)?.list('HardPoints') ?? []).map(name => wrap(db.hardpoint(name))).filter(Boolean),
    // the name of its element in the XML, such as SpaceUnit or StarBase
    Get_Element: type => typeOf(type)?.tag ?? '',
    // its hull in a space battle, with what the game's constants change about it
    Get_Space_Health: type => (typeOf(type) ? spaceHullHealth(typeOf(type), 0) : 0)
  };
};

export function typesObject(host) {
  const { game } = host;
  let refused;
  // the types with a tag, kept until types come or go: a script can ask for the same tag many times
  const byTag = new Map();
  let listedAt;
  const withTag = tag => {
    if (listedAt !== madeVersion()) {
      listedAt = madeVersion();
      byTag.clear();
    }
    if (!byTag.has(tag)) byTag.set(tag, [...db.types.values()].filter(type => type.has(tag) && !/^(no|false|0)$/i.test(type.str(tag))));
    return byTag.get(tag);
  };
  const playerOf = value => value?.__faction && game.galaxy.players.find(player => key(player.faction) === key(value.__faction)),
    wrap = type => (type ? host.type(type) : undefined);
  // the price or time of a type at a planet, with what that planet and player change about it
  const quote = (value, planet, count) => {
    const type = typeOf(value),
      at = planet?.__planet;
    return type && at?.owner ? count(game.galaxy, at, at.owner, type, productionContext(game.galaxy, at, at.owner)) : 0;
  };
  return {
    __wrap: true,
    __name: 'Types',
    ...typeReader(wrap),
    // all types with a tag set to Yes, or with something in it; only those of a player's faction when one is given
    Find_All: (tag, player) =>
      withTag(String(tag))
        .filter(type => !player?.__faction || affiliated(type, player.__faction))
        .map(wrap),
    // what the player's planets can build now: "Ground" or "Space"
    Find_Buildable: (player, kind) => (playerOf(player) ? buildable(game.galaxy, playerOf(player), key(kind) === 'GROUND' ? 'ground' : 'space').map(wrap) : []),
    Is_Of_Faction: (type, player) => !!typeOf(type) && !!player?.__faction && affiliated(typeOf(type), player.__faction),
    // what a unit can switch on; Effect is the same for abilities that do the same
    Get_Abilities: value => {
      const type = typeOf(value);
      return type ? activatedAbilities(type).map(ability => abilityOf(type, ability)) : [];
    },
    // whether a player's scripts or research keep the type from it now
    Is_Locked: (type, player) => {
      const own = playerOf(player),
        name = typeOf(type) && key(baseOf(typeOf(type)).name);
      return !!own && !!name && (holds(own.lockedTypes, name) || greyedOut(game.galaxy, own, name));
    },
    Is_Known: (type, player) => !!typeOf(type) && !!playerOf(player) && known(game.galaxy, playerOf(player), typeOf(type)),
    Is_Obtainable: (type, player) => !!typeOf(type) && !!player?.__faction && obtainable(player.__faction, typeOf(type)),
    Needs_Structures: type => !!typeOf(type) && structureRequirements(typeOf(type)).length > 0,
    Get_Cost: (type, planet) => quote(type, planet, productionCost),
    Get_Build_Time: (type, planet) => quote(type, planet, productionTime),
    // makes a type for this conquest; nil when it cannot be made, and Get_Problem says why
    Make: table => {
      refused = table && typeof table === 'object' ? makeType(game.galaxy, definitionOf(table)) : 'Types.Make needs a table';
      if (refused) return undefined;
      game.ui?.refresh?.();
      return wrap(db.type(String(table.Name)));
    },
    Get_Problem: () => refused || undefined,
    Get_Base: type => wrap(baseOf(typeOf(type))),
    Is_Made: type => !!typeOf(type) && isMade(typeOf(type)),
    Is_Retired: type => !!typeOf(type) && isRetired(typeOf(type)),
    Is_In_Use: type => !!typeOf(type) && typeInUse(game.galaxy, typeOf(type)),
    Retire: (type, on) => {
      if (!typeOf(type) || !isMade(typeOf(type))) return;
      retireType(game.galaxy, typeOf(type), on !== false);
      game.ui?.refresh?.();
    },
    Remove: type => {
      const gone = !!typeOf(type) && removeType(game.galaxy, typeOf(type));
      if (gone) game.ui?.refresh?.();
      return gone;
    },
    __missing: host.absent('Types')
  };
}
