import { OrbitMapControls } from './orbitmapcontrols.js';
import { loadMapPreview } from '../ted.js';
import { ownText } from '../ownlabels.js';

// Planetary deployment and the in-game overview share the live map painters.

// how often the maps are drawn (ms)
const EVERY = 100;

const LAND_CSS = `
.sh-deploy:not(.orbit-choose) .orbit-space, .orbit-choose .sh-side { display: none; }
.orbit-choose .sh-frame { width: fit-content; }
.orbit-choose .sh-mapbox { width: min(41vw, 61vh, calc(475px * var(--eaw-k, 1))); }
.orbit-choose .sh-mapbox:has(:enabled) { cursor: pointer; }
.orbit-choose .sh-mapbox:has(:disabled) { opacity: .6; }
.orbit-choose .sh-mapbox:has(:disabled) canvas { cursor: wait; }
.orbit-choose .sh-mapbox:has(:enabled):is(:hover,:focus-within) .sh-mapwrap { box-shadow: 0 0 0 2px var(--sh-text); }
.orbit-choose .sh-mapbox:has(:enabled):is(:hover,:focus-within) button { color: var(--sh-text); }
.orbit-choose button.orbit-maplabel { display: block; border: 0; background: none; padding: 0; cursor: inherit; }
.sh-deploy:not(.orbit-choose) button.orbit-maplabel { display: none; }
.orbit-maplabel { margin: 0 0 8px; font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .2em; text-transform: uppercase; color: var(--sh-dim); }
.sh-bigmap.orbit-two { z-index: 65; pointer-events: auto; user-select: none; }
.sh-bigmap.orbit-two .sh-panel { max-height: 98vh; overflow-y: auto; }
.orbit-map-status { height: 2.6em; margin-top: 8px; font: 600 calc(13px * var(--eaw-k, 1))/1.3 var(--sh-ui); color: var(--sh-text); overflow-wrap: anywhere; }
.orbit-maps canvas { touch-action: none; }
.sh-bigmap .orbit-maps { display: flex; gap: 24px; }
.sh-bigmap .orbit-maps > div { width: min(56vh, 43vw); }
.sh-bigmap .orbit-maps canvas { width: 100%; height: auto; flex: none; }
.orbit-maps > div { display: flex; flex-direction: column; }
.orbit-maps .sh-tickets { flex: 1; align-items: center; position: static; transform: none; justify-content: center; flex-wrap: wrap; min-height: calc(22px * var(--eaw-k, 1) + 10px); }
.orbit-maps .sh-tickets span { gap: 8px; padding-inline: 10px; white-space: normal; overflow-wrap: anywhere; min-width: 0; }
`;

const label = (doc, text) => {
  const d = doc.createElement('div');
  d.className = 'orbit-maplabel';
  d.textContent = text;
  return d;
};

export class OrbitMaps {
  constructor(link) {
    this.link = link;
    this.at = 0;
    this.loadBackground(link.game, 'surface');
    if (!document.getElementById('orbit-maps-css')) {
      const style = document.createElement('style');
      style.id = 'orbit-maps-css';
      style.textContent = LAND_CSS;
      document.head.appendChild(style);
    }
  }

  async loadBackground(game, battle) {
    const file = game.setup.mapFile;
    if (!file) return;
    const image = await loadMapPreview(file).catch(() => null);
    if (!image || this.disposed) return;
    if (battle === 'surface') this.surface = image;
    else game.spaceShooter.orbitBackground = image;
  }

  join(space) {
    this.loadBackground(space, 'space');
    space.spaceShooter.toggleOrbitMap = () => {
      if (!this.link.inSpace) return;
      this.toggle();
    };
  }

  get open() {
    return this.shooter.bigMap?.style.display === 'flex';
  }

  toggle() {
    if (this.open) return this.close();
    this.bigMap();
    this.shooter.bigMap.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock();
    this.shooter.fire = this.shooter.zoom = false;
    this.shooter.keys.clear();
    if (this.link.inSpace) {
      const space = this.link.space.spaceShooter;
      space.keys.clear();
      space.mouse.l = space.mouse.r = false;
    }
    this.at = 0;
  }

