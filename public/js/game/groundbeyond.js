// The land past the edges of the map a battle is fought over (flightground.js), out to the horizon. It is made of regions a
// few kilometres across, each of a kind the map has the makings of: other parts of the map, turned about, and plains,
// ridges, tablelands, canyons, dunes, rock fields, woods, lakes and rivers, all in the map's own textures. Far mountains
// rise in some directions. It comes from the map alone, so it is the same on every page and in every battle there.
import { clamp, easedBetween, noise } from './groundshape.js';
import { MAP_CELL } from './flightground.js';

const REGION = 5600, // how far apart the middles of the regions are
  SHIFTED = 0.36, // and how far off that they may be, as a share of it
  JOIN = 330; // how wide they run into each other
const WATER_PAST = 6500; // no lakes and rivers further past the battle than this
const GREAT_LAKE = { off: 520, long: 2900, wide: 1700, leastHills: 600, mostHills: 1450 };
const MOST_LAYERS = 63; // of the textures a ground can be drawn with (terrain.js)
const QUARTER = Math.PI / 2;

// What a texture is of, by its name.
const PAVED = /concrete|urban|metal|street|panel|_floor/i,
  ROCKY = /rock|cliff|tower|rck/i,
  GREEN = /grass|moss|forest|grnd|flowr/i,
  SANDY = /sand|dirt|smth|salt/i,
  SHORES = [/riverbed|rivrock|mud/i, /sand|shore|beach/i];
const LIKES = { wood: GREEN, dunes: SANDY, rocks: ROCKY, lake: GREEN, river: GREEN };
const BARE = new Set(['ridge', 'mesa', 'canyon']);
const TREES = /(?<!s)tree|palm|maple|(?<!s)pine|canopy/i,
  ROCKS = /rock|crystal|boulder/i;

// How much of each a place of each kind of land has.
const GROWTH = {
  plain: { trees: 0.03, rocks: 0.03, plants: 0.2 },
  ridge: { trees: 0.12, rocks: 0.1, plants: 0.1 },
  mesa: { trees: 0.05, rocks: 0.12, plants: 0.1 },
  canyon: { trees: 0.04, rocks: 0.14, plants: 0.08 },
  river: { trees: 0.14, rocks: 0.06, plants: 0.22 },
  lake: { trees: 0.16, rocks: 0.06, plants: 0.2 },
  wood: { trees: 0.95, rocks: 0.02, plants: 0.14 },
  dunes: { trees: 0, rocks: 0.03, plants: 0.03 },
  rocks: { trees: 0.02, rocks: 0.4, plants: 0.1 }
};
const SOWN_EVERY = 150;

const remainder = (value, by) => ((value % by) + by) % by;
const bareTexture = name =>
  (name || '')
    .toUpperCase()
    .replace(/^.*[\\/]/, '')
    .replace(/\.[A-Z0-9]+$/, '');
// A number from 0 to 1 that says nothing about its neighbours.
const drawn = (x, y, which) => (((noise(x * 3.17 + which * 7.31, y * 2.71 - which * 5.13) + 1) / 2) * 7919.37) % 1;
const pick = (list, share) => list[Math.floor(share * list.length) % list.length];

export class LandBeyond {
  constructor(ground) {
    this.ground = ground;
    this.country = ground.numbers.country || null;
    this.regions = new Map();
    // the regions about a place, the nearest first, each with its share
    this.near = [];
    this.shares = [];
    this.readMap();
    this.resolveRegions();
    this.addLayers();
    this.kinds = this.kindsOf();
    this.lakes = this.hasLakes && (!this.regionSpecs || this.regionSpecs.some(spec => spec.land === 'lake')) ? this.greatLakes() : [];
  }

  // ---- what the map is made of ----

