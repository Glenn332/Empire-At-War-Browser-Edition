import { ownText } from '../ownlabels.js';
// The countdown for your own fleets on their way into a battle (latefleets.js). Nobody is told about the enemy's.
const SHOW_ARRIVAL = 6;

const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

// The lines for the side on `team` at a time of the battle.
export function lateFleetLines(campaign, team, time) {
  return (campaign?.lateFleets || [])
    .filter(fleet => campaign[fleet.side]?.team === team)
    .flatMap(({ at, arrived, units }) => {
      if (arrived !== undefined) return time < arrived + SHOW_ARRIVAL ? [ownText('Reinforcements have arrived')] : [];
      return [ownText('Reinforcements in {time} (units: {count})', { time: clock(Math.max(0, Math.ceil(at - time))), count: units.length })];
    });
}

export class LateFleetHud {
  constructor(ui) {
    this.ui = ui;
    this.node = document.createElement('div');
    this.node.className = 'late-fleets';
    this.node.hidden = true;
    document.getElementById('hud').append(this.node);
  }

  refresh() {
    const { game, player, world } = this.ui,
      text = game.over ? '' : lateFleetLines(game.setup.campaign, player?.team?.id, world.time).join('\n');
    if (this.node.textContent !== text) this.node.textContent = text;
    this.node.hidden = !text;
  }

  remove() {
    this.node.remove();
  }
}
