// The Lua rules of Planetary for a test: loads the shipped script into a small battle and lets any number of test
// battles be decided by it, one after the other.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Lets the game read the shipped mods, and any extra files a test brings.
export function serveMods(files = new Map()) {
  const before = globalThis.fetch;
  globalThis.fetch = async (input, ...rest) => {
    const path = String(input);
    if (path.startsWith('file:')) return new Response(readFileSync(fileURLToPath(path)));
    if (path.startsWith('api/find?q=')) {
      const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i'),
        own = [...files.keys()].filter(name => pattern.test(name));
      const found = await before?.(input, ...rest).then(response => (response.ok ? response.json() : [])).catch(() => []);
      return new Response(JSON.stringify([...own, ...(found || [])]));
    }
    const own = files.get(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]).replace(/\//g, '\\').toUpperCase());
    if (own !== undefined) return new Response(own);
    return Promise.resolve(before?.(input, ...rest)).catch(() => null).then(response => response || new Response(null, { status: 404 }));
  };
}

export async function frontRules({ id = 'PLANETARY', files } = {}) {
  serveMods(files);
  const { ScriptHost } = await import('../public/js/game/scripts.js');
  const { ModeHost } = await import('../public/js/game/modehost.js');
  let current = null;
  const sidePlayers = [0, 1, 2, 3].map(side => ({ id: side, team: { id: side, players: [] }, factionName: 'SIDE' + side, faction: { name: 'SIDE' + side }, upgrades: new Set() }));
  const world = {
    time: 0, units: [], squads: [], players: sidePlayers, teams: sidePlayers.map(player => player.team),
    viewer: sidePlayers[0], reveals: [], projectiles: [], onEvent() {}, w: { sidePlayers }
  };
  const game = {
    land: true, world, map: {}, setup: {}, human: sidePlayers[0], ais: [],
    get fronts() {
      return current?.fronts;
    }
  };
  const host = (game.scripts = await ScriptHost.create(game));
  const modes = (host.modes = await ModeHost.create(host, { modes: [{ id }] }));
  if (!modes) throw new Error([...host.errors].join('\n') || 'the mode did not start');
  // Gives a test battle these rules. Its players are the sides of the land battle.
  return battle => {
    battle.scripts = {
      host: {
        modes: {
          frontDecided(front, side) {
            const count = battle.teams.length;
            world.w.sidePlayers = sidePlayers.slice(0, count);
            const teams = new Map(battle.teams.map(id => [id, { id, players: [] }]));
            battle.teams.forEach((id, side) => { sidePlayers[side].team = teams.get(id); });
            const outer = current;
            current = battle;
            modes.frontDecided(front, side);
            current = outer;
            if (host.errors.size) throw new Error([...host.errors].join('\n'));
          }
        }
      }
    };
    return battle;
  };
}
