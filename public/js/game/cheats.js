// Console cheats. Every cheat is an ordinary order ({ c: 'cheat', k: <kind>, ... }) sent the way the mode sends
// its other orders, so it runs on the space battle thread and in step on every computer of a multiplayer game.
// A game only takes them in single player, or in multiplayer when the host turned Cheats on before the start.
import { db } from '../gamedata.js';
import { followRevealCheat } from './reveal.js';

export const UNLIMITED_CREDITS = 999999;
// what a lifted population cap reads; a side with the cap lifted also fields its units at no population, so the
// number is only what the readouts show
export const UNLIMITED_POPULATION = 9999;
const MAX_SPAWN_COUNT = 50;

export function cheatsAllowed(setup, networked) {
  return !networked || setup?.cheats === true;
}

// Who has which cheat switched on. Owners are the space Player, the land side index or the galactic faction's key.
export class CheatFlags {
  constructor() {
    this.unlimitedCredits = new Set();
    this.instantBuild = new Set();
    this.uncappedCredits = new Set();
    this.godOwners = new Set();
    this.godUnits = new Set();
    // Unlimited population: the cap reads UNLIMITED_POPULATION and units cost no population. The switch is for
    // every side, computer players included; the sets hold the owners who turned it on for themselves only.
    this.unlimitedPopulation = false;
    this.population = new Set();
    this.unlimitedGalacticPopulation = false;
    this.galacticPopulation = new Set();
    // who sees past the fog of war; the page of that player lifts it (reveal.js)
    this.revealed = new Set();
    // galactic factions whose ordered fleets jump straight to the destination: no hyperlanes, no travel time
    this.teleportFleets = new Set();
    // galactic factions that can build the units scripts have greyed out
    this.unlockedUnits = new Set();
  }

  populationLifted(owner) {
    return this.unlimitedPopulation || this.population.has(owner);
  }

  static of(holder) {
    return (holder.cheatFlags ||= new CheatFlags());
  }

  toggle(set, owner, on) {
    const enable = on === undefined ? !set.has(owner) : !!on;
    if (enable) set.add(owner);
    else set.delete(owner);
    return enable;
  }

  buildFactor(owner) {
    return this.instantBuild.has(owner) ? 0 : 1;
  }

  // a fighter or a land soldier is covered when its squad is
  isGodlike(unit, owner) {
    return this.godOwners.has(owner) || this.godUnits.has(unit) || (!!unit.squad && this.godUnits.has(unit.squad));
  }

  forgetDead() {
    for (const unit of this.godUnits) if (unit.dead) this.godUnits.delete(unit);
  }
}

const factionKey = faction => String(faction ?? '').toUpperCase();

// "me" turns it on or off for the sender only; otherwise the switch for every side
function setPopulation(flags, everyField, own, owner, cmd) {
  if (cmd.me) {
    if (cmd.on) own.add(owner);
    else own.delete(owner);
  } else flags[everyField] = !!cmd.on;
}

const switchValue = value => (value === undefined || value === null ? undefined : !!value);

function spawnCount(cmd) {
  const count = Math.floor(+cmd.n);
  return Number.isFinite(count) && count >= 1 ? Math.min(MAX_SPAWN_COUNT, count) : 1;
}

function creditAmount(cmd) {
  const amount = +cmd.n;
  return Number.isFinite(amount) ? Math.max(-1e9, Math.min(1e9, amount)) : 0;
}

// ----- what is kept: a galaxy and its battles hand the switches to each other, and saved games hold them -----

const BATTLE_SWITCHES = ['unlimitedCredits', 'instantBuild', 'godOwners', 'population', 'revealed'];
const GALAXY_SWITCHES = [...BATTLE_SWITCHES, 'uncappedCredits', 'galacticPopulation', 'teleportFleets', 'unlockedUnits'];
const EVERY_SIDE_SWITCHES = ['unlimitedPopulation', 'unlimitedGalacticPopulation'];

// The switches that are on as plain data: { everySide: [switch], owners: { switch: [name] } }, or null when all are off.
function recordSwitches(flags, switches, nameOf) {
  if (!flags) return null;
  const everySide = EVERY_SIDE_SWITCHES.filter(name => flags[name]),
    owners = {};
  for (const name of switches) {
    const names = [...new Set([...flags[name]].map(nameOf))].filter(owner => owner !== null);
    if (names.length) owners[name] = names;
  }
  return everySide.length || Object.keys(owners).length ? { everySide, owners } : null;
}

