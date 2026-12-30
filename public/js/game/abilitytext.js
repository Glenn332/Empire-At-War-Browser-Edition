import { db } from '../gamedata.js';
import { ownText } from '../ownlabels.js';

const known = id => !!id && db.text.has(id.trim().toUpperCase());

export function abilityText(ability, kind, fallback) {
  const pick = (field, suffix) => {
    const own = (ability?.val(field) || '').trim().split(/\s+/)[0];
    if (known(own)) return db.t(own);
    const id = `TEXT_TOOLTIP_ABILITY_${kind}_${suffix}`;
    return known(id) ? db.t(id) : '';
  };
  const ownName = ability?.attrs?.Own_Name || '',
    name = ownName || pick('Alternate_Name_Text', 'NAME') || fallback;
  return { label: name.charAt(0).toUpperCase() + name.slice(1), description: ability?.attrs?.Own_Text || pick('Alternate_Description_Text', 'DESCRIPTION'), ownName };
}

const pretty = kind => String(kind).replace(/_/g, ' ').toLowerCase().replace(/^\w/, letter => letter.toUpperCase());
// What a HUD or screen of a mode flown by players calls an ability: the name a mod gave it (Own_Name), else its kind.
export const pilotName = def => def.ownName || ownText(pretty(def.kind));