  close(lock = true) {
    this.shooter.bigMap.style.display = 'none';
    this.landControls?.reset();
    this.spaceControls?.reset();
    if (!lock) return;
    if (this.link.inSpace) {
      const space = this.link.space.spaceShooter;
      this.link.frameEl.contentWindow.focus();
      if (['fly', 'foot', 'gun'].includes(space.state)) space.lockPointer();
    } else if (this.shooter.state === 'alive' || this.shooter.waves?.inRoom()) this.shooter.lock();
  }

  get shooter() {
    return this.link.shooter;
  }

  frame() {
    const now = performance.now();
    if (now < this.at) return;
    this.at = now + EVERY;
    const L = this.link,
      sh = this.shooter;
    if (this.choosing && !L.inSpace && sh.panel?.style.display === 'flex')
      this.drawSpace(this.deployCv, this.deploySpaceControls);
    if (sh.bigMap && sh.bigMap.style.display !== 'none') {
      this.bigMap();
      this.updateTickets();
      sh.drawMap(sh.bigCv, this.landControls);
      this.landControls.paint();
      this.drawSpace(this.bigCv, this.spaceControls);
      this.spaceControls.paint();
    }
  }

  resetDeployment() {
    clearTimeout(this.pendingPick);
    this.surfaceSelected = false;
  }

  updateDeployment(surfaceAvailable) {
    const shooter = this.shooter;
    const combined = shooter.spaceOffered();
    if (!combined && !this.deployCv) return;
    if (!this.deployCv) this.buildDeployment();
    if (!surfaceAvailable) this.surfaceSelected = false;
    this.choosing = combined && !this.surfaceSelected;
    shooter.panel.classList.toggle('orbit-choose', this.choosing);
    this.back.style.display = combined && !this.choosing ? '' : 'none';
    this.surfaceButton.disabled = !surfaceAvailable || !this.choosing;
    this.spaceButton.disabled = !this.link.ready || shooter.world.time < shooter.readyAt;
    this.surfaceHint.textContent = !this.choosing ? ownText('Click a spawn point · Double-click a unit to take control')
      : surfaceAvailable ? ownText('Select surface · Double-click a unit to take control') : ownText('No surface units available');
    this.spaceHint.textContent = !this.link.ready ? ownText('Loading space battle')
      : this.spaceButton.disabled ? ownText('Waiting to respawn') : ownText('Select space · Double-click a unit to take control');
    if (this.choosing) shooter.sub.textContent = ownText('Choose a battle');
  }

  buildDeployment() {
    const shooter = this.shooter;
    this.back = document.createElement('button');
    this.back.className = 'sh-btn';
    this.back.textContent = ownText('Back');
    this.back.onclick = () => shooter.openDeploy();
    shooter.panel.querySelector('.sh-head').prepend(this.back);
    const surface = shooter.panel.querySelector('.sh-mapbox');
    const space = document.createElement('div');
    space.className = 'sh-mapbox orbit-space';
    space.innerHTML = '<div class="sh-mapwrap"><canvas class="sh-map" width="460" height="460"></canvas></div><div class="sh-maphint"></div>';
    surface.after(space);
    this.surfaceHint = surface.querySelector('.sh-maphint');
    this.spaceHint = space.querySelector('.sh-maphint');
    this.deployCv = space.querySelector('canvas');
    this.deployLandControls = new OrbitMapControls(this, shooter.mapCv, false, true);
    this.deploySpaceControls = new OrbitMapControls(this, this.deployCv, true, true);
    this.surfaceButton = this.battleButton(surface, this.deployLandControls, ownText('Surface battle'));
    this.spaceButton = this.battleButton(space, this.deploySpaceControls, ownText('Space battle'));
  }

  battleButton(box, controls, title) {
    const button = document.createElement('button');
    button.className = 'orbit-maplabel';
    button.textContent = title;
    box.prepend(button);
    box.addEventListener('click', event => {
      clearTimeout(this.pendingPick);
      if (!this.choosing || button.disabled || event.detail > 1) return;
      // Preserve the second click on a moving friendly marker before changing screens.
      if (event.target === controls.canvas && controls.firstPick && controls.canTake(controls.firstPick))
        this.pendingPick = setTimeout(() => this.chooseBattle(controls.space), 350);
      else this.chooseBattle(controls.space);
    });
    return button;
  }

  focusBattle(space) {
    (space ? this.spaceButton : this.surfaceButton).focus();
  }

