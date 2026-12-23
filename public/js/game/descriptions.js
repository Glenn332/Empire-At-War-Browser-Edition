// What the cards of units ask for before they show a description: whether a mod writes it (descriptionhost.js, only loaded
// when a mod that is on has a <Description_Script>).
import { descriptionScripts } from './gamemodes.js';

let loading = null,
  ready = null;
export function loadDescriptions() {
  loading ||= descriptionScripts()
    .then(async mods => {
      if (mods.length) ready = await (await import('./descriptionhost.js')).Descriptions.create(mods);
    })
    .catch(error => console.warn('The descriptions of mods could not be loaded: ' + error.message));
  return loading;
}

// The lines a mod has in place of a type's own description, or null.
export const describeType = (type, tech) => ready?.type(type, tech) ?? null;
// The lines mods put below a type's description.
export const linesBelow = (type, tech) => ready?.below(type, tech) ?? [];
// The lines about a unit on the map as it is now, and about those of its type beside it.
export const describeUnits = (galaxy, record, levels) => ready?.units(galaxy, record, levels) ?? [];
