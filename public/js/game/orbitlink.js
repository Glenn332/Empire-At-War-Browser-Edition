// Orbital Battlefront: the land Battlefront and the space Battlefront fought at the same time, each the mode it
// always is. The space battle is the space game itself, with its Space Battlefront, loaded in a frame over the land
// battle; both run all the time, and the player is in one of them at a time. This is the link between the two:
//  - the frame: started with the land battle's two factions, on a space map of the same planet when there is one
//  - the switch: the land deploy screen's start choice opens the space battle (its own deploy screen, hangar and
//    controls); from the space deploy screen a button comes back to the surface
//  - only the battle on screen is drawn and heard; the other keeps fighting
// The ships seen over the battlefield are the frame's own, copied (see skymirror.js); a fighter can fly between
// the two battles (see orbitcraft.js), each side moves its squadrons between them (see orbitair.js), and a drop
// ship ride starts in the space battle (see orbitride.js).

import { OrbitCraft, landTypeOf } from './orbitcraft.js';
import { db } from '../gamedata.js';
import { OrbitAir } from './orbitair.js';
import { OrbitRide } from './orbitride.js';
import { OrbitEntry } from './orbitentry.js';
import { OrbitCockpit } from './orbitcockpit.js';
import { OrbitMaps } from './orbitmaps.js';
import { OrbitDogfight } from './orbitdogfight.js';
import { OrbitGC } from './orbitgc.js';
import { CompanyFlights } from './orbitdrops.js';
import * as THREE from 'three';
import { heightAt } from './terrain.js';

// Whether a land battle is an Orbital Battlefront: a galactic conquest battle is when the galaxy made it one (see
// galactic.js orbitalWanted), any other land battle by the option or the page's address.
export const orbitalWanted = setup =>
  !!setup?.orbital || (!setup?.campaign && new URLSearchParams(location.search).has('orbital'));

// Multiplayer skirmishes and campaigns carry a separate space channel.
// The host runs both battles and handles transfers between them.
export const orbitalPlayable = game => !game.shooterNet || !!game.setup?.orbitalNet;

// the eye's height over the ground (world units) up to which the battlefield's fog stays as the map has it; higher
// up (a craft from space flies well over the land battle's own fliers) the fog moves out with it, so the battle
// below looks from up there as it does from that height
const FOG = { clear: 1000 };

// how long the space battle may take to load before the link gives up (ms), and how often it looks (ms)
const LOAD = { wait: 180000, every: 250 };

const CSS = `
.orbit-frame { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; z-index: 60; visibility: hidden; }
.orbit-frame.shown { visibility: visible; }
.orbit-frame.watched { visibility: visible; pointer-events: none; }
`;

const BUTTON_CSS = `
.orbit-back { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 100000; padding: 9px 22px;
  font: 600 13px Bahnschrift, "DIN Alternate", Rajdhani, "Segoe UI", system-ui, sans-serif; letter-spacing: 0.16em;
  text-transform: uppercase; color: #eef3f8; background: rgba(6,10,16,0.72); border: 1px solid rgba(255,255,255,0.28);
  cursor: pointer; }
.orbit-back:hover { background: rgba(40,70,100,0.8); }
`;

// a game's sound off (its own volume kept to come back to) or back on
export const quiet = (audio, off) => {
  if (!audio?.setMasterVolume) return;
  if (off && audio.savedMaster == null) {
    audio.savedMaster = audio.masterVolume;
    audio.setMasterVolume(0);
  } else if (!off) audio.restoreMaster?.();
};

// Restore the whole attacking fleet, including transports, before fighting orbit separately.
export function standaloneSpace(setup) {
  const orbital = setup.campaign?.orbital;
  if (!orbital?.fleet || setup.net || setup.shooterNet) return null;
  const { space, fleet } = orbital;
  const campaign = space.campaign;
  return {
    ...space,
    direct: false,
    orbitalRTS: false,
    orbitalSpace: false,
    campaign: { ...campaign, attacker: { ...campaign.attacker, units: fleet } }
  };
}