  readMap() {
    const { map, rise } = this.ground,
      { terrain } = map,
      { size, heights, layerIndex, layers, water } = terrain,
      found = new Map();
    let steepPlaces = 0,
      wetPlaces = 0;
    for (let row = 1; row < size - 1; row++)
      for (let column = 1; column < size - 1; column++) {
        const at = row * size + column,
          slope = Math.hypot(heights[at + 1] - heights[at - 1], heights[at + size] - heights[at - size]) / (2 * MAP_CELL),
          id = layerIndex[at];
        if (slope > 0.8) steepPlaces++;
        if (water?.mode && heights[at] < water.level) wetPlaces++;
        let layer = found.get(id);
        if (!layer) found.set(id, (layer = { id, name: layers[id]?.texture || '', count: 0, slope: 0, height: 0 }));
        layer.count++;
        layer.slope += slope;
        layer.height += heights[at];
      }
    const all = size * size,
      named = [...found.values()].filter(layer => layer.name && !layers[layer.id].hole).sort((one, other) => other.count - one.count || one.id - other.id);
    for (const layer of named) {
      layer.slope /= layer.count;
      layer.height /= layer.count;
      layer.share = layer.count / all;
    }
    const wild = named.filter(layer => !PAVED.test(layer.name)),
      usable = wild.length ? wild : named.length ? named : [{ id: 0, name: '', slope: 0, height: 0, share: 1 }];
    this.usable = usable;
    this.flats = usable.filter(layer => layer.slope < 0.36 && layer.share > 0.012).slice(0, 7);
    if (!this.flats.length) this.flats.push(usable[0]);
    this.soils = this.flats.filter(layer => !ROCKY.test(layer.name));
    if (!this.soils.length) this.soils = this.flats;
    this.rock = this.rockiest();
    this.beach = this.lowestShore().id;
    this.paved = Uint8Array.from(layers, layer => (PAVED.test(layer.texture || '') ? 1 : 0));
    this.steepShare = steepPlaces / all;
    this.wetShare = wetPlaces / all;
    this.hasWater = this.ground.water !== null && this.wetShare > 0.01;
    this.hasLakes = this.hasWater && this.ground.hasOpenWater;
    const sorted = Float32Array.from(heights).sort();
    // how high the hills of the map are
    this.relief = clamp((sorted[Math.floor(0.95 * (all - 1))] - sorted[Math.floor(0.05 * (all - 1))]) * rise, 180, 640);
    this.trees = map.objects.filter(object => TREES.test(object.type?.name)).length;
    this.rocks = map.objects.filter(object => ROCKS.test(object.type?.name)).length;
    this.lowLand = this.ground.water === null ? -Infinity : this.ground.water + 34;
  }

  rockiest() {
    const scoreOf = layer => layer.slope * Math.sqrt(layer.share) * (ROCKY.test(layer.name) ? 2 : 1),
      [rock] = this.usable.filter(layer => layer.share > 0.006 && (layer.slope > 0.5 || ROCKY.test(layer.name))).sort((one, other) => scoreOf(other) - scoreOf(one));
    return rock || this.flats[0];
  }

  // What the beaches are of: the lowest lying mud or sand there is more than a dab of, if there is any.
  lowestShore() {
    for (const least of [0.01, 0])
      for (const kind of SHORES) {
        const [lowest] = this.usable.filter(layer => kind.test(layer.name) && layer.share > least).sort((one, other) => one.height - other.height);
        if (lowest) return lowest;
      }
    return this.flats[0];
  }

  // Matches any named ground textures of <Country> regions against the map's layers.
  resolveRegions() {
    // (lakes and rivers need the water of the map)
    const specs = this.country?.regions.filter(({ land }) => this.hasWater || (land !== 'lake' && land !== 'river'));
    if (specs && specs.length < this.country.regions.length)
      console.warn('Lake and River regions of <Country> were left out: the map has no water');
    if (!specs?.length) {
      this.regionSpecs = null;
      this.totalShare = 0;
      return;
    }
    const { layers } = this.ground.map.terrain,
      available = layers
        .map((layer, id) => ({ id, name: layer?.texture || '', hole: !!layer?.hole }))
        .filter(layer => layer.name && !layer.hole);
    this.regionSpecs = specs.map(spec => {
      const chosenLayers = spec.layers.length
        ? available.filter(layer => {
            const bare = bareTexture(layer.name),
              upper = layer.name.toUpperCase();
            return spec.layers.some(wanted => bare === wanted || upper.includes(wanted));
          })
        : [];
      return { ...spec, chosenLayers };
    });
    this.totalShare = this.regionSpecs.reduce((sum, spec) => sum + spec.share, 0);
  }

