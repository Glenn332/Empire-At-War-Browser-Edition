import { db } from '../gamedata.js';

let rules = { campaign: false, linked: false, skirmish: false, corrupted: false };

export function setTacticalRules(next) {
  rules = { campaign: !!next?.campaign, linked: !!next?.linked, skirmish: !!next?.skirmish, corrupted: !!next?.corrupted };
  return rules;
}
export const tacticalRules = () => rules;
export const setSkirmishRules = on => setTacticalRules({ ...rules, skirmish: !!on });
export const campaignRules = () => rules.campaign && !rules.skirmish;

export function tacticalCost(type) {
  const multiplayer = type.num('Tactical_Build_Cost_Multiplayer', 0);
  if (!campaignRules()) return multiplayer;
  const campaign = type.num('Tactical_Build_Cost_Campaign', 0);
  return campaign > 0 ? campaign : multiplayer;
}

export function padCost(type, faction) {
  let cost = tacticalCost(type);
  if (campaignRules() && rules.corrupted) {
    const scale = parseFloat(db.faction(faction)?.list('Corruption_Tactical_Build_Pad_Price_Multipliers').flatMap(s => s.split(/[\s,]+/)).filter(Boolean)[1]);
    if (Number.isFinite(scale)) cost *= scale;
  }
  return Math.trunc(cost);
}

// Whether an ability with this Activation_Style runs on its own in a tactical battle of the given kind ('space' or
// 'land'). Skirmish_Automatic runs only under skirmish rules: in skirmish and multiplayer battles, or in a campaign
// battle once a story has switched skirmish rules on. Styles that wait for a trigger (Ground_Activated, User_Input,
// Take_Damage...) never run on their own. An ability without the tag uses the default of its kind.
export function runsAutomatically(activationStyle, battleKind, defaultStyle) {
  const style = (String(activationStyle || '').trim() || defaultStyle).toUpperCase();
  switch (style) {
    case 'GLOBAL_AUTOMATIC':
    case 'GALACTIC_AUTOMATIC':
    case 'COMBAT_AUTOMATIC':
      return true;
    case 'SPACE_AUTOMATIC':
      return battleKind === 'space';
    case 'GROUND_AUTOMATIC':
      return battleKind === 'land';
    case 'SKIRMISH_AUTOMATIC':
      return !campaignRules();
    default:
      return false;
  }
}

// A Force_Healing_Ability without Activation_Style is a ground ability.
export const HEAL_DEFAULT_STYLE = 'Ground_Automatic';

export const buildListTag = () => (campaignRules() ? 'Tactical_Buildable_Objects_Campaign' : 'Tactical_Buildable_Objects_Multiplayer');
