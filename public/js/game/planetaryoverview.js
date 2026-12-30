import { loadMapPreview } from '../ted.js';
import { keyNames, keysOf, onBindingsChange } from './keybinds.js';
import { Radar } from './radar.js';
import { minimapPoint } from './landhud.js';
import { ownText } from '../ownlabels.js';

// The two overview radars keep their own scale-dependent textures. Opening the
// map must not resize either command bar's icon, field or grid layers.
export class PlanetaryOverview {
  constructor(link) {
    this.link = link;
    this.hint = document.createElement('div');
    this.hint.className = 'planetary-hint';
    this.hint.innerHTML = `<kbd></kbd><span></span><kbd></kbd><span>${ownText('Battle maps')}</span>`;
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'planetary-overview';
    this.dialog.setAttribute('aria-label', ownText('Planetary battle maps'));
    this.dialog.innerHTML = '<div class="planetary-fronts"></div><footer></footer>';
    this.land = this.panel(ownText('Land'), false);
    this.space = this.panel(ownText('Space'), true);
    document.body.append(this.hint, this.dialog);
    this.dialog.oncancel = event => {
      event.preventDefault();
      this.close();
    };
    this.dialog.onclick = event => {
      if (event.target === this.dialog) this.close();
    };
    this.labels();
    this.unsubscribe = onBindingsChange(() => this.labels());
  }

  panel(name, inSpace) {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<span></span><canvas width="720" height="720"></canvas>';
    button.firstChild.textContent = name;
    const canvas = button.lastChild;
    button.onclick = event => {
      // The title and keyboard activation switch fronts without changing the saved view.
      if (event.target === canvas) this.focus(inSpace, canvas.getBoundingClientRect(), event.clientX, event.clientY);
      this.link.travel(inSpace);
    };
    this.dialog.firstChild.appendChild(button);
    return { button, canvas };
  }

  // Set the destination before the flight so the camera comes out of the
  // clouds over the chosen spot. A radar click here never sends unit orders.
  focus(inSpace, rect, clientX, clientY) {
    const battle = inSpace ? this.link.space : this.link.game;
    if (battle.controlsLocked) return;
    battle.ui.mouse.moved = false;
    if (inSpace) {
      const { min, max } = battle.world;
      const point = minimapPoint(rect, clientX, clientY, [min.x, min.y], [max.x, max.y]);
      if (battle.ui.track?.on) battle.ui.endTrack();
      battle.ui.following = null;
      const rig = battle.renderer.rig;
      rig.x = point.x;
      rig.y = point.y;
      rig.clamp();
    } else {
      const { playMin, playMax } = battle.map;
      if (battle.track?.on) battle.endTrack();
      battle.lookAt(minimapPoint(rect, clientX, clientY, playMin, playMax));
    }
  }

  get open() {
    return this.dialog.open;
  }

  labels() {
    const { inSpace } = this.link;
    const switchKey = keyNames(keysOf('ORBITAL_SWITCH'));
    const mapKey = keyNames(keysOf('ORBITAL_MAP'));
    const [switchBadge, destination, mapBadge] = this.hint.children;
    switchBadge.textContent = switchKey;
    destination.textContent = inSpace ? ownText('Switch to land') : ownText('Switch to space');
    mapBadge.textContent = mapKey;
    this.land.button.setAttribute('aria-current', String(!inSpace));
    this.space.button.setAttribute('aria-current', String(inSpace));
    this.dialog.lastChild.textContent = ownText('Click a map to center the camera  ·  ') + switchKey + ownText(' to switch  ·  ') + mapKey + ownText(' or Esc to close');
  }

  toggle() {
    if (this.open) return this.close();
    if (!this.land.radar) {
      this.land.radar = new Radar();
      this.space.radar = new Radar();
      loadMapPreview(this.link.space.setup.mapFile, { teams: this.link.space.setup.teamFactions.length })
        .then(image => {
          this.preview = image;
        })
        .catch(() => {});
    }
    this.dialog.showModal();
    this.nextDraw = 0;
    this.update();
  }

  update() {
    const { game, space, inSpace } = this.link;
    const active = inSpace ? space : game;
    const hidden = !!(
      game.over ||
      game.invasionVictory ||
      active.menus?.open ||
      active.controlsLocked ||
      active.cine?.on ||
      (inSpace ? this.link.frame.contentDocument : document).body.classList.contains('hud-hidden') ||
      active.endScreen
    );
    if (hidden && this.open) this.close();
    const hideHint = hidden || this.open;
    if (this.hint.hidden !== hideHint) this.hint.hidden = hideHint;
    if (!this.open || performance.now() < this.nextDraw) return;
    this.nextDraw = performance.now() + 120;
    const { fronts } = this.link;
    this.land.button.firstChild.textContent = fronts.label(ownText('Land'), fronts.surface);
    this.space.button.firstChild.textContent = fronts.label(ownText('Space'), fronts.space);
    game.ui.drawRadar(this.land.canvas, this.land.radar);
    // The hidden space renderer skips its normal fog pass. Refresh the visibility grid
    // without drawing a 3D frame, including on the first look from the surface.
    if (!inSpace) {
      const elapsed = space.world.time - (this.lastFog ?? 0);
      space.renderer.updateFog(space.world, elapsed);
    }
    this.lastFog = space.world.time;
    this.space.radar.seeAll = space.ui.radar.seeAll;
    this.space.radar.draw(this.space.canvas, space.ui, 0, this.preview);
  }

  close() {
    if (!this.open) return;
    this.dialog.close();
    if (this.link.inSpace) this.link.frame.contentWindow.focus();
  }

  dispose() {
    this.unsubscribe();
    this.dialog.remove();
    this.hint.remove();
  }
}
