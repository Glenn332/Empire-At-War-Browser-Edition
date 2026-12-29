// Holds the running game of a room and sets its speed, the way its host would.
const BATTLE_SPEEDS = [0.5, 1, 2, 4],
  CLOSE_ENOUGH = 0.05;

// What the players are in: the battle a campaign is fighting, else the game itself. None while it loads.
function playedNow(match) {
  const game = match?.game(),
    battle = game?.mpBattles?.current?.frame;
  return (battle ? battle.contentWindow?.game : game) ?? null;
}

const lockOf = game => game.lock ?? game.net?.lock;

export class GameClock {
  constructor(room) {
    this.room = room;
    this.held = null;
    this.sped = null;
  }

  game() {
    const game = playedNow(this.room.match);
    if (!game || game.over || lockOf(game)?.started === false) throw new Error('No game is running right now.');
    return game;
  }

  pause(on) {
    const game = this.game();
    if (!!game.paused === on) return false;
    const lock = lockOf(game);
    if (lock) lock.togglePause();
    else game.togglePause();
    this.held = on ? game : null;
    return true;
  }

  // Returns the speed set: the one of the game's own steps that was asked for.
  speed(wanted) {
    const game = this.game(),
      offered = game.speeds ?? BATTLE_SPEEDS,
      speed = offered.find(step => Math.abs(step - wanted) < CLOSE_ENOUGH);
    if (speed === undefined) throw new Error(`This game runs at speed ${offered.map(step => +step.toFixed(2)).join(', ')}.`);
    game.setSpeed(speed);
    this.sped = game;
    return speed;
  }

  // Nobody is left who could: what an admin held goes on, at its normal speed.
  release() {
    const game = playedNow(this.room.match);
    if (game && !game.over) {
      if (this.held === game && game.paused) this.pause(false);
      if (this.sped === game) game.setSpeed(1);
    }
    this.held = this.sped = null;
  }
}
