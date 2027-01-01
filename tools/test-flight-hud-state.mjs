// Flight.Get_State exposes craft position and heading, and View.Get_Height returns ground height over land or nil in space.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadFengari } from '../public/js/lua.js';
import { flightState } from '../public/js/game/cockpitdata.js';
import { FlightHud } from '../public/js/game/flighthud.js';

function makeShooter({ x = 0, y = 0, z = 0, heading = 0, roll = 0, view = null, ground = null } = {}) {
  const me = {
    x,
    y,
    z,
    heading,
    roll,
    view,
    speed: 120,
    maxSpeed: 200,
    bonus: { speed: 1 },
    mods: { speed: 1 },
    health: 100,
    maxHealth: 100,
    shield: 50,
    maxShield: 100,
    ionUntil: 0,
    type: { name: 'X_WING', bool: () => false },
    abilities: []
  };
  return {
    me,
    ent: { name: 'Red 1', type: me.type, abilities: [] },
    target: null,
    sq: null,
    score: { kills: 0, assists: 0, deaths: 0, points: 0 },
    offers: null,
    world: { time: 10, ground, fieldsNear: () => [], inField: () => false, units: [] },
    qShow: new THREE.Quaternion(),
    throttle: 0.5,
    boost: 1,
    boosting: false,
    drifting: false,
    control: {},
    gunCharge: 1,
    gunsReady: true,
    armedGuns: [],
    armedLaunchers: [],
    repairShips: { mine: null, canRearm: false },
    alternate: {},
    feel: { strain: 0, ion: () => undefined },
    liking: {}
  };
}

// ---- position and heading in Flight.Get_State ----
{
  const shooter = makeShooter({ x: 125.5, y: -340, z: 88, heading: 1.25, roll: -0.3 });
  const state = flightState(shooter);
  assert.equal(state.X, 125.5, 'X is the craft x coordinate');
  assert.equal(state.Y, -340, 'Y is the craft y coordinate');
  assert.equal(state.Z, 88, 'Z is the craft z coordinate');
  assert.equal(state.Heading, 1.25, 'Heading is the craft heading in radians');
  assert.equal(state.Roll, -0.3, 'Roll is still exposed');
  assert.equal(state.Can_Boost, false);
  shooter.canBoost = true;
  assert.equal(flightState(shooter).Can_Boost, true, 'whether a boost can begin');

  const withView = makeShooter({ x: 10, y: 20, z: 30, heading: 0.1, view: { heading: 2.5, roll: 0.4 } });
  const viewState = flightState(withView);
  assert.equal(viewState.Heading, 2.5, 'Heading prefers me.view.heading when present');
  assert.equal(viewState.Roll, 0.4, 'Roll prefers me.view.roll when present');

  const defaults = makeShooter({ x: undefined, y: undefined, z: undefined, heading: undefined, roll: undefined });
  const defState = flightState(defaults);
  assert.equal(defState.X, 0, 'X defaults to 0');
  assert.equal(defState.Y, 0, 'Y defaults to 0');
  assert.equal(defState.Z, 0, 'Z defaults to 0');
  assert.equal(defState.Heading, 0, 'Heading defaults to 0');
}

// ---- View.Get_Height in a flight HUD script ----
{
  const fengari = await loadFengari();
  const lua = `
    local s = Flight.Get_State()
    got_x, got_y, got_z, got_h = s.X, s.Y, s.Z, s.Heading
    got_h1 = View.Get_Height(100, -50)
    got_zero = View.Get_Height(0, 0)
    got_bad = View.Get_Height("nope", 10)
    function Draw_HUD(Pen) end
  `;
  const landShooter = makeShooter({
    x: 42,
    y: -17,
    z: 99,
    heading: 0.75,
    ground: { surfaceAt: (x, y) => (x === 0 && y === 0 ? 0 : x * 0.5 + y * 0.25) }
  });
  const landHud = new FlightHud(landShooter, 'MY_HUD', fengari, new Map([['MY_HUD', lua]]));
  assert(landHud.runs, 'land HUD script runs without errors');
  assert.equal(landHud.view.Get_Height(100, -50), 37.5, 'Get_Height returns ground surfaceAt height');
  assert.equal(landHud.view.Get_Height(0, 0), 0, 'Get_Height preserves a zero height instead of returning null');
  assert.equal(landHud.view.Get_Height('nope', 10), null, 'Get_Height returns null on bad coordinates');

  const spaceShooter = makeShooter({ x: 1, y: 2, z: 3, heading: 0, ground: null });
  const spaceHud = new FlightHud(spaceShooter, 'MY_HUD', fengari, new Map([['MY_HUD', lua]]));
  assert(spaceHud.runs, 'space HUD script runs without errors');
  assert.equal(spaceHud.view.Get_Height(100, -50), null, 'Get_Height returns null when there is no land map');
}

console.log('flight-hud-state ok');
