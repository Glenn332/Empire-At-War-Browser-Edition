// The drawing side of a game that nobody watches. The game classes take these instead of a real renderer.
import * as THREE from '../public/vendor/three/build/three.module.js';
import { silent, silentAudio, withAnswers } from './standins.mjs';

const renderer = () =>
  withAnswers({
    domElement: silent,
    isMirror: false,
    isWebGLRenderer: false,
    uploadTextureBatches: undefined,
    info: { render: {}, memory: {} }
  });

// The space battle keeps its scene and camera rig on the renderer.
function spaceRenderer() {
  const camera = new THREE.PerspectiveCamera();
  const rig = {
    camera,
    x: 0,
    y: 0,
    dist: 1000,
    yaw: 0,
    pitch: 0,
    fovH: 55,
    setSpec() {},
    apply() {},
    clamp() {},
    pan() {},
    wheel() {},
    tilt() {},
    tacticalReturn() {}
  };
  const shotModels = withAnswers({ prepareSpace: () => Promise.resolve() });
  return withAnswers({ gpu: null, scene: new THREE.Scene(), camera, rig, shotModels, renderer: renderer() });
}

// The command bar of a battle nobody plays from here: nothing selected, no groups, no cursor over it.
const ui = () => withAnswers({ selection: [], groups: new Map(), mouse: {}, bar: null, radar: null });
const land = () => ({ ui: ui(), cine: withAnswers({ on: false }), cam: { start: 1200 } });

// A panel or window that is never opened here.
const closed = () => withAnswers({ open: false, opened: false, active: false, stack: [] });

const galaxyWindows = () => ({ menus: closed(), storyDialog: closed(), galacticLog: closed(), locationUI: closed() });

// The galaxy screen keeps its scripted buttons (campaign scripts read and press them), over a command bar that is not
// drawn. A press other players send may name any part of that bar.
function galaxyScreen(game, hud, ScriptUI) {
  game.human = { factionName: game.me };
  game.ui = ui();
  const scriptUI = new ScriptUI(game, hud);
  const pause = { click: () => game.setUserPaused(!game.userPaused) };
  scriptUI.nativeControls = {
    has: name => hud.comps.has(String(name).toUpperCase()),
    get: name => (name === 'B_PLAY_PAUSE' ? pause : undefined)
  };
  Object.assign(game, { scriptUI, screenText: closed(), movies: closed(), radar: closed(), planetInfo: closed(), ...galaxyWindows() });
}

export const headlessHost = { silent, audio: silentAudio, renderer, spaceRenderer, ui, land, galaxyScreen };
