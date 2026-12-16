const key = s => String(s || '').toUpperCase();

export function panelSide(game, owner, player = null) {
  const human = game.isHuman ? game.isHuman(owner) : player?.ai === null || key(owner) === key(game.me);
  if (!human) return 'ai';
  if (key(owner) !== key(game.localFaction ?? game.me)) return 'remote';
  // co-op players can share a faction: the panel opens only for the one whose order brought the hero there
  const by = game.actingPid ?? game.panelPid;
  return game.setup?.net && by !== undefined && by !== game.localPid ? 'remote' : 'local';
}

// What a human's ability panel offered, so a networked pick can only take a row the game itself
// rolled: prices, chances and respawn times come from here, never from the command.
export function offerPanel(game, kind, actor, planet, offer = {}) {
  (game.panelOffers ||= new Map()).set(actor.record || actor, { kind, planet, owner: actor.owner, ...offer });
}
export function panelOffer(game, record, kind, planet) {
  const o = game.panelOffers?.get(record);
  return o && o.kind === kind && o.planet === planet ? o : null;
}
export function closeOffer(game, record) {
  game.panelOffers?.delete(record);
}
