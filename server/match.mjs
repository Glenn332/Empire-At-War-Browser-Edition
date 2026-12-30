// One game of the room, each in a frame of its own as a page opens a campaign, so nothing of it outlives it.
import { startGalaxyFrame } from '../public/js/game/mpgalaxyframe.js';
import { ownCopy } from '../public/js/game/plainobject.js';

function closeFrame(frame) {
  frame?.contentWindow?.game?.dispose?.();
  frame?.remove();
}

function openCampaign(setup) {
  const galaxy = startGalaxyFrame(setup);
  return {
    game: () => galaxy.frame?.contentWindow?.game,
    close: () => closeFrame(galaxy.frame)
  };
}

function openBattle(setup) {
  let frame = null;
  const open = next => {
    window.matchSetup = next;
    frame = document.createElement('iframe');
    frame.src = 'play.html?match';
  };
  // A battle put back on its own save, for a player who joins it: it goes on in a new frame. Its setup comes from the old
  // one, which a copy lets go of.
  const relaunch = ({ net, ...next }) => {
    const old = frame;
    open({ ...ownCopy(next), net: { ...net, relaunch } });
    setTimeout(() => closeFrame(old), 0);
  };
  open(setup.net ? { ...setup, net: { ...setup.net, relaunch } } : setup);
  return {
    game: () => frame.contentWindow?.game,
    close() {
      closeFrame(frame);
      window.matchSetup = null;
    }
  };
}

export const openMatch = setup => (setup.mode === 'galactic' ? openCampaign(setup) : openBattle(setup));