// ownersOf: the owners a recorded name stands for
function readSwitches(record, switches, ownersOf) {
  if (!record) return null;
  const flags = new CheatFlags();
  for (const name of EVERY_SIDE_SWITCHES) flags[name] = !!record.everySide?.includes(name);
  for (const name of switches)
    for (const recorded of record.owners?.[name] || []) for (const owner of ownersOf(recorded)) flags[name].add(owner);
  return flags;
}

export const galaxyCheatRecord = galaxy => recordSwitches(galaxy.cheatFlags, GALAXY_SWITCHES, factionKey);
export const galaxyCheatFlags = record => readSwitches(record, GALAXY_SWITCHES, faction => [factionKey(faction)]);

// A battle's owners in the order both the page and the battle thread have them.
export const spaceOwners = world => world.players.map(player => ({ owner: player, faction: factionKey(player.factionName) }));
export const landOwners = factions => factions.map((faction, side) => ({ owner: side, faction: factionKey(faction) }));

// A save from before every switch was kept has only the population cheat in its setup.
function galaxySwitchesOf(setup) {
  if (setup?.activeCheats || !setup?.popFree) return setup?.activeCheats || null;
  return setup.popFree === true ? { everySide: ['unlimitedPopulation'] } : { owners: { population: setup.popFree } };
}

// A battle starts with the switches of its save, or with those the galaxy had on.
export function startBattleCheats(world, setup, battle, owners) {
  if (!world.cheats) return;
  const saved = battle?.cheats;
  const flags =
    saved !== undefined
      ? readSwitches(saved, BATTLE_SWITCHES, index => (owners[index] ? [owners[index].owner] : []))
      : readSwitches(galaxySwitchesOf(setup), BATTLE_SWITCHES, faction =>
          owners.filter(entry => entry.faction === factionKey(faction)).map(entry => entry.owner)
        );
  if (flags) world.cheatFlags = flags;
}

// What a battle save holds: owners by their place, units by the save's own reference.
export function battleCheatRecord(world, owners, referenceOf) {
  const flags = world.cheatFlags;
  if (!flags) return null;
  flags.forgetDead();
  const record = recordSwitches(flags, BATTLE_SWITCHES, owner => {
    const index = owners.findIndex(entry => entry.owner === owner);
    return index < 0 ? null : index;
  });
  const units = [...flags.godUnits].map(referenceOf).filter(reference => reference !== null);
  return units.length ? { ...record, units } : record;
}

// once the units of a saved battle are back
export function restoreGodUnits(world, battle, unitOf) {
  if (!world.cheats) return;
  for (const reference of battle?.cheats?.units || []) {
    const unit = unitOf(reference);
    if (unit) CheatFlags.of(world).godUnits.add(unit);
  }
}

// What a finished battle tells the galaxy: its switches by faction, and the factions that were in it.
export function battleCheatResult(world, owners) {
  if (!world.cheats || !world.cheatFlags) return undefined;
  const factionOf = new Map(owners.map(({ owner, faction }) => [owner, faction]));
  return {
    factions: [...new Set(factionOf.values())],
    ...recordSwitches(world.cheatFlags, BATTLE_SWITCHES, owner => factionOf.get(owner) ?? null)
  };
}

// The galaxy goes on with the switches as the battle left them. Factions that were not in it, and the switches only
// the galaxy has, stay as they are.
export function takeBattleCheats(galaxy, result) {
  if (!result) return;
  const flags = CheatFlags.of(galaxy);
  flags.unlimitedPopulation = !!result.everySide?.includes('unlimitedPopulation');
  for (const faction of result.factions.map(factionKey)) {
    for (const name of BATTLE_SWITCHES) flags.toggle(flags[name], faction, !!result.owners?.[name]?.includes(faction));
    if (flags.unlimitedCredits.has(faction)) flags.uncappedCredits.add(faction);
  }
}

