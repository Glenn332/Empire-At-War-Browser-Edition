import { db } from '../gamedata.js';
import { storyWorldReward } from './storyworldrewards.js';
import { openDialog } from './dialogs.js';
import { toMainMenu } from './transit.js';
import { TutorialFx } from './tutorialfx.js';
import { activateSpawners } from './landbase.js';
import { finishTutorial } from './tutorialprofile.js';
import { objectFlash } from './guiflash.js';
import { STORY_PARAM } from './storyenums.js';

const key = s =>
  String(s || '')
    .trim()
    .toUpperCase();
const atoi = s => parseInt(String(s ?? '').trim(), 10) || 0;
const present = s => s !== undefined && String(s).length > 0;
const FLASH_KINDS = [
  '',
  'AFFILIATION',
  'FLEET',
  'TROOPS',
  'PLANET_NAME',
  'BASE_BARS',
  'CREDITS',
  'PRODUCTION',
  'COINS',
  'SMUGGLER',
  'SMUGGLED',
  'PLANET_VALUE',
  'WEATHER',
  'PLANET',
  'ABILITY_SLOT'
];
const SLOT_KINDS = {
  SHOW_SMUGGLE_SLOT: 'smuggle',
  HIDE_SMUGGLE_SLOT: 'smuggle',
  SHOW_RAID_SLOT: 'raid',
  HIDE_RAID_SLOT: 'raid',
  SHOW_STEAL_SLOT: 'steal',
  HIDE_STEAL_SLOT: 'steal'
};
const SPECIAL_SLOTS = ['', 'raid', 'smuggle', 'steal', 'blackmarket', 'sabotage'];

// The first object of a type a flash can light: a battle unit, or on the galaxy map the planet's model.
function firstObjectOfType(game, name, planetOf) {
  const unit = (game.world?.units || []).find(candidate => !candidate.dead && key((candidate.type || candidate.def)?.name) === key(name));
  if (unit) return unit;
  const planet = planetOf(name);
  return planet ? game.planetViews?.[planet.index] || null : null;
}

export function tacticalTutorialInput(game, name) {
  const story = game.tacticalStory;
  if (!story) return;
  if (!game.lock) return story.generic?.(name);
  if (story.eventTypes ? story.eventTypes.get('STORY_GENERIC')?.some(event => !event.singleOnly) : game.setup.campaign)
    game.command({ c: 'tutorialInput', name });
}

export const tutorialFx = game => (game.tutorialFx ||= new TutorialFx(game));

