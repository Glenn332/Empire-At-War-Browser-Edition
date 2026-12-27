import { availableOnMap } from './orbitalorders.js';
import { controlRulesOf } from './controlrules.js';
import { ownText } from '../ownlabels.js';

// Markers are collected by the map painters so picking uses exactly the positions
// and visibility of the last displayed frame, even when the other battle is hidden.
export class OrbitMapControls {
  constructor(maps, canvas, space, deployment = false) {
    this.maps = maps;
    this.link = maps.link;
    this.canvas = canvas;
    this.space = space;
    this.markers = [];
    this.selected = new Set();
    canvas.addEventListener('click', event => {
      // Keep the first target even when it moves between clicks.
      if (event.detail === 1) this.firstPick = deployment ? this.nearest(this.point(event))?.unit : this.clicked;
      if (event.detail !== 2 || event.shiftKey || !this.firstPick) return;
      const unit = this.firstPick;
      this.firstPick = null;
      if (this.markers.some(marker => marker.unit === unit) && this.canTake(unit)) this.take(unit);
    });
    // Deployment keeps its existing single-click spawn selection and has no order tools.
    if (deployment) {
      canvas.addEventListener('pointermove', event => {
        const marker = this.nearest(this.point(event));
        canvas.title = marker ? this.describe(marker, true) : '';
      });
      return;
    }
    this.status = document.createElement('div');
    this.status.className = 'orbit-map-status';
    canvas.after(this.status);
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    canvas.addEventListener('pointerdown', event => this.down(event));
    canvas.addEventListener('pointermove', event => {
      this.pointer = this.point(event);
    });
    canvas.addEventListener('pointerleave', () => {
      if (!this.drag) this.pointer = null;
    });
    canvas.addEventListener('pointercancel', () => this.reset());
    canvas.addEventListener('pointerup', event => this.up(event));
  }

  get shooter() {
    return this.space ? this.link.space?.spaceShooter : this.link.shooter;
  }

  reset() {
    this.pointer = this.drag = this.destination = this.firstPick = this.clicked = null;
    this.selected.clear();
    this.markers.length = 0;
    this.bounds = null;
  }

  begin(left, top, scale, minX, maxY, maxX, minY) {
    this.markers.length = 0;
    this.bounds = { left, top, scale, minX, maxY, maxX, minY };
  }

  mark(unit, x, y) {
    this.markers.push({ unit, entity: unit.squad || unit, x, y });
  }

  point(event) {
    const rect = this.canvas.getBoundingClientRect(),
      scale = this.canvas.width / rect.width;
    return { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale, scale };
  }

  nearest(point) {
    if (!point) return null;
    let best = null,
      distance = (9 * point.scale) ** 2;
    for (const marker of this.markers) {
      if (marker.unit.dead) continue;
      const squared = (point.x - marker.x) ** 2 + (point.y - marker.y) ** 2;
      if (squared <= distance) {
        best = marker;
        distance = squared;
      }
    }
    return best;
  }

  available(unit) {
    const shooter = this.shooter;
    const game = this.link.game;
    if (!shooter || game.over || game.setup?.shooterNet?.spectator || shooter.game.observer || shooter.game.spectator) return false;
    if (game.shooterNet && !game.setup?.orbitalNet) return false;
    const owner = this.space ? shooter.game.human : shooter.me;
    return availableOnMap(shooter, unit, this.space, owner);
  }

  canTake(unit) {
    if (this.space ? this.link.fronts?.space : this.link.fronts?.surface) return false;
    const land = this.link.shooter,
      space = this.link.space?.spaceShooter;
    if (this.maps.claiming || !this.available(unit) || this.link.craft.busy || land.waves?.riding() || land.spawning || land.ov.blend || space?.ov.blend)
      return false;
    if (land.world.time < land.readyAt || space?.lift || space?.seatAsk) return false;
    if ((this.space || this.link.inSpace) && space?.state === 'dead') return false;
    if (this.link.inSpace && !['deploy', 'command', 'fly', 'foot', 'gun'].includes(space.state)) return false;
    const rules = controlRulesOf((this.space ? space : land)?.world);
    if (this.space) return land.spaceOffered() && !space.passenger && rules.allows('Take_Over') && rules.allowsCraft(unit);
    return land.ov.takeable(unit) && rules.allowsUnit(unit);
  }

