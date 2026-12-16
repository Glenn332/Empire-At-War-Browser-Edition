// Both skirmish simulations report to the land host. Store the winning team
// in the surface roster so every player can interpret the same two results.
export class OrbitSkirmish {
  constructor(link) {
    this.link = link;
    this.game = link.game;
    this.surface = null;
    this.space = null;
    this.ended = false;
  }

  spaceDecided(winner) {
    if (!this.link.host || this.space) return;
    const battle = this.link.space;
    const index = battle.world.players.findIndex(player => player.team === winner);
    this.decide('space', this.game.teams[index] ?? -1);
  }

  decide(front, team) {
    if (this.ended || this.game.over || this.link.failed || this[front]) return;
    const link = this.link;
    const game = this.game;
    this[front] = { team };
    if (link.host && game.shooterNet) {
      game.shooterNet.events.push(['front', front, team]);
      // A frozen surface clock cannot reach the next scheduled snapshot.
      game.shooterNet.snapAt = 0;
    }
    if (link.host) game.shooter.sky?.space?.drops?.resolveOrbit(this);
    if (front === 'space' && link.ready) link.space.orbitalWin = this.space;
    if (this.surface && this.space) {
      this.ended = true;
      if (link.inSpace) link.goSurface();
      game.world.winner = this.surface.team;
      game.shooter.endTitle = this.label('Land', this.surface) + ' · ' + this.label('Space', this.space);
      // Clients receive the normal match-end event after the two front results.
      if (link.host) game.end(this.surface.team === game.myTeam);
      return;
    }
    if (this.surface && !link.inSpace && link.ready) link.goSpace();
    if (this.space && link.inSpace) link.goSurface();
    const active = link.inSpace ? link.space : game;
    active.message?.(this.label(front === 'space' ? 'Space' : 'Land', this[front]), team === game.myTeam ? 'good' : 'bad');
  }

  label(title, result) {
    if (!result) return title;
    return title + (result.team === this.game.myTeam ? ' won' : ' lost');
  }
}