export function tutorialReward(host, e) {
  if (storyWorldReward(host, e)) return true;
  const game = host.game,
    p = e.rewards,
    fx = () => tutorialFx(game);
  const g = game.galaxy,
    planetOf = name => g?.planets.find(q => key(q.type.name) === key(name) || key(q.name) === key(name));
  switch (e.reward) {
    case 'FLASH_GUI':
      if (p[0] && !queueFlash(game, p[0])) fx().flashComponent(p[0], { tag: p[1] || '' });
      return true;
    case 'DUAL_FLASH':
      if (present(p[0]) && present(p[1])) {
        const rate = Math.fround(parseFloat(p[1]) || 0);
        game.dualFlash = { time: Math.fround(parseFloat(p[0]) || 0), rate, queue: [], turn: 0, next: rate };
      }
      return true;
    case 'HIDE_TUTORIAL_CURSOR':
      fx().hideArrow(p[0] || '');
      game.dualFlash = null;
      return true;
    case 'FLASH_PLANET_GUI': {
      if (!p[0] || !p[1]) return true;
      const kind = FLASH_KINDS[STORY_PARAM[key(p[1])]];
      const slot = present(p[2]) ? atoi(p[2]) : -1;
      if (!queueFlash(game, p[0], kind, slot)) flashPlanet(game, planetOf(p[0]), kind, slot, p[3], present(p[4]));
      return true;
    }
    case 'FLASH_FLEET_WITH_UNIT': {
      const wanted = key(p[0]);
      const matches = unit => !unit.dead && [unit.type, unit.carries].some(type => type && key(type.name) === wanted);
      const fleet = g?.fleets.find(candidate => !candidate.leg && candidate.units.some(matches));
      if (fleet) {
        const spot = game.lastSpots?.find(candidate => candidate.f === fleet || candidate.fleets?.includes(fleet));
        flashPlanet(game, g.planets[fleet.planet], 'FLEET', spot?.displaySlot ?? fleet.slot ?? 0, p[1]);
      } else {
        const planet = g?.planets.find(candidate => candidate.garrison?.some(matches));
        if (planet) flashPlanet(game, planet, 'TROOPS', -1, p[1]);
      }
      return true;
    }
    case 'FLASH_PRODUCTION_CHOICE': {
      const el = [...document.querySelectorAll('[data-component^="B_CREATE_"]')].find(b => key(b._type?.name) === key(p[0]));
      if (el) {
        fx().flashElement(el, '', {});
        fx().pointAt({ el, tag: p[1] || '' });
      }
      return true;
    }
    case 'FLASH_SPECIAL_ABILITY': {
      const el = [...document.querySelectorAll('[data-component^="SPECIAL_BUTTON_"]')].find(b => key(b._ability || b.title) === key(p[0]));
      if (el) {
        fx().flashElement(el, '', {});
        fx().pointAt({ el, tag: p[1] || '' });
      }
      return true;
    }
    case 'FLASH_ADVANCED_MAP_OBJECT': {
      const el = [...document.querySelectorAll('[data-component^="BUILD_PAD"]')].find(b => key(b._type?.name) === key(p[0]));
      if (el) fx().flashElement(el, '', { count: 6 });
      return true;
    }
    case 'HIGHLIGHT_OBJECT': {
      const on = atoi(p[1]) !== 0,
        id = present(p[2]) ? atoi(p[2]) : -1;
      const planet = planetOf(p[0]);
      if (planet && game.planetViews) {
        const scene = game.scene || game.renderer?.scene;
        if (scene) fx().highlight(planet, on, { scene, position: { x: planet.pos[0], y: planet.pos[1], z: planet.pos[2] || 0 } });
        if (id !== -1) fx().marker(id, on ? { planet } : null);
        return true;
      }
      const unit = (game.world?.units || []).find(u => !u.dead && key(u.type?.name) === key(p[0]));
      if (unit) {
        const parent = unit.holder || unit.mesh || unit.inst?.root;
        if (parent) fx().highlight(unit, on, { parent });
        if (id !== -1) fx().marker(id, on ? { unit } : null);
      }
      return true;
    }
    case 'SHOW_COMMAND_BAR': {
      const show = atoi(p[0]) !== 0,
        names = g ? ['I_MAIN_COMMANDBAR'] : ['I_MAIN_SKIRMISH', 'I_MAIN_REINFORCE'];
      document.body.classList.toggle('commandbar-hidden', !show);
      for (const n of names)
        for (const el of document.querySelectorAll(`[data-component="${n}"]`)) el.style.visibility = show ? '' : 'hidden';
      return true;
    }
    case 'TUTORIAL_DIALOG':
      openTutorialDialog(game, p[0], atoi(p[1]) !== 0);
      return true;
    case 'SHOW_SPECIAL_SLOT': {
      const planet = planetOf(p[0]),
        kind =
          SPECIAL_SLOTS[atoi(p[1])] ||
          {
            RAID_SLOT: 'raid',
            SMUGGLE_SLOT: 'smuggle',
            STEAL_SLOT: 'steal',
            BLACK_MARKET_SLOT: 'blackmarket',
            SABOTAGE_SLOT: 'sabotage',
            CORRUPTION_SLOT: 'corrupt'
          }[key(p[1])];
      if (!kind) return true;
      const slots = (game.forcedSlots ||= {});
      if (present(p[2]) && atoi(p[2]) === 0) delete slots[kind];
      else if (planet) slots[kind] = planet.index;
      return true;
    }
    case 'SHOW_SMUGGLE_SLOT':
    case 'SHOW_RAID_SLOT':
    case 'SHOW_STEAL_SLOT': {
      const planet = planetOf(p[0]);
      if (planet) (game.forcedSlots ||= {})[SLOT_KINDS[e.reward]] = planet.index;
      return true;
    }
    case 'HIDE_SMUGGLE_SLOT':
    case 'HIDE_RAID_SLOT':
    case 'HIDE_STEAL_SLOT':
      if (game.forcedSlots) delete game.forcedSlots[SLOT_KINDS[e.reward]];
      return true;
    case 'FINISHED_TUTORIAL':
      if (!present(p[0])) host.errors?.set(e.name, 'FINISHED_TUTORIAL takes one parameter, name of the tutorial');
      else finishTutorial(p[0]);
      return true;
    case 'SET_SPAWN':
      if (!present(p[0]) || !present(p[1])) host.errors?.set(e.name, 'Set spawn failed due to incomplete parameters');
      else if (game.world?.units) activateSpawners(game.world, p[0], parseFloat(p[1]) || 0);
      return true;
    // FLASH_PLANET flashes the first object of the type as FLASH_OBJECT does, without the warning when there is none
    case 'FLASH_OBJECT':
    case 'FLASH_PLANET': {
      if (!present(p[0])) return true;
      const object = firstObjectOfType(game, p[0], planetOf);
      if (object) objectFlash(object, 2);
      else if (e.reward === 'FLASH_OBJECT') host.errors?.set(e.name, 'STORY REWARD FLASH OBJECT- Unable to find object ' + p[0]);
      return true;
    }
    case 'FLASH_TERRAIN': {
      if (!present(p[0])) return true;
      const w = game.world,
        at = e.position || [0, 0, 0];
      if (w) (w.storyBlips ||= new Map()).set('STORY_FLASH_TERRAIN:' + e.name, { x: at[0] || 0, y: at[1] || 0, until: (w.time || 0) + (parseFloat(p[0]) || 0) });
      return true;
    }
    case 'FLASH_UNIT': {
      if (!present(p[0]) || !present(p[1])) return true;
      const region = STORY_PARAM[key(p[0])] ?? 0;
      if (!region || !/^REGION_/.test(key(p[0]))) {
        host.errors?.set(e.name, "STORY REWARD FLASH UNIT - Warning!  Can't find region " + p[0]);
        return true;
      }
      if (!db.type(p[1])) {
        host.errors?.set(e.name, "STORY REWARD FLASH UNIT - Warning!  Can't find unit type " + p[1]);
        return true;
      }
      const want = key(p[1]),
        typeOf = el => key(el._type?.name || el.dataset?.type),
        all = [...document.querySelectorAll('[data-type], [data-component^="B_CREATE_"]')].filter(el => typeOf(el) === want && el.style.display !== 'none');
      const production = el => /^B_CREATE_/i.test(el.dataset?.component || '') || el.closest?.('[data-component^="B_CREATE_"]');
      const el = region === 2 ? all.find(production) : all.find(x => !production(x));
      if (el) fx().flashElement(el, '', { period: 0.5, count: 3 });
      return true;
    }
    case 'SWITCH_SIDES':
      game.switchSides?.(present(p[0]) ? p[0] : '');
      return true;
    case 'SET_WEATHER':
      if (!present(p[0])) host.errors?.set(e.name, 'Set weather failed due to incomplete parameters');
      return true;
    // Battle input switches (the galaxy handles its own before this): controls, scrolling, forced and blocked buttons.
    case 'LOCK_CONTROLS':
      game.controlsLocked = atoi(p[0]) !== 0;
      return true;
    case 'SCROLL_LOCK':
      game.scrollLocked = atoi(p[0]) !== 0;
      return true;
    case 'FORCE_CLICK_GUI':
      if (!present(p[0])) host.errors?.set(e.name, 'FORCE_CLICK_GUI failed due to incomplete parameters');
      else if (!game.ui?.bar?.forceClick?.(p[0]) && !game.superweaponHUD?.bar?.forceClick?.(p[0]) && !game.scriptUI?.click?.(p[0], true))
        host.errors?.set(e.name, 'FORCE_CLICK_GUI failed due to invalid component name ' + p[0]);
      return true;
    case 'ENABLE_EVENT':
    case 'DISABLE_EVENT':
      if (key(p[0]) === 'TUTORIAL_CLICK_GUI' && present(p[1])) {
        const off = (game.storyButtonsOff ||= new Set());
        if (e.reward === 'ENABLE_EVENT') off.delete(key(p[1]));
        else off.add(key(p[1]));
      }
      return true;
    // In a battle these pause and resume the battle itself: the original keeps one pause count for whichever game
    // runs (AotR's Endor resumes with UNPAUSE_GALACTIC after each movie). Not in multiplayer.
    case 'PAUSE_GALACTIC':
    case 'UNPAUSE_GALACTIC':
      if (!game.galaxy && !game.setup?.net && !!game.paused !== (e.reward === 'PAUSE_GALACTIC')) game.togglePause?.();
      return true;
    case 'PAUSE_GAME':
      if (!game.paused) game.togglePause?.();
      return true;
    case 'DISABLE_SPECIAL_STRUCTURE': {
      if (!present(p[0]) || !present(p[1])) return true;
      const u = (game.world?.units || []).find(x => !x.dead && key((x.type || x.def)?.name) === key(p[0]));
      if (!u) host.errors?.set(e.name, 'Invalid structure ' + p[0] + ' in DISABLE_SPECIAL_STRUCTURE');
      else if (u.dome) u.dome.storyOff = atoi(p[1]) !== 0;
      return true;
    }
    case 'SET_PLANET_SPAWN': {
      if (!present(p[0]) || !present(p[1]) || !present(p[2])) {
        host.errors?.set(e.name, 'Set planet spawn failed due to incomplete parameters');
        return true;
      }
      const planet = g?.planets.find(q => key(q.type.name) === key(p[0]));
      if (planet) (planet.spawnOverrides ||= {})[key(p[1])] = parseFloat(p[2]) || 0;
      return true;
    }
    default:
      return false;
  }
}

