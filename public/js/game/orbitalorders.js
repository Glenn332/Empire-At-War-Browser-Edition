import { execute } from './commands.js';
import { executeLand } from './landcommands.js';
import { controlRulesOf } from './controlrules.js';

// The same rules apply to the displayed markers and to the host's live units.
export function availableOnMap(shooter, unit, space, owner) {
  if (!unit || shooter.game.over || unit.dead || unit.gone || unit.inside || unit.remote || unit.pilot || unit.diving || unit.ridden || unit.hyper)
    return false;
  const entity = unit.squad || unit;
  if (entity.dead || entity.pilot || entity.entering || entity.arriving) return false;
  if (space) {
    if (shooter.game.spaceNet?.role === 'client' && shooter.game.spaceNet.pilotName(unit)) return false;
    return entity.player === owner && !unit.suspended && !unit.construction && !unit.scriptHidden && shooter.ov.takeable(entity, owner);
  }
  if (shooter.netClient && shooter.game.shooterNet.playerUnits().has(unit)) return false;
  if (entity.crew && !entity.crew.in && !shooter.netClient) return false;
  return unit.side === owner && unit.squad && entity.isMobile && entity.selectable !== false &&
    entity !== shooter.rideQ && entity !== shooter.body?.squad && !entity.members.some(member => member.remote || member.pilot);
}

// Both maps use the surface connection so a handoff can release the previous
// pilot and assign the next one in a single host action.
export function mapOrder(network, peer, message) {
  const game = network.game;
  const land = game.shooter;
  const link = land?.link;
  const space = message.space;
  if (!link || link.gone || game.over || !game.setup.orbitalNet || !network.peers.has(peer) || typeof space !== 'boolean') return null;
  const { fronts } = link;
  if (space ? !link.ready || fronts?.space || link.space.orbitalWin : fronts?.surface) return null;
  const side = game.players.findIndex(player => (player.human && player.peer === peer) || player.peers?.includes(peer));
  if (side < 0 || game.setup.spectators?.includes(peer)) return null;
  const fleet = link.space?.spaceNet;
  const shooter = space ? link.space.spaceShooter : land;
  const owner = space ? fleet?.seatOf(peer) : side;
  if (space && (!owner || !fleet.peers.has(peer) || !fronts.canEnterSpace(side))) return null;
  const resolve = id => {
    if (!Number.isSafeInteger(id)) return null;
    const entity = space ? fleet.find(id) : network.byId.get(id);
    const unit = entity?.isSquad ? entity.fighters[0] : entity;
    return availableOnMap(shooter, unit, space, owner) ? unit : null;
  };
  if (message.k === 'sh-map-move') {
    const { ids, x, y } = message;
    if (!Array.isArray(ids) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    const world = shooter.world;
    if (space) {
      if (x < world.min.x || y < world.min.y || x > world.max.x || y > world.max.y) return null;
    } else {
      const edge = (world.n - 1) * 20;
      if (x < 0 || y < 0 || x > edge || y > edge) return null;
    }
    const entities = new Set();
    for (const id of ids.slice(0, 200)) {
      const unit = resolve(id);
      if (unit) entities.add(unit.squad || unit);
    }
    if (!entities.size) return null;
    const command = { c: 'move', u: Array.from(entities, entity => entity.id), x, y };
    if (space) shooter.ov.issue(command, entities, order => execute(world, owner, order));
    else {
      land.ov.hold(entities, command, side);
      executeLand(game, side, command);
    }
    return null;
  }
  if (message.k !== 'sh-map-take' || game.world.time < network.mapReadyAt.get(peer) || performance.now() < fleet?.mapReadyAt.get(peer))
    return null;
  const unit = resolve(message.id);
  if (!unit) return null;
  if (space) {
    const entity = unit.squad || unit,
      rules = controlRulesOf(shooter.world);
    if (!rules.allows('Take_Over') || !rules.allowsCraft(entity)) return null;
    shooter.ov.unhold(entity);
    fleet.take(peer, entity);
    land.ov.remoteFree(peer);
    return { id: entity.id };
  }
  const taken = land.ov.remoteTake(peer, message.id, true);
  if (!taken) return null;
  fleet?.free(peer);
  land.names.set(taken.unit, network.peerName(peer));
  return { id: network.idOf(taken.unit), drive: taken.seat === 'drive' };
}