  // Over kilometres one texture shows as a grid, so each ground also lies in patches turned and sized differently, and
  // rock lies along the face it is on.
  addLayers() {
    const { ground } = this,
      { terrain } = ground.map,
      used = new Set(terrain.layerIndex),
      layers = [...terrain.layers];
    const add = ({ id }, changes) => {
      const from = layers[id];
      if (!from || used.size >= MOST_LAYERS || layers.length >= 255) return id;
      layers.push({ ...from, ...changes(from, from.tile > 0 ? from.tile : 215, from.turn || 0) });
      used.add(layers.length - 1);
      return layers.length - 1;
    };
    const dimmed = (color, by) => (color || [1, 1, 1]).map(part => part * by);
    this.faces = [0, 1, 2, 3].map(way => [
      add(this.rock, (from, tile) => ({ turn: way * QUARTER, tilt: 0.95, tile: tile * 1.45 })),
      add(this.rock, (from, tile) => ({ turn: way * QUARTER + 0.16, tilt: 0.83, tile: tile * 0.95 }))
    ]);
    this.patches = new Map();
    const toPatch = [...this.flats];
    if (this.regionSpecs)
      for (const spec of this.regionSpecs)
        for (const layer of spec.chosenLayers) if (!toPatch.some(other => other.id === layer.id)) toPatch.push(layer);
    for (const flat of toPatch)
      this.patches.set(flat.id, [
        flat.id,
        add(flat, (from, tile, turn) => ({ turn: turn + 2.1, tile: tile * 1.5, diffuse: dimmed(from.diffuse, 0.94) })),
        add(flat, (from, tile, turn) => ({ turn: turn + 4, tile: tile * 0.8 })),
        add(flat, (from, tile, turn) => ({ turn: turn + 5.3, tile: tile * 2.1, diffuse: dimmed(from.diffuse, 0.97) }))
      ]);
    // (the hills behind a lake are seen whole from far off)
    this.farFaces = this.hasLakes ? [0, 1, 2, 3].map(way => add(this.rock, (from, tile) => ({ turn: way * QUARTER + 0.3, tilt: 0.9, tile: tile * 4.3 }))) : null;
    ground.map = { ...ground.map, terrain: { ...terrain, layers } };
  }

  kindsOf() {
    const isDry = /desert|volcan/i.test(this.ground.map.terrainType || ''),
      kinds = ['map', 'plain', 'ridge', ...(this.hasWater ? ['lake', 'river'] : ['canyon'])];
    if (isDry && this.steepShare > 0.03) kinds.push('mesa');
    if (this.trees > 60) kinds.push('wood');
    if (isDry || this.flats.filter(layer => SANDY.test(layer.name)).length > 2) kinds.push('dunes');
    if (this.rocks > 60) kinds.push('rocks');
    return [...kinds, 'map'];
  }

  // ---- regions ----

  regionOf(column, row) {
    const key = column * 4096 + row;
    let region = this.regions.get(key);
    if (!region) this.regions.set(key, (region = this.makeRegion(column, row)));
    return region;
  }

  pickSpec(share) {
    let at = share * this.totalShare;
    for (const spec of this.regionSpecs) {
      at -= spec.share;
      if (at < 0) return spec;
    }
    return this.regionSpecs[this.regionSpecs.length - 1];
  }

  makeRegion(column, row) {
    const { ground, kinds, flats, regionSpecs } = this,
      draw = which => drawn(column, row, which),
      angle = draw(3) * Math.PI * 2,
      spec = regionSpecs ? this.pickSpec(draw(8)) : null,
      region = {
        x: (column + 0.5 + (draw(1) - 0.5) * 2 * SHIFTED) * REGION,
        y: (row + 0.5 + (draw(2) - 0.5) * 2 * SHIFTED) * REGION,
        angle,
        cos: Math.cos(angle),
        sin: Math.sin(angle),
        own: draw(4),
        kind: spec ? spec.land : kinds[remainder(2 * column + 3 * row, kinds.length)],
        spec,
        away: 0,
        mapColumn: 0,
        mapRow: 0
      };
    if ((region.kind === 'lake' || region.kind === 'river') && ground.pastBattle(region.x, region.y) > WATER_PAST - REGION * 0.6) {
      if (regionSpecs) {
        const dry = regionSpecs.find(other => other.land !== 'lake' && other.land !== 'river');
        if (dry) {
          region.spec = dry;
          region.kind = dry.land;
        } else region.kind = 'plain';
      } else region.kind = this.trees > 60 ? 'wood' : 'plain';
    }
    if (region.kind === 'map') this.choosePart(region, draw);
    const chosen = region.spec?.chosenLayers;
    if (chosen?.length) {
      region.main = pick(chosen, draw(5));
      region.second = pick(chosen, draw(6));
      region.third = pick(chosen, draw(7));
    } else {
      const liked = LIKES[region.kind] ? flats.filter(layer => LIKES[region.kind].test(layer.name)) : [];
      region.main = pick(liked.length ? liked : BARE.has(region.kind) ? flats : this.soils, draw(5));
      region.second = pick(flats, draw(6));
      region.third = pick(flats, draw(7));
    }
    return region;
  }

