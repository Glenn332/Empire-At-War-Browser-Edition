import assert from 'node:assert/strict';
import { GalacticGame } from '../public/js/game/galactic.js';
import { SpeechPlayer } from '../public/js/speech.js';

// The victory movies queue their spoken lines with speech.replace() while the campaign is over. Only the speech
// player's update() loads and starts a queued line, so the frame loop must keep calling it after `over` is set.
const G = GalacticGame.prototype;
globalThis.requestAnimationFrame = () => 0;
globalThis.document = { getElementById: () => null };
// The score dialog needs the game's UI resources, which this test does not have: report them missing.
globalThis.fetch = async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '' });

const started = [];
const makeAudio = () => {
  const node = () => ({ connect() {}, disconnect() {}, gain: { value: 1 }, playbackRate: { value: 1 } });
  const ctx = {
    state: 'running',
    currentTime: 0,
    createGain: node,
    createBufferSource: () => ({ ...node(), start: () => started.push(ctx.currentTime), stop() {} })
  };
  const events = new Map([['UW_END_CINEMATIC_00', { name: 'UW_END_CINEMATIC_00', files: ['a_ENG.mp3'], textIds: ['T'], volume: 100 }]]);
  const audio = { ctx, master: {}, voiceVolume: 1 };
  audio.speech = new SpeechPlayer(audio, { events, readBuffer: async () => ({ duration: 5 }) });
  return audio;
};
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
};
const frameGame = audio => {
  const game = {
    audio,
    over: false,
    story: null,
    last: 0,
    capped: () => false,
    menus: null,
    storyMovie: null
  };
  game.frame = G.frame.bind(game);
  return game;
};

// Victory: the finale movie fires its speech cue on a frame after the campaign ended.
{
  started.length = 0;
  const audio = makeAudio(),
    game = frameGame(audio);
  game.over = true;
  game.storyMovie = {
    cued: false,
    update() {
      if (this.cued) return;
      this.cued = true;
      audio.speech.replace('UW_END_CINEMATIC_00');
    }
  };
  for (let now = 16; now < 200; now += 16) {
    game.frame(now);
    await settle();
  }
  assert.equal(started.length, 1, 'the finale movie line starts playing after over is set');
  assert.equal(audio.speech.queue[0].state, 'playing');
}

// The state a campaign is in when it ends: a menu open and pausing, a story line queued, story signals subscribed.
const endingGame = audio => {
  const game = frameGame(audio);
  const log = { storyDone: 0, closeAll: 0, storyDialog: [], signals: [], menuPauses: 0 };
  const menus = {
    open: true,
    closeAll() {
      log.closeAll++;
      this.open = false;
    }
  };
  Object.assign(game, {
    me: 'Underworld',
    uiPauseReasons: new Set(['menu']),
    controlsLocked: false,
    keys: new Set(),
    mouse: {},
    renderer: { domElement: {} },
    names: {},
    galaxy: {},
    setup: {},
    menus,
    victoryMovieChain() {},
    disposeParticles() {},
    movies: { stop() {}, setPaused() {} },
    storyDialog: {
      close: () => log.storyDialog.push('close'),
      dispose: () => log.storyDialog.push('dispose')
    },
    story: { signal: (...args) => log.signals.push(args), speechFinished() {} },
    screenText: { show() {}, dispose() {} },
    speechStoryDone: () => log.storyDone++,
    setFastForward() {},
    storyMovie: {
      updated: [],
      stop() {},
      update(dt, paused) {
        this.updated.push(paused);
        if (paused || this.cued) return;
        this.cued = true;
        audio.speech.replace('UW_END_CINEMATIC_00');
      }
    }
  });
  game.setUIPause = G.setUIPause.bind(game);
  return { game, log };
};

// A pause left by a menu or dialog when the campaign ends must not keep the line silent, and the menu is closed.
{
  started.length = 0;
  const audio = makeAudio(),
    { game, log } = endingGame(audio);
  audio.speech.suspend();
  await G.endCampaign.call(game, { player: 'Underworld', type: 0 });
  assert.equal(audio.speech.suspended, 0, 'ending the campaign releases speech pauses');
  assert.equal(game.uiPauseReasons.size, 0);
  assert.equal(log.closeAll, 1, 'an open menu is closed so the finale movie is not held paused');
  assert.equal(game.menus.open, false);
  for (let now = 16; now < 200; now += 16) {
    game.frame(now);
    await settle();
  }
  assert.equal(game.storyMovie.updated[0], false, 'the movie is not paused by the closed menu');
  assert.equal(started.length, 1, 'the line plays although a pause was held when the campaign ended');
}

// A menu that finishes opening after the end must not suspend speech again.
{
  started.length = 0;
  const audio = makeAudio(),
    { game } = endingGame(audio);
  await G.endCampaign.call(game, { player: 'Underworld', type: 0 });
  game.setUIPause('menu', true);
  assert.equal(audio.speech.suspended, 0, 'a late menu pause does not re-suspend speech');
  assert.equal(game.uiPauseReasons.size, 0);
  for (let now = 16; now < 200; now += 16) {
    game.frame(now);
    await settle();
  }
  assert.equal(started.length, 1);
}

// Story subscriptions and popups end with the campaign.
{
  const audio = makeAudio(),
    { game, log } = endingGame(audio);
  await G.endCampaign.call(game, { player: 'Underworld', type: 0 });
  assert.equal(log.storyDone, 1, 'the story speech subscription is released');
  assert.equal(game.speechStoryDone, null);
  assert.deepEqual(log.storyDialog, ['dispose'], 'the story dialog is disposed, not just closed');
}

// A line that was queued or still loading before the campaign ended never starts afterwards.
{
  started.length = 0;
  const audio = makeAudio(),
    { game } = endingGame(audio);
  game.story = null;
  audio.speech.replace('UW_END_CINEMATIC_00');
  game.storyMovie.cued = true;
  await G.endCampaign.call(game, { player: 'Underworld', type: 0 });
  assert.equal(audio.speech.queue.length, 0, 'ending the campaign clears queued speech');
  for (let now = 16; now < 200; now += 16) {
    game.frame(now);
    await settle();
  }
  assert.equal(started.length, 0, 'speech queued before the end never starts after it');
}
console.log('ok');
