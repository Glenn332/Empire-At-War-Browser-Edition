// The spoken report of a corruption mission, with its text on screen and the talking head of who gives it.
export function playHologram(game, speechName, hologram) {
  const speech = game.audio?.speech,
    record = speech?.replace?.(speechName);
  if (!record) return;
  if (hologram) game.movies?.play(hologram);
  const id = 'TEXT_SPEECH_' + record.name;
  const offStart = speech.on('start', r => {
      if (r !== record || !r.textId) return;
      game.screenText?.show({ id, textId: r.textId, duration: -1 });
    }),
    end = r => {
      if (r !== record) return;
      offStart();
      offDone();
      offStory();
      game.screenText?.show({ id, remove: true });
      if (hologram) game.movies?.stop?.();
    },
    offDone = speech.on('done', end),
    offStory = speech.on('storydone', end);
}
