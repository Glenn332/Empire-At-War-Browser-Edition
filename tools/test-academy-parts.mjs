// Flight Academy's parts with no game installed (tools/test-flight-academy-games.mjs flies them in every game that is):
// their order and marks, the end screen's cards and what each starts, the menu, the lessons a craft or a pilot's
// controls leave out, and Target Practice's drones.
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage ??= { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
const P = await import('../public/js/game/sfacademyparts.js');
const L = await import('../public/js/game/sfacademylessons.js');
const U = await import('../public/js/game/sfacademyui.js');
const E = await import('../public/js/game/sfacademyend.js');
const K = await import('../public/js/game/keybinds.js');
const { academyMethods, academyAccuracy } = await import('../public/js/game/sfacademy.js');
const { difficultyOf } = await import('../public/js/game/sfdifficulty.js');
const { sfBriefing } = await import('../public/js/game/sfbriefing.js');
const { FrontEnd } = await import('../public/js/game/frontend.js');

// The parts, and what follows each.
const ids = P.ACADEMY_PARTS.map(p => p.id);
assert.deepEqual(ids, ['basic', 'heroes', 'types', 'practice']);
assert.equal(P.academyPart('heroes').label, 'Heroes and Villains', 'the part keeps its name: a mode of its own with a like one is planned');
for (const p of P.ACADEMY_PARTS) assert(L.PART_LESSONS[p.id]?.length, `${p.id} has lessons`);
assert.equal(P.academyPart('nonsense').id, 'basic', 'an unknown part is Basic Training');
for (const id of ids.slice(1)) assert(L.PART_LESSONS[id].filter(l => !l.wait).length < L.LESSONS.filter(l => !l.wait).length, `${id} is shorter than Basic Training`);
const all = () => true;
assert.equal(P.nextAcademyPart('basic', all).id, 'heroes');
assert.equal(P.nextAcademyPart('basic', id => id !== 'heroes').id, 'types', 'a part this game has nothing for is passed over');
assert.equal(P.nextAcademyPart('practice', all), null);

// The end screen: next (first, so picked), again, leave.
const cards = id => E.academyCards(P.academyPart(id), all).map(c => [c.head, c.id]);
assert.deepEqual(cards('basic'), [['Next part', 'heroes'], ['Fly again', 'basic'], ['Leave', null]]);
assert.deepEqual(cards('types'), [['Next part', 'practice'], ['Fly again', 'types'], ['Leave', null]]);
assert.deepEqual(cards('practice'), [['Fly again', 'practice'], ['Leave', null]], 'nothing follows Target Practice');
const was = { mapFile: 'M.TED', starfighterMode: 'flight_academy', sfOptions: { academy: 'basic' }, restore: {}, seed: 1, players: [1] };
const next = E.academyNextSetup(was, 'heroes');
assert.deepEqual([next.sfOptions, next.mapFile, next.starfighterMode, next.restore], [{ academy: 'heroes' }, 'M.TED', 'flight_academy', undefined]);
assert.equal(was.sfOptions.academy, 'basic', "the battle just flown keeps its own set-up");

// The finished marks.
assert.equal(P.finishedParts().size, 0);
P.finishPart('types');
P.finishPart('types');
assert.deepEqual([...P.finishedParts()], ['types']);
localStorage.setItem('swr.sfacademy', '{"broken');
assert.equal(P.finishedParts().size, 0, 'a spoilt mark is no mark');
P.finishPart('basic');

// The menu: a button for each part, which starts it.
{
  globalThis.document ??= { createElement: () => ({ style: {} }) };
  let made = null;
  const started = [];
  const front = Object.assign(Object.create(FrontEnd.prototype), {
    starfighter: { academy: id => started.push(id) },
    starfighterList(title, entries) {
      made = { title, entries, buttons: entries.map(() => ({ added: [], classList: { add() {} }, appendChild(c) { this.added.push(c); } })) };
      return made.buttons;
    }
  });
  await front.starfighterAcademy();
  assert.equal(made.title, 'Flight Academy');
  assert.equal(made.entries.length, 4);
  assert.deepEqual(made.buttons.map(b => b.added.length), [1, 0, 0, 0], 'a finished part has its tick');
  for (const [i, e] of made.entries.entries())
    if (!/\(None\)/.test(e.label)) {
      assert.equal(await e.open(), true);
      assert.equal(started.at(-1), ids[i]);
    }
  delete globalThis.document;
}

// The loading screen names the part.
for (const p of P.ACADEMY_PARTS)
  assert.equal(sfBriefing({ starfighterMode: 'flight_academy', sfOptions: { academy: p.id }, teamFactions: ['REBEL', 'EMPIRE'] }, 'Kuat').title, `Flight Academy: ${p.label}`);

// A page flying part `id` in a craft with nothing special, and a battle side that only keeps count.
function page(id, over = {}) {
  const lead = { type: { name: 'Craft', bool: () => false, str: () => '', list: () => [], has: () => false, num: (k, d) => d }, heading: 0, pitch: 0, abilities: [], fstate: {}, maxSpeed: 100 };
  const calls = [];
  const mode = {
    academyPart: P.academyPart(id),
    academyParts: () => ({ target: null }),
    academyHasFoe: () => true,
    academyRole: r => r,
    academyFly: r => calls.push('fly ' + r),
    academyCraftName: () => 'CRAFT',
    academyHeroCost: () => '2,200',
    academyHeroHull: () => 7,
    academySpawnFoe: () => calls.push('foe'),
    academyFoeAbility: null,
    academyDuel() {},
    academySpawnDrone: () => calls.push('drone'),
    academyRearm() {},
    academyFinish: () => calls.push('finish'),
    ...over
  };
  const ui = {
    world: { starfighterMode: mode, time: 0 },
    direct: lead,
    flightInput: { throttle: 0.5, cameraMode: 'chase', usingGamepad: false },
    ctl: {},
    game: { paused: false, audio: null },
    r: {},
    altFire: () => null
  };
  return { ui, calls, lead, mode, lessons: new U.AcademyLessons(ui) };
}
const has = (pg, lessonId) => pg.lessons.has(pg.lessons.lessons.find(l => l.id === lessonId), pg.lessons.context());

// Only Basic Training holds controls back.
{
  const pg = page('basic');
  assert(!K.actionAllowed('FIRE'));
  pg.lessons.dispose();
  assert(K.actionAllowed('FIRE'));
  for (const id of ids.slice(1)) {
    const other = page(id);
    assert(K.actionAllowed('FIRE') && K.actionAllowed('FLIGHT_WING_ATTACK'), `${id}: every control works`);
    other.lessons.dispose();
  }
}

// What a craft, a side or a game lacks is left out.
{
  const h = page('heroes');
  assert(!has(h, 'ability1') && !has(h, 'recharge'), 'a Hero with no ability has no lesson on it');
  h.lead.abilities = [{ def: { kind: 'POWER_TO_WEAPONS', label: 'Rapid Fire', duration: 8, sfHero: {} }, active: false, cooldown: 0 }];
  assert(has(h, 'ability1') && has(h, 'recharge') && !has(h, 'ability2'));
  assert(has(h, 'duel') && !has(h, 'drone'));
  const lone = page('heroes', { academyHasFoe: () => false });
  assert(!has(lone, 'villain') && !has(lone, 'duel') && has(lone, 'drone'), 'no enemy Hero: a drone');
  const t = page('types', { academyRole: r => (r === 'bomber' ? null : r) });
  assert(!has(t, 'bomber') && !has(t, 'run') && !has(t, 'bombard') && has(t, 'interceptor') && has(t, 'multirole'), 'a side with no bomber flies the other two');
  // and the lessons run to the end without them
  const c = t.lessons.context();
  for (let i = 0; i < 40 && !t.calls.includes('finish'); i++) {
    if (t.lessons.at < 0) t.lessons.begin(0, c);
    t.lessons.state.complete = true;
    if (t.lessons.lessons[t.lessons.at].finish) t.lessons.lessons[t.lessons.at].finish(c);
    else t.lessons.begin(t.lessons.at + 1, c);
  }
  assert.deepEqual(t.calls.filter(x => x.startsWith('fly')), ['fly interceptor', 'fly multirole']);
  assert(t.calls.includes('finish'));
}

// A control with no key: its lesson is passed over, unless the pilot flies with a controller.
{
  const pg = page('basic'),
    keep = K.bindings();
  assert(has(pg, 'boost'));
  K.setBindings({ ...keep, FLIGHT_BOOST: [], FLIGHT_TARGET: [] });
  assert(!has(pg, 'boost'), 'no key to boost with');
  assert(has(pg, 'target'), 'the other targeting key still does');
  pg.ui.flightInput.usingGamepad = true;
  assert(has(pg, 'boost'), 'a controller has its own buttons');
  pg.ui.flightInput.usingGamepad = false;
  K.setBindings(keep);
  // (taken off while its lesson is up)
  pg.lessons.begin(pg.lessons.lessons.findIndex(l => l.id === 'boost'), pg.lessons.context());
  K.setBindings({ ...keep, FLIGHT_BOOST: [] });
  pg.lessons.update(1 / 30);
  assert.notEqual(pg.lessons.lessons[pg.lessons.at].id, 'boost', 'and it moves on by itself');
  K.setBindings(keep);
  assert(!/ \/ /.test(L.controlName('FLIGHT_BOOST')), 'a control is named by one key');
  pg.lessons.dispose();
}

// Every text is there, for keys and for a controller.
for (const id of ids) {
  const pg = page(id);
  pg.lead.abilities = Object.keys((await import('../public/js/game/sfheroabilities.js')).SF_HERO_RULES)
    .slice(0, 3)
    .map(kind => ({ def: { kind, label: kind, duration: 4, recharge: 60, sfHero: {} }, active: false, cooldown: 0 }));
  const c = pg.lessons.context();
  for (const X of pg.lessons.lessons)
    for (const pad of [false, true]) {
      const t = (typeof X.title === 'function' ? X.title(c) : X.title) + L.lessonTextFor(X, c, pad);
      assert(!/undefined|NaN|\{|UNBOUND|—/.test(t), `${id} ${X.id}: ${t}`);
      // (starfighter-hud.md: no exclamation marks, two facts to a card at most, and short)
      const text = L.lessonTextFor(X, c, pad);
      assert(!/!/.test(t) && text.split(' · ').length <= 2 && text.split(' ').length <= 20, `${id} ${X.id} breaks the writing guide: ${text}`);
    }
}

// A Hero ability of every kind has its texts, as the pilot's own and as the enemy's; one of a kind not known here has a card
// all the same.
{
  const { SF_HERO_RULES } = await import('../public/js/game/sfheroabilities.js'),
    texts = new Map();
  for (const kind of [...Object.keys(SF_HERO_RULES), 'NEW_KIND']) {
    const st = { def: { kind, label: 'Its Name', duration: 4, recharge: 60, sfHero: {} }, active: false, cooldown: 0 },
      pg = page('heroes', { academyFoeAbility: st });
    pg.lead.abilities = [st, { ...st, def: { ...st.def, recharge: 90 } }];
    const c = pg.lessons.context();
    texts.set(
      kind,
      ['ability1', 'ability2', 'recharge', 'duel'].map(id => {
        const X = pg.lessons.lessons.find(l => l.id === id),
          t = L.lessonTextFor(X, c, false),
          title = typeof X.title === 'function' ? X.title(c) : X.title;
        assert(!/undefined|NaN|\{|!/.test(title + t) && t.split(' ').length <= 20, `${kind} ${id}: ${t}`);
        return t;
      })
    );
  }
  const spare = texts.get('NEW_KIND');
  for (const [kind, [mine, , , foe]] of texts) if (kind !== 'NEW_KIND') assert(mine !== spare[0] && foe !== spare[3], `${kind} has texts of its own`);
  assert(/ AGAIN · /.test(spare[1]) && /IN 60 AND 90 SECONDS/.test(spare[2]), 'a second ability is the next press, with a time of its own');

  // An ability still on from before its lesson has to run out, and be used in the lesson.
  const pg = page('heroes'),
    st = { def: { kind: 'TURBO', label: 'Its Name', duration: 4, recharge: 60, sfHero: {} }, active: true, cooldown: 0 },
    X = pg.lessons.lessons.find(l => l.id === 'ability1'),
    s = {};
  pg.lead.abilities = [st];
  const c = pg.lessons.context();
  assert(!X.done(c, s));
  Object.assign(st, { active: false, cooldown: 60 });
  assert(!X.done(c, s) && st.cooldown === 0, 'ready again for its lesson');
  st.active = true;
  assert(X.done(c, s));
}

// Target Practice's drones: a skill of their own in one battle, and only the pilot's kills count.
{
  const player = { human: false, difficulty: 'easy' },
    world = { players: [player] };
  for (const d of P.ACADEMY_DRONES) assert.equal(difficultyOf(world, { player, sfSkill: d.skill }), d.skill);
  assert.equal(difficultyOf(world, { player }), 'easy', "any other craft keeps its side's");
  assert.equal(new Set(P.ACADEMY_DRONES.map(d => d.color)).size, 4, 'each with a colour of its own');

  const w = {
    time: 0,
    min: { x: -5000, y: -5000 },
    max: { x: 5000, y: 5000 },
    inCone: () => false,
    removeUnit: u => (u.dead = true)
  };
  const mode = {
    ...academyMethods,
    world: w,
    academyScore: { kills: { easy: 0, medium: 0, hard: 0, hardcore: 0 }, shots: 0, hits: 0, onTarget: 0, time: 0 },
    academyParts: () => ({ enSt: {} }),
    clearPoint: (x, y, heading) => ({ x, y, heading }),
    jumpIn() {},
    academyDroneCraft: (st, x, y) => ({ x, y, z: 0, holdFire: true })
  };
  const me = { x: 0, y: 0, z: 0, heading: 0 },
    step = s => {
      w.time += s;
      mode.academyPractice(me);
    };
  step(0.1);
  assert.deepEqual(mode.academyDrones.map(s => s.unit.sfSkill), ['easy', 'medium', 'hard', 'hardcore']);
  assert(mode.academyDrones.every(s => s.unit.sfDrone && s.unit.holdFire), 'none of them shoots');
  const [a, b] = mode.academyDrones.map(s => s.unit);
  a.dead = b.dead = true;
  a.sfHitBy = new Map([[0, w.time]]);
  step(0.1);
  assert.deepEqual(mode.academyScore.kills, { easy: 1, medium: 0, hard: 0, hardcore: 0 }, "a drone lost in a crash is nobody's kill");
  step(2);
  assert(!mode.academyDrones[0].unit, 'gone for a few seconds');
  step(3);
  assert(mode.academyDrones[0].unit && mode.academyDrones[0].unit !== a, 'then back');
  me.x = 9000;
  step(0.1);
  assert(mode.academyDrones.every(s => s.unit && Math.abs(s.unit.x - me.x) < 1200), 'a drone left behind comes in again near the pilot');
  assert.deepEqual([academyAccuracy({ shots: 0, hits: 0 }), academyAccuracy({ shots: 8, hits: 2 })], [0, 25]);
}
console.log('flight academy parts: ok');
process.exit(0);
