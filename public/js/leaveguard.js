const inGame = () => {
  const g = window.game;
  return !!g && !g.setup?.attract && !g.setup?.benchmark;
};

export function leaveTo(url, w = window) {
  w.swrLeaving = true;
  w.location.assign(url);
}

export function reloadPage() {
  window.swrLeaving = true;
  location.reload();
}

// A browser keeps a page that was left whole for its Back button, a battle and its gigabytes with it. It lets go of one that is
// sent a message meanwhile, so each page of the game sends one as it opens. (Other open tabs hear it too, and do nothing.)
function dropKeptPages() {
  const channel = new BroadcastChannel('swr-page-opened');
  channel.onmessage = () => {};
  channel.postMessage(1);
}

export function guardLeaving() {
  if (window.top !== window) return;
  dropKeptPages();
  addEventListener('beforeunload', e => {
    if (window.swrLeaving || !inGame()) return;
    e.preventDefault();
    e.returnValue = '';
  });
  addEventListener('pageshow', () => {
    window.swrLeaving = false;
  });
}
