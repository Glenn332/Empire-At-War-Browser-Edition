// The moment before a space battle of a conquest, for the galaxy scripts of mods: On_Battle_Preparing and the object
// Deployment. A script can choose which ships of a fleet begin the battle and where they stand, and hold the battle while
// a screen of its own is open. What it decided goes into the battle's setup (fleetplacing.js). No script that wants to
// know: no wait, and a battle as always.
import { db } from '../gamedata.js';
import { preloadModels } from '../model.js';
import { loadMap } from '../ted.js';
import { arrange, battleUnits, footprint, gatheringPlaces, isNoChoice, ridesFlagship, shipClass, spacePop, splitForCap } from './campaignbattle.js';
import { makeRoom } from './fleetplacing.js';
import { hullOf } from './shiprecords.js';

const EVENT = 'On_Battle_Preparing';
const LONGEST_LOAD_MS = 20000;
const CLASSES = ['Fighter', 'Bomber', 'Transport', 'Corvette', 'Frigate', 'Capital', 'Super'];
// The size of a ship whose model cannot be read, by class: length and beam.
const USUAL_SIZES = [[190, 190], [190, 190], [320, 160], [90, 40], [260, 170], [450, 300], [900, 600]];
const NO_MODEL = 61;

const key = name => String(name || '').toUpperCase();
const finite = value => (Number.isFinite(+value) ? +value : 0);
const listOf = value => (Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : []);
const modelsOf = type => [type, ...type.list('Squadron_Units').map(name => db.type(name))].map(part => part?.str('Space_Model_Name'));
const ridesAlong = unit => !!unit.companyType && ridesFlagship(unit.companyType);

function sizeOf(type) {
  const [length, beam] = footprint(type),
    usual = USUAL_SIZES[shipClass(type)];
  return { length: length > NO_MODEL ? length : usual[0], beam: beam > NO_MODEL ? beam : usual[1] };
}

// How far it is from the defenders' marker to where the attackers arrive.
async function distanceOn(file) {
  const { defend, entry } = gatheringPlaces(await loadMap(file));
  return Math.hypot(entry.x - defend.x, entry.y - defend.y);
}

export class BattlePreparation {
  // scripts: the running galaxy scripts, battle: { p, attacker, defender }, roster(owner): the units of a side as the
  // battle's setup has them, each with the galaxy's record of it.
  constructor(scripts, battle, roster, mapFile) {
    this.scripts = scripts;
    this.battle = battle;
    this.mapFile = mapFile;
    this.holds = [];
    this.choices = new Map();
    this.ships = [];
    this.sides = new Map();
    for (const owner of [battle.attacker, battle.defender]) this.addSide(owner, roster(owner));
    this.loading = true;
  }

  addSide(owner, rows) {
    const units = battleUnits(rows.map(row => ({ ...row.unit, type: db.type(row.unit.type), record: row.record })).filter(unit => unit.type)),
      limit = db.faction(owner)?.num('Space_Tactical_Unit_Cap', 0) || 0,
      begins = new Set(splitForCap(units, limit).field),
      led = units.some(unit => unit.pathfinder);
    this.sides.set(key(owner), { owner, limit });
    for (const unit of units) if (!ridesAlong(unit)) this.ships.push({ unit, owner, begins: begins.has(unit), fixed: led || isNoChoice(unit) });
  }

  // Reads the ships' models, for their sizes, and the map. A battle never waits long for it.
  async load() {
    const types = new Set(this.ships.map(ship => ship.unit.type));
    let timer;
    const late = new Promise((_, fail) => (timer = setTimeout(() => fail(new Error('reading the ships took too long')), LONGEST_LOAD_MS)));
    try {
      const reading = Promise.all([
        preloadModels([...types].flatMap(modelsOf).filter(Boolean)),
        distanceOn(this.mapFile).then(
          distance => (this.distance = distance),
          () => undefined
        )
      ]);
      await Promise.race([reading, late]);
      for (const ship of this.ships) ship.size = sizeOf(ship.unit.type);
    } finally {
      clearTimeout(timer);
    }
  }

  start() {
    this.load()
      .then(() => {
        const { host } = this.scripts,
          { p, attacker, defender } = this.battle;
        this.scripts.tell(EVENT, host.planet(host.game.galaxy.planets[p]), host.player(attacker), host.player(defender));
        this.scripts.deliver();
      })
      .catch(error => console.warn('Before the battle: ' + error.message))
      .finally(() => (this.loading = false));
    return this;
  }

