import { channel, discardFrame } from './galacticmpbattle.js';
import { ownCopy } from './plainobject.js';
import { ownText } from '../ownlabels.js';

// What a galaxy hands the next one besides its setup: the lockstep epoch, who has left, the game speed and the hot
// join seats (kept by reference: they are this window's).
const carried = net => (net ? { epoch: net.epoch, gone: net.gone, speed: net.speed, hot: net.hot } : {});

export function startGalaxyFrame(setup) {
  const session = setup.net.session,
    me = setup.net.me;
  // a player joining a running galaxy starts on the channel the other players are on
  const host = (window.mpGalaxy = { gen: setup.net.galaxyGen | 0, frame: null, setup: null, link: null });
  const open = (s, carry) => {
    const gen = host.gen++,
      link = channel(session, 'g' + gen);
    host.link = link;
    // a galaxy put back on the host's (hot join) opens again in a new window, on the next channel
    host.setup = { ...s, net: { session: link, me, relaunch: next => host.next(next), ...carry } };
    const frame = (host.frame = document.createElement('iframe'));
    frame.title = ownText('Galactic conquest');
    frame.allow = 'autoplay';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483645;background:#000';
    const url = new URL('../../play.html', import.meta.url);
    url.searchParams.set('mp-galaxy', String(gen));
    frame.src = url.href;
    document.body.appendChild(frame);
    frame.focus();
  };
  host.next = s => {
    // the next campaign's setup comes from the old galaxy window: copy it here, or the new galaxy would keep the old
    // window (and every game data table it loaded) alive through it
    const carry = carried(s.net);
    s = ownCopy({ ...s, net: undefined });
    const old = host.frame,
      oldLink = host.link,
      game = old?.contentWindow?.game;
    if (game) {
      game.over = true;
      game.tutorialFx?.leaveMode();
      game.modeSuspended = true;
      game.net?.stop?.();
      game.mpBattles?.current?.frame && game.mpBattles.closeFrame(game.mpBattles.current);
      game.story?.dispose?.();
      game.ai?.dispose?.();
      game.audio?.stopMusic?.();
      game.audio?.ctx?.close?.();
      const r = game.renderer?.renderer || game.renderer;
      r?.dispose?.();
      r?.forceContextLoss?.();
    }
    oldLink?.close();
    setTimeout(() => {
      discardFrame(old);
      open(s, carry);
    }, 0);
  };
  try {
    Object.defineProperty(window, 'game', { configurable: true, get: () => host.frame?.contentWindow?.game });
  } catch {}
  open(setup, carried(setup.net));
  return host;
}

export function galaxyFrameSetup() {
  if (typeof window === 'undefined' || window.parent === window) return null;
  try {
    const h = window.parent.mpGalaxy;
    return h?.frame?.contentWindow === window ? h.setup : null;
  } catch {
    return null;
  }
}
