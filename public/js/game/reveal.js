// Lifts the fog of war on this page. The AI log and the reveal cheat both ask for it: the fog comes back once neither
// does, and a game that shows everything for a reason of its own (a beaten player who watches on) is left alone.
const reasonsByHolder = new WeakMap();

const isGalaxy = game => !!(game.galaxy && game.zoomOut);

function show(game, on) {
  if (isGalaxy(game)) {
    game.galaxy.observer = on;
    return;
  }
  game.reveal = on;
  if (game.lookAt) {
    game.hudTimer = 0;
    return;
  }
  const { world } = game;
  if (!world || world.reveal === undefined) return;
  world.reveal = on;
  world.updateVisibility();
}

const shown = game => !!(isGalaxy(game) ? game.galaxy.observer : game.lookAt ? game.reveal : game.reveal || game.world?.reveal);

export function reveal(game, on, reason) {
  const holder = game && (isGalaxy(game) ? game.galaxy : game);
  if (!holder) return;
  let reasons = reasonsByHolder.get(holder);
  if (on) {
    if (!reasons?.size) {
      if (shown(game)) return;
      reasonsByHolder.set(holder, (reasons = new Set()));
      show(game, true);
    }
    reasons.add(reason);
  } else if (reasons?.delete(reason) && !reasons.size && !game.observer && !game.spectator) show(game, false);
}

// the switch of the player on this page: the galactic faction, the land side or the space player
export function revealCheatOn(game) {
  if (isGalaxy(game)) return !!game.galaxy.cheatFlags?.revealed.has(String(game.localFaction ?? game.me ?? '').toUpperCase());
  return !!game.world?.cheatFlags?.revealed.has(game.lookAt ? game.me : game.human);
}

export const followRevealCheat = game => reveal(game, revealCheatOn(game), 'cheat');
