// Choosing which ship arrives, for mods that ask for it (<Choose_Reinforcements> in <Battle_Rules>). The reinforcement
// menu has one entry for each type; a right click on it lists the ships of that type still in reserve, and the one picked
// is placed next. Its id goes with the order, and the battle brings that ship (reinforcementArrived in shiprecords.js). A
// plain click brings the strongest.
//
// The rules follow Admiral's Directive by hostileninja.
import { db } from '../gamedata.js';
import { hullOf, lostHardpoints, rankAt, strengthOf } from './shiprecords.js';
import { takeUnitName } from './unitnames.js';
import { ownText } from '../ownlabels.js';

// The rules of the battle on this page. A player who joined simulates nothing and only has the host's to read.
const rulesOf = game => game.setup?.battleRules || game.setup?.hostRules;

const nameOf = type => db.t(type.str('Text_ID')) || type.name;
const percent = share => Math.round(share * 100) + '%';

// The ships of a type a side can still call, strongest first.
export function shipsInReserve(book, team, type) {
  return (book?.waiting || []).filter(record => record.team === team && record.type === type && !record.arrived).sort((a, b) => strengthOf(b) - strengthOf(a));
}

const starsOf = rank => '★'.repeat(rank);

// What the list says about a ship: its name, strength, condition and rank.
export function describeShip(record, rules) {
  const hull = hullOf(record),
    lost = lostHardpoints(record),
    { levels } = rules.ranks || {},
    rank = levels ? rankAt(levels, record.kept?.experience) : 0;
  return [
    record.unitName || nameOf(record.type),
    ownText('Strength {record}/{value}', { record: Math.round(strengthOf(record)), value: record.type.num('AI_Combat_Power', 0) || 0 }),
    ...(rules.lastingDamage ? [hull > 0.999 && !lost ? ownText('Full strength') : ownText('Hull {hull}', { hull: percent(hull) }) + (lost ? ownText(', hardpoints lost: {lost}', { lost }) : '')] : []),
    ...(levels ? [`${starsOf(rank)} ${levels[rank].name}`.trim()] : [])
  ];
}

let shown = null;
export function closeReserve() {
  if (!shown) return;
  removeEventListener('pointerdown', shown.outside, true);
  removeEventListener('keydown', shown.key, true);
  shown.list.remove();
  shown = null;
}

function openReserve(ui, type, ships, rules, { clientX, clientY }, full) {
  closeReserve();
  const list = document.createElement('div'),
    title = document.createElement('p');
  list.className = 'reserve-list';
  list.setAttribute('role', 'menu');
  title.textContent = nameOf(type) + (full ? ownText(': no room to call one in yet') : ownText(': choose a ship'));
  list.append(title);
  for (const record of ships) {
    const line = document.createElement('button');
    line.setAttribute('role', 'menuitem');
    line.disabled = full;
    line.append(...describeShip(record, rules).map(text => Object.assign(document.createElement('span'), { textContent: text })));
    line.onclick = () => {
      closeReserve();
      ui.startPlacing(type, false);
      if (ui.placing) ui.placing.ship = record.gid;
    };
    list.append(line);
  }
  document.body.append(list);
  list.style.left = Math.max(4, Math.min(clientX, innerWidth - list.offsetWidth - 4)) + 'px';
  list.style.top = Math.max(4, Math.min(clientY, innerHeight - list.offsetHeight - 4)) + 'px';
  const outside = event => !list.contains(event.target) && closeReserve(),
    key = event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      closeReserve();
    };
  shown = { list, outside, key };
  addEventListener('pointerdown', outside, true);
  addEventListener('keydown', key, true);
}

// Stars on an entry of the menu for the best rank waiting behind it.
function markRank(entry, ships, levels) {
  const best = Math.max(0, ...ships.map(record => rankAt(levels, record.kept?.experience)));
  if (!best) return;
  const stars = document.createElement('i');
  stars.className = 'reserve-rank';
  stars.textContent = starsOf(best);
  entry.append(stars);
}

// The right click of one entry of the reinforcement menu.
export function offerReserve(ui, entry, type, full) {
  const { game } = ui,
    rules = rulesOf(game);
  if (!rules?.chooseReinforcements || !game.campaignBook || type.list('Squadron_Units').length) return;
  if (rules.ranks) markRank(entry, shipsInReserve(game.campaignBook, game.human.team.id, type), rules.ranks.levels);
  entry.oncontextmenu = event => {
    event.preventDefault();
    event.stopPropagation();
    const ships = shipsInReserve(game.campaignBook, game.human.team.id, type);
    if (ships.length) openReserve(ui, type, ships, rules, event, full);
  };
}

// On the page of a battle that runs on a thread of its own: that ship has arrived.
export function noteArrival(game, gid, arrived) {
  const book = game.campaignBook,
    record = book?.waiting.find(waiting => waiting.gid === gid);
  if (!record) return;
  record.arrived = arrived;
  nameArrival(rulesOf(game), book.called.get(record.team)?.findLast(unit => unit.type === record.type), record);
}

export function nameArrival(rules, unit, record) {
  if (!unit || !record.unitName || !rules?.chooseReinforcements) return;
  const { levels } = rules.ranks || {},
    rank = levels ? rankAt(levels, record.kept?.experience) : 0;
  takeUnitName(unit, record.unitName + (rank ? ` (${levels[rank].name})` : ''));
}