function queueFlash(game, name, kind, slot) {
  const dual = game.dualFlash;
  if (!dual) return false;
  if (dual.queue.length < 2) {
    dual.queue.push({ name, kind, slot });
    if (dual.queue.length === 2) showDualFlash(game, dual.queue[0]);
  }
  return true;
}

function showDualFlash(game, { name, kind, slot }) {
  if (!kind) return tutorialFx(game).flashComponent(name);
  const planet = game.galaxy?.planets.find(candidate => key(candidate.type.name) === key(name));
  flashPlanet(game, planet, kind, slot);
}

export function stepDualFlash(game, dt) {
  const dual = game.dualFlash;
  if (!dual || dual.queue.length < 2 || !dt) return;
  dual.time = Math.fround(dual.time - Math.fround(dt));
  if (dual.time <= 0) {
    game.dualFlash = null;
    return;
  }
  dual.next = Math.fround(dual.next - Math.fround(dt));
  if (dual.next <= 0) {
    dual.turn = 1 - dual.turn;
    dual.next = Math.fround(dual.next + dual.rate);
    showDualFlash(game, dual.queue[dual.turn]);
  }
}

// The galaxy draws its controls on one canvas. Bind the flash and cursor to the same control as it moves.
function flashPlanet(game, planet, kind, slot, tag = '', persistent = false) {
  if (!planet || !game.overlayPoint || !kind || ['AFFILIATION', 'CREDITS', 'COINS'].includes(kind)) return;
  if (kind === 'FLEET' && (slot < 0 || slot > 2)) return;
  const cursor = persistent ? { tag, persistent } : { tag };
  if (kind === 'PLANET') return tutorialFx(game).pointAt({ planet, ...cursor });
  const targets = (game.planetControlFlashes ||= new Map());
  if (!targets.has(planet.index)) targets.set(planet.index, new Map());
  const controls = targets.get(planet.index);
  const target = kind === 'FLEET' ? slot : kind === 'WEATHER' ? 'PLANET_VALUE' : kind;
  const pulse = () => ({ remaining: 0.5, count: 3, brightness: 255 });
  controls.set(target, pulse());
  if (kind === 'BASE_BARS') controls.set('GROUND_BAR', pulse());
  game.namesIn = 0;
  tutorialFx(game).pointAt({ at: planetPoint(game, planet, kind, slot), ...cursor });
}