// A battle result another computer sent: only known switches, and only for the factions that fought.
export function checkedBattleCheats(result, sides) {
  if (!result || typeof result !== 'object') return undefined;
  const factions = sides.map(factionKey),
    owners = {};
  for (const name of BATTLE_SWITCHES) {
    const list = result.owners?.[name];
    if (Array.isArray(list)) owners[name] = factions.filter(faction => list.includes(faction));
  }
  const everySide = Array.isArray(result.everySide) && result.everySide.includes('unlimitedPopulation') ? ['unlimitedPopulation'] : [];
  return { factions, everySide, owners };
}

// ----- space battles -----

const isSpaceUpgrade = type => /UPGRADE/i.test(type.tag) || type.has('Tactical_Build_Increments_Tech_Level');

function healSpaceUnit(unit) {
  if (unit.isSquad) {
    for (const fighter of unit.fighters) if (!fighter.dead) fighter.health = fighter.maxHealth;
    return;
  }
  for (const hardpoint of unit.hardpoints || []) if (hardpoint.alive) hardpoint.health = hardpoint.maxHealth;
  unit.health = unit.maxHealth;
  if (unit.maxShield > 0) unit.shield = unit.maxShield;
}

function finishSpaceBuilds(world, player) {
  for (const unit of world.units) {
    if (unit.dead) continue;
    if (unit.construction && unit.player === player) unit.construction.left = 0;
    if (!unit.buildQueues) continue;
    for (const queue of unit.buildQueues.values()) for (const item of queue) if (item.player === player) item.left = 0;
  }
}

function researchSpaceUpgrades(world, player) {
  let granted = 0;
  for (let pass = 0; pass < 10; pass++) {
    let grantedThisPass = 0;
    for (const builder of world.units) {
      if (builder.dead || !builder.buildList) continue;
      for (const type of world.buildOptions(builder, player)) {
        if (!type || !isSpaceUpgrade(type) || player.upgrades.has(type.name.toUpperCase())) continue;
        world.applyUpgrade(player, type, builder);
        world.upgradeObject(player, type, builder);
        grantedThisPass++;
      }
    }
    granted += grantedThisPass;
    if (!grantedThisPass) break;
  }
  return granted;
}

export function spaceCheat(world, player, cmd, selected) {
  if (!world.cheats || !player) return {};
  const flags = CheatFlags.of(world);
  switch (cmd.k) {
    case 'credits':
      world.addCredits(player, creditAmount(cmd));
      return { ok: true };
    case 'unlimited':
      flags.toggle(flags.unlimitedCredits, player, switchValue(cmd.on));
      return { ok: true };
    case 'build':
      if (flags.toggle(flags.instantBuild, player, switchValue(cmd.on))) finishSpaceBuilds(world, player);
      return { ok: true };
    case 'research':
      return { ok: true, granted: researchSpaceUpgrades(world, player) };
    case 'spawn': {
      const type = db.type(String(cmd.type || ''));
      if (!type) return {};
      for (let i = spawnCount(cmd); i > 0; i--) {
        player.reinforcements.push(type);
        world.onEvent('reinforcementReady', { player, type });
      }
      world.recountPop();
      return { ok: true };
    }
    case 'heal':
      for (const unit of selected) healSpaceUnit(unit);
      return { ok: true };
    case 'god':
      for (const unit of selected) {
        if (cmd.on) flags.godUnits.add(unit);
        else flags.godUnits.delete(unit);
      }
      flags.forgetDead();
      return { ok: true };
    case 'godall':
      flags.toggle(flags.godOwners, player, switchValue(cmd.on));
      return { ok: true };
    case 'population':
      setPopulation(flags, 'unlimitedPopulation', flags.population, player, cmd);
      world.recountPop();
      return { ok: true };
    case 'reveal':
      flags.toggle(flags.revealed, player, switchValue(cmd.on));
      return { ok: true };
    case 'win':
      // a conquest battle is decided by its own victory check (a side with nothing left on the field), which also
      // writes the result the galaxy takes back; a skirmish names the beaten teams at once
      if (world.campaign) destroySpaceEnemies(world, player);
      else for (const team of world.teams) if (team !== player.team && !team.mapSide && !team.defeated) world.checkVictory(team);
      return { ok: true };
  }
  return {};
}

function destroySpaceEnemies(world, player) {
  const isEnemy = owner => !!owner && owner.id >= 0 && owner.team !== player.team;
  for (const squad of world.squads.slice())
    if (!squad.dead && isEnemy(squad.player)) for (const fighter of squad.fighters.slice()) world.kill(fighter, null);
  for (const unit of world.units.slice()) if (!unit.dead && isEnemy(unit.player)) world.kill(unit, null);
}

