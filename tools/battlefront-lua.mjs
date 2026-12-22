// The shipped Battlefront rules for a test: its Lua scripts in a small battle around the given soldier's battle
// (shooter) or fleet director.
import { serveMods } from './front-rules.mjs';

export async function battlefrontModes({ shooter, director, sides = 2 }) {
  serveMods();
  const { ScriptHost } = await import('../public/js/game/scripts.js');
  const { ModeHost } = await import('../public/js/game/modehost.js');
  const { withControlRules } = await import('../public/js/game/gamemodes.js');
  const { ForceRules } = await import('../public/js/game/forcerules.js');
  const { ControlScreens } = await import('../public/js/game/controlscreens.js');
  const land = !!shooter,
    battle = land ? shooter.world : director.w,
    setup = {};
  setup.modes = await withControlRules(setup);
  const { ControlRules } = await import('../public/js/game/controlrules.js');
  battle.controlScreens ||= new ControlScreens();
  battle.controlRules ||= new ControlRules();
  const rules = (battle.forceRules = await ForceRules.of(setup));
  const players = land
    ? (battle.sidePlayers = Array.from({ length: sides }, (_, id) => ({ id, team: { id, players: [] }, factionName: 'SIDE' + id, faction: { name: 'SIDE' + id }, upgrades: new Set() })))
    : battle.players;
  const world = {
    units: [], squads: [], players, teams: players.map(player => player.team), viewer: players[0], reveals: [], projectiles: [], onEvent() {},
    forceRules: rules, controlScreens: battle.controlScreens, controlRules: battle.controlRules, ...(land ? { w: battle } : {}),
    get time() {
      return battle.time;
    }
  };
  const game = { land, world, map: {}, setup, human: players[0], ais: [], ...(land ? { shooter } : { spaceShooter: { director } }) };
  const host = await ScriptHost.create(game);
  host.modes = await ModeHost.create(host, setup);
  // the scripts only give orders here: their tickets and defeats belong to other tests
  for (const inst of host.modes.running) host.start(inst);
  if (land) shooter.game.scripts = { host };
  else director.game.scripts = host;
  const clean = () => {
    if (host.errors.size) throw new Error([...host.errors].join('\n'));
  };
  clean();
  return { host, modes: host.modes, players, clean };
}