export function stepPlanetControlFlashes(game, seconds) {
  if (!game.planetControlFlashes?.size) return;
  const delta = Math.fround(seconds);
  for (const [planet, controls] of game.planetControlFlashes) {
    for (const [target, pulse] of controls) {
      // The planet update list includes the victim icon but skips the smuggler icon.
      if (target === 'SMUGGLER') continue;
      game.namesIn = 0;
      pulse.remaining = Math.fround(pulse.remaining - delta);
      if (pulse.remaining <= 0) {
        if (--pulse.count === 0) {
          controls.delete(target);
          continue;
        }
        pulse.remaining = Math.fround(pulse.remaining + 0.5);
      }
      if (pulse.remaining > 0) pulse.brightness = Math.trunc(Math.fround(pulse.remaining * 255) * 2);
    }
    if (!controls.size) game.planetControlFlashes.delete(planet);
  }
}

export function drawPlanetFlash(context, pulse, draw) {
  if (!pulse?.remaining) return;
  context.save();
  context.globalCompositeOperation = 'lighter';
  context.globalAlpha *= pulse.brightness / 255;
  draw();
  context.restore();
}

function planetPoint(game, planet, kind, slot) {
  return () => {
    // The old level bars never receive a screen position. The visible pips are separate.
    if (kind === 'BASE_BARS') return [0, 0];
    const stored = game.planetControlPositions?.get(planet.index);
    if (['PRODUCTION', 'SMUGGLER', 'SMUGGLED', 'ABILITY_SLOT'].includes(kind)) return stored?.[kind] || [0, 0];
    if (kind === 'PLANET_VALUE' || kind === 'WEATHER') return stored?.PLANET_VALUE || [0, 0];
    let point;
    if (kind === 'FLEET') {
      point = game.lastSpots?.find(candidate => candidate.p === planet.index && candidate.displaySlot === slot);
      point ||= game.fleetPoint(planet, slot);
    } else if (kind === 'TROOPS') point = game.overlayPoint(planet.pos, 0, game.groundComp.offset[1]);
    else point = game.overlayPoint(planet.pos, game.nameStyle.offset[0], 0);
    return point ? [Math.trunc(point.x), Math.trunc(point.y)] : null;
  };
}

