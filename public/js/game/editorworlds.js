// A space and a land battle as the same set of editing calls: spawn, move, take away, heal and hand over units, pick
// what is under the cursor, place with ghosts, and switch how a team behaves. The battle editor (battleeditor.js) and
// through it the game modes' Lua scripts use these, so neither has to know which battle it is in.
import * as THREE from 'three';
import { SkirmishAI } from './ai.js';
import { orderStop } from './orders.js';

const teamCount = (game, all) => game.setup.emptyBattle?.teams ?? all.length;

// Health and shield carried over from a unit to the one made in its place, as shares of the new maximums.
function copyVitals(from, to, world = null) {
  to.health = to.maxHealth * Math.max(0, Math.min(1, from.health / Math.max(1, from.maxHealth)));
  if (to.maxShield) to.shield = to.maxShield * Math.max(0, Math.min(1, (from.shield || 0) / Math.max(1, from.maxShield || 1)));
  (from.hardpoints || []).forEach((hardpoint, i) => {
    const twin = to.hardpoints?.[i];
    if (!twin || twin.def !== hardpoint.def) return;
    twin.health = hardpoint.health;
    if (!hardpoint.alive && twin.alive) world?.destroyHardpoint?.(to, twin, null);
  });
}

// How far from its middle a land prop can be picked: half its widest side on the ground, measured once.
function propReach(entry) {
  if (!entry.pickReach) {
    const size = new THREE.Box3().setFromObject(entry.grp).getSize(new THREE.Vector3());
    entry.pickReach = Math.max(8, Math.max(size.x, size.y) / 2) || 8;
  }
  return entry.pickReach;
}

function scaleUnit(unit, kind, ratio) {
  if (kind === 'shield') {
    unit.maxShield *= ratio;
    unit.shield *= ratio;
    return;
  }
  if (unit.baseHealth) unit.baseHealth *= ratio;
  unit.maxHealth *= ratio;
  unit.health *= ratio;
}

// ---- space ----------------------------------------------------------------------------------------------------------