  // The part of the map a region is: of ten, the one with the least built on it.
  choosePart(region, draw) {
    const { size, layerIndex } = this.ground.map.terrain;
    let least = Infinity;
    for (let attempt = 0; attempt < 10; attempt++) {
      const column = size * (0.28 + 0.44 * draw(10 + attempt)),
        row = size * (0.28 + 0.44 * draw(30 + attempt));
      let built = 0;
      for (let across = -48; across <= 48; across += 12)
        for (let along = -48; along <= 48; along += 12) built += this.paved[layerIndex[clamp(Math.round(row + along), 0, size - 1) * size + clamp(Math.round(column + across), 0, size - 1)]];
      if (built >= least) continue;
      least = built;
      region.mapColumn = column;
      region.mapRow = row;
    }
  }

  // Where on the map a place in a region that is a part of it lies.
  columnIn(region, x, y) {
    return region.mapColumn + ((x - region.x) * region.cos - (y - region.y) * region.sin) / (this.ground.spread * MAP_CELL);
  }

  rowIn(region, x, y) {
    return region.mapRow + ((x - region.x) * region.sin + (y - region.y) * region.cos) / (this.ground.spread * MAP_CELL);
  }

  // Finds the regions about a place: this.near, this.shares.
  look(x, y) {
    const { near, shares } = this,
      movedX = x + 700 * noise(x / 2100 + 7.7, y / 2100) + 160 * noise(x / 420, y / 420 + 3),
      movedY = y + 700 * noise(x / 2100 - 3.1, y / 2100 + 11) + 160 * noise(x / 420 + 8, y / 420),
      column = Math.floor(movedX / REGION),
      row = Math.floor(movedY / REGION);
    near.length = shares.length = 0;
    for (let across = -1; across <= 1; across++)
      for (let along = -1; along <= 1; along++) {
        const region = this.regionOf(column + across, row + along);
        region.away = Math.hypot(region.x - movedX, region.y - movedY);
        near.push(region);
      }
    near.sort((one, other) => one.away - other.away);
    let sum = 0;
    for (const region of near) {
      const share = Math.exp((near[0].away - region.away) / JOIN);
      if (share < 0.02 || shares.length === 4) break;
      shares.push(share);
      sum += share;
    }
    near.length = shares.length;
    for (let at = 0; at < shares.length; at++) shares[at] /= sum;
  }

  regionAt(x, y) {
    const lake = this.lakeNear(x, y);
    if (lake) return lake;
    this.look(x, y);
    return this.near[0];
  }

  // ---- its height ----

  heightAt(x, y) {
    this.look(x, y);
    let height = 0;
    for (let at = 0; at < this.near.length; at++) height += this.shares[at] * this.heightIn(this.near[at], x, y);
    return height;
  }

  plainHeight(x, y) {
    return this.relief * (0.05 * noise(x / 900, y / 900) + 0.13 * noise(x / 2700 + 5, y / 2700) + 0.012 * noise(x / 170, y / 170));
  }

  heightIn(region, x, y) {
    const { relief, lowLand, ground } = this,
      along = x * region.cos + y * region.sin,
      across = y * region.cos - x * region.sin;
    switch (region.kind) {
      case 'map':
        return ground.mapHeight(this.columnIn(region, x, y), this.rowIn(region, x, y));
      case 'ridge': {
        const crest = 1 - Math.abs(noise(along / 1050 + 0.25 * noise(across / 800, along / 800), across / 3600));
        return Math.max(lowLand, this.plainHeight(x, y)) + relief * 1.05 * easedBetween(0.5, 1, crest) * (0.7 + 0.45 * noise(x / 620, y / 620));
      }
      case 'mesa': {
        const step = 0.72 * noise(x / 1500, y / 1500) + 0.28 * noise(x / 480 + 9, y / 480);
        return Math.max(lowLand, this.plainHeight(x, y) * 0.7) + relief * (0.55 * easedBetween(0.04, 0.17, step) + 0.42 * easedBetween(0.33, 0.45, step) + 0.03 * noise(x / 260, y / 260));
      }
      case 'canyon': {
        const wall = Math.abs(noise(along / 1900, across / 1900) + 0.28 * noise(x / 560, y / 560));
        return this.plainHeight(x, y) + relief * (0.42 * easedBetween(0.05, 0.13, wall) + 0.2 * easedBetween(0.17, 0.22, wall) - 0.16);
      }
      case 'river': {
        const away = Math.abs(noise(along / 3800, across / 1500) + 0.16 * noise(x / 640, y / 640)),
          dry = Math.max(lowLand, this.plainHeight(x, y) + 0.05 * relief),
          valley = lowLand + (dry - lowLand) * easedBetween(0.07, 0.34, away),
          bed = (ground.water ?? 0) - 42;
        return bed + (valley - bed) * easedBetween(0.05, 0.11, away);
      }
      case 'lake': {
        const water = ground.water ?? 0,
          land = 0.7 * noise(x / 1900 + region.own * 50, y / 1900) + 0.3 * noise(x / 620, y / 620);
        return Math.max(water - 70, water + 14 + relief * 0.42 * (land - 0.1));
      }
      case 'wood':
        return Math.max(lowLand, relief * (0.17 * noise(x / 1500, y / 1500 + 3) + 0.07 * noise(x / 520, y / 520) + 0.04));
      case 'dunes': {
        const crest = 1 - Math.abs(noise(along / 380 + 0.5 * noise(across / 700, along / 700), across / 1500));
        return Math.max(lowLand, this.plainHeight(x, y) * 0.8) + relief * 0.2 * crest * crest * (0.7 + 0.5 * noise(x / 1300, y / 1300));
      }
      case 'rocks':
        return Math.max(lowLand, this.plainHeight(x, y)) + relief * (0.34 * easedBetween(0.34, 0.62, noise(x / 430, y / 430)) + 0.03 * noise(x / 120, y / 120));
      default:
        return Math.max(lowLand, this.plainHeight(x, y));
    }
  }

