// The commander of a strategy battle in the seat of a craft of an own squadron: the pilot of the Battlefront (spaceshooter.js)
// without its deploy screen, score, hangars and computer directors. The battle runs elsewhere and goes on as it was.
import { Quaternion, Vector3 } from 'three';
import { LOSS_VIEW } from './battlerules.js';
import { ControlScreens } from './controlscreens.js';
import { gameModes } from './gamemodes.js';
import { pressed, keysOf, keyName } from './keybinds.js';
import { SpaceShooter } from './spaceshooter.js';
import { SquadronLink } from './squadronlink.js';
import { SquadronPageLink, pageWorld } from './squadronpage.js';
import { pilotRules } from './squadronpilots.js';
import { ownText } from '../ownlabels.js';

// seconds the view takes from a lost craft to the next, where it goes there at once
const GLIDE = 0.42;
const NEWS_COLOR = '#7cc7ff';
const nothing = () => {};
const no = () => false;
const none = () => null;

// The battle as the pilot has it: the units the player can see, and, where it runs elsewhere, guns and abilities that go
// through the link.
function pilotsWorld({ world, mirror }, rules) {
  const screens = new ControlScreens();
  screens.labels = { ...screens.labels, Flight_Score: 'Kills {kills}' };
  const own = { units: [], controlRules: rules, controlScreens: screens };
  return mirror ? Object.assign(Object.create(world), own) : pageWorld(world, own);
}

export class SquadronShooter extends SpaceShooter {
  constructor(game, rule) {
    super(game);
    this.rule = rule;
    this.world = pilotsWorld(game, pilotRules(rule));
    this.state = 'off';
    this.squad = null;
    this.link = game.mirror ? new SquadronLink(game, this) : new SquadronPageLink(game, this);
    this.loadCockpits().catch(error => console.warn(`Cockpits: ${error.message}`));
    this.loadFlightHud().catch(error => console.warn(`Flight HUD: ${error.message}`));
    this.loadFlightKeys().catch(error => console.warn(`Flight keys: ${error.message}`));
  }

  // The commander's own side of the battle has all of these.
  makeDirector() {
    return {
      hangars: new Map(),
      hangarOf: none,
      playerFlight: none,
      claim: nothing,
      wingmen: nothing,
      sync: nothing,
      step: nothing,
      showCrew: nothing,
      dispose: nothing,
      pilotTurn: craft => craft.turnRate
    };
  }

  makeOverlord() {
    return { on: false, keyPress: no, wheelFly: no, wheelOut: nothing, wheelCommand: no, frame: nothing, drawPull: nothing, dispose: nothing };
  }

  begin() {}

  hook() {}

  unhook() {}

  watch() {}

  async modesFor(part) {
    return (await gameModes()).filter(mode => mode.id === this.rule.mode && mode[part]);
  }

  // (a saved game can have a rule from before there was a choice)
  get lossView() {
    return this.rule.lossView ?? LOSS_VIEW;
  }

  get respawnDelayMs() {
    return this.lossView * 1000;
  }

  get isOn() {
    return this.state !== 'off' && !this.disposed;
  }

  lookAround() {
    const { world } = this.game;
    this.world.units = world.units.filter(unit => !unit.dead && world.viewerSees(unit));
  }

  fly(squad) {
    if (this.flying) return;
    this.squad = squad;
    document.body.classList.add('space-shooter-on', 'squadron-flight');
    this.lookAround();
    this.link.take(squad);
    this.take(squad);
    this.link.took();
  }

  frame(real) {
    if (this.game.over || this.game.endScreen) return this.giveBack();
    this.lookAround();
    super.frame(real);
  }

  // After a loss: the next craft of the squadron.
  openDeploy() {
    const { squad } = this;
    if (squad && !squad.dead && squad.fighters.some(craft => !craft.dead)) {
      this.fly(squad);
      if (this.lossView < GLIDE) this.glide();
    } else {
      this.game.message(ownText('The squadron is lost'), 'bad');
      this.giveBack();
    }
  }

  // The view goes over to the new craft from where it is.
  glide() {
    const { r } = this,
      { camera, cameraOverride: follow } = r,
      from = new Vector3().copy(camera.position),
      looked = new Quaternion().copy(camera.quaternion);
    let gone = 0;
    const move = seconds => {
      follow(seconds);
      gone = Math.min(1, gone + seconds / GLIDE);
      const share = gone * gone * (3 - 2 * gone);
      camera.position.lerpVectors(from, camera.position, share);
      camera.quaternion.slerpQuaternions(looked, camera.quaternion, share);
      if (gone === 1 && r.cameraOverride === move) r.cameraOverride = follow;
    };
    r.cameraOverride = move;
  }

  leave() {
    this.giveBack();
  }

  dispose() {
    super.dispose();
    document.body.classList.remove('squadron-flight');
  }

  // The battle did not let the player have the craft, or took it back.
  refused() {
    this.game.message(ownText('That squadron cannot be flown now'), 'bad');
    this.giveBack();
  }

  // The squadron is the commander's again, and the view is over the place.
  giveBack() {
    if (!this.isOn) return;
    const { squad, game } = this,
      at = this.me && !this.me.dead ? { x: this.me.x, y: this.me.y } : this.lastPos;
    this.link.unshowOwn();
    this.link.release();
    this.link.flush();
    this.release();
    this.stopEngine();
    this.calm(null);
    this.state = 'off';
    this.squad = null;
    this.help = false;
    this.dropView();
    this.flightHud?.showMap();
    document.body.classList.remove('space-shooter-on', 'squadron-flight', 'ss-scene');
    // (the keys that were let go in the craft)
    game.ui.keys.clear();
    this.keys.clear();
    if (at) this.centerOn(at);
    if (squad && !squad.dead) game.ui.select([squad]);
  }

  centerOn({ x, y }) {
    const { rig } = this.r;
    rig.x = x;
    rig.y = y;
    rig.clamp?.();
  }

  keyDown(event) {
    if (!this.isOn) return;
    // (with Shift it is the next hardpoint where the pilot has the usual keys)
    if (!event.shiftKey && !this.typing(event) && !this.game.menus?.open && pressed(event, 'DIRECT_CONTROL')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) this.giveBack();
      return;
    }
    super.keyDown(event);
  }

  knownRows() {
    const key = keyName(keysOf('DIRECT_CONTROL')[0]),
      unused = new Set(['Enter', ...(this.layout?.rows || []).filter(row => row.action === 'Scoreboard').map(row => row.key)]),
      rows = super.knownRows().filter(([known]) => !unused.has(known)),
      group = rows.find(([, , name]) => name)?.[2];
    return [...rows, [ownText('{key} / Enter', { key }), ownText('Give the squadron back'), group]];
  }

  destroyed(name) {
    this.score.kills++;
    this.stats.streak++;
    const at = performance.now();
    this.marks.push({ at, kill: true });
    this.feedAdd(ownText('You destroyed {name}', { name }), NEWS_COLOR);
    this.hitTone('kill');
    this.rumble(0.2, 0.6, 140);
  }
}
