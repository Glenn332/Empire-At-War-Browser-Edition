// The options of the game modes (modeOptions): those that hold for a whole battle, by the names and in the numbers of the
// Tweaks screen. The modes of the game and those of mods are read from the same files (Data/XML/Modes and ModScripts), so
// an option a mod adds can be set too. The choices are put where a page keeps them.
import { SettingsError } from './settingserror.mjs';

const { gameModes, modScripts, settingsOf, storeSetting } = await import('../public/js/game/gamemodes.js'),
  { forceRows, landOverlordRow, PILOT_DEFAULTS, PILOT_KEY, pilotRows } = await import('../public/js/game/battlefrontsettings.js');

const MODE_SETTINGS_KEY = 'swr-mode-settings';
const plain = name =>
  String(name)
    .replace(/[\s_-]+/g, '')
    .toLowerCase();

// Land_Tickets is landTickets in the settings of a server.
export const optionName = ({ name }) =>
  name
    .split('_')
    .map((word, index) => (index ? word[0].toUpperCase() + word.slice(1) : word[0].toLowerCase() + word.slice(1)))
    .join('');

export const optionsOf = mode => settingsOf(mode).filter(setting => !setting.personal);

// How many of the number of a row make one of the number it shows.
const FORMAT_SCALES = { tenths: 10, tenths_multiplier: 10, percent_multiplier: 100 };
const scaleOf = ({ format }) => FORMAT_SCALES[format.toLowerCase()] ?? 1;
const wordsOf = ({ choices, zeroText, minimum, maximumText, maximum }) => [
  ...choices.map((word, index) => [word, index + 1]),
  ...(zeroText && minimum <= 0 ? [[zeroText, 0]] : []),
  ...(maximumText ? [[maximumText, maximum]] : [])
];

export function rangeOf(setting) {
  if (setting.toggle) return 'true or false';
  const scale = scaleOf(setting),
    words = wordsOf(setting).map(([word]) => `"${word}"`);
  if (setting.choices.length) return words.join(', ');
  const least = setting.values?.[0] ?? setting.minimum,
    most = setting.values?.at(-1) ?? setting.maximum;
  return [`${least / scale} to ${most / scale}`, ...words].join(', or ');
}

function valueOf(setting, given, where) {
  const wrong = () => new SettingsError(`${where} has to be ${rangeOf(setting)}, not ${JSON.stringify(given)}.`);
  if (setting.toggle) {
    if (typeof given !== 'boolean') throw wrong();
    return given;
  }
  if (typeof given === 'string') {
    const word = wordsOf(setting).find(([text]) => plain(text) === plain(given));
    if (!word) throw wrong();
    return word[1];
  }
  const value = Math.round(given * scaleOf(setting) * 1000) / 1000,
    least = setting.values?.[0] ?? setting.minimum,
    most = setting.values?.at(-1) ?? setting.maximum;
  if (typeof given !== 'number' || !(value >= least && value <= most)) throw wrong();
  return value;
}

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);

// What the owner of the server set, as the settings of the modes and their values.
export function chosenOptions(wanted, modes) {
  const withOptions = modes.filter(mode => optionsOf(mode).length);
  return Object.entries(wanted).flatMap(([modeName, given]) => {
    const mode = modes.find(({ name, id }) => [name, id].some(known => plain(known) === plain(modeName)));
    if (!mode)
      throw new SettingsError(
        `modeOptions: no mode "${modeName}". Those with options are: ${withOptions.map(({ name }) => name).join(', ')}`
      );
    if (!isRecord(given)) throw new SettingsError(`modeOptions.${modeName} has to be a list of options in { }.`);
    const options = optionsOf(mode);
    return Object.entries(given).map(([name, value]) => {
      const setting = options.find(option => plain(option.name) === plain(name));
      if (!setting)
        throw new SettingsError(
          options.length
            ? `modeOptions.${modeName}: no option "${name}". There are: ${options.map(optionName).join(', ')}`
            : `modeOptions.${modeName}: this mode has no options a server can set.`
        );
      return { setting, value: valueOf(setting, value, `modeOptions.${modeName}.${name}`) };
    });
  });
}

// What a page would have in its inputs, its window and its storage. Everything the owner left out is at its default, also
// what an earlier run of the server had set.
function placesOf(chosen) {
  const byInput = new Map(chosen.filter(({ setting }) => setting.input).map(({ setting, value }) => [setting.input, value])),
    pilots = { ...PILOT_DEFAULTS },
    inputs = {},
    flags = {};
  for (const [input, value] of byInput) inputs[input] = value;
  for (const [input, { key, scale }] of Object.entries(pilotRows)) {
    if (byInput.has(input)) pilots[key] = scale ? byInput.get(input) / scale : byInput.get(input);
    inputs[input] = scale ? Math.round(pilots[key] * scale) : pilots[key];
  }
  for (const [input, { flag, initial, scale }] of Object.entries(forceRows)) {
    inputs[input] = byInput.get(input) ?? initial;
    flags[flag] = inputs[input] / scale;
  }
  flags[landOverlordRow.flag] = inputs[landOverlordRow.input] = byInput.get(landOverlordRow.input) ?? false;
  return { inputs, flags, pilots };
}

export async function applyModeOptions(wanted = {}) {
  const chosen = chosenOptions(wanted, [...(await gameModes()), ...(await modScripts())]),
    { inputs, flags, pilots } = placesOf(chosen);
  localStorage.setItem(PILOT_KEY, JSON.stringify(pilots));
  localStorage.removeItem(MODE_SETTINGS_KEY);
  for (const { setting, value } of chosen) if (!setting.input) storeSetting(setting, value);
  // (the frames of the games get the same: realm.mjs)
  window.pageSettings = { settingInputs: inputs, ...flags };
  Object.assign(window, window.pageSettings);
}
