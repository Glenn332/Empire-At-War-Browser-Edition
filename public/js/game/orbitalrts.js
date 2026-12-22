import { OrbitGC } from './orbitgc.js';
import { CompanyFlights, OrbitDrops } from './orbitdrops.js';
import { CELL } from './terrain.js';
import { keysOf, pressed } from './keybinds.js';
import { PlanetaryOverview } from './planetaryoverview.js';
import { PlanetaryFlight } from './planetaryflight.js';
import { quiet } from './orbitlink.js';

export function orbitalSpaceSetup(setup) {
  const { players, teamFactions, credits, popCap, fog, preBuilt, spectate } = setup;
  const battle = setup.campaign?.orbital?.space || {
    mode: 'space',
    mapFile: setup.spaceMap,
    players,
    teamFactions,
    credits,
    popCap,
    fog,
    preBuilt,
    spectate,
    ...(setup.net ? { seed: (setup.seed ^ 0x5bd1e995) >>> 0, cheats: setup.cheats, spectatorNames: setup.spectatorNames } : {})
  };
  // The transports are part of the live space world, so their orders run on its simulation thread.
  return { ...battle, direct: true, spaceWorker: false, orbitalSpace: true, orbitalRTS: true, spaceShooter: false };
}

export class OrbitalRTS {
  constructor(game) {
    this.game = game;
    this.spaceSetup = orbitalSpaceSetup(game.setup);
    this.inSpace = false;
    game.noSave = true;
    if (game.setup.campaign) this.gc = new OrbitGC(this);
    this.companies = new CompanyFlights(this);
    this.key = event => {
      if (this.flight?.active) {
        event.stopImmediatePropagation();
        event.preventDefault();
        if (event.repeat) return;
        this.flight.finish();
        if (pressed(event, 'ORBITAL_MAP')) this.overview.toggle();
        return;
      }
      const current = this.inSpace ? this.space : this.game;
      if (
        !game.begun ||
        game.over ||
        game.invasionVictory ||
        current.menus?.open ||
        current.controlsLocked ||
        event.target?.matches?.('input,textarea,[contenteditable]')
      )
        return;
      const move = event.shiftKey && event.code === 'KeyM' && keysOf('ORBITAL_MAP').includes('KeyM') && pressed(event, 'MOVE');
      const map = !move && pressed(event, 'ORBITAL_MAP');
      const close = this.overview?.open && event.code === 'Escape';
      if (!map && !close && !pressed(event, 'ORBITAL_SWITCH')) {
        if (this.overview?.open) event.stopImmediatePropagation();
        return;
      }
      event.stopImmediatePropagation();
      event.preventDefault();
      if (event.repeat) return;
      if (!this.space) game.say('Space battle unavailable');
      else if (map || close) {
        this.game.keys.clear();
        this.space.ui.keys.clear();
        this.overview.toggle();
      } else this.travel(!this.inSpace);
    };
  }

  open() {
    window.addEventListener('keydown', this.key, true);
    return new Promise(resolve => {
      this.loaded = resolve;
      this.loadSpace(false);
    });
  }

  loadSpace(retry) {
    this.retry = retry;
    const frame = (this.frame = document.createElement('iframe'));
    frame.title = 'Planetary space battle';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;visibility:hidden;z-index:60';
    const webgl = new URLSearchParams(location.search).has('webgl');
    frame.src = location.pathname + '?orbital-space' + (retry ? '&webgl&nowarm' : webgl ? '&webgl' : '');
    this.timer = setTimeout(() => this.fail(new Error('Space battle timed out')), 180000);
    document.body.appendChild(frame);
  }

  join(space, lib) {
    if (this.failed || this.gone) return;
    this.space = space;
    this.world = space.world;
    this.lib = lib;
    space.paused = !this.game.begun || this.game.paused;
    space.noSave = true;
    quiet(space.audio, true);
    this.frame.contentWindow.addEventListener('keydown', this.key, true);
    this.last = this.world.time;
    this.drops = new OrbitDrops(this.dropBattle());
    if (!this.game.lock) this.companies.connect(this.drops);
    clearTimeout(this.timer);
    this.ready = true;
    this.loaded?.();
  }

  startView() {
    if (this.failed) return this.game.say('Space battle unavailable · continuing on land');
    if (!this.game.begun || !this.space || this.started) return;
    this.started = true;
    this.space.paused = this.game.paused;
    const campaign = this.game.setup.campaign?.orbital;
    if (campaign?.from === 'space' || this.gc?.spaceFirst(this.game.me)) this.show(true);
    this.overview = new PlanetaryOverview(this);
  }

  travel(inSpace) {
    this.overview?.close();
    if (!this.space || this.inSpace === inSpace) return;
    if (!document.getElementById('optPlanetaryFlight')?.checked) return this.show(inSpace);
    this.flight ||= new PlanetaryFlight(this);
    this.flight.start(inSpace);
  }

  show(inSpace) {
    this.flight?.cancel();
    this.setView(inSpace);
  }