  get ready() {
    return !this.loading && !this.holds.some(({ inst, screen }) => inst.state === 'run' && inst.screens.names().some(name => name.split('\n')[0] === screen));
  }

  // What was decided about one of the galaxy's units, for the battle's setup.
  choiceFor(record) {
    return this.choices.get(record);
  }
  decide(ship, choice) {
    const { record } = ship.unit;
    this.choices.set(record, { ...this.choices.get(record), ...choice });
  }

  shipsOf(player) {
    const owner = key(player?.__faction);
    return this.ships.map((ship, at) => [ship, at + 1]).filter(([ship]) => key(ship.owner) === owner);
  }
  // the ships with these numbers
  numbered(ids) {
    return listOf(ids)
      .map(id => [this.ships[id - 1], id])
      .filter(([ship]) => ship);
  }
}

// The object Deployment of one script. Outside of On_Battle_Preparing and the screens it opened there, it knows no ships.
export function deploymentObject(scripts, inst) {
  const now = () => scripts.preparing;
  const placeOf = entry => ({ x: finite(entry?.X), y: finite(entry?.Y), facing: finite(entry?.Facing) });
  const row = (id, { x, y, facing }) => ({ Id: id, X: Math.round(x), Y: Math.round(y), Facing: Math.round(facing) });
  return {
    __wrap: true,
    __name: 'Deployment',
    Get_Ships: player => {
      const { host } = scripts;
      return (now()?.shipsOf(player) || []).map(([{ unit, begins, fixed, size, owner }, id]) => ({
        Id: id,
        Unit: host.object(unit.record, host.game.galaxy.planets[now().battle.p], owner),
        Type: host.type(unit.type),
        Type_Name: db.t(unit.type.str('Text_ID')) || unit.type.name,
        Name: unit.unitName || '',
        Class: CLASSES[shipClass(unit.type)],
        Population: spacePop(unit.type),
        Hull: hullOf(unit.record),
        Length: Math.round(size.length),
        Beam: Math.round(size.beam),
        Begins: begins,
        Fixed: fixed
      }));
    },
    // 0 when there is no limit
    Get_Population_Limit: player => now()?.sides.get(key(player?.__faction))?.limit ?? 0,
    Get_Distance: () => now()?.distance,
    Get_Usual_Places: ids =>
      arrange(
        (now()?.numbered(ids) || []).map(([ship, id]) => ({ type: ship.unit.type, id })),
        { x: 0, y: 0 },
        0
      ).map(({ u, x, y }) => row(u.id, { x: -y, y: x, facing: 0 })),
    Make_Room: (places, held, limit) => {
      const rows = listOf(places).filter(entry => now()?.ships[entry?.Id - 1]),
        kept = new Set(listOf(held)),
        boxes = rows.map(entry => ({ ...placeOf(entry), ...now().ships[entry.Id - 1].size }));
      return makeRoom(boxes, new Set([...rows.keys()].filter(at => kept.has(rows[at].Id))), finite(limit)).map((box, at) => row(rows[at].Id, box));
    },
    Set_Beginning: (player, ids) => {
      const chosen = new Set(listOf(ids));
      for (const [ship, id] of now()?.shipsOf(player) || []) if (!ship.fixed) now().decide(ship, { begins: chosen.has(id) });
    },
    Set_Places: places => {
      for (const entry of listOf(places)) {
        const ship = now()?.ships[entry?.Id - 1];
        if (ship) now().decide(ship, { place: placeOf(entry) });
      }
    },
    // the battle waits as long as this script shows the screen
    Hold_For: screen => {
      now()?.holds.push({ inst, screen: String(screen) });
    },
    __missing: scripts.host.absent('Deployment')
  };
}

// Whether the battle can start. Asks the scripts once, before it does.
export function battlePrepared(scripts, battle, roster, mapFile) {
  if (!battle.preparing) {
    const asked = scripts.running.some(inst => inst.state === 'run' && scripts.host.vm.read(inst.env, EVENT));
    battle.preparing = asked ? (scripts.preparing = new BattlePreparation(scripts, battle, roster, mapFile)).start() : { ready: true, choiceFor: () => undefined };
  }
  if (!battle.preparing.ready) return false;
  scripts.preparing = null;
  return true;
}
