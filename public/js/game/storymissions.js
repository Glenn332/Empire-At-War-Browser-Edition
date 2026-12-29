// Mission select for a story campaign.
//
// A story campaign's plots carry their own way into every mission: bare story triggers ("Mission_7") that nothing
// leads to, which the act plots list as a second prerequisite next to the normal one. Firing one hands out the heroes
// and planets that mission expects and starts its intro. The mission titles come from the campaign's holocron dialog,
// which has one chapter per mission in the same order.
//
// The triggers do not give the player the fleet a played campaign would have built by then, so a picked mission also
// gets a standard force bought from what the side can build at that point of the campaign.
import { parseXML } from '../xml.js';
import { fetchText } from '../vfs.js';
import { db } from '../gamedata.js';
import { parseStoryDialog } from './galacticstorydialog.js';
import { openDialog } from './dialogs.js';
import { bonusMissions } from './bonusmissions.js';
import { obliterate } from './galacticobliterate.js';
import { ownText } from '../ownlabels.js';

const key = s =>
  String(s || '')
    .trim()
    .toUpperCase();
const xmlPath = s => (/^DATA[\\/]/i.test(String(s)) ? String(s).replace(/\\/g, '/') : 'Data/XML/' + String(s).replace(/\\/g, '/'));
const SHORTCUT = /^MISSION_?(\d+)([A-Z]?)$/;
// a campaign may carry ways in per act instead ("JumpA2"): the act's start with what the acts before handed out
const ACT_SHORTCUT = /^JUMP_?A(?:CT)?_?(\d+)$/;
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
const NUMBER_WORDS = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN'];

async function readEvents(name, seen, out) {
  if (!name || seen.has(key(name))) return;
  seen.add(key(name));
  const src = await fetchText(xmlPath(name)).catch(() => null);
  if (!src) return;
  for (const root of parseXML(src).children)
    for (const node of root.children) {
      if (/^(Active|Suspended)_Plot$/i.test(node.tag)) await readEvents(node.text.trim(), seen, out);
      else if (/^Event$/i.test(node.tag))
        out.push({
          file: key(name),
          name: node.attrs?.Name ?? node.attrs?.name ?? '',
          type: key(node.val('Event_Type')),
          reward: key(node.val('Reward_Type')),
          prereqs: node.all('Prereq').flatMap(p => p.text.split(/[\s,]+/).filter(Boolean)),
          dialog: node.val('Story_Dialog').trim(),
          chapter: node.val('Story_Chapter').trim()
        });
    }
}

function storyFiles(campaign) {
  const faction = campaign.str('Starting_Active_Player'),
    entries = campaign.list('Story_Name'),
    files = [];
  for (let i = 0; i + 1 < entries.length; i += 2) if (key(entries[i]) === key(faction)) files.push(entries[i + 1]);
  const own = campaign.str(faction + '_Story_Name');
  if (own) files.push(own);
  return files;
}