  hostId(unit) {
    return this.space ? this.link.space.spaceNet.hostId(unit.squad || unit) : this.link.game.shooterNet.ids.get(unit);
  }

  async take(unit) {
    const land = this.link.shooter,
      space = this.link.space?.spaceShooter;
    let granted;
    if (land.netClient) {
      const id = this.hostId(unit);
      if (id == null || this.maps.claiming) return;
      this.maps.claiming = true;
      try {
        granted = await land.game.shooterNet.requestMapUnit(this.space, id);
      } finally {
        this.maps.claiming = false;
      }
      if (!granted || unit.dead || this.link.gone || land.game.over) {
        if (!this.link.gone) land.flash(ownText('That unit is unavailable'));
        return;
      }
    }
    this.maps.close(false);
    if (this.link.inSpace) {
      space.waitWave = null;
      if (space.state === 'gun') space.leaveGun();
      else if (space.state === 'command') {
        space.ov.leaveCommand();
        space.openDeploy();
      } else space.leave();
    } else {
      if (land.state === 'command') land.ov.leaveCommand();
      land.ov.release(!granted);
      land.state = 'deploy';
      land.introUntil = 0;
      if (land.introEl) land.introEl.style.display = 'none';
      land.crouched = false;
      land.lastCam = null;
      land.fire = land.zoom = false;
      land.keys.clear();
    }
    if (this.space) {
      if (!this.link.inSpace) this.link.goSpace();
      if (space.state === 'intro') space.endIntro();
      const ship = unit.squad || unit;
      space.ov.unhold(ship);
      space.take(ship);
    } else {
      if (this.link.inSpace) this.link.goSurface();
      if (granted) land.ov.possessFrom(granted.body, granted.drive ? unit.squad : null, unit);
      else land.ov.takeOver(unit, true);
    }
  }

  down(event) {
    if (this.space ? this.link.fronts?.space : this.link.fronts?.surface) return;
    event.preventDefault();
    if (!this.bounds) return;
    this.pointer = this.point(event);
    if (event.button === 2) return this.move(this.pointer);
    if (event.button !== 0) return;
    this.canvas.setPointerCapture(event.pointerId);
    this.drag = this.pointer;
    this.clicked = this.nearest(this.pointer)?.unit;
    this.maps.at = 0;
  }

  up(event) {
    if (!this.drag || event.button !== 0) return;
    const start = this.drag,
      end = this.point(event);
    this.drag = null;
    this.pointer = end;
    const box = Math.hypot(end.x - start.x, end.y - start.y) > 4 * end.scale;
    if (box) this.clicked = null;
    const hits = box
      ? this.markers.filter(
          marker =>
            marker.x >= Math.min(start.x, end.x) &&
            marker.x <= Math.max(start.x, end.x) &&
            marker.y >= Math.min(start.y, end.y) &&
            marker.y <= Math.max(start.y, end.y)
        )
      : [this.markers.find(marker => marker.unit === this.clicked)];
    if (!event.shiftKey) this.selected.clear();
    for (const marker of hits) {
      if (!marker || !this.available(marker.unit)) continue;
      if (!box && this.selected.has(marker.entity)) this.selected.delete(marker.entity);
      else this.selected.add(marker.entity);
    }
    this.destination = null;
    this.maps.at = 0;
  }