  setView(inSpace) {
    this.overview?.close();
    if (!this.space || this.inSpace === inSpace) return;
    this.sync();
    this.inSpace = inSpace;
    this.overview?.labels();
    this.game.keys.clear();
    this.space.ui.keys.clear();
    // Showing an iframe under a stationary cursor sends mouseenter over the
    // starting fleet. Wait for the player to move before showing unit details.
    const controls = this.space.ui;
    controls.waitForPointerMove = true;
    controls.mouse.inside = false;
    controls.hover = null;
    controls.bar?.hideInfo();
    controls.bar?.tips.destroy();
    this.frame.contentWindow.orbitalHidden = !inSpace;
    this.frame.style.visibility = inSpace ? 'visible' : 'hidden';
    quiet(this.space.audio, !inSpace);
    quiet(this.game.audio, inSpace);
    if (inSpace) {
      this.space.audio?.unlock?.();
      this.frame.contentWindow.focus();
    } else {
      this.frame.blur();
      window.focus();
    }
  }

  goSurface() {
    this.show(false);
  }

  sync() {
    if (!this.space || !this.game.begun) return;
    this.overview?.update();
    if (this.game.over) {
      this.space.paused = true;
      return;
    }
    if (this.game.lock) {
      this.space.paused = this.game.paused;
      this.space.speed = this.game.speed;
      return;
    }
    const active = this.inSpace ? this.space : this.game;
    const background = this.inSpace ? this.game : this.space;
    background.paused = active.paused;
    background.speed = active.speed;
    const elapsed = this.world.time - this.last;
    this.last = this.world.time;
    if (elapsed > 0) this.drops.step(elapsed);
  }

  get spaceFinished() {
    return !!this.gc?.space || this.orbit !== undefined;
  }

  get landFinished() {
    return !!this.gc?.surface || this.surface !== undefined;
  }

  // Restore simulation positions before the shared turn hashes or executes orders.
  prepareTick() {
    this.space.settle();
    if (this.companies.waiting.length) {
      if (this.companies.waiting.some(job => !job.ready)) return false;
      for (const job of this.companies.waiting.splice(0)) job.run();
    }
    return this.spaceFinished || (this.world.paths.ready() && !this.space.artHeld());
  }

  stepSpace(seconds) {
    if (this.spaceFinished) return;
    this.space.stepPlanetary();
    if (!this.spaceFinished && !this.landFinished) this.drops.step(seconds);
  }

  dropBattle() {
    const mapSide = (this.game.terrain.size - 1) * CELL;
    const { min, max } = this.world;
    const center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
    const scale = (Math.min(max.x - min.x, max.y - min.y) / mapSide) * 0.6;
    const plan = this.game.factions.flatMap((faction, side) => {
      const player = this.world.players.find(candidate => candidate.id === side);
      return player ? [{ player, S: { side }, faction: faction.toUpperCase(), home: player.team.station || center }] : [];
    });
    return {
      mirror: true,
      sharedPlayers: true,
      link: this,
      plan,
      O: center,
      sky: { world: this.game.world, mapSide },
      spaceUnder: (x, y) => ({ x: center.x + (x - mapSide / 2) * scale, y: center.y + (y - mapSide / 2) * scale }),
      drawnOver: unit => ({ x: mapSide / 2 + (unit.x - center.x) / scale, y: mapSide / 2 + (unit.y - center.y) / scale, z: 0 })
    };
  }

  decided(space, won) {
    if (this.gc || this.game.over) return;
    const front = space ? 'orbit' : 'surface';
    if (this[front] !== undefined) return;
    this[front] = won;
    if (this.game.lock) this.drops.resolveOrbit({ surface: this.landFinished, cutOff: () => false });
    if (this.orbit !== undefined && this.surface !== undefined) {
      this.goSurface();
      this.title = 'Land ' + (this.surface ? 'won' : 'lost') + ' · Space ' + (this.orbit ? 'won' : 'lost');
      this.game.end(this.surface);
    } else {
      if (this.inSpace === space) this.show(!space);
      const current = this.inSpace ? this.space : this.game;
      current.message?.((space ? 'Space' : 'Land') + ' battle ' + (won ? 'won' : 'lost'), won ? 'good' : 'bad');
    }
  }

  fail(error) {
    if (this.gone || this.failed || (this.ready && !this.game.lock?.spaceUnavailable)) return;
    this.ready = false;
    this.space = null;
    clearTimeout(this.timer);
    this.frame.remove();
    if (error) console.warn('Planetary space load failed', this.spaceSetup.mapFile, error);
    if (!this.retry && this.gc) {
      this.game.progress('Retrying space battle', 1);
      this.loadSpace(true);
      return;
    }
    this.failed = true;
    this.loaded?.();
    this.companies.connect(null);
    if (this.surface !== undefined) this.game.end(this.surface);
  }

  dispose() {
    this.gone = true;
    this.loaded?.();
    clearTimeout(this.timer);
    window.removeEventListener('keydown', this.key, true);
    this.flight?.dispose();
    this.overview?.dispose();
    this.gc?.dispose();
    quiet(this.game.audio, false);
    this.frame?.remove();
  }
}
