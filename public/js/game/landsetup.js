import { db } from '../gamedata.js';
import { CELL, fogTexture, heightAt } from './terrain.js';

function landBehavior(type, name) {
  return [...type.list('Behavior'), ...type.list('LandBehavior')].some(behavior => behavior.toUpperCase() === name);
}

function arrangeCompanies(game) {
  const arranged = new Set();
  for (const squad of game.world.squads) {
    if (squad.company == null || arranged.has(squad.company) || !squad.members.some(unit => movable(unit, squad.side))) continue;
    arranged.add(squad.company);
    const group = setupGroup(game, squad);
    if (group.members.length < 2) continue;
    const anchor = group.members[0].unit;
    applyPositions(game, positions(game, group, { x: anchor.x, y: anchor.y, h: anchor.heading }, true));
  }
}

// Setup visibility is fixed at deployment. Moving a scout cannot extend the placement area.
function deploymentArea(game) {
  const world = game.world;
  const edge = (world.terrain.size - 1) * CELL;
  const [left, bottom] = game.map?.playMin || [0, 0];
  const [right, top] = game.map?.playMax || [edge, edge];
  const cell = db.constants.num('DesiredLandFOWCellSize', 15);
  const columns = Math.min(512, Math.ceil((right - left) / cell));
  const rows = Math.min(512, Math.ceil((top - bottom) / cell));
  return { left, bottom, right, top, columns, rows, circles: [] };
}

function collectRevealSources(game) {
  const { world } = game;
  const { circles } = game.setupPhase.area;
  const sides = world.campaignSides;
  const markers = [];
  for (const objects of world.mapObjects?.values() || []) {
    for (const object of objects) if (object.mapMarker) markers.push(object);
  }
  for (const object of [...world.units, ...world.points, ...markers]) {
    const type = object.type;
    if (!type || object.dead || object.inside) continue;
    const override = sides && (type.bool('Reveal_For_Attacker') ? sides.attacker : type.bool('Reveal_For_Defender') ? sides.defender : null);
    const side = override ?? (object.mapMarker ? world.sidePlayers.indexOf(object.player) : object.side);
    if (!(side >= 0)) continue;
    if (override == null && !type.bool('Reveal_During_Setup_Phase') && !type.bool('Reveal_During_Setup_Phase_Only') &&
        !(object.speed > 0 && landBehavior(type, 'REVEAL'))) continue;
    const x = object.pos?.[0] ?? object.x;
    const y = object.pos?.[1] ?? object.y;
    const modifier = object.squad && !object.structure ? world.sightMod(object) : 1;
    const radius = Math.max(10, type.num('Land_FOW_Reveal_Range', 0) * modifier);
    const prevention = side === sides?.defender ? type.num('Reinforcement_Prevention_Radius', 0) : 0;
    circles.push({ side, x, y, radius, prevention });
  }
}

// Fill symmetric spans on the fog grid, rounding the radius to a whole number of cells.
function revealCircle(cells, area, centerX, centerY, radius, flag) {
  const { columns, rows } = area;
  const span = (row, half) => {
    if (row < 0 || row >= rows) return;
    const start = row * columns + Math.max(0, centerX - half);
    const end = row * columns + Math.min(columns - 1, centerX + half);
    for (let i = start; i <= end; i++) cells[i] |= flag;
  };
  let x = 0, y = radius, error = 1 - radius;
  do {
    span(centerY + y, x);
    span(centerY - y, x);
    span(centerY + x, y);
    span(centerY - x, y);
    x++;
    if (error >= 0) {
      y--;
      error -= 2 * y;
    }
    error += 2 * x + 1;
  } while (x <= y);
}

