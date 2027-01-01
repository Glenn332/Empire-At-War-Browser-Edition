import { scriptWholeNumber } from './scriptnumber.js';
import { STORY_PARAM } from './storyenums.js';
import { parseXML } from '../xml.js';
import { EngineHash, crc32 } from './enginehash.js';
import { db } from '../gamedata.js';
import { fetchText } from '../vfs.js';
import { counted, resetCombatEvent } from './galacticbattleevents.js';
import { ObjectiveList, objectiveReward } from './objectives.js';
const TIMED = new Set(['STORY_ELAPSED', 'STORY_FLAG', 'STORY_OBJECTIVE_TIMEOUT', 'STORY_DIFFICULTY_LEVEL']);
const eventAlias = type => (type === 'STORY_CORRUPTION_INCREASED' ? 'STORY_CORRUPTION_CHANGED' : type);
import { objectivePanel } from './objectivepanel.js';
const key = s =>
  String(s || '')
    .replace(/\\/g, '/')
    .toUpperCase();
const yes = s => /^(true|yes|1)$/i.test(String(s));
// An event or reward parameter set from Lua: a planet, type, object or player stands for its name.
const parameterText = v =>
  v?.__planet
    ? v.__planet.type.name
    : v?.__type
      ? v.__type.name
      : v?.__object
        ? v.__object.type.name
        : v?.__faction
          ? v.__faction
          : typeof v === 'number'
            ? String(scriptWholeNumber(v))
            : String(v ?? '');
// Event parameter lists are separated by commas or spaces, as the original reads them
// (Underworld_ActII_M06_Start names its two heroes with a space between them).
const split = s =>
  String(s || '')
    .split(/[\s,]+/)
    .map(s => s.trim())
    .filter(Boolean);
const prereqNames = s =>
  String(s || '')
    .split(/[\s,]+/)
    .filter(Boolean);