export class OrbitLink {
  constructor(shooter) {
    this.shooter = shooter;
    this.game = shooter.game;
    this.inSpace = false;
    this.failed = false;
    this.frameEl = null;
    this.space = null;
    this.craft = new OrbitCraft(this);
    this.air = new OrbitAir(this);
    this.ride = new OrbitRide(this);
    this.entry = new OrbitEntry(this);
    this.cockpit = new OrbitCockpit(this);
    this.maps = new OrbitMaps(this);
    this.dogfight = new OrbitDogfight(this);
    // (a galactic conquest battle: the two decided together, see orbitgc.js)
    this.gc = shooter.game.setup.campaign?.orbital ? new OrbitGC(this) : null;
    if (this.gc && this.host) this.companies = new CompanyFlights(this);
    this.watching = false;
    this.colors = new Map();
    // the craft flown down from the space battle keep its colours
    shooter.world.colorOver = (side, type) => (type?.orbitSpace ? this.colorOf(side) : null);
    // (in multiplayer the host's craft from space are made on the other pages too: their land type, as the host made it)
    this.game.netType = name => {
      const m = /^(.*)_Over_Land$/i.exec(String(name || ''));
      if (m) landTypeOf(db.type(m[1]));
    };
    this.game.fogLift = () => {
      const cam = this.game.camera,
        T = shooter.world?.terrain;
      return cam && T ? Math.max(1, (cam.position.z - heightAt(T, cam.position.x, cam.position.y)) / FOG.clear) : 1;
    };
    if (this.gc && !this.game.shooterNet && !this.game.setup.net) {
      this.spaceReady = new Promise(resolve => {
        this.loaded = resolve;
      });
    }
    this.open();
  }

  // whether this page runs what passes between the two battles (alone, or the multiplayer host)
  get host() {
    return !this.game.shooterNet || this.game.shooterNet.role === 'host';
  }

  // the space game in its frame, once it is up with its Space Battlefront
  get ready() {
    return !!this.space?.spaceShooter;
  }

  // the space battle's World (for the copy drawn over the battlefield)
  get world() {
    return this.ready ? this.space.world : null;
  }

  // the space map's file, once the space game is up
  get mapFile() {
    return this.space?.setup?.mapFile || null;
  }

