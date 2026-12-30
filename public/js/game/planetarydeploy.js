// Battlefront uses the same local factories, prices and queues as the tactical view.
import { db } from '../gamedata.js';
import { costOf, isUpgrade } from './land.js';
import { ownLine, ownText } from '../ownlabels.js';

function factories(world, side) {
  const sources = new Map();
  if (side !== world.planetaryDefender || world.planetary?.surface) return sources;
  for (const building of world.units) {
    if (building.dead || !building.structure || building.side !== side) continue;
    for (const type of building.builds || []) {
      if (!isUpgrade(type) && type.has('Company_Units') && !sources.has(type)) sources.set(type, building);
    }
  }
  return sources;
}

export function productionMenu(world, side) {
  const options = [];
  for (const [type, building] of factories(world, side)) {
    options.push({ name: type.name, cost: costOf(type, world.factions[side]), why: world.cantBuy(building, type, side) });
  }
  const queue = world.queues[side].units;
  return { options, credits: Math.floor(world.credits[side]), queued: queue.length, seconds: Math.ceil(queue[0]?.left || 0) };
}

export function orderCompany(world, side, name) {
  const type = db.type(name);
  const building = factories(world, side).get(type);
  if (!building) return 'No surviving factory can train this company';
  return world.buy(building, type, side, true);
}

export class PlanetaryDeploy {
  constructor(shooter) {
    this.shooter = shooter;
    this.game = shooter.game;
    this.row = document.createElement('div');
    this.row.className = 'sh-start';
    shooter.tipEl.before(this.row);
    if (shooter.me === shooter.world.planetaryDefender) {
      this.select = document.createElement('select');
      this.select.className = 'sh-btn';
      this.select.setAttribute('aria-label', ownText('Local companies'));
      this.select.style.cssText = 'flex:1;min-width:0;background:#131b25';
      this.select.onchange = () => this.update();
      this.row.append(this.select);
      this.train = this.button(ownText('Train'), () => {
        const name = this.select.value;
        if (shooter.netClient) this.game.shooterNet.session.send(0, { k: 'sh-train', name });
        else {
          const why = orderCompany(shooter.world, shooter.me, name);
          if (why) shooter.flash(why);
        }
        this.update();
      });
    }
    this.retreat = this.button(ownText('Retreat'), () => {
      if (shooter.netClient) this.game.shooterNet.session.send(0, { k: 'sh-retreat' });
      else this.game.retreatClicked();
    });
  }

  button(label, action) {
    const button = document.createElement('button');
    button.className = 'sh-btn';
    button.textContent = label;
    button.onclick = action;
    this.row.append(button);
    return button;
  }

  update() {
    const { world, me, netClient } = this.shooter;
    const campaign = world.planetary;
    this.row.style.display = !campaign || campaign.surface ? 'none' : '';
    if (!campaign || campaign.surface) return;
    const withdrawing = netClient ? this.game.shooterNet.withdrawing === me : this.game.landRetreat?.active?.player === me;
    this.retreat.disabled = !withdrawing && !campaign.canEvacuate(me);
    this.retreat.textContent = withdrawing ? ownText('Cancel retreat') : ownText('Retreat');
    this.retreat.title = this.retreat.disabled ? ownText('No evacuation route through orbit') : ownText('Withdraw from the ground battle');
    if (!this.select) return;
    const menu = netClient ? this.game.shooterNet.production : productionMenu(world, me);
    const options = menu?.options || [];
    const key = options.map(option => option.name + '/' + option.cost).join();
    if (key !== this.key) {
      this.key = key;
      const previous = this.select.value;
      this.select.replaceChildren(...options.map(({ name, cost }) => {
        const title = db.t(db.type(name)?.str('Text_ID')) || name.replaceAll('_', ' ');
        return new Option(title + ' · ' + cost, name);
      }));
      if (options.some(option => option.name === previous)) this.select.value = previous;
    }
    this.train.style.display = this.select.style.display = options.length ? '' : 'none';
    const selected = options[this.select.selectedIndex];
    this.train.disabled = !selected || !!selected.why;
    this.train.title = ownLine(selected?.why) || ownText('Train at a local factory');
    if (menu) {
      this.shooter.sub.textContent += ' · ' + menu.credits + ' credits';
      if (menu.queued) this.shooter.sub.textContent += ' · ' + menu.queued + ownText(' queued · ') + menu.seconds + ' s';
    }
  }
}