// The missions a campaign can be started at, in order: { event, number, part, title }.
export async function campaignMissions(campaign) {
  const events = [];
  const seen = new Set();
  for (const file of storyFiles(campaign)) await readEvents(file, seen, events);
  const used = new Set(events.flatMap(e => e.prereqs.map(key)));
  const byFile = new Map();
  for (const e of events) {
    const m = SHORTCUT.exec(key(e.name));
    if (!m || e.type !== 'STORY_TRIGGER' || e.reward || e.prereqs.length || !used.has(key(e.name))) continue;
    if (!byFile.has(e.file)) byFile.set(e.file, []);
    byFile.get(e.file).push({ event: e.name, number: +m[1], part: m[2] });
  }
  const shortcuts = [...byFile.values()].sort((a, b) => b.length - a.length)[0] || [];
  shortcuts.sort((a, b) => a.number - b.number || a.part.localeCompare(b.part));
  if (shortcuts.length) shortcuts[0].first = true;
  if (!shortcuts.length) {
    const acts = events
      .filter(e => ACT_SHORTCUT.test(key(e.name)) && e.type === 'STORY_TRIGGER' && !e.reward && !e.prereqs.length && used.has(key(e.name)))
      .map(e => ({ event: e.name, act: +ACT_SHORTCUT.exec(key(e.name))[1] }))
      .filter((a, i, all) => a.act > 1 && all.findIndex(b => b.act === a.act) === i)
      .sort((a, b) => a.act - b.act);
    if (!acts.length) return [];
    const raw = (db.known('TEXT_ACT') || ownText('Act')).trim(),
      word = raw === raw.toUpperCase() ? raw[0] + raw.slice(1).toLowerCase() : raw;
    return [{ event: null, act: 1, first: true }, ...acts].map(a => ({
      ...a,
      number: a.act,
      part: '',
      title: word + ' ' + (ROMAN[a.act] || a.act),
      label: word + ' ' + (ROMAN[a.act] || a.act),
      dialog: '',
      chapter: -1
    }));
  }
  // the holocron dialog: the one the plots open at the most chapters
  const chapters = new Map();
  for (const e of events) {
    if (!e.dialog || e.chapter === '') continue;
    if (!chapters.has(key(e.dialog))) chapters.set(key(e.dialog), { name: e.dialog, set: new Set() });
    chapters.get(key(e.dialog)).set.add(+e.chapter);
  }
  const holocron = [...chapters.values()].sort((a, b) => b.set.size - a.set.size)[0];
  // The chapters run up to the last mission. A campaign whose opening mission has no holocron entry has fewer chapters
  // than missions, so the two lists are matched from the end.
  let source = null;
  if (holocron) source = await fetchText('Data/Scripts/Story/' + holocron.name.replace(/\.txt$/i, '') + '.txt').catch(() => null);
  const count = holocron ? Math.max(...holocron.set) + 1 : 0,
    faction = key(campaign.str('Starting_Active_Player'));
  shortcuts.forEach((s, i) => {
    const chapter = i - (shortcuts.length - count),
      line = source && chapter >= 0 ? parseStoryDialog(source, chapter).find(c => key(c.op) === 'TEXT') : null;
    s.title = (line && db.t(line.value).trim()) || '';
    s.dialog = holocron && chapter >= 0 ? holocron.name : '';
    s.chapter = chapter;
    // a mission without a chapter: its title line, where the game text has one under the usual name
    for (let act = 1; !s.title && act <= 9; act++) {
      const id = 'TEXT_STORY_' + faction + '_ACT0' + act + '_MISSION_' + (NUMBER_WORDS[s.number] || s.number) + '_00';
      if (db.text?.has?.(id)) s.title = db.t(id).trim();
    }
  });
  return shortcuts;
}

const hasBehavior = (t, b) => t.list('Behavior').some(x => key(x) === b);
const BUILD_TABS = ['Build_Tab_Space_Units', 'Build_Tab_Land_Units'];

