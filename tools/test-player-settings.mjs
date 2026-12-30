// What a mode of a mod can leave to each player: a page of settings for the pause menu that its scripts read by player,
// and what its deploy screen and rules can say about craft: bars, notes, turrets, missiles that only come back at a ship
// and pilots who are still loading.
import assert from 'node:assert/strict';

const kept = new Map();
globalThis.localStorage = { getItem: name => kept.get(name) ?? null, setItem: (name, value) => void kept.set(name, value) };
const { readGameModes, modeSetup, settingsOf, settingText, settingValue, storeSetting } = await import('../public/js/game/gamemodes.js');
const { playerValue, personalValues, readTold, settingReader } = await import('../public/js/game/settingsview.js');
const { controlObject, ControlRules, RULES } = await import('../public/js/game/controlrules.js');
const { CraftOffers, rowOf } = await import('../public/js/game/craftoffers.js');
const { AutoTurrets } = await import('../public/js/game/autoturrets.js');
const { RepairShips } = await import('../public/js/game/repairships.js');
const { SpaceShooter } = await import('../public/js/game/spaceshooter.js');
const { db } = await import('../public/js/gamedata.js');

// ---- pages ----
const PAGE = `<Tweaks_Page Name="Flying" Shared="Mine" Pause_Menu="Yes"><Group Name="All">
  <Setting Name="Stick" Type="Slider" Default="100" Min="50" Max="200" Scope="Personal" />
  <Setting Name="Ring" Type="Toggle" Default="Yes" Scope="Personal" />
  <Setting Name="Sky" Type="Choice" Choices="Full, Half, None" Default="Half" />
  <Setting Name="Record" Type="Info" Text="None yet" />
</Group></Tweaks_Page>`;
const modes = readGameModes(`<Game_Modes>${['A', 'B'].map(name => `<Game_Mode Name="${name}"><Direct_Control>Yes</Direct_Control>${PAGE}</Game_Mode>`).join('')}
  <Game_Mode Name="C"><Tweaks_Page Name="Rules"><Group><Setting Name="Stick" Type="Slider" Default="3" /></Group></Tweaks_Page></Game_Mode></Game_Modes>`);
const [mode, twin, other] = modes;
assert.deepEqual([mode.pages[0].inPause, other.pages[0].inPause], [true, false]);
const [stick, ring, sky] = settingsOf(mode);
assert.equal(settingsOf(mode).length, 3, 'a line that only tells something is no setting');
assert.deepEqual([sky.initial, sky.minimum, sky.maximum, settingText(sky, 3)], [2, 1, 3, 'None']);
assert.deepEqual(modeSetup(mode).settings, { Sky: 2 }, 'personal settings are no part of the battle');
storeSetting(stick, 150);
assert.deepEqual([settingValue(settingsOf(twin)[0]), settingValue(settingsOf(other)[0])], [150, 3], 'a shared page has one set of values');

// ---- on the page of a player ----
const read = settingReader(mode, { modes: [{ id: 'A', settings: { Sky: 3 } }] });
assert.deepEqual([read('Stick'), read('Ring'), read('Sky'), read('Nothing')], [150, true, 3, undefined]);
storeSetting(stick, 60);
assert.equal(read('Stick'), 60, 'as it is now');

// ---- in the script of the battle ----
const human = { id: 0 },
  joined = { id: 1 },
  computer = { id: 2 };
const told = readTold(JSON.parse(JSON.stringify({ ...personalValues([mode]), 'SHARED-MINE/Stick': 9999, junk: {}, more: 'x' })));
assert.deepEqual(told, { 'SHARED-MINE/Stick': 9999, 'SHARED-MINE/Ring': true });
assert.deepEqual([readTold(null), readTold('x')], [{}, {}]);
const game = { human, setup: {}, spaceShooter: { net: { toldSettings: new Map([[1, told]]) } } };
assert.deepEqual([human, joined, computer].map(player => playerValue(game, player, stick)), [60, 200, 100], 'held to the range of the row');
assert.equal(playerValue(game, joined, ring), true);
game.spaceShooter.net.toldByPeer = new Map([[3, { 'SHARED-MINE/Stick': 70 }]]);
assert.deepEqual([0, 3, 4].map(person => playerValue(game, human, stick, person)), [60, 70, 100], 'of each person who shares a player');
assert.equal(playerValue({ ...game, setup: { net: {} } }, human, stick), 100, 'the same on every page where each runs the scripts');

