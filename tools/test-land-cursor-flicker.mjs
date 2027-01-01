// Issue #55: in land battles the Hardware Mouse pointer flickered while the mouse rested near the edge of a squad.
// Idle and walking animation moves a soldier in and out of the pick, and each flip rewrote the CSS cursor.
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { LandUI } = await import('../public/js/game/landhud.js');
const { LandGame } = await import('../public/js/game/landgame.js');
const { UI } = await import('../public/js/game/ui.js');
const { Pointers, tacticalPointer, onPointerFrame } = await import('../public/js/game/pointers.js');

// an element that counts cursor writes and reads url() back quoted, as browsers do
function element() {
  let value = '';
  const el = { writes: 0, style: {} };
  Object.defineProperty(el.style, 'cursor', {
    get: () => value,
    set: v => {
      el.writes++;
      value = v.replace(/url\(([^")]+)\)/, 'url("$1")');
    }
  });
  return el;
}

// ---- redundant cursor writes ----
{
  globalThis.fetch = async () => new Response(null, { status: 404 });
  const el = element(),
    soft = [];
  onPointerFrame(e => e === el && soft.push(e.swrPointer));
  const pointers = new Pointers(el);
  const frame = { frames: ['url(data:a) 0 0, default'], images: [{}], x: 0, y: 0, delay: 100 };
  pointers.show(frame);
  pointers.show(frame);
  new Pointers(el).show(frame);
  assert.equal(el.writes, 1, 'the same cursor is written once per element');
  assert.equal(el.swrPointer.image, frame.images[0], 'the drawn (soft) cursor still gets the frame');
  assert.equal(soft.length, 3, 'and its watchers still hear it');
  pointers.show({ ...frame, frames: ['url(data:b) 0 0, default'] });
  assert.equal(el.writes, 2, 'a different cursor is written at once');
  el.style.cursor = 'pointer';
  pointers.show({ ...frame, frames: ['url(data:b) 0 0, default'] });
  assert.equal(el.style.cursor, 'url("data:b") 0 0, default', 'a cursor changed by someone else is restored');
  pointers.show(null);
  const writes = el.writes;
  pointers.show(null);
  assert.equal(el.writes, writes);
  assert.equal(el.swrPointer, null);
}

// ---- land hover near the edge of a squad ----
const camera = new THREE.PerspectiveCamera(55, 1, 5, 40000);
globalThis.innerWidth = 800;
globalThis.innerHeight = 800;
camera.position.set(0, -300, 300);
camera.up.set(0, 0, 1);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();
camera.updateProjectionMatrix();
const game = Object.create(LandGame.prototype);
Object.assign(game, { camera, iconHits: [], menus: { open: false } });
const soldier = (id, side) => {
  const squad = { id, members: [] },
    u = { x: 0, y: 0, z: 0, aimZ: 6, body: 4, squad, side };
  squad.members.push(u);
  return u;
};
const trooper = soldier(1, 1),
  other = soldier(2, 0);
other.x = 500;
const at = new THREE.Vector3(0, 0, 6).project(camera),
  cx = ((at.x + 1) / 2) * innerWidth,
  cy = ((1 - at.y) / 2) * innerHeight;
// the first screen x right of the soldier where the exact test fails
let edge = cx;
while (game.standHit(trooper, edge, cy) < 1) edge++;

const ui = Object.create(LandUI.prototype);
Object.assign(ui, { game, mouse: { x: edge - 1, y: cy, inside: true }, hover: null });
const pointer = () =>
  tacticalPointer({ land: true, hover: !ui.hover ? null : ui.hover.members[0].side ? 'enemy' : 'own', act: true, attack: true });
const frame = () => {
  const { x, y } = ui.mouse;
  ui.updateHover(game.standHit(trooper, x, y) < 1 ? trooper : game.standHit(other, x, y) < 1 ? other : null);
  return pointer();
};

{
  const seen = [];
  for (let f = 0; f < 12; f++) {
    trooper.x = f % 2 ? -1.5 : 0; // the animation sways the soldier off the resting cursor and back
    seen.push(frame());
    if (f % 2) {
      assert.ok(game.standHit(trooper, ui.mouse.x, cy) >= 1, 'the sway takes the soldier off the exact pick');
      assert.equal(ui.heldAt(ui.mouse.x, cy), trooper, 'a click does what the pointer shows');
    }
  }
  assert.deepEqual(new Set(seen), new Set(['POINTER_ATTACK']), `held: ${seen.join(' ')}`);
  assert.equal(ui.heldAt(ui.mouse.x + 1, cy), null, 'a click elsewhere picks for itself');
}

// another squad under the cursor takes over at once
{
  trooper.x = -1.5;
  other.x = (ui.mouse.x - cx) / (edge - cx) / 10;
  assert.ok(game.standHit(other, ui.mouse.x, cy) < 1);
  assert.equal(frame(), 'POINTER_SELECT');
  assert.equal(ui.hover, other.squad);
  other.x = 500;
}

// moving the mouse gets no margin: onto the soldier and off again switches at once
{
  trooper.x = 0;
  ui.mouse.x = cx;
  assert.equal(frame(), 'POINTER_ATTACK');
  ui.mouse.x = edge + 1;
  assert.equal(frame(), 'POINTER_MOVE');
  ui.mouse.x = cx;
  assert.equal(frame(), 'POINTER_ATTACK');
}

// a squad that walks away or dies is dropped
{
  trooper.x = 100;
  assert.equal(frame(), 'POINTER_MOVE');
  trooper.x = 0;
  frame();
  trooper.squad.dead = true;
  ui.updateHover(null);
  assert.equal(ui.hover, null);
  trooper.squad.dead = false;
}

// a vehicle picked by its model box is kept over the whole box
{
  const u = soldier(3, 1);
  u.inView = true;
  u.inst = { box: new THREE.Box3(new THREE.Vector3(-30, -30, 0), new THREE.Vector3(30, 30, 20)) };
  u.holder = new THREE.Object3D();
  u.holder.updateMatrixWorld();
  const r = game.screenBox(u),
    x = r.x1 - 1,
    y = (r.y0 + r.y1) / 2;
  assert.ok(game.standHit(u, x, y) >= 1.5);
  assert.ok(!game.squadUnder(u.squad, x, y) && game.squadUnder(u.squad, x, y, true));
}

// ---- land clicks inside the hover margin, through the battle's own mouse handlers ----
{
  trooper.x = 0;
  ui.mouse.x = edge - 1;
  frame();
  trooper.x = -1.5;
  frame();
  const x = ui.mouse.x,
    handlers = {},
    listen = (ev, fn) => (handlers[ev] ||= []).push(fn),
    el = { addEventListener: listen },
    commands = [],
    selection = [{ id: 7, members: [{ type: { str: () => '' } }] }];
  game.world = { ally: (a, b) => a === b, units: [] };
  game.groundAt = () => ({ x: 1, y: 2 });
  assert.equal(game.unitAt(x, cy), null, 'the click is off the exact pick');
  assert.equal(ui.heldAt(x, cy), trooper, 'but inside the hover margin');
  Object.assign(game, {
    renderer: { domElement: el },
    life: new AbortController(),
    view: {},
    cam: { steps: [[100, 0]] },
    ui,
    me: 0,
    setup: {},
    cine: { on: false },
    audio: { playVoice: () => false },
    listen,
    command: c => void commands.push(c)
  });
  Object.assign(ui, { selection, movers: () => selection });
  globalThis.document = { documentElement: { addEventListener() {} } };
  game.bindInput();
  const click = (button, armed) => {
    commands.length = 0;
    ui.armed = armed;
    const e = { button, buttons: 0, clientX: x, clientY: cy, target: el, detail: 1, preventDefault() {} };
    for (const ev of ['mousedown', 'mouseup']) for (const fn of handlers[ev]) fn(e);
    assert.equal(commands.length, 1, `${armed || 'plain'} click gives one command`);
    return commands[0];
  };

  // an armed ability fires at the held squad instead of being dropped
  ui.aiming = { kind: 'TEST', units: [{ id: 7, abilityState: () => ({ def: { aim: 'unit' } }) }] };
  const fired = click(0, 'ability:TEST');
  assert.deepEqual([fired.c, fired.t], ['ability', trooper.squad.id]);

  // waypoint, attack-move and guard go to the ground there; a plain order attacks the held enemy
  for (const [button, mode] of [
    [0, 'waypoint'],
    [2, 'attackmove'],
    [2, 'guard']
  ])
    assert.equal(click(button, mode).t, 0, `${mode} does not target the held enemy`);
  assert.equal(click(2, 'attack').t, trooper.squad.id);
  assert.equal(click(2, null).t, trooper.squad.id);
}

// ---- space: the same edge ----
{
  const enemy = { id: 10, sx: 400 };
  const space = Object.create(UI.prototype);
  Object.assign(space, {
    hover: enemy,
    hoverX: 500,
    hoverY: 300,
    overlayFrame: 1,
    pick: () => null,
    systemUnder: () => null,
    sees: () => true,
    screenOf: (s, out) => Object.assign(out, { x: s.sx, y: 300, behind: false }),
    screenRadius: () => 100
  });
  const m = { x: 500, y: 300, inside: true };
  for (const sx of [400, 398, 401, 397]) {
    enemy.sx = sx;
    assert.equal(space.updateHover(m), enemy, `held at ${sx}`);
  }
  // clicks inside the margin act on the held ship, as the pointer shows
  enemy.sx = 390;
  assert.equal(space.updateHover(m), enemy);
  assert.equal(space.heldAt(m.x, m.y), enemy);
  assert.equal(space.heldAt(m.x + 1, m.y), null, 'a click elsewhere picks for itself');
  Object.assign(enemy, { player: { id: 1, team: 1 }, isSquad: true, fighters: [{}] });
  const commands = [],
    selected = [];
  Object.assign(space, {
    player: { id: 0, team: 0 },
    game: { controlsLocked: false, command: c => void commands.push(c), message: () => {}, audio: { play: () => {} } },
    r: { dom: {}, pickGround: () => ({ x: 1, y: 2 }) },
    world: { min: { x: -9, y: -9 }, max: { x: 9, y: 9 } },
    lastClick: { t: 0 },
    selection: [],
    pings: [],
    mine: () => [{ id: 7, isSquad: true }],
    select: list => selected.push(...list),
    canSelect: () => true,
    voiceOf: () => null,
    hardpointAt: () => null,
    pingTarget: () => {},
    sayAttack: () => {},
    sayMove: () => {},
    say: () => {}
  });

  space.drag = { x0: m.x, y0: m.y, x1: m.x, y1: m.y, box: false };
  space.mouseUp({ button: 0, clientX: m.x, clientY: m.y });
  assert.deepEqual(selected, [enemy], 'a left click selects the held ship');

  const run = armed => {
    commands.length = 0;
    space.armed = armed;
    assert.ok(space.runArmed(m.x, m.y));
    return commands[0];
  };
  assert.deepEqual([run('attack').c, commands[0].t], ['attack', enemy.id]);
  assert.equal(run('move').c, 'move');
  assert.equal(run('waypoint').waypoint, true);
  assert.equal(run('attackmove').attack, true);
  assert.equal(run('guard').t, 0, 'guard goes to the point, not the held ship');

  enemy.sx = 370;
  assert.equal(space.updateHover(m), null, 'a ship well off the cursor is dropped');
}

console.log('PASS: the hover holds at the edge of a squad or ship, switches at once on a new target, cursor written only on change');
