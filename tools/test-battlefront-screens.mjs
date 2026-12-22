// The HUD and deploy screens of a battle fought as one of the units: what Battlefront's script says on them, what any
// mode with Direct_Control can set, and how the host's page passes it on.
import assert from 'node:assert/strict';
import { battlefrontModes } from './battlefront-lua.mjs';
import { serveMods } from './front-rules.mjs';
import { ControlScreens, ScreenSender, deployObject, controlHudFunctions, takeScreens } from '../public/js/game/controlscreens.js';

const begin = ({ modes }) => modes.tell('On_Battle_Start');

const land = async () => {
  const said = [];
  const world = { time: 1, team: [0, 1], beaten: new Set(), points: [], transports: [], units: [], controlScreens: new ControlScreens() };
  const shooter = {
    world, tickets: [100, 100], ticketStart: 100, finalStand: false, game: {},
    standing: () => 5, arriving: () => false, grantTickets() {}, spend() {},
    announceTo: (...line) => said.push(line)
  };
  const battle = await battlefrontModes({ shooter });
  begin(battle);
  return { ...battle, world, shooter, said, screens: world.controlScreens };
};

// the shipped words on land
{
  const { screens, clean } = await land();
  clean();
  assert.equal(screens.label('Reinforcements'), 'Tickets');
  assert.equal(screens.label('Amount', { amount: 12 }), '12 tickets');
  assert.equal(screens.label('No_Reinforcements'), 'No tickets left');
  assert.equal(screens.label('Killed_By', { name: 'a $& trooper' }), 'Killed by a $& trooper');
  assert.equal(screens.label('Objective'), 'Conquest - capture and hold the command posts');
  assert.equal(screens.describe('scout', 'Soldier'), 'Scout - long rifle with a zoom scope');
  assert.equal(screens.describe('unknown', 'Soldier'), 'Infantry');
  assert.deepEqual(screens.sectionsOf(['Soldier', 'Vehicle', 'Hero']).map(([key]) => key), ['SOLDIER', 'VEHICLE', 'HERO']);
  assert.equal(screens.tips.length, 8);
  assert.equal(screens.tip(1, 1500), 'Tip: Heroes unlock every 1500 points - captures and kills both count.');
  for (let i = 0; i < 20; i++) assert.ok(!screens.tip(i, 0).includes('{points}'));
}

// a team hears once that it runs low, and so do the others
{
  const { modes, world, shooter, said, clean } = await land();
  const pass = () => {
    world.time += 2;
    modes.update();
    clean();
  };
  pass();
  assert.equal(said.length, 0);
  shooter.tickets[1] = 20;
  pass();
  pass();
  assert.deepEqual(said, [
    [1, 'Our reinforcements are running low', 'bad', ''],
    [0, 'Enemy reinforcements are running low', 'good', '']
  ]);
  // before anyone has tickets nothing is low
  const early = await land();
  early.shooter.tickets = null;
  early.world.time = 5;
  early.modes.update();
  early.clean();
  assert.equal(early.said.length, 0);
}

// the shipped words in space
{
  const team = id => ({ id, players: [] });
  const players = [0, 1].map(id => ({ id, team: team(id), factionName: 'SIDE' + id, faction: { name: 'SIDE' + id }, upgrades: new Set() }));
  const w = { time: 0, players, units: [], controlScreens: new ControlScreens() };
  const director = { w, game: {}, started: new Map(), reserve: () => 9, grant() {}, flying: () => 1, fleetValue: () => 0 };
  const battle = await battlefrontModes({ director }),
    { clean, host } = battle;
  begin(battle);
  clean();
  const screens = host.world.controlScreens;
  assert.equal(screens.label('Mode_Name'), 'Battlefront');
  assert.equal(screens.label('Ready'), 'Press Enter or Launch');
  assert.equal(screens.label('Empty').split('\n').length, 2);
  assert.deepEqual(screens.sectionsOf(['Fighter', 'Hangar', 'Gunner']), [['HANGAR', 'Hangar'], ['FIGHTER', 'Fighters'], ['GUNNER', 'Gunner seats']]);
  assert.equal(screens.tip(6, 0), 'Tip: leaving the battle area starts a 10 second countdown.');
}

// what a mod can set, and what it is told when it asks for something that is not there
{
  serveMods();
  const screens = new ControlScreens(),
    scripts = { land: true, world: { w: { controlScreens: screens } }, game: {}, absent: () => undefined },
    Deploy = deployObject(scripts),
    HUD = controlHudFunctions(scripts);
  assert.equal(screens.label('Reinforcements'), 'Reinforcements');
  assert.ok(screens.offers('FIGHTER'));
  Deploy.Set_Sections([['Fighter', 'Interceptors']]);
  assert.ok(screens.offers('FIGHTER') && !screens.offers('BOMBER'));
  HUD.Show_Part('radar', false);
  assert.ok(!screens.shows('Radar') && screens.shows('Weapon'));
  const version = screens.version;
  HUD.Show_Part('Radar', false);
  HUD.Set_Label('Mode_Name', '');
  assert.throws(() => HUD.Show_Part('Moon', false), /Moon is no part of the HUD/);
  assert.throws(() => Deploy.Set_Label('Moon', 'x'), /Moon is no label/);
  assert.throws(() => Deploy.Set_Sections([['Moon', 'x']]), /Moon is no section/);
  assert.ok(screens.version <= version + 1);

  // the other players see the same: everything when they join, then what changes
  const sent = [],
    sender = new ScreenSender(screens, (peer, message) => sent.push([peer, JSON.parse(JSON.stringify(message))]));
  screens.hud = [{ kind: 'text', id: 'a', text: 'Wave 1', x: 0, y: 0 }];
  sender.join(4);
  sender.step([4]);
  assert.equal(sent.length, 1);
  Deploy.Set_Label('Title', 'Choose');
  sender.step([4]);
  sender.step([4]);
  sender.announce([4], 1, 'Hold on', 'bad', '');
  assert.equal(sent.length, 3);
  const other = new ControlScreens(),
    shown = [],
    lines = [],
    game = { world: { controlScreens: other }, modeHud: elements => shown.push(elements) },
    page = { announceTo: (...line) => lines.push(line) };
  for (const [, message] of sent) assert.ok(takeScreens(game, page, message));
  assert.equal(other.label('Title'), 'Choose');
  assert.ok(!other.offers('BOMBER') && !other.shows('Radar'));
  assert.equal(shown[0][0].text, 'Wave 1');
  assert.deepEqual(lines, [[1, 'Hold on', 'bad', '']]);
  assert.ok(!takeScreens(game, page, { k: 'sh-you' }));
  for (const odd of [{ L: 5, T: 'x', S: [3, null], K: null, H: ['Moon', {}] }, { L: { Title: { a: 1 } }, T: [{}], H: 7 }]) other.takeNet(odd);
  assert.ok(other.shows('Radar'));
}
console.log('battlefront screens ok');