export function flashSpawned(game, planet, fleet) {
  if (!game.overlayPoint) return;
  if (game.flashStack) {
    game.flashStack(fleet ? 'slot:' + (fleet.planet ?? planet.index) + ':' + (fleet.slot ?? 0) : 'army:' + planet.index);
    return;
  }
  const at = fleet
    ? () => {
        const s = (game.lastSpots || []).find(s => s.f === fleet);
        return s ? [s.x, s.y] : null;
      }
    : planetPoint(game, planet, 'TROOPS', -1);
  if (at) tutorialFx(game).flashElement(floating(game, at), '', {});
}
function floating(game, at) {
  const el = document.createElement('div'),
    s = () => game.overlayScale?.() || 1;
  el.style.cssText = 'position:fixed;pointer-events:none;z-index:8;border-radius:50%';
  const place = () => {
    const p = at();
    if (!p) {
      el.style.display = 'none';
      return;
    }
    const r = 36 * s();
    Object.assign(el.style, { display: '', left: p[0] - r / 2 + 'px', top: p[1] - r / 2 + 'px', width: r + 'px', height: r + 'px' });
  };
  place();
  document.body.appendChild(el);
  const timer = setInterval(place, 50);
  setTimeout(() => {
    clearInterval(timer);
    el.remove();
  }, 1600);
  return el;
}

async function openTutorialDialog(game, textId, showContinue) {
  game.tutorialDialog?.close?.();
  const dlg = await openDialog('IDD_TUTORIAL_DIALOG', { nativeImages: true, nativeFonts: true, nativeLists: true }).catch(() => null);
  if (!dlg) return;
  game.tutorialDialog = dlg;
  dlg.textList('IDC_TUTORIAL_TEXT', () => db.t(textId) || String(textId || ''), '#fff');
  dlg.show?.('IDC_CONTINUE', !!showContinue);
  const quit = () => {
    dlg.close();
    toMainMenu();
  };
  dlg.on('IDC_CONTINUE', () => {
    dlg.close();
    game.tutorialDialog = null;
    game.story?.generic?.('Continue_Tutorial');
    game.tacticalStory?.generic?.('Continue_Tutorial');
  });
  for (const id of ['IDC_DIALOG_CLOSE_BUTTON', 'IDC_QUIT_TO_MAIN']) dlg.on(id, quit);
}