  // How high the far mountains are in the direction of a place, 0 to 1: none in some.
  mountainsToward(x, y) {
    if (this.country && !this.country.mountains) return 0;
    const away = Math.hypot(x, y) || 1;
    return easedBetween(-0.2, 0.35, noise((x / away) * 1.9, (y / away) * 1.9));
  }

  // ---- the great lakes ----

  // On a map with open water a great lake lies past the edge on the side where most of it is seen from over the battle,
  // and another on a side away from that.
  greatLakes() {
    const sides = [];
    for (let turn = 0; turn < 24; turn++) sides.push(this.lakeToward((turn * Math.PI) / 12, turn));
    sides.sort((one, other) => other.seen - one.seen || one.own - other.own);
    const [first] = sides,
      second = sides.find(side => side.cos * first.cos + side.sin * first.sin < -0.3),
      green = this.flats.find(layer => GREEN.test(layer.name));
    return [first, second].filter(Boolean).map(lake => ({ ...lake, main: green || this.soils[0], second: this.soils[1] || this.flats[0], third: this.flats[this.flats.length - 1] }));
  }

  lakeToward(angle, turn) {
    const { ground } = this,
      cos = Math.cos(angle),
      sin = Math.sin(angle),
      edge = Math.min(Math.abs(cos) > 0.01 ? ground.halfX / Math.abs(cos) : Infinity, Math.abs(sin) > 0.01 ? ground.halfY / Math.abs(sin) : Infinity),
      middle = edge + GREAT_LAKE.off + GREAT_LAKE.wide,
      heightAt = (x, y) => Math.max(ground.water, ground.mapHeight(ground.columnOf(x), ground.rowOf(y)));
    let seen = 0;
    for (const from of [0, 0.35, 0.7])
      for (const aside of [-0.3, 0, 0.3]) {
        const x = edge * (from * cos - aside * sin),
          y = edge * (from * sin + aside * cos),
          eye = heightAt(x, y) + 260,
          way = edge * (1 - from);
        let steepest = -9;
        for (let step = 1; step <= 14; step++) {
          const away = (way * step) / 14;
          steepest = Math.max(steepest, (heightAt(x + away * cos, y + away * sin) - eye) / away);
        }
        seen += clamp(((ground.water - eye) / (way + GREAT_LAKE.off + GREAT_LAKE.wide) - steepest) * 8, -1, 0.3);
      }
    return { kind: 'lake', cos, sin, angle, own: turn * 0.37, x: cos * middle, y: sin * middle, seen };
  }

  // How far a place is from the middle of a lake, counted so that its shore is 1.
  awayFromLake(lake, x, y) {
    const outward = this.outward(lake, x, y),
      aside = ((y - lake.y) * lake.cos - (x - lake.x) * lake.sin) / GREAT_LAKE.long;
    return Math.hypot(aside, outward) + 0.2 * noise(x / 1150 + lake.own, y / 1150) + 0.08 * noise(x / 380, y / 380 + lake.own);
  }

  // How far past the middle of a lake, seen from the battle: 1 is its far shore.
  outward(lake, x, y) {
    return ((x - lake.x) * lake.cos + (y - lake.y) * lake.sin) / GREAT_LAKE.wide;
  }

