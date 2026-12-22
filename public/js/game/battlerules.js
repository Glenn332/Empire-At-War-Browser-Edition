// What the mods that are on change about how battles work, from <Battle_Rules> in Data/XML/ModScripts. The rules are plain
// data: they go with the battle's setup to the battle thread and to the other players. A battle without them is the
// original's.
import { shieldSideRules } from './shieldsides.js';

const USUAL_WRECKS = 20;
const USUAL_WRECK_CLASSES = ['FRIGATE', 'CAPITAL', 'SUPER'];

// <Wrecks Most="20" Classes="Frigate, Capital, Super" />: how many wrecks stay, and which ships leave one (wrecks.js).
function wreckRules(node) {
  const most = parseInt(node.attrs.Most, 10),
    classes = (node.attrs.Classes || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
  return { most: most >= 0 ? most : USUAL_WRECKS, classes: classes.length ? classes : USUAL_WRECK_CLASSES };
}

const READERS = { Shield_Sides: ['shieldSides', shieldSideRules], Wrecks: ['wrecks', wreckRules] };

// Every rule of one <Battle_Rules> block, with the setting that switches it on and off if it names one.
export function readBattleRules(node) {
  const rules = [];
  for (const [tag, [name, read]] of Object.entries(READERS)) {
    const block = node?.child(tag);
    if (block) rules.push({ name, value: read(block), setting: block.attrs.Setting || null });
  }
  return rules;
}

// The rules of all these mods together. The mod lowest in the list decides when two have the same rule.
export function combinedRules(entries) {
  const combined = {};
  for (const { rules, settings } of entries)
    for (const { name, value, setting } of rules) if (!setting || settings[setting] !== false) combined[name] = value;
  return Object.keys(combined).length ? combined : null;
}
