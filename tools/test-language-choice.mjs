// The language a player picks: which one a game starts in, and what is shown of a mod without that translation. Each case
// is a page of its own, in a thread, as the files and the language are kept for as long as a page is open.
import assert from 'node:assert/strict';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';

function textFileOf(lines) {
  const entries = Object.entries(lines),
    head = Buffer.alloc(4 + entries.length * 12);
  head.writeUInt32LE(entries.length);
  entries.forEach(([id, line], index) => {
    head.writeUInt32LE(line.length, 8 + index * 12);
    head.writeUInt32LE(id.length, 12 + index * 12);
  });
  return Buffer.concat([head, ...entries.map(([, line]) => Buffer.from(line, 'utf16le')), ...entries.map(([id]) => Buffer.from(id))]);
}

async function openPage({ game, mod = {}, stored = null, query = '', pick = null }) {
  const kept = new Map(stored ? [['swr-language', stored]] : []);
  globalThis.localStorage = { getItem: name => kept.get(name) ?? null, setItem: (name, value) => void kept.set(name, value) };
  globalThis.location = { search: query };
  globalThis.fetch = async input => {
    const url = new URL(String(input), 'http://test/');
    if (url.pathname === '/api/find') {
      const names = Object.keys({ ...game, ...mod }).map(name => `DATA\\TEXT\\MASTERTEXTFILE_${name}.DAT`);
      return new Response(JSON.stringify(names.filter(name => new RegExp(url.searchParams.get('q'), 'i').test(name))));
    }
    if (url.pathname.endsWith('GameConstants.xml')) return new Response('<Root><GameConstants/></Root>');
    const name = /MasterTextFile_(\w+)\.dat$/.exec(url.pathname)?.[1],
      lines = (!url.searchParams.has('base') && mod[name]) || game[name];
    return lines ? new Response(textFileOf(lines)) : new Response(null, { status: 404 });
  };
  const { db, loadGameData } = await import('../public/js/gamedata.js');
  const language = await import('../public/js/language.js');
  const { languageChoices, chooseLanguage } = await import('../public/js/languagechoice.js');
  const { spokenLanguages } = await import('../public/js/localizedmedia.js');
  await loadGameData();
  if (pick !== null) await chooseLanguage(pick);
  return {
    language: language.LANGUAGES[language.activeLanguage],
    text: Object.fromEntries(db.text),
    choices: (await languageChoices()).map(choice => choice.label),
    spoken: spokenLanguages().map(id => language.LANGUAGES[id]),
    stored: kept.get('swr-language') ?? null
  };
}

if (!isMainThread) parentPort.postMessage(await openPage(workerData));
else {
  const page = setting =>
    new Promise((resolve, reject) =>
      new Worker(new URL(import.meta.url), { workerData: setting }).once('message', resolve).once('error', reject)
    );
  const ENGLISH = { SHIP: 'Ship', HERO: 'Hero' },
    GERMAN = { SHIP: 'Schiff', HERO: 'Held' },
    game = { ENGLISH, GERMAN },
    mod = { ENGLISH: { SHIP: 'Ship', HERO: 'New Hero', OWN: 'Own' } };
  const [plain, stored, asked, picked, gone, onlyGerman, onlyGermanMod, modded, translated, foreign] = await Promise.all(
    [
      { game },
      { game, stored: 'GERMAN' },
      { game, stored: 'GERMAN', query: '?language=English' },
      { game, pick: 1 },
      { game, stored: 'POLISH' },
      { game: { GERMAN } },
      { game: { GERMAN }, mod },
      { game, mod, stored: 'GERMAN' },
      { game, mod: { ...mod, GERMAN: { SHIP: 'Raumschiff', HERO: 'Neuer Held' } }, stored: 'GERMAN' },
      { game: { GERMAN }, mod: { ENGLISH, POLISH: { SHIP: 'Statek' } }, stored: 'POLISH' }
    ].map(page)
  );
  assert.deepEqual([plain.language, plain.text, plain.choices, plain.stored], ['ENGLISH', ENGLISH, ['English', 'Deutsch'], null]);
  assert.deepEqual([stored.language, stored.text], ['GERMAN', GERMAN]);
  assert.equal(asked.language, 'ENGLISH', 'the address of the page goes first');
  assert.deepEqual([picked.language, picked.text, picked.stored], ['GERMAN', GERMAN, 'GERMAN']);
  assert.deepEqual([gone.language, gone.stored], ['ENGLISH', 'POLISH'], 'a choice without text is kept for the mod that has it');
  assert.deepEqual([onlyGerman.language, onlyGerman.choices], ['GERMAN', ['Deutsch']]);
  assert.deepEqual(
    [onlyGermanMod.language, onlyGermanMod.text],
    ['GERMAN', { ...GERMAN, OWN: 'Own' }],
    'a mod in English does not change the language of the game'
  );
  assert.deepEqual(
    [modded.language, modded.text],
    ['GERMAN', { SHIP: 'Schiff', HERO: 'New Hero', OWN: 'Own' }],
    'what a mod renamed or added is read from the mod'
  );
  assert.deepEqual(translated.text, { SHIP: 'Raumschiff', HERO: 'Neuer Held', OWN: 'Own' }, 'a translation by the mod stays');
  assert.deepEqual([foreign.text, foreign.spoken], [{ SHIP: 'Statek', HERO: 'Hero' }, ['POLISH', 'GERMAN', 'ENGLISH']]);
  console.log('Installed, stored and asked languages, the list of choices and mods without a translation passed');
}
