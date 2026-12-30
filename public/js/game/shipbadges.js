// On a ship's icon in orbit: a bar for the damage it still has and a star for each rank, for mods whose ships remember their
// battles (shiprecords.js).
import { hullOf, lostHardpoints, rankAt } from './shiprecords.js';
import { ownText } from '../ownlabels.js';

const UNHARMED = 0.999;
const colorOf = hull => (hull >= 0.75 ? '#5fe067' : hull >= 0.4 ? '#f2c744' : '#ff5a4d');

function badge(slot, name, style) {
  if (!slot[name]) {
    slot[name] = document.createElement('div');
    Object.assign(slot[name].style, { position: 'absolute', zIndex: 3, ...style });
    slot.el.appendChild(slot[name]);
  }
  slot[name].hidden = false;
  return slot[name];
}
const hide = element => {
  if (element) element.hidden = true;
};

const damageText = (count, hull, lost, hint) =>
  [`${count > 1 ? ownText('Most damaged ship: hull') : ownText('Hull')} ${Math.round(hull * 100)}%`, lost ? ownText('Hardpoints destroyed: {lost}', { lost }) : '', hint].filter(Boolean).join(' · ');

// A slot can hold several ships of one kind: it shows the worst damage and the highest rank.
export function shipBadges(slot, records, rules) {
  const hull = Math.min(1, ...records.map(hullOf)),
    lost = Math.max(0, ...records.map(lostHardpoints)),
    levels = rules?.ranks?.levels,
    rank = levels ? Math.max(0, ...records.map(record => rankAt(levels, record.kept?.experience))) : 0,
    { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = slot.img;
  if (hull < UNHARMED || lost) {
    const bar = badge(slot, 'damageEl', { height: '5px', boxSizing: 'border-box', background: 'rgba(0,0,0,0.75)', border: '1px solid #000', cursor: 'help' });
    if (!bar.firstChild) bar.appendChild(document.createElement('div')).style.height = '100%';
    Object.assign(bar.style, { left: left + 1 + 'px', top: top + height - 6 + 'px', width: Math.max(10, width - 2) + 'px' });
    Object.assign(bar.firstChild.style, { width: Math.round(hull * 100) + '%', background: colorOf(hull) });
    bar.title = damageText(records.length, hull, lost, rules?.lastingDamage?.hint);
  } else hide(slot.damageEl);
  if (rank) {
    const stars = badge(slot, 'rankEl', { color: '#ffd738', font: 'bold 11px sans-serif', textShadow: '0 0 2px #000,0 0 2px #000' });
    stars.textContent = '★'.repeat(rank);
    stars.title = levels[rank].name;
    Object.assign(stars.style, { left: Math.max(0, left + width - stars.offsetWidth) + 'px', top: top + 'px' });
  } else hide(slot.rankEl);
}

export function hideShipBadges(slot) {
  hide(slot.damageEl);
  hide(slot.rankEl);
}