// What a side would field at this point of its campaign (progress 0 at the first mission, 1 at the last): the costliest
// few ship and ground unit types it can build at the matching tech level, bought round-robin from a budget.
export function standardForce(g, owner, progress) {
  const player = g.players.find(p => key(p.faction) === key(owner));
  if (!player) return [];
  const p = Math.max(0, Math.min(1, progress)),
    tech = Math.max(player.tech || 0, Math.round(1 + p * Math.max(0, (player.maxTech || 5) - 1)));
  const pool = [...db.types.values()].filter(
    t =>
      t.num('Build_Cost_Credits', 0) > 0 &&
      t.list('Affiliation').some(n => key(n) === key(owner)) &&
      BUILD_TABS.some(f => t.bool(f)) &&
      t.num('Tech_Level', 0) <= tech &&
      !t.num('Build_Advances_Tech_Level', 0) &&
      !t.num('Build_Limit_Current_Per_Player', 0) &&
      !t.num('Build_Limit_Lifetime_Per_Player', 0) &&
      !t.bool('Is_Named_Hero') &&
      !['DUMMY_GROUND_BASE', 'DUMMY_STAR_BASE', 'DUMMY_GROUND_STRUCTURE', 'DUMMY_ORBITAL_STRUCTURE'].some(b => hasBehavior(t, b))
  );
  const buy = (types, budget) => {
    const best = types.sort((a, b) => b.num('Build_Cost_Credits', 0) - a.num('Build_Cost_Credits', 0)).slice(0, 4),
      out = [];
    for (let again = true; again; ) {
      again = false;
      for (const t of best) {
        const cost = t.num('Build_Cost_Credits', 0);
        if (cost > budget) continue;
        budget -= cost;
        out.push(t);
        again = true;
      }
    }
    return out;
  };
  const space = pool.filter(t => t.num('Required_Star_Base_Level', 0) > 0 && !(t.num('Required_Ground_Base_Level', 0) > 0)),
    ground = pool.filter(t => t.num('Required_Ground_Base_Level', 0) > 0);
  return [...buy(space, 8000 + 40000 * p), ...buy(ground, 3000 + 15000 * p)];
}

// A shortcut into the middle of an act switches the act on, which starts the act's first mission, and then triggers a
// later mission's start directly. The missions between are over as far as the story goes, but their goals still
// wait: entering a planet, moving a hero. Everything that only leads up to a directly triggered event is behind the
// picked mission, so what still waits there is switched off and the holocron entries it opened are taken out.
function skipPassed(story, triggered) {
  const behind = new Set(),
    todo = [...triggered];
  while (todo.length) {
    const e = todo.pop();
    for (const names of e.prereqs || [])
      for (const n of names) {
        const before = e.plot?.events.get(key(n));
        if (before && !behind.has(before)) {
          behind.add(before);
          todo.push(before);
        }
      }
  }
  const ahead = new Set(triggered);
  for (const e of behind) {
    // a flag check is no goal: the act's own start waits on one, and the shortcut sets that flag a step later
    if (ahead.has(e) || e.completed || e.disabled || ['STORY_TRIGGER', 'STORY_FLAG'].includes(key(e.type))) continue;
    if ((e.dependents || []).every(d => behind.has(d) || ahead.has(d))) e.disabled = true;
  }
  const names = new Set([...behind].filter(e => !ahead.has(e)).map(e => e.name));
  for (let i = story.storyGoals.length - 1; i >= 0; i--) if (names.has(story.storyGoals[i].eventName)) story.storyGoals.splice(i, 1);
  story.game.storyDialog?.refreshSummary();
}