  lakeNear(x, y) {
    if (!this.lakes.length || this.ground.pastBattle(x, y) <= 200) return undefined;
    return this.lakes.find(lake => this.awayFromLake(lake, x, y) < 2.1);
  }

  // Lays the lakes over a height: a deep bed, a low bank towards the battle and hills behind.
  withLakes(x, y, height) {
    for (const lake of this.lakes) {
      const away = this.awayFromLake(lake, x, y);
      if (away > 2.9) continue;
      const { water } = this.ground,
        bank = water + 16 + 26 * easedBetween(1, 1.5, away) + 0.05 * this.relief * (1 + noise(x / 700, y / 700)) * easedBetween(1.05, 1.5, away),
        land = bank + easedBetween(-0.35, 0.45, this.outward(lake, x, y)) * this.lakeHills(lake, x, y) * easedBetween(1, 1.92, away),
        level = water - 70 + (land - water + 70) * easedBetween(0.93, 1.04, away);
      height += (level - height) * (1 - easedBetween(1.9, 2.8, away)) * easedBetween(-40, 460, this.ground.pastBattle(x, y));
    }
    return height;
  }

  // Broad and narrow by turns, a few sharp and most of them round.
  lakeHills({ own }, x, y) {
    const movedX = x + 900 * noise(x / 2600 + 3, y / 2600 - own),
      movedY = y + 900 * noise(x / 2600 - own, y / 2600 + 8),
      broad = easedBetween(-0.3, 0.3, noise(x / 3100 + 17, y / 3100 + own)),
      fold = noise(movedX / 1250 + own, movedY / 1250) * (1 - broad) + noise(movedX / 2300, movedY / 2300 + own) * broad + 0.25 * noise(x / 520, y / 520),
      round = 0.05 + 0.3 * easedBetween(-0.35, 0.25, noise(x / 1900 - 7, y / 1900 + own)),
      crest = 1 - Math.sqrt(fold * fold + round * round) + round * 0.7,
      tall = GREAT_LAKE.leastHills + (GREAT_LAKE.mostHills - GREAT_LAKE.leastHills) * easedBetween(-0.6, 0.6, noise(movedX / 1700 + 5, movedY / 1700 + own));
    return tall * (0.4 + 0.6 * crest * crest) + 110 * noise(x / 430, y / 430) + 45 * noise(x / 190, y / 190);
  }

  // ---- its textures ----

  // The texture and the shade of the ground at a place, on the map and past it.
  paintAt(x, y, out) {
    const { ground, paved } = this,
      { terrain } = ground.map,
      corner = ground.mapCorner(ground.columnOf(x), ground.rowOf(y)),
      layer = terrain.layerIndex[corner],
      isBuiltOn = !!paved[layer];
    out.shade = 254;
    if (ground.isBeyond(x, y)) {
      out.layer = this.layerBeyond(x, y);
      return;
    }
    // (what a map has just past its play area was never to be seen: often one ground, or a straight strip of another)
    const past = ground.pastBattle(x, y) + 260 * noise(x / 520 + 3, y / 520) + 90 * noise(x / 140, y / 140);
    if (past > 130 && !isBuiltOn) out.layer = this.layerBeyond(x, y);
    else if (!isBuiltOn && this.isBeach(x, y)) out.layer = this.beach;
    else {
      out.layer = this.patched(layer, x, y);
      out.shade = terrain.shade[corner];
    }
  }

  isBeach(x, y) {
    const { ground } = this;
    if (!ground.shore) return false;
    const at = ground.rowAt(y) * ground.far.columns + ground.columnAt(x);
    return ground.shore[at] < 85 + 45 * noise(x / 150, y / 150 + 6);
  }

  // The same ground, turned and sized as this patch of it is.
  patched(layer, x, y) {
    const ragged = 0.3 * noise(x / 85, y / 85 + 17),
      patch = (noise(x / 290 + 21, y / 290) + ragged > 0 ? 1 : 0) + (noise(x / 330 - 40, y / 330 + 9) - ragged > 0 ? 2 : 0);
    return this.patches.get(layer)?.[patch] ?? layer;
  }

