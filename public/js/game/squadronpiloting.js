// A strategy battle whose commander can fly the own squadrons, where a mod has <Squadron_Piloting> in its <Battle_Rules>:
// the key for direct control puts them in the first living craft of the squadron they selected, and gives it back. The rest
// loads with the first use. What the battle itself does about it is in squadronpilots.js.
import { battleRulesFor } from './gamemodes.js';
import { ownText } from '../ownlabels.js';

// The other pages of a multiplayer battle in space know from its setup whether the host's mods let them fly.
export async function tellPiloting(setup) {
  if (setup.mode !== 'space' || setup.spaceShooter) return;
  const squadronPiloting = (await battleRulesFor('space'))?.squadronPiloting;
  // (a saved game can have what counted when it was saved)
  if (squadronPiloting || setup.hostRules?.squadronPiloting) setup.hostRules = { ...setup.hostRules, squadronPiloting };
}

const ruleOf = ({ setup }) => (setup?.battleRules || setup?.hostRules)?.squadronPiloting || null;

const canFly = (entity, player) => entity.isSquad && !entity.dead && entity.player === player && !entity.hyper && entity.fighters.some(craft => !craft.dead && craft.isFighter && !craft.hyper);

// Answers whether the key was for this, so it does nothing else.
export function pilotSquadron(game, selection) {
  const rule = ruleOf(game);
  // (one that runs in step with other pages by itself has no place for a pilot, and Planetary has its own way)
  if (!rule || (!game.mirror && (game.lock || game.planetaryHost)) || game.spaceShooter || game.observer || game.spectator || game.over) return false;
  const squad = selection.find(entity => canFly(entity, game.human));
  if (!squad) {
    if (globalThis.directControl && selection.length) return false;
    game.message(ownText('Select one of your starfighter squadrons to fly it'), 'bad');
    return true;
  }
  game.squadronPiloting ||= new SquadronPiloting(game, rule);
  game.squadronPiloting.fly(squad);
  return true;
}

class SquadronPiloting {
  constructor(game, rule) {
    this.game = game;
    this.rule = rule;
    this.shooter = null;
    this.isLoading = false;
    this.isDisposed = false;
  }

  async fly(squad) {
    if (this.isLoading) return;
    if (!this.shooter) {
      this.isLoading = true;
      try {
        const { SquadronShooter } = await import('./squadronshooter.js');
        if (!this.isDisposed) this.shooter = new SquadronShooter(this.game, this.rule);
      } finally {
        this.isLoading = false;
      }
    }
    if (!this.isDisposed && !this.game.over && canFly(squad, this.game.human)) this.shooter.fly(squad);
  }

  get isOn() {
    return !!this.shooter?.isOn;
  }

  // The craft the player sits in, or null.
  get craft() {
    return this.shooter?.flying ? this.shooter.me : null;
  }

  beforeMirror(real) {
    this.shooter?.link.step(real);
  }

  afterMirror(real) {
    if (this.isOn) this.shooter.link.afterMirror(real * (this.game.paused ? 0 : this.game.speed || 1));
  }

  frame(real) {
    if (!this.isOn) return;
    if (!this.game.mirror) this.shooter.link.step(real);
    this.shooter.frame(real);
  }

  overlay(pen) {
    return this.isOn && this.shooter.overlay(pen);
  }

  hear(news) {
    this.shooter?.link.hear(news);
  }

  dispose() {
    this.isDisposed = true;
    this.shooter?.dispose();
    this.shooter = null;
  }
}