export function spaceEditorWorld(game) {
  const world = game.world;
  const player = index => world.players.find(candidate => candidate.id === index);
  const members = entity => (entity.isSquad ? entity.fighters.slice() : [entity]);
  const alive = () => [...world.units.filter(unit => !unit.dead && !unit.squad), ...(world.squads || []).filter(squad => !squad.dead && squad.fighters?.length)];
  // The unit made again for an owner where it stands; keep carries its health, shields, lost hard points and lost
  // fighters over, otherwise it comes back whole.
  const rebuild = (entity, owner, keep) => {
    const lead = entity.isSquad ? entity.fighters.find(fighter => !fighter.dead && fighter.health > 0) : entity;
    if (!owner || !lead || entity.dead) return null;
    const alone = entity.single ? { firstMember: lead.member, flightSize: 1 } : {};
    const made = world.spawn(entity.type, owner, lead.x, lead.y, lead.heading || 0, { unitEra: entity.unitEra, ...alone });
    if (!made) return null;
    if (made.isSquad && keep) {
      const kept = entity.fighters.filter(fighter => !fighter.dead && fighter.health > 0);
      made.fighters.forEach((fighter, i) => {
        if (i >= kept.length) world.removeUnit(fighter);
        else copyVitals(kept[i], fighter, world);
      });
      made.fighters = made.fighters.filter(fighter => !fighter.dead);
    } else if (!made.isSquad) {
      if (keep) copyVitals(entity, made, world);
      made.z = entity.z;
      made.syncObj?.();
    }
    remove(entity);
    return made;
  };
  const remove = entity => {
    for (const unit of members(entity)) world.removeUnit(unit);
    if (entity.isSquad) {
      entity.fighters.length = 0;
      entity.dead = true;
    } else world.handOverStation?.(entity);
    world.recountPop();
  };
  return {
    mode: 'space',
    teamCount: teamCount(game, world.players),
    teamOf: who => (typeof who === 'number' ? who : who?.id ?? -1),
    teamOfEntity: entity => entity.player?.id ?? -1,
    teamInfo(index) {
      const owner = player(index);
      return { label: `Team ${index + 1}`, color: owner?.color?.getHexString ? '#' + owner.color.getHexString() : '#c3ab02', faction: owner?.factionName || '' };
    },
    controlled: () => game.human?.id ?? 0,
    setColor(index, color) {
      player(index)?.color?.set?.(color);
    },
    control(index) {
      const next = player(index),
        old = game.human;
      if (!next || next === old) return;
      old.human = false;
      old.difficulty ||= 'medium';
      next.human = true;
      game.ais = (game.ais || []).filter(ai => ai.player !== next);
      if (old.id !== game.setup.emptyBattle?.observer && !game.ais.some(ai => ai.player === old)) game.ais.push(new SkirmishAI(world, old, old.difficulty));
      game.human = next;
      game.audio.human = next;
      world.viewer = next;
      // the battle interface and its command bar keep the player they act for
      if (game.ui) game.ui.player = next;
      if (game.ui?.bar) game.ui.bar.player = next;
      game.ui?.select?.([]);
      game.ui?.refresh?.();
    },
    ensureCommander(index) {
      const owner = player(index);
      if (owner && !owner.human && !game.ais.some(ai => ai.player === owner)) game.ais.push(new SkirmishAI(world, owner, owner.difficulty || 'medium'));
    },
    groundAt: (x, y) => game.renderer.pickGround(x, y),
    startPlacing(types, onPlace) {
      game.ui.startCustomPlacing(types, onPlace);
    },
    stopPlacing() {
      if (game.ui.placing?.onPlace) game.ui.cancelPlacing();
    },
    placingActive: () => !!game.ui.placing?.onPlace,
    entityAt: (x, y) => game.ui.pick(x, y),
    // A structure or prop under the cursor: anything the battle holds that does not move by itself.
    objectAt(x, y) {
      const picked = game.ui.pick(x, y);
      if (picked) return picked.isSquad || picked.isMobile ? null : picked;
      const ground = game.renderer.pickGround(x, y);
      if (!ground) return null;
      let best = null,
        bestShare = 1;
      for (const unit of world.units) {
        if (unit.dead || unit.squad || unit.isMobile || !unit.obj) continue;
        const reach = Math.max(40, unit.radius || unit.visualRadius || 0),
          share = Math.hypot(unit.x - ground.x, unit.y - ground.y) / reach;
        if (share < bestShare) {
          bestShare = share;
          best = unit;
        }
      }
      return best;
    },
    objectType: ref => ref.type || null,
    objectAlive: ref => !ref.dead,
    mapIndexOf: ref => (!ref.isSquad && ref.mapIndex !== undefined ? ref.mapIndex : -1),
    mapObject: index => world.units.find(unit => unit.mapIndex === index && !unit.dead) || null,
    objectPose(ref) {
      const lead = ref.isSquad ? ref.fighters.find(fighter => !fighter.dead) : ref;
      return lead ? { x: lead.x, y: lead.y, turn: lead.heading || 0 } : null;
    },
    // Puts a structure, ship or squadron at a new spot (a squadron keeps its formation); a unit that moves by itself
    // stops there once it is put down.
    dragObject(ref, x, y, turn, final) {
      const lead = ref.isSquad ? ref.fighters.find(fighter => !fighter.dead) : ref;
      if (!lead) return;
      const dx = x - lead.x,
        dy = y - lead.y;
      for (const unit of members(ref)) {
        unit.x += dx;
        unit.y += dy;
        if (!ref.isSquad) unit.heading = turn;
        unit.syncObj?.();
      }
      if (final && (ref.isSquad || ref.isMobile)) orderStop([ref]);
    },
    removeObject: ref => remove(ref),
    focus(x, y) {
      const rig = game.renderer.rig;
      if (!rig) return;
      rig.x = x;
      rig.y = y;
    },
    tintSelection(tintFor) {
      if (game.renderer.rings) game.renderer.rings.tintFor = tintFor;
    },
    teamColor: index => player(index)?.color || null,
    center: () => ({ x: (world.min.x + world.max.x) / 2, y: (world.min.y + world.max.y) / 2 }),
    async spawn(row, index, x, y, heading, unitEra) {
      const art = game.artFor(row.type);
      if (art) await art;
      const owner = index >= 0 ? player(index) : world.neutral;
      const made = world.spawn(row.type, owner, x, y, heading, { unitEra });
      world.recountPop();
      return made ? [made] : [];
    },
    selection: () => (game.ui?.selection || []).filter(entity => !entity.dead),
    typeOf: entity => entity.type || null,
    positionOf: entity => {
      const lead = entity.isSquad ? entity.fighters[0] : entity;
      return lead ? { x: lead.x, y: lead.y, heading: lead.heading } : null;
    },
    count: index => alive().filter(entity => entity.player?.id === index).length,
    everything: alive,
    unitsOfType: type => alive().filter(entity => entity.type === type || (entity.isSquad ? entity.fighters.some(f => f.type === type) : false)),
    // A ship or squadron is made again at full strength where it is: destroyed hard points (and the shield and hull
    // they carry) and lost fighters come back, which topping up values cannot do.
    heal(entity) {
      const lost = entity.isSquad
        ? entity.fighters.filter(fighter => !fighter.dead).length < entity.type.list('Squadron_Units').length
        : (entity.hardpoints || []).some(hardpoint => !hardpoint.alive);
      if (lost) return rebuild(entity, entity.player, false) || entity;
      for (const unit of members(entity)) {
        unit.health = unit.maxHealth;
        if (unit.maxShield) unit.shield = unit.maxShield;
        unit.shieldDownTimer = 0;
        for (const hardpoint of unit.hardpoints || []) hardpoint.health = hardpoint.maxHealth;
      }
      return entity;
    },
    scaleVitals(entity, type, kind, ratio) {
      for (const unit of members(entity)) if (unit.type === type) scaleUnit(unit, kind, ratio);
    },
    destroy(entity) {
      for (const unit of members(entity)) {
        unit.cannotDie = undefined;
        unit.invulnerable = undefined;
        world.kill(unit, null);
      }
    },
    remove,
    giveTo(entity, index) {
      const owner = player(index);
      return owner && entity.player !== owner ? rebuild(entity, owner, true) : null;
    },
    clearTeam(index) {
      for (const entity of alive()) if (entity.player?.id === index) remove(entity);
    },
    // Units that picked a target on their own let go of it; an attack the player ordered goes on.
    dropTargets(index) {
      for (const entity of alive()) {
        if (entity.player?.id !== index || entity.order?.kind === 'attack') continue;
        if (entity.order?.fs) orderStop([entity]);
        if (entity.isSquad) {
          entity.target = entity.fireTarget = null;
          continue;
        }
        entity.target = null;
        if (entity.enemies) entity.enemies.length = 0;
        for (const hardpoint of entity.hardpoints || []) if (!hardpoint.manual) hardpoint.target = null;
      }
    },
    stopTeam(index) {
      orderStop(alive().filter(entity => entity.player?.id === index && entity.order?.kind !== 'idle'));
    },
    setCalm(index, on) {
      const owner = player(index);
      if (!owner) return;
      world.calmTeams ||= new Set();
      if (on) world.calmTeams.add(owner.team);
      else world.calmTeams.delete(owner.team);
    },
    setInvulnerable(index, on) {
      for (const entity of alive()) if (entity.player?.id === index) for (const unit of members(entity)) unit.invulnerable = on || undefined;
    },
    fog: () => !!world.fog,
    setFog(on) {
      world.fog = on;
    }
  };
}