  layerBeyond(x, y) {
    const { ground } = this,
      height = ground.heightAt(x, y),
      riseX = (ground.heightAt(x + 30, y) - ground.heightAt(x - 30, y)) / 60,
      riseY = (ground.heightAt(x, y + 30) - ground.heightAt(x, y - 30)) / 60,
      lake = this.lakeNear(x, y),
      isBehind = !!lake && height > ground.water + 30 && this.outward(lake, x, y) > -0.2,
      steepest = isBehind && lake.main.id === this.rock.id ? 0.1 : 0.6;
    if (Math.hypot(riseX, riseY) > steepest + 0.12 * noise(x / 110, y / 110)) {
      const way = Math.abs(riseX) > Math.abs(riseY) ? (riseX < 0 ? 1 : 3) : riseY < 0 ? 0 : 2;
      return isBehind ? this.farFaces[way] : this.faces[way][noise(x / 260 + 5, y / 260) + 0.4 * noise(x / 90, y / 90) > 0 ? 1 : 0];
    }
    if (ground.water !== null && height < ground.water + 70 && (height < ground.water || this.isWaterWithin(95 + 60 * noise(x / 130, y / 130), x, y))) return this.beach;
    return this.layerIn(lake || this.regionWandering(x, y), x, y);
  }

  isWaterWithin(room, x, y) {
    for (let turn = 0; turn < 6; turn++) if (this.ground.waterAt(x + room * Math.cos((turn * Math.PI) / 3), y + room * Math.sin((turn * Math.PI) / 3)) !== -Infinity) return true;
    return false;
  }

  // The region a place counts to, with a wandering edge to the next.
  regionWandering(x, y) {
    this.look(x, y);
    const { near, shares } = this;
    return near.length > 1 && shares[1] + 0.3 * noise(x / 190 + 4, y / 190) > shares[0] ? near[1] : near[0];
  }

  layerIn(region, x, y) {
    const { ground } = this;
    if (region.kind === 'map') {
      const layer = ground.map.terrain.layerIndex[ground.mapCorner(this.columnIn(region, x, y), this.rowIn(region, x, y))];
      if (!this.paved[layer]) return this.patched(layer, x, y);
    }
    const ragged = 0.34 * noise(x / 310 + 9, y / 310) + 0.16 * noise(x / 120, y / 120 + 5),
      isSecond = 0.6 * noise(x / 1500 + region.own * 40, y / 1500) + ragged > 0.27,
      isThird = 0.6 * noise(x / 1100, y / 1100 - region.own * 30) - ragged > 0.33,
      chosen = isSecond ? region.second : isThird ? region.third : region.main,
      // (flat rock shows rows of its own cracks, so other ground shows through it)
      isCovered =
        !region.spec?.chosenLayers?.length && ROCKY.test(chosen.name) && noise(x / 210 - 11, y / 210) + 0.5 * noise(x / 75, y / 75) > 0.15;
    return this.patched((isCovered ? this.soils[Math.floor(region.own * 97) % this.soils.length] : chosen).id, x, y);
  }

  // ---- what stands on it ----

  // From 0 to 1: how far a place is from what is built on the map. The water may widen there.
  freeOfBuildings() {
    const { ground } = this,
      room = 120,
      taken = new Set(),
      keyOf = (x, y) => Math.floor(x / room) * 65536 + Math.floor(y / room);
    for (const { type, pos } of ground.map.objects) {
      if (!type?.has('Land_Model_Name') || TREES.test(type.name) || ROCKS.test(type.name) || /grass|fern|bush|weed|plant|grnd/i.test(type.name)) continue;
      const { x, y } = ground.fromMap(pos[0], pos[1]);
      for (let across = -1; across <= 1; across++) for (let along = -1; along <= 1; along++) taken.add(keyOf(x + across * room, y + along * room));
    }
    return (x, y) => (taken.has(keyOf(x, y)) ? 0 : 1);
  }

  // Everywhere within `reach` of the battle that something of the map stands again, as the ground there is that part of
  // the map once more: each(x, y).
  forEachCopy(mapX, mapY, reach, each) {
    const { ground } = this,
      side = (ground.map.terrain.size - 1) * MAP_CELL;
    for (const x of [mapX, -mapX, 2 * side - mapX])
      for (const y of [mapY, -mapY, 2 * side - mapY]) {
        const place = ground.fromMap(x, y);
        if (ground.pastMap(place.x, place.y) > 0 && ground.pastBattle(place.x, place.y) < reach && !ground.isBeyond(place.x, place.y)) each(place.x, place.y);
      }
    const most = Math.ceil((ground.half + reach) / REGION) + 1,
      unit = MAP_CELL * ground.spread;
    for (let column = -most; column <= most; column++)
      for (let row = -most; row <= most; row++) {
        const region = this.regionOf(column, row);
        if (region.kind !== 'map') continue;
        const across = mapX / MAP_CELL - region.mapColumn,
          along = mapY / MAP_CELL - region.mapRow,
          x = region.x + (across * region.cos + along * region.sin) * unit,
          y = region.y + (along * region.cos - across * region.sin) * unit;
        if (Math.abs(x - region.x) + Math.abs(y - region.y) > REGION * 1.6 || ground.pastBattle(x, y) > reach) continue;
        if (ground.isBeyond(x, y) && this.regionAt(x, y) === region) each(x, y);
      }
  }