// The holocron after a shortcut shows the picked mission. Entries of earlier chapters, which the act opened on its way
// in, are taken out. Some shortcuts set a mission up without its briefing: the event that opens its chapter waits on
// the end of the mission before, which is never played. Where nothing that runs by itself (a timer, a line of speech)
// still leads to that event, it is fired here, and the briefing follows from it as it does in a played campaign.
const SELF_RUNNING = new Set(['STORY_ELAPSED', 'STORY_SPEECH_DONE', 'STORY_MOVIE_DONE', 'STORY_TRIGGER']);
// The timers and speech lines now running that lead to one of the events without the player doing anything.
function runningToward(events) {
  const seen = new Set(),
    todo = [...events],
    running = new Set();
  while (todo.length) {
    const e = todo.pop();
    for (const names of e.prereqs || [])
      for (const n of names) {
        const before = e.plot?.events.get(key(n));
        if (!before || seen.has(before) || before.completed || before.disabled) continue;
        seen.add(before);
        if (!SELF_RUNNING.has(key(before.type))) continue;
        if (before.active && key(before.type) !== 'STORY_TRIGGER') running.add(before);
        else todo.push(before);
      }
  }
  return running;
}
function openChapter(story, mission) {
  if (!mission?.dialog) return;
  const opens = [];
  for (const plot of story.plots.values())
    if (plot.active !== false) for (const e of plot.events.values()) if (e.dialog && key(e.dialog) === key(mission.dialog)) opens.push(e);
  const mine = opens.filter(e => +e.chapter === mission.chapter),
    early = opens.filter(e => +e.chapter < mission.chapter),
    coming = runningToward(mine);
  // An earlier mission's chapter still on its way does not open, and what it opened already leaves the list. The
  // act's opening that leads up to it keeps running: it also sets the tech level and reveals the act's planets.
  for (const e of early) if (!e.completed) e.disabled = true;
  // Some shortcuts open the chapter directly, bypassing the previous briefing.
  // Reveal the planets normally unlocked alongside it so their orders become active.
  for (const chapter of mine) {
    if (!chapter.completed || chapter.prereqs.length !== 1 || chapter.prereqs[0].length !== 1) continue;
    const previous = chapter.plot.events.get(key(chapter.prereqs[0][0]));
    if (!previous || previous.completed) continue;
    const reveals = previous.dependents.filter(event =>
      !event.completed && event.type === 'STORY_TRIGGER' && event.reward === 'REVEAL_PLANET' &&
      event.prereqs.some(group => group.length === 1 && key(group[0]) === key(previous.name))
    );
    if (reveals.length) story.fireLevels(reveals, true);
  }
  const names = new Set(early.map(e => e.name));
  for (let i = story.storyGoals.length - 1; i >= 0; i--) if (names.has(story.storyGoals[i].eventName)) story.storyGoals.splice(i, 1);
  if (mine.length && !mine.some(e => e.completed) && !coming.size) story.fireLevels([mine[0]], true);
  story.game.storyDialog?.refreshSummary();
}

// A shortcut stands in for the events a played campaign would have reached. Where one of those is the story handing a
// planet to a side, the shortcut may skip it and the planet would stay with its old owner, so it is handed over here.
// A played campaign had beaten the planet's defenders by then; left in place they would take it straight back.
function handOver(story, triggered) {
  const game = story.game,
    g = game.galaxy,
    gives = e => e && !e.disabled && key(e.type) === 'STORY_TRIGGER' && key(e.reward) === 'PLANET_FACTION',
    given = new Set(triggered.filter(e => gives(e) && e.completed)),
    fire = new Set();
  for (const e of triggered)
    for (const names of e.prereqs || []) {
      if (names.length !== 1) continue;
      const other = e.plot?.events.get(key(names[0]));
      if (gives(other) && !other.completed) fire.add(other);
    }
  for (const e of [...given, ...fire]) {
    const planet = g.planets.find(q => key(q.type.name) === key(e.rewards[0]) || key(q.name) === key(e.rewards[0])),
      to = db.faction(e.rewards[1])?.name;
    if (!planet || !to || planet.background) continue;
    const others = new Set([planet.owner, planet.stationOwner, ...planet.garrison.map(u => u.owner)]);
    for (const f of g.fleets) if (f.planet === planet.index && !f.leg) others.add(f.owner);
    for (const owner of others) if (owner && key(owner) !== key(to)) obliterate(game, planet, owner);
  }
  // only the handover itself: what else follows from that event belongs to the mission the shortcut skips
  for (const e of fire) story.reward(e);
}

