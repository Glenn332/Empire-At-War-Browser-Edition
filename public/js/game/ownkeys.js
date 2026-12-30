// The keys of a mode whose work its battle script does (the actions Own_1 to Own_4 of <Flight_Keys>): the script hears of
// one in On_Flight_Key, at once or after it was held for the seconds its Hold asks for. The page of a player who joined
// tells the host, where the script runs.
import { OWN_ACTIONS } from './flightkeys.js';

export class OwnKeys {
  constructor(shooter) {
    this.shooter = shooter;
    this.held = null; // the key that is held now, for how long, and whether the script has heard of it
  }

  holdOf(name) {
    return this.shooter.flightKeys?.holds.get(name) || 0;
  }

  press(name) {
    this.held = { name, seconds: 0, isDone: !this.holdOf(name) };
    if (this.held.isDone) this.tell(name);
  }

  // Every frame a craft is flown.
  step(seconds) {
    const { held } = this;
    if (!held) return;
    if (!this.shooter.keys.has(held.name)) {
      this.held = null;
      return;
    }
    if (held.isDone) return;
    held.seconds += seconds;
    if (held.seconds < this.holdOf(held.name)) return;
    held.isDone = true;
    this.tell(held.name);
  }

  // How far a key that has to be held is, for a HUD.
  state() {
    const { held } = this;
    return held && !held.isDone ? { Action: held.name, Share: Math.min(1, held.seconds / this.holdOf(held.name)) } : undefined;
  }

  tell(name) {
    const { game, world } = this.shooter;
    if (world.tellKey) world.tellKey(name);
    else hearKey(game, game.human, name, 0);
  }
}

const APART = 0.25; // seconds of the battle between two keys of one player

// The same from the page of a player who joined (peer), whose pilot this page keeps: only while that one flies, and not
// more often than a hand presses keys.
export function hearPeerKey(game, pilot, player, name, peer) {
  const now = game.world.time;
  if (!pilot?.me || pilot.me.dead || now - (pilot.keyAt ?? -Infinity) < APART) return;
  pilot.keyAt = now;
  hearKey(game, player, name, peer);
}

// person: 0 for the one whose page runs the battle, or the number of a page that joined.
export function hearKey(game, player, name, person) {
  if (OWN_ACTIONS.includes(name)) game.scripts?.modes?.flightKey?.(player, name, person);
}