  open() {
    if (!document.getElementById('orbit-link-css')) {
      const style = document.createElement('style');
      style.id = 'orbit-link-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    const factions = this.game.factions,
      me = this.shooter.me,
      planet = String(this.game.map?.planet || this.game.setup?.map || '').replace(/\.TED$/i, ''),
      q = new URLSearchParams({ mode: 'space', faction: factions[me] || '', enemy: factions[me ? 0 : 1] || '' });
    q.set('autostart', '');
    q.set('spaceshooter', '');
    // (the renderer the land battle was asked for, the same for both)
    if (new URLSearchParams(location.search).has('webgl')) q.set('webgl', '');
    // the planet's own space map, when the install has one (the space game falls back to its usual map)
    if (planet) q.set('map', planet);
    // (a galactic conquest battle: the campaign's own space battle, its fleets and station, handed to the frame
    // as it starts, see main.js)
    const setup = this.game.setup;
    this.spaceSetup = setup.campaign?.orbital?.space || (setup.spaceMap ? {
      mode: 'space', mapFile: setup.spaceMap, direct: true, spaceShooter: true,
      players: setup.players, teamFactions: setup.teamFactions, credits: setup.credits, popCap: setup.popCap, fog: false,
      ...(setup.orbitalNet ? { seed: setup.seed, craftScale: setup.craftScale, spaceWorker: false } : {})
    } : null);
    const frame = document.createElement('iframe');
    frame.className = 'orbit-frame';
    frame.src = this.spaceSetup ? `${location.pathname}?orbital-space` : `${location.pathname}?${q.toString().replace(/=(&|$)/g, '$1')}`;
    if (this.retry) frame.src += '&webgl&nowarm';
    else if (this.spaceSetup && q.has('webgl')) frame.src += '&webgl';
    frame.setAttribute('allow', 'autoplay; fullscreen; pointer-lock');
    document.body.appendChild(frame);
    this.frameEl = frame;
    if (this.spaceReady) {
      this.timer = setTimeout(() => this.fail(new Error('Space battle timed out')), LOAD.wait);
      return;
    }
    const started = performance.now(),
      look = () => {
        if (this.gone) return;
        const win = frame.contentWindow;
        try {
          // hidden until the player goes up: not drawn, not heard
          if (win) win.orbitalHidden = !this.inSpace;
          const game = win?.game;
          if (game?.spaceShooter && game.world) return this.joined(game);
        } catch {}
        if (performance.now() - started > LOAD.wait) {
          this.failed = true;
          console.warn('orbital battlefront: the space battle did not load');
          return;
        }
        setTimeout(look, LOAD.every);
      };
    look();
  }

  fail(error) {
    if (this.gone || this.failed) return;
    clearTimeout(this.timer);
    this.frameEl.remove();
    this.space = null;
    console.warn('Planetary Battlefront space load failed', this.spaceSetup.mapFile, error);
    if (!this.retry) {
      this.retry = true;
      this.game.progress('Retrying space battle', 1);
      this.open();
      return;
    }
    this.failed = true;
    this.loaded();
  }

  joined(space) {
    this.space = space;
    this.maps.join(space);
    space.spaceShooter.orbitLink = this;
    // Late arrivals update the surface roster. Use it for space ownership as well.
    if (this.game.setup.orbitalNet && !this.game.setup.campaign) space.setup.players = this.game.setup.players;
    // (held until the land battle is past its loading screen: the two start together)
    if (!this.game.begun && this.host) space.paused = true;
    this.muteSpace(true);
    this.backButton();
    if (!this.lib) this.reachModules();
    clearTimeout(this.timer);
    this.loaded?.();
    if (this.gc?.surface && !this.gc.space) this.goSpace();
  }

  // The space game's own data, orders, troop bay, models and lights, for what the land battle puts into its battle (drop ships and
  // their riders, see orbitdrops.js and orbitride.js): its modules are its own copies, so they are loaded in its
  // frame and handed over.
  reachModules() {
    const doc = this.frameEl.contentDocument,
      script = doc.createElement('script');
    script.type = 'module';
    script.src = new URL('./orbitspace.js', import.meta.url).href;
    doc.head.appendChild(script);
  }

  // Available after the space frame loads orbitspace.js.
  get lib() {
    return (this.ready && this.frameEl?.contentWindow?.orbitalSpace) || null;
  }

  // A land side's colour in the space battle (its player of the same faction there), or null.
  colorOf(side) {
    if (this.colors.has(side)) return this.colors.get(side);
    const faction = String(this.game.factions?.[side] ?? '').toUpperCase(),
      p = faction && this.ready ? this.space.world.players.find(p => p.id >= 0 && String(p.factionName || '').toUpperCase() === faction) : null,
      c = p?.color ? new THREE.Color(p.color.r, p.color.g, p.color.b) : null;
    if (this.ready) this.colors.set(side, c);
    return c;
  }

  // the space game's sound off while the player is on the surface, and the land game's while in space
  muteSpace(muted) {
    quiet(this.space?.audio, muted);
    quiet(this.game.audio, !muted);
  }

  // "Surface battle" on the space deploy screen
  backButton() {
    const doc = this.frameEl.contentDocument;
    if (!doc) return;
    const style = doc.createElement('style');
    style.textContent = BUTTON_CSS;
    doc.head.appendChild(style);
    const button = doc.createElement('button');
    button.className = 'orbit-back';
    button.textContent = 'Surface battle';
    button.title = 'Back to the land battle on the planet below';
    button.style.display = 'none';
    button.onclick = () => this.goSurface();
    doc.body.appendChild(button);
    this.backEl = button;
  }

  // Up to the space battle: its own deploy screen comes up (or wherever the player left it).
  goSpace(keepPointer = false) {
    if (!this.ready || this.inSpace || this.gc?.space) return false;
    const shooter = this.shooter;
    if (this.gc?.surface) {
      shooter.waves.endRoom();
      this.ride.end();
    }
    this.inSpace = true;
    this.maps.close(false);
    shooter.panel.style.display = 'none';
    shooter.hud.style.visibility = 'hidden';
    // (the battle's opening card, if the player went up before it was over: it is over)
    if (shooter.introAt && shooter.introEl) {
      shooter.introUntil = Math.min(shooter.introUntil || 0, performance.now());
      shooter.introEl.style.display = 'none';
    }
    if (!keepPointer && document.pointerLockElement) document.exitPointerLock?.();
    this.space.spaceShooter.updatePointerLock();
    this.frameEl.contentWindow.orbitalHidden = false;
    this.frameEl.classList.add('shown');
    this.muteSpace(false);
    this.frameEl.focus();
    this.frameEl.contentWindow.focus();
    return true;
  }

  // Whether the space battle is what is on screen (the player in it, or riding through it from the land battle).
  get spaceShown() {
    return this.inSpace || this.watching;
  }

  // The space battle on screen while the land battle keeps the player's keys and mouse (riding a drop ship through
  // it, see orbitride.js), or back to the land battle.
  watchSpace(on) {
    if (this.watching === on || !this.frameEl) return;
    this.watching = on;
    this.frameEl.contentWindow.orbitalHidden = !on;
    this.frameEl.classList.toggle('watched', on);
    this.muteSpace(!on);
    window.focus();
  }

  // Back down to the land battle's deploy screen.
  goSurface() {
    if (!this.inSpace || (this.gc?.surface && !this.gc.ended)) return;
    const win = this.frameEl.contentWindow;
    const space = this.space.spaceShooter;
    if (this.shooter.state !== 'alive') space.unlockPointer();
    this.inSpace = false;
    space.updatePointerLock();
    this.maps.close(false);
    this.frameEl.blur();
    win.orbitalHidden = true;
    this.frameEl.classList.remove('shown');
    this.muteSpace(true);
    this.shooter.hud.style.visibility = '';
    window.focus();
  }

  // each land frame: the back button shows on the space deploy screen only, and a fighter may change battles
  frame() {
    const now = performance.now(),
      dt = Math.min(0.1, (now - (this.at || now)) / 1000);
    this.at = now;
    // (both battles' maps, the space one waiting while it loads)
    this.maps.frame();
    if (this.companies && !this.transfersReady) {
      const sky = this.shooter.sky?.space;
      if ((sky?.drops && this.lib) || this.failed || sky?.failed || this.gc.space) {
        this.transfersReady = true;
        this.companies.connect(sky?.drops || null);
        this.shooter.waves.launchPending();
      }
    }
    if (!this.ready || !this.backEl) return;
    this.syncPause();
    // (a fighter flown between the battles: every player's own, the host making the change in both battles for
    // the others, see orbitcraft.js; the squadrons sent down: the host's battles)
    if (!this.gc?.surface && !this.gc?.space) {
      this.craft.frame(dt);
      if (this.host) this.air.frame();
    }
    this.ride.frame(dt);
    this.entry.frame();
    this.cockpit.frame(dt);
    const atDeploy = this.inSpace && !this.gc?.surface && this.space.spaceShooter.state === 'deploy';
    this.backEl.style.display = atDeploy ? '' : 'none';
  }

  // The two battles pause together: as the one the player is in does (its menu, its briefing before the start),
  // so does the other.
  syncPause() {
    // (a multiplayer battle does not pause: its space battle only waits for the land battle to start)
    if (this.game.shooterNet) {
      if (this.space.paused && this.game.begun) this.space.paused = false;
      return;
    }
    const lead = this.inSpace ? this.space : this.game,
      other = this.inSpace ? this.game : this.space,
      held = !!lead.paused || !this.game.begun;
    if (!!other.paused !== held) other.paused = held;
  }

  dispose() {
    this.gone = true;
    clearTimeout(this.timer);
    this.loaded?.();
    this.craft.dispose();
    this.air.dispose();
    this.ride.dispose();
    this.entry.dispose();
    this.cockpit.dispose();
    this.maps.dispose();
    this.dogfight.dispose();
    this.gc?.dispose();
    if (this.shooter.world?.colorOver) this.shooter.world.colorOver = null;
    if (this.game.fogLift) this.game.fogLift = null;
    if (this.game.netType) this.game.netType = null;
    if (this.ready) {
      this.space.spaceShooter.unlockPointer();
      this.space.spaceShooter.orbitLink = null;
    }
    if (!this.game.setup.campaign) this.game.setup.orbitalNet?.session.close();
    this.frameEl?.remove();
    this.frameEl = null;
    this.space = null;
  }
}