function setupCells(game, side) {
  const { area } = game.setupPhase;
  const { left, bottom, right, top, columns, rows, circles } = area;
  const width = (right - left) / columns;
  const height = (top - bottom) / rows;
  const cells = new Uint8Array(columns * rows);
  const attacker = game.world.campaignSides?.attacker === side;
  for (const source of circles) {
    const own = source.side === side;
    if (!own && !(attacker && source.side === game.world.campaignSides.defender)) continue;
    const radius = own ? source.radius : Math.max(source.radius, source.prevention);
    const x = Math.max(0, Math.min(columns - 1, Math.floor((source.x - left) / width)));
    const y = Math.max(0, Math.min(rows - 1, Math.floor((top - source.y) / height)));
    revealCircle(cells, area, x, y, Math.min(Math.round(radius / width), columns + rows), own ? 1 : 2);
  }
  return (x, y) => x >= left + 0.001 && x <= right - 0.001 && y >= bottom + 0.001 && y <= top - 0.001 &&
    cells[Math.floor((top - y) / height) * columns + Math.floor((x - left) / width)] === 1;
}

export function setupVisible(game, side, x, y) {
  const maps = (game.setupVisibility ||= new Map()); // Built once per player, including after a restore.
  if (!maps.has(side)) maps.set(side, setupCells(game, side));
  return maps.get(side)(x, y);
}

export function paintSetupFog(game) {
  if (game.setupFogSide === game.me) return;
  const texture = fogTexture(game.terrain);
  const { data, width } = texture.image;
  for (let index = 0; index < data.length; index++) {
    const x = (index % width) * CELL * 2;
    const y = Math.floor(index / width) * CELL * 2;
    data[index] = setupVisible(game, game.me, x, y) ? 255 : 0;
  }
  texture.needsUpdate = true;
  game.setupFogSide = game.me;
}

function movable(unit, side) {
  return unit?.squad && unit.side === side && unit.speed > 0 && !unit.dead && !unit.inside && !unit.scriptHidden &&
    !unit.squad.arriving && !unit.squad.forming && unit.squad.selectable !== false;
}

function groupOf(world, squad) {
  return world.units.filter(unit => unit.side === squad.side && !unit.dead && !unit.inside &&
    (unit.squad === squad || (squad.company != null && unit.squad?.company === squad.company)));
}

function footprint(unit) {
  const bounds = unit.inst?.box;
  const scale = unit.type.num('Scale_Factor', 1);
  const width = bounds && (bounds.max.x - bounds.min.x) * scale;
  const depth = bounds && (bounds.max.y - bounds.min.y) * scale;
  const radius = unit.body || unit.hitRadius || 0;
  const forward = unit.type.num('Custom_Hard_XExtent', 0) * scale || (depth > 0 ? depth / 2 : radius);
  const lateral = unit.type.num('Custom_Hard_YExtent', 0) * scale || (width > 0 ? width / 2 : radius);
  const spacing = Math.max(width || 0, depth || 0) * 1.2 || radius * 2.4;
  return { forward, lateral, spacing, cosine: Math.cos(unit.heading || 0), sine: Math.sin(unit.heading || 0) };
}

// Test the four axes of the two rectangles. The dragged footprint keeps its original heading.
function overlaps(moving, obstacle, x, y) {
  const other = obstacle.bounds;
  const dx = obstacle.unit.x - x, dy = obstacle.unit.y - y;
  const length = moving.forward * 1.2, width = moving.lateral * 1.2;
  const cosine = Math.abs(moving.cosine * other.cosine + moving.sine * other.sine);
  const sine = Math.abs(moving.cosine * other.sine - moving.sine * other.cosine);
  return Math.abs(dx * moving.cosine + dy * moving.sine) <= length + cosine * other.forward + sine * other.lateral &&
    Math.abs(dy * moving.cosine - dx * moving.sine) <= width + sine * other.forward + cosine * other.lateral &&
    Math.abs(dx * other.cosine + dy * other.sine) <= other.forward + cosine * length + sine * width &&
    Math.abs(dy * other.cosine - dx * other.sine) <= other.lateral + sine * length + cosine * width;
}

function setupGroup(game, squad) {
  const members = groupOf(game.world, squad);
  const excluded = new Set(members);
  const obstacles = game.world.units.filter(unit => !excluded.has(unit) && !unit.dead && !unit.inside &&
    !unit.type.bool('Is_Decoration') && !unit.type.bool('In_Background') && !landBehavior(unit.type, 'TRANSPORT_LANDING'));
  return {
    members: members.map(unit => ({ unit, bounds: footprint(unit) })),
    obstacles: obstacles.map(unit => ({ unit, bounds: footprint(unit) }))
  };
}

