// Borders around the planets of each faction, on the galaxy map and the radar, for mods that ask for them
// (<Territory_Borders> in <Map_Rules>, battlerules.js). They show what the player knows and no more, as the lanes do.
import * as THREE from 'three';
import { db } from '../gamedata.js';
import { connectionOwner, intelligence } from './galacticfog.js';
import { mapRules, modsChangeMap } from './gamemodes.js';
import { drawingTerritory, drawTerritory, territoryOf, usualGap } from './territory.js';

const CHECK_SECONDS = 0.25;
const PICTURE = 2048;
const MAP_CELLS = 420;
const RADAR_CELLS = 130;
const MAP_STYLE = { line: 2.2, glow: 18, strength: 0.85 };
const RADAR_STYLE = { line: 1, glow: 3.5, strength: 1.4 };
const BELOW_PLANETS = 3;
const STATION_WEIGHT = 0.3;
const TOP_STATION = 5;

function knownOwner(galaxy, planet) {
  if (!intelligence(galaxy, planet)?.discovered) return null;
  const owner = connectionOwner(galaxy, planet),
    faction = owner && db.faction(owner);
  return faction && !faction.bool('Is_Neutral') ? faction.name : null;
}

// A planet with a space station reaches further, up to the largest station.
function weightOf(planet, owner) {
  const own = planet.station && String(planet.stationOwner || planet.owner).toUpperCase() === owner.toUpperCase();
  return 1 + STATION_WEIGHT * (own ? Math.min(TOP_STATION, planet.spaceLevel || 0) : 0);
}

// The planets whose owner the player knows, each where `placeOf` puts it.
export function knownPlaces(galaxy, planets, placeOf) {
  const places = [];
  for (const planet of planets) {
    const owner = knownOwner(galaxy, planet);
    if (owner) places.push({ ...placeOf(planet), owner, weight: weightOf(planet, owner) });
  }
  return places;
}

export class TerritoryBorders {
  // Null when no mod that is on has borders: the map is the original's.
  static async for(game) {
    return (await modsChangeMap()) ? new TerritoryBorders(game, await mapRules()) : null;
  }

  constructor(game, rules) {
    this.game = game;
    this.rules = rules;
    this.wait = 0;
    this.mesh = null;
    this.context = null;
    // the drawing of the map's borders that is under way, a part each frame
    this.drawing = null;
    this.mapKey = '';
    this.radarCanvas = null;
    this.radarKey = '';
  }

  // Called every frame. Whether the borders are on is asked again each time, as the player can switch them in the Tweaks.
  update(seconds) {
    if (this.drawing) {
      if (this.drawing.next().done) this.drawing = null;
      return;
    }
    if ((this.wait -= seconds) > 0) return;
    this.wait = CHECK_SECONDS;
    mapRules().then(rules => (this.rules = rules));
    const borders = this.rules?.territoryBorders || null;
    this.drawMap(borders);
    if (this.game.radar) this.drawRadar(this.game.radar, borders);
  }

  // What the picture depends on. It is only drawn again when that has changed.
  keyOf(places, borders) {
    return [borders.reach, ...places.map(({ x, y, owner, weight }) => [x.toFixed(1), y.toFixed(1), owner, weight, this.game.factionColor(owner)])].join('|');
  }

  drawMap(borders) {
    const { galaxy } = this.game,
      planets = galaxy.planets.filter(planet => !planet.background),
      places = borders ? knownPlaces(galaxy, planets, ({ pos }) => ({ x: pos[0], y: pos[1] })) : [];
    if (this.mesh) this.mesh.visible = places.length > 1;
    if (places.length < 2) return;
    const key = this.keyOf(places, borders);
    if (key === this.mapKey) return;
    this.mapKey = key;
    this.drawing = this.drawingMap(places, borders, planets);
  }

  // The lines there are stay until the new ones are complete.
  *drawingMap(places, borders, planets) {
    if (!this.mesh) this.addMesh();
    const reach = usualGap(places) * borders.reach,
      square = squareAround(places, reach * 1.2),
      territory = territoryOf(places, square, square.width / MAP_CELLS, reach);
    yield;
    this.context.clearRect(0, 0, PICTURE, PICTURE);
    yield* drawingTerritory(this.context, territory, owner => this.game.factionColor(owner), PICTURE / MAP_CELLS, MAP_STYLE, true);
    this.mesh.visible = true;
    this.mesh.material.map.needsUpdate = true;
    this.mesh.scale.set(square.width, square.height, 1);
    this.mesh.position.set(square.x + square.width / 2, square.y + square.height / 2, Math.min(...planets.map(({ pos }) => pos[2] || 0)) - BELOW_PLANETS);
  }

  addMesh() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PICTURE;
    this.context = canvas.getContext('2d');
    const map = new THREE.CanvasTexture(canvas);
    map.anisotropy = 8;
    // so the empty parts, which are black, do not darken the edges of the lines
    map.premultiplyAlpha = true;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map, transparent: true, premultipliedAlpha: true, depthWrite: false, toneMapped: false })
    );
    this.mesh.visible = false;
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    this.game.scene.add(this.mesh);
  }

  // On a canvas below the dots of the planets, in the device's own pixels.
  drawRadar(radar, borders) {
    const rows = new Map(radar.blips.map(row => [row.p, row])),
      { mesh, host } = radar,
      places = borders && mesh ? knownPlaces(this.game.galaxy, rows.keys(), planet => ({ x: rows.get(planet).x, y: rows.get(planet).y })) : [];
    if (this.radarCanvas) this.radarCanvas.hidden = places.length < 2;
    if (places.length < 2) return;
    const { w, h } = mesh.rect,
      pixels = Math.max(0.25, (host.scale || 1) * (devicePixelRatio || 1)),
      key = [w, h, pixels, this.keyOf(places, borders)].join('|');
    if (key === this.radarKey) return;
    this.radarKey = key;
    const canvas = (this.radarCanvas ||= this.addRadarCanvas(radar)),
      context = canvas.getContext('2d'),
      cell = w / RADAR_CELLS;
    canvas.width = Math.round(w * pixels);
    canvas.height = Math.round(h * pixels);
    Object.assign(canvas.style, { width: canvas.width / pixels + 'px', height: canvas.height / pixels + 'px', clipPath: radar.outline.style.clipPath });
    const style = { ...RADAR_STYLE, line: RADAR_STYLE.line * pixels, glow: RADAR_STYLE.glow * pixels };
    drawTerritory(context, territoryOf(places, { x: 0, y: 0, width: w, height: h }, cell, usualGap(places) * borders.reach), owner => this.game.factionColor(owner), cell * pixels, style);
  }

  addRadarCanvas(radar) {
    const canvas = document.createElement('canvas');
    canvas.className = 'galactic-radar-borders';
    canvas.setAttribute('aria-hidden', 'true');
    radar.backgroundHit.after(canvas);
    return canvas;
  }
}

function squareAround(places, margin) {
  const xs = places.map(place => place.x),
    ys = places.map(place => place.y),
    left = Math.min(...xs) - margin,
    right = Math.max(...xs) + margin,
    low = Math.min(...ys) - margin,
    high = Math.max(...ys) + margin,
    size = Math.max(right - left, high - low);
  return { x: (left + right - size) / 2, y: (low + high - size) / 2, width: size, height: size };
}
