export const LANGUAGES = Object.freeze([
  'ENGLISH',
  'GERMAN',
  'FRENCH',
  'SPANISH',
  'ITALIAN',
  'JAPANESE',
  'KOREAN',
  'CHINESE',
  'RUSSIAN',
  'POLISH',
  'THAI'
]);
// What each language calls itself, in the order of LANGUAGES.
const LANGUAGE_NAMES = ['English', 'Deutsch', 'Français', 'Español', 'Italiano', '日本語', '한국어', '中文', 'Русский', 'Polski', 'ไทย'];
export const languageLabel = id => LANGUAGE_NAMES[id];
const STORED_LANGUAGE = 'swr-language';
export let activeLanguage = 0;
// The language of the installed game itself, whose recordings are there whatever text a mod brings.
export let installedLanguage = 0;
export let languageRevision = 0;
const views = new Map();
export function onLanguageChange(refresh, phase = 1) {
  views.set(refresh, phase);
  return () => views.delete(refresh);
}
export async function refreshLanguageViews(change) {
  languageRevision++;
  const errors = [];
  for (const phase of [...new Set(views.values())].sort((a, b) => a - b)) {
    const results = await Promise.allSettled(
      [...views].filter(([, p]) => p === phase).map(([fn]) => Promise.resolve().then(() => views.has(fn) && fn(change)))
    );
    errors.push(...results.filter(r => r.status === 'rejected').map(r => r.reason));
  }
  if (errors.length) throw new AggregateError(errors, 'Language refresh failed');
}
export function languageId(value) {
  if (value === null || value === undefined || value === '') return null;
  const id = /^\d+$/.test(String(value)) ? Number(value) : LANGUAGES.indexOf(String(value).toUpperCase());
  return Number.isInteger(id) && id >= 0 && id < LANGUAGES.length ? id : null;
}
export function setActiveLanguage(value) {
  activeLanguage = languageId(value) ?? 0;
}
export function setInstalledLanguage(value) {
  installedLanguage = languageId(value) ?? 0;
}

// The language the player picked in the Tweaks menu, or null when they never did. A worker has no storage of its own: it
// is told the language by the page.
export function storedLanguage() {
  try {
    return languageId(localStorage.getItem(STORED_LANGUAGE));
  } catch {
    return null;
  }
}
export function storeLanguage(id) {
  try {
    localStorage.setItem(STORED_LANGUAGE, LANGUAGES[id]);
  } catch {}
}
export function onStoredLanguageChange(changed) {
  globalThis.addEventListener?.('storage', event => {
    if (event.key === STORED_LANGUAGE && languageId(event.newValue) !== null) changed(languageId(event.newValue));
  });
}
export const textFile = id => `Data/Text/MasterTextFile_${LANGUAGES[id]}.dat`;

export async function resolveLanguageText(read, requested = 0, installed = 0) {
  const original = languageId(requested) ?? installed;
  for (const language of new Set([original, installed, 0, ...LANGUAGES.map((_, i) => i)])) {
    const bytes = await read(textFile(language));
    if (bytes) return { language, bytes };
  }
  return { language: original, bytes: null };
}
