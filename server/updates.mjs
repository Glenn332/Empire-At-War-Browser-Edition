// Tells a running server that its channel, stable or nightly, has another build than it runs. Players have that one by
// then and cannot get in, so the server changes to it as soon as nobody is there.
const EVERY = 10 * 60 * 1000,
  LONGEST_ANSWER = 15000;

export function watchForUpdates({ feed, build, isFree, update, log, every = EVERY }) {
  let known = build;
  const look = async () => {
    try {
      const answer = await fetch(feed, { cache: 'no-store', signal: AbortSignal.timeout(LONGEST_ANSWER) }),
        newest = answer.ok ? (await answer.json()).build : null;
      if (!newest) return;
      if (newest !== build && newest !== known) log(`Build ${newest} is out. The server changes to it when nobody is in it`);
      known = newest;
    } catch {} // (asked again next time)
    if (known === build || !isFree()) return;
    clearInterval(timer);
    update(known);
  };
  const timer = setInterval(look, every);
  return () => clearInterval(timer);
}