// A shortcut can restore just one of the heroes awarded together after the opening battle.
// Keep the other members of that reward group available for later objectives, such as the Falcon rendezvous.
function restoreOpeningHeroes(story, shortcuts, firstMission) {
  const isGrant = event => !event.disabled && event.type === 'STORY_TRIGGER' && event.reward === 'SPAWN_HERO';
  for (const shortcut of shortcuts) {
    const opening = shortcut.plot.events.get(key(firstMission));
    if (!opening) continue;
    const restored = new Set(
      [...shortcut.plot.events.values()].filter(event => event.completed && isGrant(event)).map(event => key(event.rewards[0]))
    );
    for (const activation of opening.dependents) {
      if (activation.reward !== 'STORY_ELEMENT' || activation.completed) continue;
      for (const plot of story.plots.values()) {
        if (key(plot.name) !== key(activation.rewards[0] + '.xml') || key(plot.owner) !== key(shortcut.plot.owner)) continue;
        for (const objective of plot.events.values()) {
          if (objective.type !== 'STORY_FLAG' || objective.disabled) continue;
          const grants = objective.dependents.filter(event => isGrant(event) && event.prereqs.length === 1 && event.prereqs[0].length === 1);
          if (!grants.some(event => restored.has(key(event.rewards[0])))) continue;
          for (const grant of grants) {
            const hero = key(grant.rewards[0]);
            if (!restored.has(hero) && !story.objectIndex().byType.has(hero)) story.reward(grant);
          }
        }
      }
    }
  }
}

// A mission shortcut can open an act in place of its counter check. The next act still
// expects the counter to have advanced normally. Also repair saves from that shortcut.
export function restoreMissionCounters(story) {
  if (!story) return;
  for (const plot of story.plots.values()) {
    for (const shortcut of plot.events.values()) {
      if (!shortcut.completed || shortcut.type !== 'STORY_TRIGGER' || shortcut.prereqs.length || !SHORTCUT.test(key(shortcut.name))) continue;
      for (const opening of shortcut.dependents) {
        if (opening.type !== 'STORY_ELAPSED' || Number(opening.params[0]) !== 0 || opening.reward || opening.disabled) continue;
        for (const names of opening.prereqs) {
          if (names.length !== 1) continue;
          const check = plot.events.get(key(names[0]));
          if (check?.type !== 'STORY_FLAG' || check.reward || check.params[2] !== 'EQUAL_TO') continue;
          const [name, value] = check.params;
          const advances = [...plot.events.values()].filter(event => event.reward === 'INCREMENT_FLAG' && key(event.rewards[0]) === key(name));
          if (advances.length !== 1 || Number(advances[0].rewards[1]) !== 1) continue;
          const expected = Number(value) + (advances[0].completed ? 1 : 0);
          if ((story.flags.get(name) ?? 0) < expected) story.flags.set(name, expected);
        }
      }
    }
  }
}

// Start the running campaign at one of its missions. Returns false when the campaign has no such way in.
export async function startAtMission(game, event) {
  const story = game.story,
    g = game.galaxy;
  if (!story || !event) return false;
  const hits = [];
  for (const plot of story.plots.values()) {
    const e = plot.events.get(key(event));
    if (e) hits.push(e);
  }
  if (!hits.length) return false;
  const missions = await campaignMissions(g.campaign).catch(() => []),
    at = missions.findIndex(m => key(m.event) === key(event)),
    owner = game.me;
  if (at > 0) {
    const mine = g.planets.filter(q => !q.background && key(q.owner) === key(owner)),
      player = g.players.find(p => key(p.faction) === key(owner)),
      home = (player && g.planets[player.home]) || null,
      base = home && mine.includes(home) ? home : mine.sort((a, b) => (b.spaceLevel || 0) - (a.spaceLevel || 0))[0];
    if (base)
      for (const t of standardForce(g, owner, at / Math.max(1, missions.length - 1))) story.spawnReward([t.name, base.type.name], owner);
  }
  const opening = game.pendingLinkedTactical;
  story.triggeredEvents = [];
  story.fireLevels(hits, true);
  const triggered = story.triggeredEvents;
  story.triggeredEvents = null;
  // an act's way in triggers nothing by name: what it started are the events waiting on it
  const direct = hits.flatMap(hit => (hit.dependents || []).filter(event => event.completed));
  if (!triggered.length) triggered.push(...direct);
  if (at > 0) handOver(story, [...new Set([...direct, ...triggered])]);
  if (at > 0 && missions[0].event) restoreOpeningHeroes(story, hits, missions[0].event);
  if (at > 0) skipPassed(story, triggered);
  if (at > 0) openChapter(story, missions[at]);
  // An act's way in also runs what the acts before left open, down to their task lines. Those tasks belong to
  // missions that are over; the act's own briefing follows from its opening.
  if (at > 0 && missions[at].act) {
    story.storyGoals.length = 0;
    story.game.storyDialog?.refreshSummary();
  }
  // The campaign's opening may already have queued its first linked mission while the story was set up. A later
  // mission replaces that opening, so the queued battle is dropped.
  if (at > 0 && opening && game.pendingLinkedTactical === opening) game.pendingLinkedTactical = null;
  restoreMissionCounters(story);
  g.storyMission = event;
  return true;
}