  confirmBattle() {
    this.chooseBattle(document.activeElement === this.spaceButton || this.surfaceButton.disabled);
  }

  chooseBattle(space) {
    const shooter = this.shooter;
    if (!this.choosing || this.claiming || this.link.inSpace || shooter.panel.style.display === 'none') return;
    if (space) {
      if (!shooter.spaceOffered() || !this.link.ready || shooter.world.time < shooter.readyAt) return;
      if (!this.link.goSpace()) return;
      this.choosing = false;
      // Retire the surface death camera so it cannot reopen deployment behind space.
      shooter.state = 'deploy';
      this.link.space.spaceShooter.endIntro();
    } else if (!this.surfaceButton.disabled) {
      this.surfaceSelected = true;
      shooter.refreshDeploy(true);
    }
  }

  bigMap() {
    if (this.bigCv) return;
    const surface = this.shooter.bigCv,
      row = document.createElement('div');
    this.shooter.bigMap.classList.add('orbit-two');
    row.className = 'orbit-maps';
    surface.before(row);
    const addMap = (title, canvas) => {
      const column = document.createElement('div'),
        tickets = document.createElement('div');
      tickets.className = 'sh-tickets';
      tickets.setAttribute('role', 'group');
      tickets.setAttribute('aria-label', title + ' ' + this.shooter.screens.label('Reinforcements').toLowerCase());
      column.append(label(document, title), tickets, canvas);
      row.append(column);
      return tickets;
    };
    this.bigCv = document.createElement('canvas');
    this.bigCv.width = this.bigCv.height = 760;
    this.surfaceTickets = addMap(ownText('Surface battle'), surface);
    this.spaceTickets = addMap(ownText('Space battle'), this.bigCv);
    this.landControls = new OrbitMapControls(this, surface, false);
    this.spaceControls = new OrbitMapControls(this, this.bigCv, true);
    this.shooter.bigMap.querySelector('.sh-maphint').textContent = this.link.game.setup?.shooterNet?.spectator
      ? ownText('Hover for details · M to close')
      : ownText('Click or drag to select · Shift to add · Right-click to move · Double-click to take control · M to close');
  }

  updateTickets() {
    const campaign = this.link.fronts;
    if (campaign) {
      this.surfaceTickets.previousElementSibling.textContent = campaign.label(ownText('Surface battle'), campaign.surface);
      this.spaceTickets.previousElementSibling.textContent = campaign.label(ownText('Space battle'), campaign.space);
    }
    this.shooter.drawTickets(this.surfaceTickets);
    const space = this.link.space?.spaceShooter,
      totals = space?.tickets();
    if (!totals) return this.shooter.drawTickets(this.spaceTickets, []);
    const factions = space.sides();
    this.shooter.drawTickets(this.spaceTickets, [
      { mine: true, label: factions.ours.join(' + ') || ownText('Allies'), t: totals.ours },
      { mine: false, label: factions.theirs.join(' + ') || ownText('Enemy'), t: totals.theirs }
    ]);
  }

  // Draw into the parent page without changing the deploy screen hit testing.
  drawSpace(cv, controls) {
    if (!cv) return;
    const L = this.link,
      draw = L.lib?.drawMap;
    if (!L.ready || !draw) {
      const x = cv.getContext('2d');
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.fillStyle = 'rgba(6,10,16,0.92)';
      x.fillRect(0, 0, cv.width, cv.height);
      x.fillStyle = 'rgba(225,234,244,0.62)';
      x.font = `600 ${Math.round(cv.width / 30)}px Bahnschrift, "Segoe UI", system-ui, sans-serif`;
      x.textAlign = 'center';
      x.fillText(L.failed ? ownText('THE SPACE BATTLE DID NOT LOAD') : ownText('THE SPACE BATTLE IS LOADING'), cv.width / 2, cv.height / 2);
      return;
    }
    draw(L.space.spaceShooter, cv, controls);
  }

  dispose() {
    clearTimeout(this.pendingPick);
    this.deployCv?.closest('.sh-mapbox').remove();
    this.surfaceButton?.remove();
    this.back?.remove();
    this.shooter.panel?.classList.remove('orbit-choose');
    this.disposed = true;
    if (this.link.ready) this.link.space.spaceShooter.toggleOrbitMap = null;
  }
}