// ---- pilots who are still loading ----
const scripts = { absent: () => () => undefined, game: { setup: { shooterNet: { role: 'host' }, players: [{ human: true, peer: 0, peers: [3] }, { human: true, peer: 1 }, { human: false }] } } };
const loading = () => controlObject(scripts).Get_Loading_Players();
assert.equal(loading(), 2, 'before the battle has a pilot');
scripts.game.spaceShooter = { net: { peers: new Set([1]), gone: new Set() } };
assert.equal(loading(), 1);
scripts.game.spaceShooter.net.gone.add(3);
assert.equal(loading(), 0, 'nobody waits for who left');
scripts.game = { setup: { players: [{ human: true, peer: 0 }] } };
assert.equal(loading(), 0);

// ---- what a script says about craft ----
const type = { name: 'Dart', str: () => '', val: () => '', sub: () => [], list: () => [], num: () => 0 },
  shot = { name: 'Bolt', str: name => (name === 'Damage_Type' ? 'Ion' : ''), list: () => [] };
db.type = name => ({ Dart: type, Bolt: shot })[name];
db.t = () => '';
db.constants = { num: (name, standard) => standard };
const row = { Type: 'Dart', Notes: { 1: 'Auto-turret' }, Bars: { Speed: 7, Hull: 0.4, Junk: 'x' }, Turret: { Shot: 'Missing Bolt', Range: 500, Delay: 2, Damage: 9 } };
const offerOf = one => {
  const offers = new CraftOffers({});
  offers.set(type, [one]);
  return offers.of(type)[0];
};
const offer = offerOf(row);
assert.deepEqual([offer.notes, offer.bars, offer.turret.Range], [['Auto-turret'], { Speed: 1, Hull: 0.4 }, 500]);
const copy = offerOf(JSON.parse(JSON.stringify(rowOf(offer))));
assert.deepEqual([copy.notes, copy.bars], [offer.notes, offer.bars], 'the pages of joined players get them too');
const plain = offerOf({ Type: 'Dart' });
assert.deepEqual([plain.notes, plain.bars, plain.turret], [[], {}, null]);

// ---- facts by the numbers of the mode ----
const { craftFacts } = await import('../public/js/game/craftfacts.js');
const numbers = { Hull: 70, Shield: 35, Speed: 180, Missiles: 6, Missile_Shot: 'Bolt' };
const facts = craftFacts(type, numbers);
assert.deepEqual([facts.hull, facts.shield, facts.speed, facts.weapon.Most], [70, 35, 180, 6]);
assert.equal(craftFacts(type).weapon, undefined, 'the facts of its game stay as they are');
assert.equal(craftFacts(type, { ...numbers, Missiles: 0 }).weapon, undefined);

// ---- turrets ----
const team = {},
  foes = {};
const unit = (x, side, more) => ({ x, y: 0, z: 0, type, isMobile: true, isFighter: true, player: { id: side === team ? 0 : 1, team: side }, ...more });
const me = unit(0, team),
  near = unit(300, foes),
  hidden = unit(100, foes, { cloaked: true }),
  world = { time: 10, units: [me, unit(50, team), hidden, unit(400, foes), near, unit(900, foes)], fired: [], launch(...shotData) { this.fired.push(shotData); }, viewerSees: () => false };
const shooter = { world, me, kind: 'fighter', state: 'fly', control: {}, game: { human: me.player } };
shooter.offers = new CraftOffers(shooter);
const turrets = new AutoTurrets(shooter);
turrets.step();
assert.equal(world.fired.length, 0, 'nothing without an offer that has one');
shooter.offers.set(team, [row]);
turrets.step();
turrets.step();
assert.equal(world.fired.length, 1);
assert.deepEqual([world.fired[0][0], world.fired[0][2], world.fired[0][9].damage], [shot, near, 9]);
world.time += 2;
shooter.net = { role: 'client' };
turrets.step();
assert.equal(world.fired.length, 1, 'the page of a joined player leaves it to the host');
const guest = unit(890, team);
shooter.net = { role: 'host', remote: new Map([[1, { me: guest }]]) };
turrets.step();
assert.deepEqual(world.fired.slice(1).map(([, by]) => by), [me, guest]);

