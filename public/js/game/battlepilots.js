// Strategy battles in space whose fighters and bombers fly as the computer pilots of a mode do (combatpilots.js), where a
// mod has <Computer_Pilots> in its <Battle_Rules>. Orders stay as they are: a pilot only decides how its craft fights. It
// runs where the battle runs, and only from what the battle knows, so a recorded one plays back alike.
import { Crews } from './crews.js';

const LEVELS = { easy: 'EASY', medium: 'NORMAL', normal: 'NORMAL', hard: 'HARD', hardcore: 'HARDCORE' };
const HARDER = ['easy', 'medium', 'hard'];
const USUAL = 'medium';
const HEIGHT = 520; // how far above and below the plane of the battle they go in a fight
const LOOK_AGAIN = 5; // seconds until the difficulty of a player is asked again

const difficultyOf = player => String(player.difficulty || USUAL).toLowerCase();

// Pilots of people fly as well as the best of the computer players.
function hardestOf(players) {
  const found = players.filter(player => !player.human && player.difficulty).map(difficultyOf);
  return found.sort((one, other) => HARDER.indexOf(other) - HARDER.indexOf(one))[0] || USUAL;
}

export async function addBattlePilots(world) {
  const file = world.battleRules?.computerPilots;
  if (!file) return;
  const [{ loadPilotLevels }, { CombatPilots }] = await Promise.all([import('./pilotlevels.js'), import('./combatpilots.js')]),
    levels = await loadPilotLevels({ name: 'the battle', computerPilots: file });
  if (levels) world.battlePilots = new (battlePilots(CombatPilots))(world, levels);
}

const battlePilots = CombatPilots =>
  class BattlePilots extends CombatPilots {
    constructor(world, levels) {
      super({ world, me: null, crews: new Crews(), lastBy: new WeakMap(), flightLimits: { z: HEIGHT / 0.6 } }, levels);
      this.levelsNow = new Map();
      this.askAt = -Infinity;
      this.hook();
    }

    // A squadron somebody steers, and one nobody commands, flies as it always does.
    levelOf(craft) {
      const { player, squad } = craft;
      if (!(player?.id >= 0) || squad?.direct || squad?.noAI) return undefined;
      const { world } = this;
      if (world.time >= this.askAt) {
        this.askAt = world.time + LOOK_AGAIN;
        this.levelsNow.clear();
      }
      if (!this.levelsNow.has(player)) this.levelsNow.set(player, this.levels.get(LEVELS[player.human ? hardestOf(world.players) : difficultyOf(player)] || LEVELS[USUAL]));
      return this.levelsNow.get(player);
    }

    choiceFor() {
      return undefined;
    }

    hook() {
      const { world, shooter } = this,
        { damage, launch } = world;
      world.evade = (craft, top) => (this.flies(craft) ? this.steer(craft, top) : null);
      world.holdShot = (craft, weapon, target) => !craft.pilot && this.flies(craft) && this.holdsShot(craft, weapon, target);
      world.leadShare = (craft, target) => this.leadShare(craft, target);
      world.aimError = (craft, target, proj) => this.aimError(craft, target, proj);
      world.damage = (target, amount, options) => {
        if (target.isFighter && options?.from?.isFighter) shooter.lastBy.set(target, options.from);
        return damage.call(world, target, amount, options);
      };
      world.launch = (proj, craft, target, ...rest) => {
        const result = launch.call(world, proj, craft, target, ...rest);
        if (result && craft?.isFighter && !craft.pilot) this.fired(craft, proj, target);
        return result;
      };
    }
  };