// after a recount: the lifted players read the unlimited cap and field everything at no population
export function liftSpacePopulationCaps(world) {
  const flags = world.cheatFlags;
  for (const player of world.players)
    if (flags.populationLifted(player)) {
      player.popCap = UNLIMITED_POPULATION;
      player.pop = 0;
    }
}

export function topUpSpaceCredits(world) {
  for (const player of world.cheatFlags.unlimitedCredits) if (player.credits < UNLIMITED_CREDITS) player.credits = UNLIMITED_CREDITS;
}

// ----- land battles -----

function healLandSquad(squad) {
  for (const unit of squad.members) {
    if (!unit || unit.dead) continue;
    unit.health = unit.maxHealth;
    if (unit.maxShield > 0) unit.shield = unit.maxShield;
  }
}

function finishLandBuilds(world, side) {
  for (const list of [world.queues[side].units, world.queues[side].upgrades]) for (const item of list) item.left = 0;
  for (const site of world.sites) if (site.building && site.building.side === side) site.building.left = 0;
}

function researchLandUpgrades(world, side, { isUpgrade, buildsFor }) {
  let granted = 0;
  for (let pass = 0; pass < 10; pass++) {
    let grantedThisPass = 0;
    for (const builder of world.units) {
      if (builder.dead || builder.side !== side || !builder.structure) continue;
      for (const type of buildsFor(builder.type, world.factions[side], world.campaign)) {
        if (!type || !isUpgrade(type) || world.owned[side].has(type.name)) continue;
        world.grant(side, type);
        grantedThisPass++;
      }
    }
    granted += grantedThisPass;
    if (!grantedThisPass) break;
  }
  return granted;
}

export function landCheat(game, side, cmd, selected, tools) {
  const world = game.world;
  if (!world.cheats) return {};
  const flags = CheatFlags.of(world);
  switch (cmd.k) {
    case 'credits':
      world.credits[side] = Math.max(0, Math.min(world.creditCap?.[side] ?? Infinity, world.credits[side] + creditAmount(cmd)));
      return { ok: true };
    case 'unlimited':
      flags.toggle(flags.unlimitedCredits, side, switchValue(cmd.on));
      return { ok: true };
    case 'build':
      if (flags.toggle(flags.instantBuild, side, switchValue(cmd.on))) finishLandBuilds(world, side);
      return { ok: true };
    case 'research':
      return { ok: true, granted: researchLandUpgrades(world, side, tools) };
    case 'spawn': {
      const type = db.type(String(cmd.type || ''));
      if (!type) return {};
      for (let i = spawnCount(cmd); i > 0; i--) {
        world.ready[side].push(type);
        if (world.onReady) world.onReady(side, type);
      }
      return { ok: true };
    }
    case 'heal':
      for (const squad of selected) healLandSquad(squad);
      return { ok: true };
    case 'god':
      for (const squad of selected) {
        if (cmd.on) flags.godUnits.add(squad);
        else flags.godUnits.delete(squad);
      }
      flags.forgetDead();
      return { ok: true };
    case 'godall':
      flags.toggle(flags.godOwners, side, switchValue(cmd.on));
      return { ok: true };
    case 'population':
      setPopulation(flags, 'unlimitedPopulation', flags.population, side, cmd);
      return { ok: true };
    case 'reveal':
      flags.toggle(flags.revealed, side, switchValue(cmd.on));
      return { ok: true };
    case 'win':
      for (const unit of world.units.slice())
        if (!unit.dead && unit.side !== side && unit.side !== world.wild && !world.ally(unit.side, side))
          world.hurt(unit, (unit.health || 0) + (unit.shield || 0) + 1e6, null, 'fixed');
      return { ok: true };
  }
  return {};
}

export function topUpLandCredits(world) {
  for (const side of world.cheatFlags.unlimitedCredits) {
    const cap = world.creditCap?.[side] ?? Infinity;
    if (world.credits[side] < UNLIMITED_CREDITS) world.credits[side] = Math.min(cap, UNLIMITED_CREDITS);
  }
}

// ----- galactic conquest -----

