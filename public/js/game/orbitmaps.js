import { loadMapPreview } from '../ted.js';

// Orbital Battlefront: both battles' maps wherever the player chooses where to fight. The land deploy screen and
// both battles' big map (M) show the space battle's map beside the battlefield's; the space deploy screen shows
// the battlefield's beside its own. Each map is drawn by its own game's map drawing; a click on the other battle's
// map picks it (on the land deploy screen: the start in space; on the space deploy screen: back to the surface).

// how often the maps are drawn (ms)
const EVERY = 100;

const LAND_CSS = `
.sh-deploy.orbit-two .sh-mapbox { width: min(calc(380px * var(--eaw-k, 1)), 30vw); }
.orbit-maplabel { margin: 0 0 8px; font: 600 calc(11px * var(--eaw-k, 1)) var(--sh-ui); letter-spacing: .2em; text-transform: uppercase; color: var(--sh-dim); }
.orbit-chosen .orbit-maplabel { color: #eef3f8; }
.orbit-chosen .sh-mapwrap { box-shadow: 0 0 0 2px #eef3f8; }
.sh-bigmap.orbit-two { z-index: 65; }
.sh-bigmap .orbit-maps { display: flex; gap: 24px; }
.sh-bigmap .orbit-maps canvas { width: min(64vh, 44vw); height: min(64vh, 44vw); }
`;

const SPACE_CSS = `
.ss-deploy.orbit-two .ss-mapbox { width: min(340px, 28vw); }
.orbit-maplabel { margin: 0 0 8px; font: 600 11px Bahnschrift, "DIN Alternate", Rajdhani, "Segoe UI", system-ui, sans-serif; letter-spacing: .2em; text-transform: uppercase; color: rgba(225,234,244,.62); }
.ss-mapbox.orbit-land canvas { cursor: pointer; }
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

  toggle() {
    const map = this.shooter.bigMap;
    map.style.display = map.style.display === 'none' ? 'flex' : 'none';
    this.at = 0;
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
    if (!L.inSpace && sh.panel && sh.panel.style.display !== 'none') {
      this.landDeploy();
      this.drawSpace(this.deployCv);
      const open = !!sh.spaceOffered?.(),
        space = open && sh.startIn === 'space';
      this.deployBox.classList.toggle('orbit-chosen', space);
      this.landBox?.classList.toggle('orbit-chosen', !space);
      // (a side with nothing left up there, in a galactic conquest, cannot start in space: see orbitgc.js)
      this.deployHint.textContent = open ? 'Click to fight in space: hangar, fighters and ships' : 'Nothing of yours is left in the space battle';
    }
    if (sh.bigMap && sh.bigMap.style.display !== 'none') {
      this.bigMap();
      sh.drawMap(sh.bigCv);
      this.drawSpace(this.bigCv);
    }
    if (L.inSpace && L.ready && L.space.spaceShooter.state === 'deploy') {
      this.spaceDeploy();
      if (this.landCv) sh.drawMap(this.landCv);
    }
  }

  // ---- the land side ----

  landDeploy() {
    if (this.deployCv) return;
    const sh = this.shooter,
      body = sh.panel.querySelector('.sh-body'),
      own = body?.querySelector('.sh-mapbox');
    if (!own) return;
    sh.panel.classList.add('orbit-two');
    own.prepend(label(document, 'Surface battle'));
    this.landBox = own;
    // (a click on the battlefield's map is a start on the surface)
    sh.mapCv.addEventListener('mousedown', () => this.pick('surface'));
    const box = document.createElement('div');
    box.className = 'sh-mapbox orbit-space';
    box.append(label(document, 'Space battle'));
    const wrap = document.createElement('div');
    wrap.className = 'sh-mapwrap';
    const cv = document.createElement('canvas');
    cv.className = 'sh-map';
    cv.width = cv.height = 460;
    cv.title = 'Fight in the space battle: its hangar, fighters, ships and drop ship rides';
    cv.addEventListener('mousedown', () => this.pick('space'));
    wrap.append(cv);
    const hint = document.createElement('div');
    hint.className = 'sh-maphint';
    hint.textContent = 'Click to fight in space: hangar, fighters and ships';
    box.append(wrap, hint);
    own.after(box);
    this.deployHint = hint;
    this.deployBox = box;
    this.deployCv = cv;
  }

  pick(where) {
    const sh = this.shooter;
    if (sh.startIn === where || !sh.spaceOffered?.()) return;
    sh.startIn = where;
    sh.refreshDeploy(true);
  }

  bigMap() {
    if (this.bigCv) return;
    const sh = this.shooter,
      own = sh.bigCv,
      box = own.parentElement,
      row = document.createElement('div'),
      col = (text, cv) => {
        const c = document.createElement('div');
        c.append(label(document, text), cv);
        return c;
      };
    sh.bigMap.classList.add('orbit-two');
    row.className = 'orbit-maps';
    const cv = document.createElement('canvas');
    cv.width = cv.height = 760;
    box.insertBefore(row, own);
    row.append(col('Surface battle', own), col('Space battle', cv));
    this.bigCv = cv;
  }

  // Draw into the parent page without changing the deploy screen hit testing.
  drawSpace(cv) {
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
      x.fillText(L.failed ? 'THE SPACE BATTLE DID NOT LOAD' : 'THE SPACE BATTLE IS LOADING', cv.width / 2, cv.height / 2);
      return;
    }
    draw(L.space.spaceShooter, cv);
  }

  // ---- the space side ----

  spaceDeploy() {
    if (this.landCv) return;
    const ss = this.link.space.spaceShooter,
      doc = this.link.frameEl.contentDocument,
      own = ss.deploy?.querySelector('.ss-mapbox');
    if (!own || !doc) return;
    const style = doc.createElement('style');
    style.textContent = SPACE_CSS;
    doc.head.appendChild(style);
    ss.deploy.classList.add('orbit-two');
    own.prepend(label(doc, 'Space battle'));
    const box = doc.createElement('div');
    box.className = 'ss-mapbox orbit-land';
    box.append(label(doc, 'Surface battle'));
    const cv = doc.createElement('canvas');
    cv.className = 'ss-map';
    cv.width = cv.height = 440;
    cv.title = 'Back down to the land battle';
    cv.addEventListener('mousedown', e => {
      e.stopPropagation();
      this.link.goSurface();
    });
    const hint = doc.createElement('div');
    hint.className = 'ss-hint';
    hint.textContent = 'Click to go back down to the surface battle';
    box.append(cv, hint);
    own.after(box);
    this.landCv = cv;
  }

  dispose() {
    this.deployBox?.remove();
    this.disposed = true;
    if (this.link.ready) this.link.space.spaceShooter.toggleOrbitMap = null;
  }
}
