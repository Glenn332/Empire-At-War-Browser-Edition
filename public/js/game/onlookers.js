// A battle that runs on one machine for everyone in it: the host sends what it shows and plays to the other players.
// The world itself has one viewer, the player at this machine. This adds one pair of eyes for every other side a
// person plays, so what the fog hides is decided for each side, and says with every effect and sound which sides it
// is for (World.audience, added to the message in spacebattlehooks.js and read in spacemirror.js).

export class Onlookers {
  constructor(world) {
    this.world = world;
    this.views = [];
    this.refresh();
  }

  // One view for every side with people on it, other than the viewer's own. People can join and leave as it goes on.
  refresh() {
    const { world } = this,
      known = new Map(this.views.map(view => [view.team, view]));
    this.views = [];
    for (const player of world.players)
      if (player.human && player.id >= 0 && player.team !== world.viewer?.team && !this.views.some(view => view.team === player.team))
        this.views.push({ cells: null, points: new Map(), ...known.get(player.team), team: player.team, player });
  }

  // Sets who the next effects and sounds are for: the sides for which `shows` holds. True when that is anyone.
  choose(own, shows) {
    const { world } = this;
    let bits = own && world.viewer ? world.viewer.bit : 0;
    for (const view of this.views) if (shows(view)) bits |= view.player.bit;
    world.audience = bits;
    return bits !== 0;
  }

  has(player) {
    return !!player?.human && this.views.some(view => view.team === player.team);
  }
}

// Whether something marked for `audience` (World.audience) is for this player. Without a mark it is for everyone.
export function isFor(audience, player) {
  if (audience === undefined || audience === null || !player) return true;
  return typeof audience === 'number' ? (audience & player.bit) !== 0 : audience.player === player.id;
}