  // Puts trees out to `treesTo` past the battle, and rocks and plants out to `reach`, by the kind of land:
  // put(one of the list, x, y, turn in degrees, size).
  sow({ trees, rocks, plants, all = [], extra = [] }, reach, treesTo, put) {
    const defaultKinds = { trees, rocks, plants },
      specKinds = new Map();
    if (this.regionSpecs)
      for (const spec of this.regionSpecs) {
        if (!spec.things.length) continue;
        const wanted = new Set(spec.things),
          matches = item => wanted.has(item.type?.name?.toUpperCase()),
          own = {
            trees: trees.filter(matches),
            rocks: rocks.filter(matches),
            plants: plants.filter(matches)
          },
          seen = new Set([...own.trees, ...own.rocks, ...own.plants]);
        for (const item of [...all, ...extra]) {
          if (seen.has(item) || !matches(item)) continue;
          seen.add(item);
          if (TREES.test(item.name)) own.trees.push(item);
          else if (ROCKS.test(item.name)) own.rocks.push(item);
          else own.plants.push(item);
        }
        specKinds.set(spec, own);
      }
    for (const every of new Set([SOWN_EVERY, ...(this.regionSpecs || []).map(spec => spec.every ?? SOWN_EVERY)]))
      this.sowEvery(every, { reach, treesTo, specKinds, defaultKinds, put });
  }

  // Whether the country is sown there: past the map, and from <Country From>. Round a made map also where its ground gives way.
  isSown(x, y) {
    const { ground } = this;
    if (ground.isBeyond(x, y)) return true;
    if (!this.regionSpecs) return false;
    return (ground.numbers.isMade && ground.pastMap(x, y) > 0) || ground.pastBattle(x, y) > (this.country.from ?? Infinity);
  }

  // Sows the regions whose things stand `every` units apart.
  sowEvery(every, { reach, treesTo, specKinds, defaultKinds, put }) {
    const { ground } = this,
      columns = Math.ceil((ground.halfX + treesTo) / every),
      rows = Math.ceil((ground.halfY + treesTo) / every);
    for (let column = -columns; column < columns; column++)
      for (let row = -rows; row < rows; row++) {
        const draw = which => drawn(column * 0.317, row * 0.293, which),
          x = (column + draw(1) - 0.5) * every,
          y = (row + draw(2) - 0.5) * every,
          past = ground.pastBattle(x, y);
        if (past > treesTo || !this.isSown(x, y)) continue;
        const region = this.regionAt(x, y),
          spec = region.spec,
          base =
            GROWTH[region.kind] ||
            (spec && (spec.trees !== null || spec.rocks !== null || spec.plants !== null) ? { trees: 0, rocks: 0, plants: 0 } : null);
        if (!base || (spec?.every ?? SOWN_EVERY) !== every) continue;
        const treesRate = spec?.trees ?? base.trees,
          rocksRate = spec?.rocks ?? base.rocks,
          plantsRate = spec?.plants ?? base.plants,
          what = draw(3),
          thick =
            spec && spec.clearings !== null
              ? spec.clearings <= 0
                ? 1
                : spec.clearings >= 1
                  ? 0
                  : noise(x / 640, y / 640 + 20) > spec.clearings * 2 - 1
                    ? 1
                    : 0.05
              : region.kind === 'wood'
                ? noise(x / 640, y / 640 + 20) > -0.22
                  ? 1
                  : 0.05
                : noise(x / 520 + 60, y / 520) > 0.05
                  ? 1.7
                  : 0.35,
          regionKinds = (spec && specKinds.get(spec)) || defaultKinds;
        let kind = null;
        // (a region that names its things may have none of a kind: then another has its place)
        const has = list => !spec || list.length > 0;
        if (has(regionKinds.trees) && what < treesRate * thick) kind = regionKinds.trees;
        else if (past < reach && has(regionKinds.rocks) && what > 1 - rocksRate * thick) kind = regionKinds.rocks;
        else if (past < reach && has(regionKinds.plants) && what > 0.45 && what < 0.45 + plantsRate * thick) kind = regionKinds.plants;
        if (kind?.length) put(pick(kind, draw(6)), x, y, 360 * draw(4), 0.85 + 0.35 * draw(5));
      }
  }
}