  move(point) {
    const bounds = this.bounds,
      x = bounds.minX + (point.x - bounds.left) / bounds.scale,
      y = bounds.maxY - (point.y - bounds.top) / bounds.scale;
    if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) return;
    const targets = new Map();
    for (const { entity, unit } of this.markers) {
      if (this.selected.has(entity) && !targets.has(entity) && this.available(unit)) targets.set(entity, unit);
    }
    if (!targets.size) return;
    if (this.link.shooter.netClient) {
      const ids = Array.from(targets.values(), unit => this.hostId(unit)).filter(Number.isSafeInteger);
      if (!ids.length) return;
      this.link.game.shooterNet.session.send(0, { k: 'sh-map-move', space: this.space, ids, x, y });
    } else {
      const shooter = this.shooter;
      const entities = [...targets.keys()];
      const command = { c: 'move', u: entities.map(entity => entity.id), x, y };
      if (this.space) shooter.ov.issue(command, entities);
      else {
        if (!shooter.ov.on) shooter.ov.hold(entities, command, shooter.me);
        shooter.game.command(command);
      }
    }
    this.destination = { ...point, until: performance.now() + 1800 };
    this.maps.at = 0;
  }

  describe({ unit, entity }, hovering) {
    const name = this.space ? unit.name || entity.name || unit.type.name : this.shooter.nameOf(unit.type);
    const health = unit.maxHealth > 0 ? ' · ' + Math.ceil((100 * unit.health) / unit.maxHealth) + '% health' : '';
    const target = unit.target || entity.target || entity.foe || entity.order?.target;
    let activity = ownText('Idle');
    if (unit.diving || unit.ridden) activity = ownText('Descending');
    else if (unit.construction) activity = ownText('Under construction');
    else if (this.space && unit.pilot?.H) activity = ownText('Launching');
    else if (unit.pilot || entity.pilot || unit.remote || (this.space
      ? this.shooter.game.spaceNet?.pilotName(unit)
      : this.shooter.game.shooterNet?.playerUnits?.().has(unit))) activity = ownText('Player controlled');
    else if (entity.crew && !entity.crew.in && !this.shooter.netClient) activity = ownText('Awaiting crew');
    else if (target && !target.dead && entity.order?.kind !== 'guard') {
      const targetType = target.type || target.members?.[0]?.type;
      const targetName = this.space ? target.name : targetType?.str ? this.shooter.nameOf(targetType) : null;
      activity = targetName ? ownText('Attacking ') + targetName : ownText('Attacking');
    } else if (entity.order?.kind === 'guard') activity = ownText('Guarding');
    else if (entity.order?.kind === 'attackmove') activity = ownText('Attack move');
    else if (entity.order?.kind === 'move' || unit.path?.length || entity.box?.path?.length || entity.moveTry || unit.moving)
      activity = ownText('Moving');
    else if (unit.structure || unit.isStation) activity = ownText('Stationary');
    return name + health + ' · ' + activity + (hovering && this.canTake(unit) ? ownText(' · Double-click to take control') : '');
  }

  paint() {
    const context = this.canvas.getContext('2d'),
      hover = this.nearest(this.pointer);
    context.save();
    context.resetTransform();
    context.lineWidth = 2;
    const ring = (point, radius, color) => {
      context.strokeStyle = color;
      context.beginPath();
      context.arc(point.x, point.y, radius, 0, Math.PI * 2);
      context.stroke();
    };
    if (this.selected.size) {
      const live = new Set();
      for (const marker of this.markers) {
        if (!this.selected.has(marker.entity) || !this.available(marker.unit)) continue;
        live.add(marker.entity);
        ring(marker, 9, '#7cc7ff');
      }
      this.selected = live;
    }
    if (hover) ring(hover, 12, '#fff');
    if (this.destination?.until > performance.now()) ring(this.destination, 14, '#7cc7ff');
    if (this.drag && this.pointer) {
      context.strokeStyle = '#eef3f8';
      context.strokeRect(this.drag.x, this.drag.y, this.pointer.x - this.drag.x, this.pointer.y - this.drag.y);
    }
    context.restore();
    const selection = this.selected.size ? this.selected.size + ownText(' selected · ') : '';
    const detail = hover || (this.selected.size === 1 && this.markers.find(marker => this.selected.has(marker.entity)));
    const text = selection + (detail ? this.describe(detail, !!hover) : this.selected.size ? ownText('Right-click to move') : '');
    if (this.status.textContent !== text) this.status.textContent = text;
    this.canvas.style.cursor = hover ? 'pointer' : 'crosshair';
  }
}