// ---- missiles that do not come back in flight ----
assert.deepEqual(RULES.Missile_Reload, [1, 0, 20]);
const control = new ControlRules();
const ship = { id: 9, x: 0, y: 0, player: me.player };
const torpedo = { proj: { name: 'Proton_Torpedo', str: () => '' } };
const pilot = { controlRules: control, control: control.values, gun2: [torpedo], game: { human: me.player, world: { units: [ship], squads: [] } } };
pilot.repairShips = new RepairShips(pilot);
const word = () => SpaceShooter.prototype.emptyWord.call(pilot);
assert.deepEqual([pilot.repairShips.canRearm, word()], [false, 'Reloading']);
control.set('Missile_Reload', 0);
pilot.control = control.values;
assert.equal(word(), 'Empty');
control.setRepairs(9, { Weapon: 1, Missile: 2 });
assert.deepEqual([pilot.repairShips.canRearm, word()], [true, 'Empty: rearm at your hangar ship']);
const back = () => pilot.repairShips.missilesFrom(control.repairs.get(9));
assert.equal(back(), 1);
pilot.gun2 = [{ proj: { name: 'Concussion', str: () => 'missile' } }];
assert.equal(back(), 2, 'missiles have a number of their own');
control.setRepairs(9, { Weapon: 1 });
assert.equal(back(), 1);
ship.dead = true;
assert.equal(pilot.repairShips.canRearm, false);

// ---- how the stick answers ----
const turn = (stickLiking, push) => SpaceShooter.prototype.stickShare.call({ liking: { stick: stickLiking } }, push);
assert.deepEqual([turn(1, -0.25), turn(2, 0.25), turn(0.5, -0.5), turn(2, 1)], [-0.25, 0.5, -0.25, 1]);

// ---- how much shaking and flashes are left ----
{
  const { FlightHud, NO_LIKING } = await import('../public/js/game/flighthud.js'),
    { FlightEffects } = await import('../public/js/game/flighteffects.js'),
    { FlightScenes } = await import('../public/js/game/flightscene.js');
  const shooter = {
      liking: { ...NO_LIKING },
      r: {
        camera: {
          turned: 0,
          rotateX(by) {
            this.turned = Math.abs(by);
          },
          rotateY() {}
        }
      }
    },
    set = FlightHud.prototype.handling.call({ shooter });
  const looks = () => {
    shooter.r.camera.turned = 0;
    const lit = [],
      craft = { speed: 0, heading: 0 },
      add = (...row) => lit.push(row.length > 8 ? row[7] : row[7]);
    FlightEffects.prototype.gunFlash.call(
      { effects: { Gun_Flash: { size: 2 } }, flown: craft, shooter, tintOf: () => [1, 1, 1] },
      { from: craft, age: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, def: { name: 'BOLT' } },
      1,
      { add },
      { add }
    );
    FlightScenes.prototype.shake.call({ jolt: { at: 0, strength: 1 }, shooter }, 0.05);
    return [...lit.map(value => +value.toFixed(3)), +shooter.r.camera.turned.toFixed(3)];
  };
  const usual = looks();
  assert.ok(usual.every(value => value > 0));
  set.Set_Flashes(0.5);
  set.Set_Shake(0);
  assert.deepEqual(looks(), [...usual.slice(0, -1).map(value => +(value / 2).toFixed(3)), 0]);
  set.Set_Flashes(7);
  set.Set_Shake('x');
  assert.deepEqual([shooter.liking.flashes, shooter.liking.shake], [1, 1], 'never more than usual');
}
// ---- what a row says, and one that goes further than the setting of the game it changes ----
const tipped = readGameModes('<Game_Modes><Game_Mode Name="T"><Tweaks_Page Name="P"><Group><Setting Name="A" Type="Slider" Tip="What it does." /><Setting Name="B" Type="Toggle" /></Group></Tweaks_Page></Game_Mode></Game_Modes>')[0];
assert.deepEqual(settingsOf(tipped).map(setting => setting.tip), ['What it does.', '']);
const { widenInput } = await import('../public/js/game/menus.js');
const input = { type: 'range', min: '30', max: '250', step: '5', value: '30', dataset: { kept: '25' } };
widenInput(input, { min: 40, max: 200, step: 10 });
assert.deepEqual([input.min, input.value], ['30', '30'], 'left alone by a row that asks for less');
widenInput(input, { min: 25, max: 300, step: 5 });
assert.deepEqual([input.min, input.max, input.step, input.value], [25, 300, 5, '25'], 'and it has what was stored again');
console.log('player settings ok');