// ---- land -----------------------------------------------------------------------------------------------------------

export function landEditorWorld(game) {
  const world = game.world;
  const DEGREES = 180 / Math.PI;
  const squads = () => world.squads.filter(squad => !squad.dead && squad.members?.length && !squad.arriving && !squad.craft);
  const props = new Set();
  const lifted = new Set();
  const moveSquad = (squad, x, y, turn, final) => {
    const living = (squad.members || []).filter(unit => !unit.dead),
      lead = living[0];
    if (!lead) return;
    const dx = x - lead.x,
      dy = y - lead.y;
    for (const unit of living) {
      unit.x += dx;
      unit.y += dy;
      unit.z = world.groundZ(unit.x, unit.y);
      unit.path = [];
      unit.heading = turn;
    }
    // infantry hold their places in a formation box that walks for them: it comes along
    const box = world.teamOf?.(squad);
    if (box) {
      box.x += dx;
      box.y += dy;
      box.heading = turn;
      box.speed = 0;
      if (box.path) box.path.length = 0;
    }
    if (final) world.stop(squad);
  };
  const removeSquad = squad => {
    if (squad.grp) {
      game.removeProp(squad);
      props.delete(squad);
      return;
    }
    squad.scriptDespawned = true;
    squad.forming = false;
    for (const unit of squad.members || []) {
      unit.dead = unit.gone = true;
      unit.health = 0;
      unit.target = null;
      world.unstamp(unit);
      if (unit.holder) game.scene.remove(unit.holder);
    }
    if (squad.members) squad.members.length = 0;
  };
  const open = (x, y) => (world.isOpen(x, y) ? { x, y } : world.nearestOpen(x, y) || { x, y });
  return {
    mode: 'land',
    teamCount: teamCount(game, game.players),
    teamOf: who => (typeof who === 'number' ? who : who?.id ?? who?.side ?? -1),
    teamOfEntity: squad => squad.side ?? -1,
    teamInfo(index) {
      return { label: `Team ${index + 1}`, color: game.players[index]?.color || '#c3ab02', faction: game.factions[index] || '' };
    },
    controlled: () => game.me,
    setColor(index, color) {
      if (game.players[index]) game.players[index].color = color;
      if (world.colors?.[index]) world.colors[index].set(color);
    },
    control(index) {
      const from = game.me;
      if (index === from || !game.players[index]) return;
      game.players[from].human = false;
      game.players[from].difficulty ||= 'medium';
      game.players[index].human = true;
      game.me = index;
      world.viewer = index;
      game.ui?.select?.([]);
      game.ui?.refresh?.();
    },
    ensureCommander() {},
    groundAt: (x, y) => game.groundAt(x, y),
    startPlacing(types, onPlace) {
      const ui = game.ui;
      ui.placing = types[0];
      ui.placeList = types;
      ui.placeCustom = { onPlace };
      game.hudTimer = 0;
    },
    stopPlacing() {
      const ui = game.ui;
      if (!ui.placeCustom) return;
      if (ui.placeList?.length && ui.placing === ui.placeList[0]) ui.placing = null;
      ui.placeList = null;
      ui.placeCustom = null;
    },
    placingActive: () => !!game.ui.placeCustom && !!game.ui.placing,
    entityAt: (x, y) => game.unitAt(x, y)?.squad || null,
    // A structure or map prop under the cursor (a prop is found by the ground under the cursor and its size).
    objectAt(x, y) {
      const unit = game.unitAt(x, y);
      if (unit) return unit.squad?.structure ? unit.squad : null;
      const ground = game.groundAt(x, y);
      if (!ground) return null;
      let best = null,
        bestShare = 1;
      for (const entry of game.props || []) {
        if (entry.removed || entry.scriptHidden) continue;
        const share = Math.hypot(entry.x - ground.x, entry.y - ground.y) / propReach(entry);
        if (share < bestShare) {
          bestShare = share;
          best = entry;
        }
      }
      return best;
    },
    objectType: ref => ref.type || null,
    objectAlive: ref => (ref.grp ? !ref.removed : !!ref.members?.some(unit => !unit.dead)),
    // map props are known by their place in the map (a prop placed by an editor has none)
    mapIndexOf: ref => (ref.grp && ref.source?.mapIndex >= 0 ? ref.source.mapIndex : -1),
    mapObject: index => (game.props || []).find(entry => entry.source?.mapIndex === index && !entry.removed) || null,
    objectPose(ref) {
      if (ref.grp) return { x: ref.x, y: ref.y, turn: ((ref.rot?.[2] ?? 0) * Math.PI) / 180 };
      const unit = ref.members?.[0];
      return unit ? { x: unit.x, y: unit.y, turn: unit.heading || 0 } : null;
    },
    async dragObject(ref, x, y, turn, final) {
      if (ref.grp) return game.moveProp(ref, x, y, turn * DEGREES, final);
      if (!ref.structure) return moveSquad(ref, x, y, turn, final);
      const unit = ref.members?.[0];
      if (!unit) return;
      if (!lifted.has(unit)) {
        world.unstamp(unit);
        lifted.add(unit);
      }
      const spin = turn - (unit.heading || 0);
      unit.x = x;
      unit.y = y;
      unit.z = world.groundZ(x, y);
      unit.heading = turn;
      if (unit.holder) {
        unit.holder.position.set(x, y, unit.z);
        unit.holder.rotation.z += spin;
        const fixed = unit.holder.matrixWorldAutoUpdate;
        unit.holder.matrixWorldAutoUpdate = true;
        unit.holder.updateMatrixWorld(true);
        unit.holder.matrixWorldAutoUpdate = fixed;
      }
      if (unit.site) {
        unit.site.x = x;
        unit.site.y = y;
      }
      if (final) {
        world.stamp(unit);
        lifted.delete(unit);
      }
    },
    removeObject: ref => removeSquad(ref),
    focus(x, y) {
      game.view.x = x;
      game.view.y = y;
    },
    tintSelection(tintFor) {
      if (game.selRings) game.selRings.tintFor = tintFor;
    },
    teamColor: index => world.colors?.[index] || null,
    center: () => ({ x: ((world.n - 1) * 20) / 2, y: ((world.n - 1) * 20) / 2 }),
    async spawn(row, index, x, y, heading, unitEra) {
      const spot = open(x, y),
        side = index >= 0 ? index : world.wild;
      if (row.group === 'prop') {
        const entry = await game.addProp({ type: row.type, pos: [x, y, world.groundZ(x, y)], rot: [0, 0, heading * DEGREES], scale: 1 });
        if (entry) props.add(entry);
        return entry ? [entry] : [];
      }
      if (row.group === 'structure') {
        const site = { base: false, side, point: { side: -1, type: row.type }, x: spot.x, y: spot.y, z: world.groundZ(spot.x, spot.y), rot: [0, 0, heading * DEGREES], scale: 1, options: [], structure: null, building: null };
        const unit = await world.finishSite(site, row.type, side);
        return unit?.squad ? [unit.squad] : [];
      }
      const squad = await world.spawn(row.type.name, spot.x, spot.y, heading, side, null, null, null, unitEra);
      return squad ? squad.mates || [squad] : [];
    },
    selection: () => (game.ui?.selection || []).filter(squad => !squad.dead && squad.members?.length),
    typeOf: squad => squad.type || null,
    positionOf: squad => (squad.members?.[0] ? { x: squad.members[0].x, y: squad.members[0].y, heading: squad.members[0].heading } : squad.x !== undefined ? { x: squad.x, y: squad.y } : null),
    count: index => squads().filter(squad => squad.side === index && !squad.structure).length,
    everything: squads,
    unitsOfType: type => squads().filter(squad => squad.type === type || squad.members.some(unit => unit.type === type)),
    // A squad that lost soldiers is made again where it stands with everyone it was made with; otherwise the living
    // are topped up and keep their orders.
    async heal(squad) {
      const living = (squad.members || []).filter(unit => !unit.dead && unit.health > 0),
        lead = living[0],
        roster = squad.roster;
      if (lead && !squad.structure && !props.has(squad) && roster?.length > living.length) {
        // each soldier goes back to its place in the formation, measured from where the first living one stands
        const heading = lead.heading || 0,
          c = Math.cos(heading),
          s = Math.sin(heading),
          from = lead.off || { x: 0, y: 0 };
        const members = roster.map(member => {
          const [ox, oy] = member.o || [from.x, from.y],
            dx = ox - from.x,
            dy = oy - from.y;
          return { ...member, x: lead.x + c * dx - s * dy, y: lead.y + s * dx + c * dy, h: heading, sh: Infinity };
        });
        const made = await world.spawn(squad.type.name, lead.x, lead.y, heading, squad.side, members, null, null, squad.unitEra);
        if (made) {
          removeSquad(squad);
          return made;
        }
      }
      for (const unit of living) {
        unit.health = unit.maxHealth;
        if (unit.maxShield) unit.shield = unit.maxShield;
      }
      return squad;
    },
    scaleVitals(squad, type, kind, ratio) {
      for (const unit of squad.members || []) if (unit.type === type || squad.type === type) scaleUnit(unit, kind, ratio);
    },
    destroy(squad) {
      if (props.has(squad)) return removeSquad(squad);
      for (const unit of [...(squad.members || [])]) {
        unit.invulnUntil = 0;
        if (!unit.dead) world.hurt(unit, unit.health + (unit.shield || 0) + 1e9, null, 'fixed');
      }
    },
    remove: removeSquad,
    async giveTo(squad, index) {
      const living = (squad.members || []).filter(unit => !unit.dead && unit.health > 0),
        lead = living[0];
      if (props.has(squad) || !lead || squad.side === index) return null;
      let made;
      if (squad.structure) {
        const [built] = await this.spawn({ type: squad.type, group: 'structure' }, index, lead.x, lead.y, lead.heading || 0);
        made = built || null;
      } else {
        const members = living.map(unit => ({
          type: unit.type.name,
          ...(unit.rider ? { rider: unit.rider.name } : {}),
          ...(unit.off ? { o: [unit.off.x, unit.off.y] } : {}),
          x: unit.x,
          y: unit.y,
          h: unit.heading || 0,
          sh: Infinity,
        }));
        made = await world.spawn(squad.type.name, lead.x, lead.y, lead.heading || 0, index, members, null, null, squad.unitEra);
      }
      if (!made) return null;
      made.members.forEach((unit, i) => living[i] && copyVitals(living[i], unit));
      if (squad.roster) made.roster = squad.roster;
      removeSquad(squad);
      return made;
    },
    clearTeam(index) {
      for (const squad of squads()) if (squad.side === index) removeSquad(squad);
    },
    // Soldiers that picked a target on their own let go of it. A squad that turned on an attacker carries a leash
    // back to where it stood and is stopped; an attack the player ordered (a foe without a leash) goes on.
    dropTargets(index) {
      for (const squad of squads()) {
        if (squad.side !== index || squad.structure) continue;
        if (squad.foe && squad.leash) world.stop(squad);
        if (!squad.foe) for (const unit of squad.members) unit.target = null;
      }
    },
    stopTeam(index) {
      for (const squad of squads()) if (squad.side === index && !squad.structure) world.stop(squad);
    },
    setCalm(index, on) {
      world.calmSides ||= new Set();
      if (on) world.calmSides.add(index);
      else world.calmSides.delete(index);
    },
    setInvulnerable(index, on) {
      for (const squad of squads()) if (squad.side === index) for (const unit of squad.members) unit.invulnUntil = on ? Infinity : 0;
    },
    fog: () => !game.reveal && game.setup.fog !== false,
    setFog(on) {
      game.setup.fog = on;
      world.fowOn = on;
      game.reveal = !on;
    }
  };
}
