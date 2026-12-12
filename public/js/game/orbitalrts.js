import { OrbitGC } from './orbitgc.js';
import { OrbitDrops } from './orbitdrops.js';
import { CELL } from './terrain.js';
import { db } from '../gamedata.js';
import { keysOf, pressed } from './keybinds.js';
import { PlanetaryOverview } from './planetaryoverview.js';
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
    spectate
  };
  // The transports are part of the live space world, so their orders run on its simulation thread.
  return { ...battle, direct: true, spaceWorker: false, orbitalSpace: true, orbitalRTS: true, spaceShooter: false };
}

export class OrbitalRTS {
  constructor(game) {
    this.game = game;
    this.spaceSetup = orbitalSpaceSetup(game.setup);
    this.inSpace = false;
    this.pending = [];
    this.loading = new Map();
    game.noSave = true;
    if (game.setup.campaign) this.gc = new OrbitGC(this);
    game.world.orbitalLaunch = transport => this.launch(transport);
    this.key = event => {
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
      } else this.show(!this.inSpace);
    };
  }

  open() {
    const frame = (this.frame = document.createElement('iframe'));
    frame.title = 'Planetary space battle';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;visibility:hidden;z-index:60';
    frame.src = location.pathname + '?orbital-space' + (new URLSearchParams(location.search).has('webgl') ? '&webgl' : '');
    document.body.appendChild(frame);
    window.addEventListener('keydown', this.key, true);
    return new Promise(resolve => {
      this.loaded = resolve;
      this.timer = setTimeout(() => this.fail(), 180000);
    });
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
    for (const transport of this.pending.splice(0)) this.launch(transport);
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

  show(inSpace) {
    this.overview?.close();
    if (!this.space || this.inSpace === inSpace) return;
    this.sync();
    this.inSpace = inSpace;
    this.overview?.labels();
    this.game.keys.clear();
    this.space.ui.keys.clear();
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
    const active = this.inSpace ? this.space : this.game;
    const background = this.inSpace ? this.game : this.space;
    background.paused = active.paused;
    background.speed = active.speed;
    const elapsed = this.world.time - this.last;
    this.last = this.world.time;
    if (elapsed > 0) this.drops.step(elapsed);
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

  recallPending(side) {
    for (const transport of this.game.world.transports) {
      if (transport.side !== side || !transport.inOrbit) continue;
      transport.recalled = true;
      transport.inOrbit = false;
      transport.craft.dead = true;
    }
  }

  launch(transport) {
    if (this.failed || this.gc?.space || (this.gc && transport.side !== this.gc.attacker)) return;
    transport.inOrbit = true;
    transport.holder.visible = false;
    if (!this.drops) return this.pending.push(transport);
    const flight = { side: transport.side, o: transport };
    const land = () => this.arrive(transport);
    const lost = () => {
      transport.craft.dead = true;
      transport.inOrbit = false;
      if (transport.side === this.game.me && !transport.recalled) this.game.say('Reinforcement transport lost in orbit');
    };
    const plan = this.drops.battle.plan.find(entry => entry.S.side === transport.side);
    const type = plan && this.drops.craftFor(db.type(transport.typeName), plan.faction);
    const craft = type && this.drops.spaceType(type);
    if (!craft) return queueMicrotask(land);
    const send = () => {
      if (!transport.inOrbit) return;
      if (this.gc?.space) return land();
      if (!this.gone && !this.drops.send(flight, transport.typeName, transport.hold, { land, lost })) land();
    };
    if (!this.loading.has(craft)) this.loading.set(craft, this.space.fetchArt([craft], false, false));
    this.loading.get(craft).then(send, land);
  }

  arrive(transport) {
    if (this.gone || !transport.inOrbit) return;
    transport.inOrbit = false;
    transport.hold = 0;
    transport.holder.visible = true;
    this.game.world.units.push(transport.craft);
    this.game.world.squads.push(transport.craft.squad);
  }

  decided(space, won) {
    if (this.gc || this.game.over) return;
    const front = space ? 'orbit' : 'surface';
    if (this[front] !== undefined) return;
    this[front] = won;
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

  fail() {
    if (this.gone || this.ready || this.failed) return;
    this.space = null;
    this.failed = true;
    clearTimeout(this.timer);
    this.frame.remove();
    this.loaded?.();
    for (const transport of this.pending.splice(0)) this.arrive(transport);
    if (this.surface !== undefined) this.game.end(this.surface);
  }

  dispose() {
    this.gone = true;
    this.loaded?.();
    clearTimeout(this.timer);
    window.removeEventListener('keydown', this.key, true);
    this.overview?.dispose();
    this.gc?.dispose();
    quiet(this.game.audio, false);
    this.frame?.remove();
  }
}