function acceptsTerrain(world, unit, x, y) {
  const index = Math.round(y / CELL) * world.n + Math.round(x / CELL);
  const terrain = world.kind[index];
  return !!terrain && (terrain & ~world.maskOf(unit.need || 1)) === 0;
}

// Grow a square one column and one row at a time, anchored at the first member.
function positions(game, group, anchor, initial = false) {
  const { left, right, bottom, top } = game.setupPhase.area;
  const angle = anchor.h + 3 * Math.PI / 4;
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  const placements = [];
  const count = group.members.length;
  for (let index = 0; index < count * count && placements.length < count; index++) {
    const { unit, bounds } = group.members[placements.length];
    const ring = Math.floor(Math.sqrt(index));
    const step = index - ring * ring;
    const column = step < ring ? ring : step - ring;
    const row = step < ring ? step : ring;
    const x = Math.fround(anchor.x + (column * cosine - row * sine) * bounds.spacing);
    const y = Math.fround(anchor.y + (column * sine + row * cosine) * bounds.spacing);
    const valid = (initial ? x > left && x < right && y > bottom && y < top : setupVisible(game, unit.side, x, y)) &&
      acceptsTerrain(game.world, unit, x, y) &&
      !group.obstacles.some(obstacle => overlaps(bounds, obstacle, x, y));
    if (initial && !valid) continue;
    const z = heightAt(game.world.terrain, x, y);
    placements.push({ unit, x, y, z, heading: anchor.h, valid });
  }
  return placements;
}

function placeModel(world, placement) {
  const { unit, x, y, z, heading } = placement;
  const scale = unit.type.num('Scale_Factor', 1);
  const length = unit.type.num('Overall_Length', 0) * scale;
  const width = unit.type.num('Overall_Width', 0) * scale;
  unit.holder.position.set(x, y, z);
  if (length || width) world.alignToGround(unit.holder, placement, length, width, heading);
  else unit.holder.rotation.set(0, 0, heading + Math.PI / 2);
}

function applyPositions(game, placements) {
  const squads = new Set();
  for (const placement of placements) {
    const { unit, x, y, z, heading, valid } = placement;
    if (!valid) continue;
    squads.add(unit.squad);
    unit.x = x;
    unit.y = y;
    unit.z = z;
    unit.heading = heading;
    unit.path.length = 0;
    unit.istep = -1;
    placeModel(game.world, placement);
  }
  for (const squad of squads) {
    const box = game.world.teamOf(squad, true);
    if (!box) continue;
    box.path.length = 0;
    box.heading = squad.members[0].heading;
    squad.ext = true;
  }
  game.hudTimer = 0;
}

export function moveSetupGroup(game, side, command) {
  if (!game.setupPhase || !game.players[side]?.human || ![command.x, command.y, command.h].every(Number.isFinite)) return;
  const squad = game.world.squads.find(candidate => candidate.id === command.q);
  if (!squad?.members.some(unit => movable(unit, side))) return;
  if (game.setupDrag?.group.members.some(member => member.unit.squad === squad)) cancelSetupDrag(game);
  const group = setupGroup(game, squad);
  applyPositions(game, positions(game, group, command));
  if (game.setupDrag) {
    for (const obstacle of game.setupDrag.group.obstacles) obstacle.bounds = footprint(obstacle.unit);
  }
}

export function beginSetupDrag(game, event) {
  cancelSetupDrag(game);
  const unit = game.unitAt(event.clientX, event.clientY);
  if (!movable(unit, game.me) || game.observer || game.spectator) return;
  const start = game.groundAt(event.clientX, event.clientY);
  if (!start) return;
  const group = setupGroup(game, unit.squad);
  if (!group.members.length) return;
  const anchor = group.members[0].unit;
  const color = db.constants.str('SetupPhaseInvalidDragColor').trim().split(/[ ,]+/).map(Number);
  for (const member of group.members) {
    const holder = member.unit.holder;
    member.position = holder.position.clone();
    member.rotation = holder.quaternion.clone();
    member.tint = game.world.skin(member.unit).tint.clone();
  }
  game.setupDrag = { group, start, button: event.button, squad: unit.squad, x: anchor.x, y: anchor.y, heading: anchor.heading, color, valid: true };
}