export function galacticCheat(game, faction, cmd, tools) {
  if (!cheatsAllowed(game.setup, !!game.net)) return {};
  const galaxy = game.galaxy,
    player = galaxy.players.find(p => p.faction === faction);
  if (!player) return {};
  const flags = CheatFlags.of(galaxy),
    owner = factionKey(faction);
  switch (cmd.k) {
    case 'credits':
      flags.uncappedCredits.add(owner);
      player.credits = Math.max(0, player.credits + creditAmount(cmd));
      galaxy.budgetCreditChange?.(faction, creditAmount(cmd));
      return { ok: true };
    case 'unlimited':
      if (flags.toggle(flags.unlimitedCredits, owner, switchValue(cmd.on))) flags.uncappedCredits.add(owner);
      return { ok: true };
    case 'build':
      if (flags.toggle(flags.instantBuild, owner, switchValue(cmd.on)))
        for (const planet of galaxy.planets)
          for (const list of Object.values(planet.production)) for (const item of list) if (item.owner === faction) item.left = 0;
      return { ok: true };
    case 'research': {
      const top = player.maxTech ?? player.tech;
      const level = cmd.max ? top : Math.min(top, (player.tech || 0) + 1);
      if (level > (player.tech || 0)) tools.raiseTech(game, faction, level);
      return { ok: true };
    }
    case 'spawn': {
      const type = db.type(String(cmd.type || '')),
        planet = galaxy.planets[cmd.p];
      if (!type || !planet || planet.owner !== faction) return {};
      for (let i = spawnCount(cmd); i > 0; i--) tools.placeStartingForce(planet, faction, type, galaxy.fleets);
      game.mergeFleets();
      for (const fleet of galaxy.fleets) if (!game.fleetViews.has(fleet)) game.fleetView(fleet);
      game.galacticBattleChanged?.();
      return { ok: true };
    }
    case 'population':
      setPopulation(flags, 'unlimitedPopulation', flags.population, owner, cmd);
      return { ok: true };
    case 'galacticpopulation':
      setPopulation(flags, 'unlimitedGalacticPopulation', flags.galacticPopulation, owner, cmd);
      return { ok: true };
    case 'teleport':
      flags.toggle(flags.teleportFleets, owner, switchValue(cmd.on));
      return { ok: true };
    case 'unlockunits':
      flags.toggle(flags.unlockedUnits, owner, switchValue(cmd.on));
      return { ok: true };
    case 'reveal':
      flags.toggle(flags.revealed, owner, switchValue(cmd.on));
      followRevealCheat(game);
      return { ok: true };
    case 'win':
      game.victory?.storyVictory(faction);
      return { ok: true };
  }
  return {};
}

// a battle's owner: the space Player or the land side index
export const battlePopulationLifted = (holder, owner) => !!holder.cheatFlags && holder.cheatFlags.populationLifted(owner);
export const galacticPopulationLifted = (galaxy, owner) =>
  !!galaxy.cheatFlags &&
  (galaxy.cheatFlags.unlimitedGalacticPopulation || galaxy.cheatFlags.galacticPopulation.has(factionKey(owner)));

// a fleet of this owner that is ordered to move goes straight to the destination and arrives on the next galaxy step
export const fleetsTeleport = (galaxy, owner) => !!galaxy.cheatFlags && galaxy.cheatFlags.teleportFleets.has(factionKey(owner));

// Whether a script has greyed out a unit of this galactic player, such as a ship it has no crews for.
export const greyedOut = (galaxy, player, typeName) =>
  !galaxy.cheatFlags?.unlockedUnits.has(factionKey(player?.faction)) &&
  !!player?.disabledTypes?.some(name => factionKey(name) === factionKey(typeName));

export const galacticBuildsInstantly = (galaxy, owner) => !!galaxy.cheatFlags && galaxy.cheatFlags.instantBuild.has(factionKey(owner));

export function galacticCreditCapLifted(galaxy, owner) {
  return !!galaxy.cheatFlags && galaxy.cheatFlags.uncappedCredits.has(factionKey(owner));
}

export function topUpGalacticCredits(galaxy) {
  for (const faction of galaxy.cheatFlags.unlimitedCredits) {
    const player = galaxy.players.find(p => factionKey(p.faction) === faction);
    if (player && player.credits < UNLIMITED_CREDITS) player.credits = UNLIMITED_CREDITS;
  }
}