const difficultyLevel = value => {
  const name = key(String(value || '').trim()).replace(/^DIFFICULTY_/, '');
  return name === 'EASY' || name === 'HARD' ? name : name === 'NORMAL' || name === 'MEDIUM' ? 'NORMAL' : null;
};
const difficultyNames = s => new Set(split(s).map(difficultyLevel).filter(Boolean));
const nameSets = new Map();
const flag = s => (parseInt(String(s ?? '').trim(), 10) || 0) !== 0;
const wantedNames = s => {
  let set = nameSets.get(s);
  if (!set) {
    set = new Set(split(s).map(n => key(n)));
    if (nameSets.size > 4096) nameSets.clear();
    nameSets.set(s, set);
  }
  return set;
};
const xmlPath = s => (/^DATA\//i.test(key(s)) ? String(s).replace(/\\/g, '/') : 'Data/XML/' + String(s).replace(/\\/g, '/'));
export class StoryPlots {
  async readPlot(name, scriptName = '', owner = '') {
    const existing = [...this.plots.values()].find(p => key(p.name) === key(name) && key(p.owner) === key(owner));
    if (existing) return existing;
    const id = this.plots.has(key(name)) ? key(name) + '|' + key(owner) : key(name);
    const plot = { name, scriptName, owner, events: new Map(), instance: null };
    this.plots.set(id, plot);
    this.hashPlot(id, plot);
    const src = await fetchText(xmlPath(name));
    if (!src) {
      this.errors.set(name, 'Story plot file was not found');
      return plot;
    }
    for (const root of parseXML(src).children) {
      for (const node of root.children) {
        if (/^Lua_Script$/i.test(node.tag)) scriptName = node.text.trim();
        else if (/^(Active|Suspended)_Plot$/i.test(node.tag)) {
          if (!node.text.trim()) {
            scriptName = '';
            continue;
          }
          // every plot of a list loads at the start with the script named before it; a suspended one (a later act)
          // stays switched off until the story turns it on (STORY_ELEMENT, or a script's plot.Activate())
          const known = this.plots.size,
            child = await this.readPlot(node.text.trim(), scriptName, owner);
          child.parent = plot;
          if (this.plots.size > known && /^Suspended/i.test(node.tag)) child.active = false;
          scriptName = '';
        } else if (/^Event$/i.test(node.tag) && node.attrs.Name) {
          const params = [],
            rewards = [];
          for (const n of node.children) {
            const m = n.tag.match(/^Event_Param(\d+)$/i),
              r = n.tag.match(/^Reward_Param(\d+)$/i);
            if (m) params[+m[1] - 1] = n.text.trim();
            if (r) rewards[+r[1] - 1] = n.text.trim();
          }
          const event = {
            name: node.attrs.Name,
            plot,
            type: eventAlias(key(node.val('Event_Type'))),
            params,
            rewards,
            reward: key(node.val('Reward_Type')),
            position: node.child('Reward_Position')
              ? node
                  .val('Reward_Position')
                  .split(/[\s,]+/)
                  .filter(Boolean)
                  .map(Number)
              : null,
            rewardList: node.all('Reward_Param_List').flatMap(n => n.text.split(/[\s,|]+/)).filter(Boolean),
            prereqs: node.all('Prereq').map(n => prereqNames(n.text)),
            branch: node.val('Branch'),
            perpetual: yes(node.val('Perpetual')),
            completed: false,
            disabled: false,
            elapsedFrom: null,
            inactiveDelay: Math.fround(node.num('Inactive_Delay', 0)),
            inactiveFrom: null,
            dialog: node.val('Story_Dialog'),
            chapter: node.num('Story_Chapter', 0),
            variable: node.val('Story_Var'),
            tag: node.val('Story_Incoming') || node.val('Story_Tag'),
            popup: node.child('Story_Dialog_Popup') ? yes(node.val('Story_Dialog_Popup')) : true,
            dialogSFX: node.child('Story_Dialog_SFX') ? yes(node.val('Story_Dialog_SFX')) : true,
            singleOnly: !!node.child('Multiplayer') && !yes(node.val('Multiplayer')),
            entries: []
          };
          event.active = !event.prereqs.length;
          event.dependents = [];
          this.dropEvent(plot.events.get(key(event.name)));
          plot.events.set(key(event.name), event);
          (plot.eventHash ||= new EngineHash()).add(key(event.name), crc32(key(event.name)));
          const list = this.eventTypes.get(event.type) || [];
          list.push(event);
          this.eventTypes.set(event.type, list);
          if (TIMED.has(event.type)) this.timedEvents.add(event);
          if (event.inactiveDelay > 0) (this.inactivityEvents ||= new Set()).add(event);
        }
      }
    }
    this.orderPlot(plot);
    return plot;
  }

  queueDelayed(record) {
    (this.delayed ||= []).push(record);
  }
  replayDelayed() {
    const list = this.delayed;
    if (!list?.length) return;
    this.delayed = [];
    for (const r of list) {
      if (r.type === 'STORY_MISSION_LOST') this.signalMissionLost(r.name);
      else if (r.type === 'STORY_GENERIC') this.generic?.(r.name);
    }
  }
  signalMissionLost(name) {
    for (const e of [...(this.eventTypes.get('STORY_MISSION_LOST') || [])])
      if (split(e.params[0]).some(n => key(n) === key(name))) this.fire(e);
  }
  hashPlot(id, plot) {
    (this.plotHash ||= new EngineHash()).add(id, crc32(String(plot.name || '').trim()));
    this.orderPlots();
  }
  unhashPlot(id) {
    this.plotHash?.delete(id);
    this.orderPlots();
  }
  orderPlots() {
    const hash = this.plotHash;
    if (!hash) return;
    const ids = [...hash.order().filter(id => this.plots.has(id)), ...[...this.plots.keys()].filter(id => !hash.ids.has(id))];
    const entries = ids.map(id => [id, this.plots.get(id)]);
    this.plots.clear();
    entries.forEach(([id, p], i) => {
      p.rank = i;
      this.plots.set(id, p);
    });
    this.sortTypeLists();
  }
  orderPlot(plot) {
    const hash = plot.eventHash;
    if (hash) {
      const ids = [...hash.order().filter(id => plot.events.has(id)), ...[...plot.events.keys()].filter(id => !hash.ids.has(id))];
      const entries = ids.map(id => [id, plot.events.get(id)]);
      plot.events.clear();
      entries.forEach(([id, e], i) => {
        e.rank = i;
        plot.events.set(id, e);
      });
    }
    for (const e of plot.events.values()) e.dependents = [];
    for (const e of plot.events.values())
      for (const name of new Set(e.prereqs.flat().map(key))) {
        const list = plot.events.get(name)?.dependents;
        if (list && !list.includes(e)) list.push(e);
      }
    this.sortTypeLists();
  }
  storyRank(e) {
    return (e.plot?.rank ?? 1e6) * 1e6 + (e.rank ?? 1e5);
  }
  sortTypeLists() {
    for (const list of this.eventTypes.values()) list.sort((a, b) => this.storyRank(a) - this.storyRank(b));
  }

  replaceEventParameter(from, to) {
    const want = key(from);
    for (const plot of this.plots.values())
      for (const e of plot.events.values()) {
        if (e.type === 'STORY_DEFEAT_HERO') continue;
        for (let i = 0; i < 3; i++) {
          if (e.params[i] === undefined) continue;
          const parts = split(e.params[i]);
          if (!parts.some(n => key(n) === want)) continue;
          e.params[i] = parts.map(n => (key(n) === want ? to : n)).join(',');
          if ((['STORY_DESTROY', 'STORY_TACTICAL_DESTROY'].includes(e.type) && i === 2) || (e.type === 'STORY_CONQUER' && i === 1)) e.remainingCounts = null;
        }
      }
  }
  resetEvent(event) {
    event.completed = false;
    event.active = !event.prereqs.length;
    event.elapsedFrom = null;
    resetCombatEvent(event);
    if (TIMED.has(event.type)) this.timedEvents.add(event);
  }
  // A reset event listens again once its prerequisites are complete, so one whose prerequisites finished before the
  // reset (outside the reset branch) is live straight away. A mission's retry branch depends on this.
  resetEvents(events) {
    for (const event of events) this.resetEvent(event);
    for (const event of events)
      if (!event.active && event.type !== 'STORY_TRIGGER' && this.prerequisites(event)) {
        event.active = true;
        if (event.type === 'STORY_ELAPSED') event.elapsedFrom = this.time;
      }
  }

  combatSnapshot() {
    return [...this.plots.values()].map(p => ({
      name: p.name,
      owner: p.owner,
      ...(p.generated ? { generated: this.generatedSave?.(p) } : {}),
      events: [...p.events.values()].map(e => ({
        name: e.name,
        battleCount: e.battleCount || 0,
        remainingCounts: e.remainingCounts?.slice() || null,
        completed: e.completed,
        active: e.active,
        disabled: e.disabled,
        elapsedFrom: e.elapsedFrom,
        ...(e.inactiveDelay > 0 ? { inactiveFrom: e.inactiveFrom } : {}),
        params: e.params.slice(),
        rewards: e.rewards.slice(),
        ...(e.sideRewards ? { sideRewards: structuredClone(e.sideRewards) } : {}),
        reward: e.reward
      }))
    }));
  }
  async restoreCombatEvents(savedPlots) {
    for (const saved of savedPlots) {
      const plot = saved.generated ? this.restoreGenerated?.(saved) : await this.readPlot(saved.name, '', saved.owner);
      if (!plot) continue;
      for (const state of saved.events) {
        const event = plot.events.get(key(state.name));
        if (event)
          Object.assign(event, {
            ...state,
            params: state.params.slice(),
            rewards: state.rewards.slice(),
            ...(state.sideRewards ? { sideRewards: structuredClone(state.sideRewards) } : {}),
            remainingCounts: state.remainingCounts?.slice() || null
          });
      }
    }
  }

  plotWrapper(name) {
    const owner = (this.currentStoryPlot?.() || this.current?.plot)?.owner,
      named = [...this.plots.values()].filter(p => key(p.name) === key(name));
    const plot = named.find(p => owner === undefined || key(p.owner) === key(owner)) || named[0];
    if (!plot) return undefined;
    return this.plotWrapperOf(plot);
  }
  plotWrapperOf(plot) {
    if (!plot) return undefined;
    return {
      __wrap: true,
      __name: plot.name,
      __plotRef: plot,
      Is_Valid: () => true,
      Get_Event: n => {
        const e = plot.events.get(key(n));
        if (!e) return undefined;
        return this.eventWrapperOf(plot, e);
      },
      Reset: () => {
        this.resetEvents([...plot.events.values()]);
      },
      Activate: () => {
        plot.active = true;
      },
      Suspend: () => {
        plot.active = false;
      },
      __missing: this.absent('StoryPlot')
    };
  }
  dialogFor(event, side, writing = false) {
    if (!side) return event;
    if (writing) {
      const dialogs = (event.sideDialogs ||= {});
      if (!dialogs[side]) {
        dialogs[side] = { dialog: event.dialog, entries: [] };
        this.linkStoryGoals(event);
      }
      return dialogs[side];
    }
    return event.sideDialogs?.[side] || event;
  }
  // The mission log shows the text an event has now, not the text it had when its goal was added: scripts keep a log
  // up to date by writing that event's lines again. So a goal holds the very list of lines its event writes to.
  // Called where an event gets another list: for a faction's own copy, and after a save is loaded.
  linkStoryGoals(onlyEvent = null) {
    for (const goal of this.storyGoals) {
      const event = this.eventOfGoal(goal);
      if (event && (!onlyEvent || event === onlyEvent)) goal.entries = this.dialogFor(event, key(goal.audience)).entries;
    }
  }
  eventOfGoal(goal) {
    const name = key(goal.eventName),
      plots = [...this.plots.values()].filter(plot => plot.events.has(name));
    if (goal.plot) return plots.find(plot => plot.name === goal.plot && plot.owner === goal.plotOwner)?.events.get(name);
    // a save from before goals named their plot
    const possible = plots
      .map(plot => plot.events.get(name))
      .filter(event => key(event.dialog) === key(goal.name) && event.chapter === goal.chapter && (!event.tag || event.tag === goal.tag));
    return possible.length === 1 ? possible[0] : undefined;
  }
  // The battle thread hands its goals to the page, so the page has to hear of text that changed after that.
  dialogTextChanged(entries) {
    if (this.game.storyGoalTextChanged && this.storyGoals.some(goal => goal.entries === entries)) this.game.storyGoalTextChanged();
  }
  eventWrapperOf(plot, e) {
    const dialog = () => this.dialogFor(e, this.current?.side || this.sideContext, true);
    {
      return {
        __wrap: true,
        __name: e.name,
        __eventRef: e,
        Is_Valid: () => true,
        Set_Reward_Parameter: (i, v) => {
          // In a multiplayer galaxy each human faction runs its own copy of a shared story script, and the copies
          // share the plot's events. A copy's value is kept for its faction (Thrawn's Revenge names its own faction
          // on the planet-zoom and build-filter events), and is used when that faction's player fires the event.
          const side = this.current?.side;
          if (side) ((e.sideRewards ||= {})[side] ||= {})[+i] = parameterText(v);
          else (e.sharedRewards || e.rewards)[+i] = parameterText(v);
        },
        Set_Event_Parameter: (i, v) => {
          // a planet handed over by its Lua object (AotR's Zhar and Zaarin stories set their planets this way)
          e.params[+i] = parameterText(v);
          if ((['STORY_DESTROY', 'STORY_TACTICAL_DESTROY'].includes(e.type) && +i === 2) || (['STORY_DEFEAT_HERO', 'STORY_CONQUER'].includes(e.type) && +i === 1))
            e.remainingCounts = null;
        },
        Set_Reward_Type: v => {
          e.reward = key(v);
        },
        Set_Dialog: value => {
          dialog().dialog = String(value);
        },
        Set_Story_Dialog: value => {
          dialog().dialog = String(value);
        },
        Add_Dialog_Text: (text, ...params) => {
          const { entries } = dialog();
          entries.push({ text: String(text ?? ''), params });
          this.dialogTextChanged(entries);
        },
        Clear_Dialog_Text: () => {
          const { entries } = dialog();
          entries.length = 0;
          this.dialogTextChanged(entries);
        },
        __missing: this.absent('StoryEvent')
      };
    }
  }

  // Fires events with their follow-up triggers taken level by level: everything waiting on the fired events takes
  // effect before anything waiting on those. A campaign's mission shortcuts are written for this order: one trigger
  // blocks an earlier mission's intro while its neighbour, a level down, would start it.
  fireLevels(events, force = false) {
    if (this.levelQueue) return events.map(e => this.fire(e, force)).some(Boolean);
    let any = false;
    this.levelQueue = [];
    try {
      for (const e of events) any = this.fire(e, force) || any;
      while (this.levelQueue.length) {
        const level = this.levelQueue;
        this.levelQueue = [];
        for (const e of level) this.fire(e);
      }
    } finally {
      this.levelQueue = null;
    }
    return any;
  }
  prerequisites(e) {
    return !e.prereqs.length || e.prereqs.some(names => names.every(n => e.plot.events.get(key(n))?.completed));
  }
  // An event's reward values as one faction's copy of a shared story script set them (see Set_Reward_Parameter).
  rewardsFor(e, side) {
    const own = side && e.sideRewards?.[side];
    if (!own) return e.rewards;
    const out = e.rewards.slice();
    for (const [i, v] of Object.entries(own)) out[+i] = v;
    return out;
  }
  fire(e, force = false, subject = null, inactivityExpired = false) {
    if (e.disabled || (!force && (e.completed || !(e.active ?? this.prerequisites(e))))) return false;
    if (e.singleOnly && (this.game?.setup?.net || this.game?.net)) return false;
    if (!force && e.plot?.active === false) return false;
    if (e.inactiveDelay > 0 && !inactivityExpired) {
      // Activity restarts the quiet period at the next story update.
      e.inactiveFrom = null;
      return false;
    }
    // A reply to a player's button belongs to their copy. Leave the event ready until that copy runs.
    if (e.dialog && e.popup && this.current?.reader && this.campaignSide?.(this.current) !== this.current.reader) return false;
    if (e.sideFrom) {
      const from = e.sideFrom,
        was = this.sideContext;
      e.sideFrom = null;
      if (!was) {
        this.sideContext = from;
        try {
          return this.fire(e, force, subject, inactivityExpired);
        } finally {
          this.sideContext = was;
        }
      }
    }
    const main = e.plot?.instance;
    if (main) {
      const side = this.sideContext,
        copy = side && main.copies?.find(c => c.side === side);
      if (copy || side) this.invokeStoryCallback(copy || main, e.name);
      else {
        this.invokeStoryCallback(main, e.name);
        for (const c of main.copies || []) if (c.state !== 'over') this.invokeStoryCallback(c, e.name);
      }
    }
    e.completed = true;
    if (e.type === 'STORY_ELAPSED') e.elapsedFrom = this.time;
    if (!e.perpetual) this.timedEvents.delete(e);
    const firing = this.firingPlot,
      was = this.firingSubject,
      shared = e.rewards;
    this.firingPlot = e.plot;
    this.firingSubject = subject;
    // the reward runs with the values the firing faction's script copy gave it
    e.rewards = this.rewardsFor(e, this.sideContext);
    if (e.rewards !== shared) e.sharedRewards ||= shared;
    try {
      this.reward(e);
    } finally {
      e.rewards = shared;
      if (e.sharedRewards === shared) delete e.sharedRewards;
      this.firingPlot = firing;
      this.firingSubject = was;
    }
    const dialog = this.dialogFor(e, this.sideContext);
    if (dialog.dialog) {
      const request = {
        id: ++this.storyGoalId,
        name: dialog.dialog,
        chapter: e.chapter,
        tag: e.tag || `${dialog.dialog}_${e.chapter}`,
        variable: e.variable || '',
        entries: dialog.entries,
        popup: e.popup,
        plot: e.plot?.name,
        plotOwner: e.plot?.owner,
        eventName: e.name,
        completed: false,
        read: false,
        removeAfterRead: !e.tag,
        sfx: e.dialogSFX !== false
      };
      this.openDialog(request, this.sideContext || e.plot?.owner);
      if (this.recording && !this.sideContext) (this.recording.dialogs ||= []).push({ request, event: e });
    }
    for (const dependent of e.dependents || [])
      if (!dependent.active && !dependent.completed && this.prerequisites(dependent)) {
        dependent.active = true;
        const briefing = dependent.dialog && e.type === 'STORY_AI_NOTIFICATION' && this.current?.checkedHuman;
        dependent.sideFrom = this.sideContext || briefing || null;
        if (dependent.type === 'STORY_ELAPSED' && dependent.elapsedFrom === null) dependent.elapsedFrom = this.time;
        if (dependent.type === 'STORY_TRIGGER') {
          if (this.levelQueue) this.levelQueue.push(dependent);
          else this.fire(dependent);
        }
      }
    if (e.perpetual) {
      e.completed = false;
      e.active = e.type !== 'STORY_TRIGGER' || !e.prereqs.length;
      resetCombatEvent(e);
    }
    return true;
  }
  matchesGoal(goal, tag) {
    if (goal.tag !== tag) return false;
    return !goal.audience || !this.game.setup?.net || key(goal.audience) === key(this.game.storyLocal(this.sideContext || this.firingPlot?.owner));
  }
  openDialog(request, owner) {
    if (this.game.storyAudience) request.audience = this.game.storyLocal?.(owner);
    if (this.game.setup?.net && request.audience && request.tag && !request.removeAfterRead) {
      const previous = this.storyGoals.findIndex(goal => goal.tag === request.tag && key(goal.audience) === key(request.audience));
      if (previous >= 0) this.storyGoals.splice(previous, 1);
    }
    this.storyGoals.unshift(request);
    this.storyGoalAt = this.time;
    const shown = !this.game.storyAudience || this.game.storyAudience(owner);
    if (request.popup) this.game.holdForDialog?.(request, owner);
    if (shown && request.popup) this.game.showStoryDialog?.(request);
    else if (shown) this.game.notifyStoryGoal?.(request, request.sfx !== false);
    this.game.storyDialog?.refreshSummary();
  }
  replayDialog(request, side, event) {
    const dialog = event?.sideDialogs?.[side];
    this.openDialog({
      ...request,
      id: ++this.storyGoalId,
      name: dialog?.dialog || request.name,
      entries: dialog?.entries || request.entries,
      completed: false,
      read: false
    }, side);
  }
  levelEvents(type, owner, level) {
    for (const e of this.eventTypes.get(type) || []) {
      if (owner && e.plot?.owner && key(e.plot.owner) !== key(owner)) continue;
      if (level >= (parseInt(e.params[0], 10) || 0)) this.fire(e);
    }
  }
  signalTech(owner, level) {
    this.levelEvents('STORY_TECH_LEVEL', owner, level);
  }
  signalEra(level) {
    this.levelEvents('STORY_BEGIN_ERA', null, level);
  }
  signalReinforce(owner, name) {
    const target = key(name);
    for (const e of this.eventTypes.get('STORY_REINFORCE') || []) {
      if (key(this.reinforceOwner ? this.reinforceOwner(e) : this.plotOwner(e)) !== key(owner)) continue;
      if (wantedNames(e.params[0]).has(target)) this.fire(e);
    }
  }
  signalCredits(owner, credits) {
    const value = Math.trunc(credits);
    for (const e of this.eventTypes.get('STORY_ACCUMULATE') || []) {
      if (e.plot?.owner && key(e.plot.owner) !== key(owner)) continue;
      const want = parseInt(e.params[0], 10) || 0,
        mode = ['', 'GREATER_THAN', 'LESS_THAN', 'EQUAL_TO', 'NOT_EQUAL_TO', 'GREATER_THAN_EQUAL_TO', 'LESS_THAN_EQUAL_TO'].indexOf(
          key(e.params[1])
        );
      const hit =
        mode <= 1
          ? value > want
          : mode === 2
            ? value < want
            : mode === 3
              ? value === want
              : mode === 5
                ? value >= want
                : mode === 6
                  ? value <= want
                  : false;
      if (hit) this.fire(e);
    }
  }
  signal(type, value) {
    if (this.game?.blockedEvents?.has(type)) return;
    const target = key(value);
    const clicker = type === 'STORY_CLICK_GUI' && this.game?.setup?.singlePlayerCampaign
      ? this.game.setup.players?.[this.game.uiPid]?.faction
      : null;
    for (const e of this.eventTypes.get(type) || []) {
      // Different player plots can assign the same button to different build lists.
      const owner = e.plot?.owner;
      if (clicker && owner && key(owner) !== key(clicker) && this.game.isHuman?.(owner)) continue;
      const wanted = type === 'STORY_AI_NOTIFICATION' ? e.params[1] || e.params[0] : e.params[0];
      if (type === 'STORY_VICTORY' && !wanted) continue;
      if (type === 'STORY_TACTICAL_DESTROY') {
        if (!this.waiting(e)) continue;
        const index = split(wanted).findIndex(name => key(name) === target);
        if (index >= 0) counted(this, e, index, 2);
      } else if (!wanted || wantedNames(wanted).has(target)) this.fire(e);
    }
  }
  plotOwner(e) {
    return e.plot?.owner || this.game?.me;
  }
  storyFilter(name, owner, plotOwner) {
    const filter = key(name);
    const code = filter.startsWith('FILTER_') ? STORY_PARAM[filter] : 0,
      same = key(owner) === key(plotOwner),
      neutral = !!db.faction(owner)?.bool('Is_Neutral');
    if (code === 1) return same;
    if (code === 2) return neutral;
    if (code === 3) return !same && !neutral;
    if (code === 4) return neutral || same;
    if (code === 5) return neutral || !same;
    if (code === 6) return !neutral;
    return true;
  }
  arrivalMatches(e, planet, object = null) {
    const p = e.params,
      planets = split(p[0]).map(key);
    if (!planets.length) return true;
    if (!planets.includes(key(planet.type.name))) return false;
    if (object && !this.storyFilter(p[1], object.owner, this.plotOwner(e))) return false;
    if (object) {
      const need = split(p[2]).map(key);
      if (flag(p[6])) {
        if (!object.raid) return false;
      } else if (need.length) {
        if (!need.every(n => object.types.has(n))) return false;
        if (flag(p[5]) && object.count !== need.length) return false;
      }
    }
    const present = split(p[3]).map(key);
    return !present.length || present.some(n => this.presentTypes?.(planet).has(n));
  }
  signalArrival(type, planet, object = null, owner = null) {
    for (const e of this.eventTypes.get(type) || []) {
      if (owner && key(e.plot?.owner) !== key(owner)) continue;
      if (this.arrivalMatches(e, planet, object)) this.fire(e);
    }
  }
  heroMatches(e, hero, planet) {
    return wantedNames(e.params[0]).has(key(hero)) && wantedNames(e.params[1]).has(key(planet.type.name));
  }
  signalHero(type, hero, planet) {
    for (const e of this.eventTypes.get(type) || []) if (this.heroMatches(e, hero, planet)) this.fire(e);
  }
  waiting(e) {
    return !e.disabled && !e.completed && !!(e.active ?? this.prerequisites(e)) && e.plot?.active !== false;
  }
  signalCorruption(type, planet, value) {
    for (const e of this.eventTypes.get(type) || []) {
      const names = split(e.params[0]).map(key),
        name = key(e.params[1]).replace(/^CORRUPTION_/, '');
      const wanted =
        name === 'NONE'
          ? -1
          : name === 'ANY'
            ? 8
            : Math.max(
                0,
                [
                  'INTIMIDATION',
                  'PIRACY',
                  'KIDNAPPING',
                  'RACKETEERING',
                  'CORRUPT_MILITIA',
                  'BRIBERY',
                  'BLACK_MARKET',
                  'BONDED_CITIZENS'
                ].indexOf(name)
              );
      if (!names.includes(key(planet.type.name)) && !names.includes(key(planet.name))) continue;
      if (value === wanted || (wanted === 8 && value !== -1)) this.fire(e);
    }
  }
  signalCapture(typeName, faction) {
    const target = key(typeName),
      side = key(faction);
    for (const e of this.eventTypes.get('STORY_CAPTURE_STRUCTURE') || [])
      if (wantedNames(e.params[0] || '').has(target) && key(e.params[1]) === side) this.fire(e);
  }
  clickGUI(name) {
    this.signal('STORY_CLICK_GUI', name);
  }

  generic(name) {
    this.signal('STORY_GENERIC', name);
  }
  dropEvent(e) {
    if (!e) return;
    const list = this.eventTypes.get(e.type);
    if (list) {
      const i = list.indexOf(e);
      if (i >= 0) list.splice(i, 1);
    }
    this.timedEvents.delete(e);
    this.inactivityEvents?.delete(e);
  }
  addEvent(plot, { name, type, params = [], rewards = [], reward = '', prereqs = [] }) {
    const event = {
      name,
      plot,
      type: key(type),
      params,
      rewards,
      reward: key(reward),
      prereqs,
      branch: '',
      perpetual: false,
      completed: false,
      disabled: false,
      elapsedFrom: null,
      dialog: '',
      chapter: 0,
      tag: '',
      popup: true,
      dialogSFX: true,
      entries: [],
      active: !prereqs.length,
      dependents: []
    };
    this.dropEvent(plot.events.get(key(name)));
    plot.events.set(key(name), event);
    (plot.eventHash ||= new EngineHash()).add(key(name), crc32(key(name)));
    const list = this.eventTypes.get(event.type) || [];
    list.push(event);
    this.eventTypes.set(event.type, list);
    this.orderPlot(plot);
    return event;
  }
  get objectives() {
    return (this._objectives ||= new ObjectiveList((list, sound) => {
      if (this.game && typeof document !== 'undefined') objectivePanel(this.game).update(list, sound);
    }));
  }
  commonReward(e) {
    const p = e.rewards;
    if (objectiveReward(this.objectives, e.reward, p)) return true;
    switch (e.reward) {
      case 'DISABLE_STORY_EVENT': {
        if (!p[0] || !p[1]) break;
        for (const plot of parseInt(p[2], 10) ? this.plots.values() : [e.plot]) {
          const event = plot.events.get(key(p[0]));
          if (event) event.disabled = !!parseInt(p[1], 10);
        }
        break;
      }
      case 'DISABLE_BRANCH':
      case 'ENABLE_BRANCH':
        if (!p[0] || (e.reward === 'DISABLE_BRANCH' && !p[1])) break;
        for (const event of e.plot.events.values())
          if (event.branch === p[0]) event.disabled = e.reward === 'DISABLE_BRANCH' && !!parseInt(p[1], 10);
        break;
      case 'RESET_BRANCH': {
        if (!p[0]) break;
        if (this.resetDepth >= 3) {
          this.errors.set(e.name, 'Story event reset recursion limit exceeded');
          break;
        }
        this.resetDepth++;
        try {
          this.resetEvents([...e.plot.events.values()].filter(event => event.branch === p[0]));
          const trigger = p[1] && e.plot.events.get(key(p[1]));
          if (trigger) this.fire(trigger, true);
        } finally {
          this.resetDepth--;
        }
        break;
      }
      case 'RESET_EVENT':
        this.resetEvents([...(p[0] ? [p[0]] : []), ...(e.rewardList || [])].map(name => e.plot.events.get(key(name))).filter(Boolean));
        break;
      case 'DISABLE_AUTORESOLVE':
        this.errors.set(e.name, 'DISABLE AUTORESOLVE in no longer working.  This should not be used.');
        break;
      case 'INFORMATION':
        break;
      case 'ENABLE_OVERWHELMING_ODDS':
      case 'ENABLE_COMBAT_CINEMATIC':
        this.errors.set(e.name, 'Reward for event ' + e.name + ' needs some code support!');
        break;
      case 'SET_FLAG':
        this.flags.set(p[0], p[1]);
        break;
      // plays the named sound event once, as a button click sound plays
      case 'SFX':
        if (p[0]) this.game?.audio?.play(String(p[0]).trim());
        break;
      // fires the named event in every plot of this galaxy or battle
      case 'TRIGGER_EVENT':
        for (const plot of [...this.plots.values()]) {
          const event = plot.events.get(key(String(p[0] ?? '').trim()));
          if (event) {
            this.triggeredEvents?.push(event);
            this.fire(event, true);
          }
        }
        break;
      // switches on a plot the plot list loaded (suspended) at the start; a name the list does not hold does nothing
      case 'STORY_ELEMENT': {
        if (!p[0]) break;
        const owner = this.plotOwner(e),
          name = key(String(p[0]).trim() + '.xml'),
          named = [...this.plots.values()].filter(plot => key(plot.name) === name),
          plot = named.find(candidate => key(candidate.owner) === key(owner)) || named[0];
        if (!plot) break;
        plot.active = true;
        this.startPlot?.(plot);
        break;
      }
      // the story goal list, on the galaxy and in a battle alike
      case 'REMOVE_STORY_GOAL': {
        const index = this.storyGoals.findIndex(goal => this.matchesGoal(goal, p[0]));
        if (index >= 0) this.storyGoals.splice(index, 1);
        this.game.storyDialog?.refreshSummary();
        break;
      }
      case 'STORY_GOAL_COMPLETED': {
        const goal = this.storyGoals.find(goal => this.matchesGoal(goal, p[0]));
        if (goal) goal.completed = true;
        this.game.storyDialog?.refreshSummary();
        break;
      }
      case 'INCREMENT_FLAG':
        if (!this.flags.increment(p[0], p[1])) this.errors.set(e.name, 'Cannot increment undefined XML story flag: ' + p[0]);
        break;
      default:
        return false;
    }
    return true;
  }

  startTactical(planet, space) {
    const requests = [];
    for (const e of this.eventTypes.get(space ? 'STORY_SPACE_TACTICAL' : 'STORY_LAND_TACTICAL') || []) {
      if (e.disabled || e.completed || !e.active || e.plot.active === false) continue;
      const names = split(e.params[1]).map(key);
      if (names.length && !names.includes(key(planet.name))) continue;
      this.fire(e);
      if (e.params[0]) requests.push({ name: e.params[0], owner: e.plot.owner });
    }
    return requests;
  }

  // The level the local player plays at: EASY, NORMAL or HARD.
  storyDifficulty() {
    return difficultyLevel(this.game?.setup?.difficulty) || 'NORMAL';
  }

  pollInactivity() {
    if (!this.inactivityEvents?.size) return;
    const now = Math.fround(this.time);
    const multiplayer = this.game?.setup?.net || this.game?.net;
    for (const event of [...this.inactivityEvents].sort((first, second) => this.storyRank(first) - this.storyRank(second))) {
      if (!event.active || event.disabled || event.completed || event.plot.active === false || (multiplayer && event.singleOnly)) continue;
      if (event.inactiveFrom == null) event.inactiveFrom = now;
      else if (Math.fround(now - event.inactiveFrom) >= event.inactiveDelay) this.fire(event, false, null, true);
    }
  }
  pollEvents(flagsOnly = false, phase = 'all') {
    const ordered = [...this.timedEvents].sort((a, b) => this.storyRank(a) - this.storyRank(b)),
      kinds =
        phase === 'elapsed'
          ? ['STORY_ELAPSED']
          : phase === 'late'
            ? ['STORY_FLAG', 'STORY_OBJECTIVE_TIMEOUT', 'STORY_DIFFICULTY_LEVEL']
            : ['STORY_ELAPSED', 'STORY_FLAG', 'STORY_OBJECTIVE_TIMEOUT', 'STORY_DIFFICULTY_LEVEL'];
    for (const kind of kinds) {
      for (const event of ordered) if (event.type === kind) this.pollEvent(event, flagsOnly);
      if (kind === 'STORY_ELAPSED' && !flagsOnly) this.pollInactivity();
    }
  }
  pollEvent(e, flagsOnly) {
    {
      if (e.disabled || e.completed || !e.active || e.plot?.active === false || e.plot?.instance?.state === 'new') return;
      if (e.type === 'STORY_ELAPSED') {
        if (flagsOnly) return;
        if (e.elapsedFrom === null) e.elapsedFrom = this.time;
        if (this.time - e.elapsedFrom >= (+e.params[0] || 0)) this.fire(e);
      } else if (e.type === 'STORY_OBJECTIVE_TIMEOUT') {
        if (flagsOnly) return;
        if (e.elapsedFrom === null || e.elapsedFrom === undefined) e.elapsedFrom = this.time;
        if (this.time - e.elapsedFrom < (parseFloat(e.params[0]) || 0)) return;
        const objective = this.objectives.items.find(o => o.id === String(e.params[1] ?? '').trim());
        if (objective && objective.state === 0) this.fire(e);
        else e.disabled = true;
      } else if (e.type === 'STORY_DIFFICULTY_LEVEL') {
        // fires once it is active and the game is played at one of the named levels (Easy, Normal or Medium, Hard)
        if (difficultyNames(e.params[0]).has(this.storyDifficulty())) this.fire(e);
      } else if (e.type === 'STORY_FLAG') {
        const target = (parseInt(e.params[1], 10) || 0) | 0,
          mode = String(e.params[2] || '').trim();
        for (const name of split(e.params[0])) {
          const value = this.flags.get(name);
          if (value === undefined || value === -99999999) continue;
          const match =
            !mode || mode === 'EQUAL_TO'
              ? value === target
              : mode === 'LESS_THAN'
                ? value < target
                : mode === 'GREATER_THAN_EQUAL_TO'
                  ? value >= target
                  : mode === 'LESS_THAN_EQUAL_TO'
                    ? value <= target
                    : mode === 'NOT_EQUAL_TO'
                      ? false
                      : value > target;
          if (match) this.fire(e, true);
        }
      }
    }
  }
}