export function cancelSetupDrag(game) {
  if (!game.setupDrag) return;
  for (const { unit, position, rotation, tint } of game.setupDrag.group.members) {
    unit.holder.position.copy(position);
    unit.holder.quaternion.copy(rotation);
    game.world.skin(unit).tint.copy(tint);
  }
  game.setupDrag = null;
}

function dragOrder(drag, point) {
  const x = point.x - drag.start.x, y = point.y - drag.start.y;
  const rotate = drag.button === 2;
  const angle = rotate ? Math.atan2(y, x) : drag.heading;
  return { c: 'setupMove', q: drag.squad.id, x: drag.x + (rotate ? 0 : x), y: drag.y + (rotate ? 0 : y),
    h: angle < 0 ? angle + 2 * Math.PI : angle };
}

export function previewSetupDrag(game) {
  const drag = game.setupDrag;
  if (game.controlsLocked || game.over || game.menus.open) return cancelSetupDrag(game);
  const mouse = game.ui.mouse;
  const point = game.groundAt(mouse.x, mouse.y);
  if (!point) return;
  const preview = positions(game, drag.group, dragOrder(drag, point));
  drag.valid = preview.every(member => member.valid);
  for (const [index, placement] of preview.entries()) {
    const { unit, valid } = placement;
    placeModel(game.world, placement);
    const tint = game.world.skin(unit).tint;
    if (valid) tint.copy(drag.group.members[index].tint);
    else tint.set(drag.color[0] / 255, drag.color[1] / 255, drag.color[2] / 255, 1);
  }
}

export function finishSetupDrag(game, event) {
  const drag = game.setupDrag;
  if (event.button !== drag.button) return;
  cancelSetupDrag(game);
  const point = game.groundAt(event.clientX, event.clientY);
  if (point && drag.valid && !game.controlsLocked && !game.over && !game.menus.open) game.command(dragOrder(drag, point));
}

export function startLandSetup(game, saved) {
  if (saved && !saved.setupPhase) return;
  if (!saved && !db.constants.bool('SetupPhaseEnabled', false)) return;
  const phase = saved?.setupPhase;
  game.setupPhase = {
    ready: new Set(phase?.ready),
    remaining: phase?.remaining ?? null,
    suspended: phase?.suspended ?? !!game.world.aiSuspended
  };
  if (phase) {
    for (const squad of game.world.squads || []) game.world.teamOf(squad, true);
  }
  game.world.aiSuspended = true;
  game.setupPhase.area = phase?.area ?? deploymentArea(game);
  if (!phase) arrangeCompanies(game);
  if (!phase?.area) collectRevealSources(game);

  game.setupVisibility = new Map();
  game.setupFogSide = null;
}

export function readyForLandBattle(game, side) {
  const phase = game.setupPhase;
  if (!phase || !game.players[side]?.human) return;
  phase.ready.add(side);
  phase.remaining ??= db.constants.num('SetupPhaseCountdownSeconds', 5);
}

export function stepLandSetup(game, seconds) {
  const phase = game.setupPhase;
  if (!phase || phase.remaining === null) return;
  phase.remaining -= seconds;
  if (phase.remaining > 1e-8 && game.players.some((player, side) => player.human && !phase.ready.has(side))) return;
  cancelSetupDrag(game);
  game.setupVisibility = null;
  game.fogPaintWait = 0;
  game.hudTimer = 0;
  game.world.aiSuspended = phase.suspended;
  game.tacticalStory?.generic('end_setup');
  game.setupPhase = null;
}

export function setupPrompt(phase) {
  if (phase.remaining === null) return db.t('TEXT_SETUP_PHASE_PRESS_END');
  return db.t('TEXT_SETUP_PHASE_COUNTDOWN').replace('%d', String(Math.floor(phase.remaining + 0.5)));
}
