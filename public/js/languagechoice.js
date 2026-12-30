// The language of the game's text and voices, as the player picks it in the Tweaks menu.
import { LANGUAGES, activeLanguage, languageId, languageLabel, onStoredLanguageChange, storeLanguage } from './language.js';
import { switchLanguage } from './gamedata.js';
import { findFiles } from './vfs.js';

const TEXT_FILES = '^DATA\\\\TEXT\\\\MASTERTEXTFILE_(' + LANGUAGES.join('|') + ')\\.DAT$';

export const LANGUAGE_TIP =
  'The languages your copy of the game and your mods have. The GOG release has all of its languages; Steam installs one at a time, picked under Properties > Language of the game. Lines and voices a mod has in English only stay English.';

export async function languageChoices() {
  const files = await findFiles(TEXT_FILES).catch(() => []),
    found = files.map(file => languageId(/_([A-Z]+)\.DAT$/i.exec(file)?.[1])).filter(id => id !== null);
  return [...new Set([...found, activeLanguage])].sort((a, b) => a - b).map(id => ({ value: id, label: languageLabel(id) }));
}

// Text on the screen changes at once. Later battles and other pages of the game start in the language too.
export async function chooseLanguage(id) {
  await switchLanguage(id);
  storeLanguage(id);
}

// A battle runs in a frame of its own over the galaxy: a choice made in one of them reaches the other.
onStoredLanguageChange(id => {
  if (id !== activeLanguage) switchLanguage(id).catch(error => console.warn('language', error));
});
