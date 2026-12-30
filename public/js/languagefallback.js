// The text of a language for a mod that is not translated into it. The original game shows the bare text IDs then; here
// every line without a translation is read in English instead.
// text: the lines of the language, which this fills. english: the lines in English, the mod's when it has its own.
// gameEnglish: the English lines of the game itself, given when the translation is the game's while the mod has its own
// English text. A line the mod wrote anew is then taken from the mod, as its translation still says what the game said.
export function fillFromEnglish(text, english, gameEnglish = null) {
  for (const [id, line] of english) {
    const isRewritten = !!gameEnglish?.has(id) && gameEnglish.get(id) !== line;
    if (isRewritten || !text.has(id)) text.set(id, line);
  }
  return text;
}
