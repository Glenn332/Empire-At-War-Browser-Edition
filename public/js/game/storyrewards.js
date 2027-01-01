import { setAbilityOverride } from './abilityoverride.js';
import { db } from '../gamedata.js';
import { changeController } from './galacticpolitics.js';
import { changeGalacticOwner } from './galacticowner.js';
import { obliterate } from './galacticobliterate.js';
import { visibilityLevel, setPlanetsDiscovered } from './galacticfog.js';
import { adjustCredits } from './galacticeconomy.js';
import { advisorHints } from './advisorhints.js';
import { tutorialReward } from './tutorialrewards.js';
import { relation } from './galacticrelation.js';
import { STORY_PARAM } from './storyenums.js';
import { startRandomStory } from './randomstory.js';
import { setRetreatDisabled } from './retreat.js';
import { playForPlayers } from './storynetmovies.js';

const key = s =>
  String(s || '')
    .trim()
    .toUpperCase();
const atoi = s => parseInt(String(s ?? '').trim(), 10) || 0;
const present = s => s !== undefined && String(s).length > 0;

export function galacticStoryReward(host, e) {
  const game = host.game,
    g = game.galaxy,
    p = e.rewards,
    owner = host.plotOwner?.(e) || e.plot?.owner || game.me;
  const player = name => g.players.find(q => key(q.faction) === key(name));
  const planetsOfType = name => g.planets.filter(q => key(q.type.name) === key(name) || key(q.name) === key(name));
  // A hero inside a company is found by its own type as well, as the scripts' Find_First_Object finds it: the Zann
  // campaign's Act III start removes Bossk (in Bossk_Team) and the old Tyber_Zann_Passenger (in his No_Peacebringer team).
  const objectsOfType = name =>
    host.objectIndex
      ? (host.objectIndex().byType.get(key(name)) || []).filter(o => !o.dead)
      : host.objects().filter(o => !o.dead && key(o.type.name) === key(name));
  switch (e.reward) {
    case 'CREDITS': {
      const q = player(owner);
      if (q) adjustCredits(g, q.faction, parseFloat(p[0]) || 0, true);
      return true;
    }
    case 'REVEAL_PLANET': {
      if (!present(p[0]) || !present(p[1])) {
        host.errors.set(e.name, 'REVEAL_PLANET -- incomplete parameters');
        return true;
      }
      const on = atoi(p[1]) !== 0,
        planets = planetsOfType(p[0]);
      for (const q of planets) q.storyRevealed = on;
      setPlanetsDiscovered(g, owner, planets, on);
      return true;
    }
    case 'REMOVE_UNIT': {
      const list = objectsOfType(p[0]);
      for (const o of present(p[1]) ? list : list.slice(0, 1)) host.despawn(o);
      game.select?.(-1);
      return true;
    }
    case 'DESTROY_OBJECT': {
      const o = objectsOfType(p[0])[0];
      if (o) host.destroyObject ? host.destroyObject(o) : host.despawn(o);
      return true;
    }
    case 'CHANGE_OWNER': {
      const faction = db.faction(p[1])?.name;
      if (!faction) return true;
      const planets = planetsOfType(p[0]);
      if (planets.length) {
        for (const q of planets) {
          if (q.owner && q.owner !== faction) obliterate(game, q, q.owner);
          const old = changeController(q, faction, g);
          if (old !== q.owner) {
            game.ai?.invalidate?.();
            host.planetCaptured?.(q, old);
          }
        }
        return true;
      }
      const list = objectsOfType(p[0]),
        n = present(p[2]) ? (atoi(p[2]) === 0 ? list.length : Math.min(atoi(p[2]), list.length)) : Math.min(1, list.length);
      for (const o of list.slice(0, n)) {
        if (!o.planet) continue;
        changeGalacticOwner(game, o.record || o, faction);
        o.owner = faction;
      }
      host.objectCache = null;
      return true;
    }
    case 'SELECT_PLANET': {
      const q = planetsOfType(p[0])[0];
      if (q) game.select?.(q.index);
      return true;
    }
    case 'ZOOM_IN':
      if (game.selected >= 0) game.zoomIn?.(game.selected);
      return true;
    case 'ZOOM_OUT':
      game.zoomOut?.();
      return true;
    case 'SCROLL_LOCK':
      game.scrollLocked = atoi(p[0]) !== 0;
      return true;
    case 'LOCK_PLANET_SELECTION':
      game.planetSelectionLocked = atoi(p[0]) !== 0;
      return true;
    case 'ENABLE_FLEET_COMBINE':
      game.fleetCombine = !present(p[0]) || atoi(p[0]) !== 0;
      return true;
    case 'RESTRICT_AUTORESOLVE': {
      const q = planetsOfType(p[0])[0];
      if (!q) return true;
      game.pendingBattle?.disable(q.index, !present(p[1]) || atoi(p[1]) !== 0);
      return true;
    }
    case 'ENABLE_DIRECT_INVASION':
      game.directInvasion = true;
      return true;
    case 'DISABLE_DIRECT_INVASION':
      game.directInvasion = false;
      return true;
    // Reinforcements on or off for every player, or for the faction in Reward_Param2; a battle the player fights later
    // starts with it. Reward_Param1 0 turns them on and any other number off, as the battle reward does; left out it
    // does nothing.
    case 'DISABLE_REINFORCEMENTS': {
      if (!present(p[0])) return true;
      const on = atoi(p[0]) === 0,
        players = present(p[1]) ? [player(p[1])] : g.players;
      if (!players[0]) {
        host.unsupported?.('DISABLE_REINFORCEMENTS:' + p[1]);
        return true;
      }
      for (const q of players) {
        if (on) delete q.reinforcementsDisabled;
        else q.reinforcementsDisabled = true;
      }
      return true;
    }
    // The story fog switch: the next space battles are fought with the fog off (0 or left out) or on.
    case 'ENABLE_FOW':
      if (present(p[0]) && atoi(p[0]) !== 0) delete g.storyFogOff;
      else g.storyFogOff = true;
      return true;
    case 'SET_ADVISOR': {
      const q = player(owner);
      if (q) advisorHints(q).Galactic = atoi(p[0]) !== 0;
      return true;
    }
    case 'ENABLE_CAMPAIGN_VICTORY_MOVIE':
      g.victoryMovies = present(p[0]) ? atoi(p[0]) !== 0 : true;
      return true;
    case 'DISABLE_MOVIES':
      game.moviesDisabled = atoi(p[0]) !== 0;
      return true;
    case 'START_MOVIE':
      if (!game.moviesDisabled) {
        const name = String(p[0] || ''),
          done = (wait = 0) => (host.moviesPlaying ||= []).push({ name, at: (host.serviceTime || 0) + wait });
        if (game.net) {
          playForPlayers(host, 'storyMovie', name).ends.then(at => (host.moviesPlaying ||= []).push({ name, at }));
          return true;
        }
        if (!game.playStoryMovie?.(name, () => done())) done(1 / 30);
      }
      return true;
    case 'START_CINEMATIC_MODE':
      game.controlsLocked = true;
      game.cinematicMode = true;
      document.body.classList.add('letterboxed');
      return true;
    case 'STOP_CINEMATIC_MODE':
      game.controlsLocked = false;
      game.cinematicMode = false;
      document.body.classList.remove('letterboxed');
      return true;
    case 'SET_PLANET_VISIBILITY_LEVEL': {
      const q = planetsOfType(p[0])[0],
        faction = db.faction(p[1])?.name;
      if (!q || !faction || !present(p[3])) return true;
      const list = (q.visibilityModifiers ||= []),
        source = key(p[3]),
        mine = m => m.source === source && key(m.owner) === key(faction);
      if (key(p[2]) === 'NONE') {
        q.visibilityModifiers = list.filter(m => !mine(m));
        return true;
      }
      const mask = visibilityLevel(p[2]);
      if (mask == null) {
        host.unsupported('SET_PLANET_VISIBILITY_LEVEL:' + p[2]);
        return true;
      }
      const seconds = present(p[4]) ? parseFloat(p[4]) : -1,
        expires = seconds > 0 ? g.time + seconds : null,
        at = list.find(mine);
      if (at) Object.assign(at, { mask, expires });
      else list.push({ owner: faction, source, mask, expires });
      return true;
    }
    case 'DISABLE_RETREAT':
      if (present(p[0])) setRetreatDisabled(p[0], atoi(p[1]) !== 0);
      return true;
    case 'NEW_POWER_FOR_ALL':
    case 'REMOVE_POWER_FROM_ALL': {
      const q = player(owner);
      if (!q || !present(p[0]) || !present(p[1])) return true;
      setAbilityOverride(q, p[0], p[1], e.reward === 'REMOVE_POWER_FROM_ALL');
      return true;
    }
    case 'MOVE_FLEET': {
      const from = planetsOfType(p[0])[0],
        to = planetsOfType(p[1])[0],
        mode = key(p[2]);
      if (!from || !to || !mode) return true;
      const friendly = mode !== 'FILTER_ENEMY_ONLY';
      const fleets = g.fleets.filter(
        f => f.planet === from.index && !f.leg && f.units.length && (key(f.owner) === key(owner)) === friendly
      );
      if (!fleets.length) return true;
      for (const f of fleets.slice(1))
        if (key(f.owner) === key(fleets[0].owner)) {
          fleets[0].units.push(...f.units);
          f.units = [];
        }
      g.fleets = g.fleets.filter(f => f.units.length);
      game.moveFleet?.(fleets[0], to.index);
      return true;
    }
    case 'INVADE_PLANET': {
      const q = planetsOfType(p[0])[0];
      if (!q || key(q.owner) === key(owner)) return true;
      const fleet = g.fleets.find(
        f =>
          f.planet === q.index &&
          !f.leg &&
          key(f.owner) === key(owner) &&
          f.units.some(u => u.carries && (!present(p[1]) || key((u.carries || u.type).name) === key(p[1])))
      );
      if (fleet) game.invadeFrom?.(fleet, q.index) ?? game.land?.(fleet, q.index, { story: true });
      return true;
    }
    case 'POSITION_CAMERA':
    case 'SCROLL_CAMERA': {
      const q = planetsOfType(p[0])[0] || objectsOfType(p[0])[0]?.planet;
      if (!q || !game.view) return true;
      const o =
        e.reward === 'POSITION_CAMERA'
          ? String(p[1] || '')
              .split(',')
              .map(n => parseFloat(n) || 0)
          : [0, 0];
      game.view.x = q.pos[0] + (o[0] || 0);
      game.view.y = q.pos[1] + (o[1] || 0);
      game.clampPan?.();
      return true;
    }
    case 'RESET_GALACTIC_FILTERS':
      game.filters = 0;
      g.displayFilters = 0;
      game.ui?.refresh?.();
      return true;
    case 'STATISTIC_CHANGE': {
      if (!present(p[0]) || !present(p[1])) return true;
      const planet = present(p[2]) ? planetsOfType(p[2])[0] : host.firingSubject?.type ? host.firingSubject : null;
      if (!planet) {
        host.errors.set(e.name, 'Reward Statistic Change - No planet specified');
        return true;
      }
      const value = atoi(p[1]),
        stat = key(p[0]);
      if (stat === 'CREDIT_VALUE') planet.statCreditValue = value;
      else if (stat === 'POLITICAL_CONTROL') planet.statPolitical = value;
      else if (stat === 'MAX_STARBASE_LEVEL') planet.statMaxStarbase = value;
      game.ui?.refresh?.();
      return true;
    }
    case 'PICK_PLANET': {
      if (!present(p[0]) || !present(p[1])) return true;
      const filter = STORY_PARAM[key(p[0])] ?? 0,
        me = game.localFaction ?? game.me;
      const chosen = g.planets.find(planet => {
        if (planet.background) return false;
        const standing = planet.owner ? relation(me, planet.owner) : undefined;
        const friendly = standing === 0;
        const enemy = standing === 1;
        return [true, friendly, !friendly && !enemy, enemy, !enemy, !friendly, friendly || enemy][filter] ?? true;
      });
      if (chosen) host.replaceEventParameter?.(p[1], chosen.type.name);
      return true;
    }
    case 'RANDOM_STORY':
      startRandomStory(host);
      return true;
    case 'SET_TACTICAL_MAP': {
      if (!present(p[0]) || !present(p[1])) return true;
      (game.storyMaps ||= { land: '', space: '' })[key(p[1]) === 'SPACE' ? 'space' : 'land'] = String(p[0]).trim();
      return true;
    }
    case 'ENABLE_GALACTIC_REVEAL':
      if (present(p[0])) g.autoReveal = atoi(p[0]) !== 0;
      return true;
    case 'HIDE_CURSOR_ON_CLICK':
      game.hideCursorOnClick = atoi(p[0]) !== 0;
      return true;
    default:
      return tutorialReward(host, e);
  }
}

export function storyMoviesDone(host) {
  const list = host?.moviesPlaying;
  if (!list?.length) return;
  const now = (host.serviceTime || 0) + 1e-9,
    ended = list.filter(movie => movie.at <= now);
  host.moviesPlaying = list.filter(movie => movie.at > now);
  for (const { name } of ended) host.signal('STORY_MOVIE_DONE', name);
}