// The mission list shown after a campaign and side are picked. Resolves to the picked mission, or null when the
// player backs out. The first mission is the campaign's normal start.
export async function pickMission(campaign, { audio = null } = {}) {
  const missions = await campaignMissions(campaign).catch(() => []);
  // bonus missions close the list; each starts at one of the campaign's missions with its own additions
  for (const b of await bonusMissions(campaign).catch(() => [])) {
    const at = missions.find(m => key(m.event) === key(b.start));
    if (at) missions.push({ ...at, first: false, bonus: b.name, title: b.title });
  }
  if (missions.length < 2) return missions[0] || { event: null };
  const dlg = await openDialog('IDD_LOAD_GAME_DIALOG', { stretch: true, nativeFrame: true });
  if (!dlg) return missions[0];
  for (const id of ['IDC_CHECK_RECORDINGS', 'IDC_DELETE_GAME_BUTTON']) dlg.show(id, false);
  const name = db.t(campaign.str('Text_ID')) || ownText('Campaign'),
    heading = dlg.ctl('IDC_STATIC_MEDIUM');
  // a dialog whose heading has no room for a line of its own (its box is lower than its text) names the campaign
  // above the list instead
  const room = !!heading && parseFloat(heading.style.height) >= parseFloat(heading.style.fontSize);
  dlg.setText('IDC_STATIC_MEDIUM', room ? name : '');
  dlg.setText('IDC_SAVED_GAMES_TEXT', () => room ? ownText('Missions') : name);
  dlg.setText('IDC_LOAD_GAME_BUTTON', () => db.t('TEXT_BUTTON_BEGIN') || ownText('Begin'));
  const rows = missions.map((m, i) => ({
    key: i,
    label: m.bonus ? ownText('Bonus:  ') + m.title : m.label || m.number + m.part + '.  ' + (m.title || db.known('TEXT_MISSION') || ownText('Mission')),
    note: ''
  }));
  return new Promise(done => {
    let list = null,
      closed = false;
    const finish = row => {
      if (closed) return;
      closed = true;
      removeEventListener('keydown', onKey, true);
      dlg.close();
      done(row ? missions[row.key] : null);
    };
    const onKey = e => {
      if (e.code !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      finish(null);
    };
    list = dlg.list(
      'IDC_SAVE_GAME_LIST',
      rows,
      () => dlg.enable('IDC_LOAD_GAME_BUTTON', !!list?.selected()),
      row => finish(row)
    );
    dlg.enable('IDC_LOAD_GAME_BUTTON', !!list?.selected());
    dlg.on('IDC_LOAD_GAME_BUTTON', () => {
      audio?.play?.('GUI_Button_Press_2_SFX');
      const cur = list?.selected();
      if (cur) finish(cur);
    });
    dlg.on('IDC_LOAD_CANCEL_BUTTON', () => finish(null));
    dlg.on('IDC_DIALOG_CLOSE_BUTTON', () => finish(null));
    addEventListener('keydown', onKey, true);
  });
}
