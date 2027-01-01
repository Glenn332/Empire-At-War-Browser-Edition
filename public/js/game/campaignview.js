// Presentation is addressed to a seat, a faction (including co-op), or everyone.
// The queue also covers events fired during campaign initialization before networking starts.
const side = value => String(value || '').toUpperCase();
export class CampaignEvents {
  constructor() {
    this.sequence = 0;
    this.pending = [];
  }
  add(kind, args, audience = {}) {
    if (kind === 'screen' && args[0]?.valueName) {
      const bindings = this.bindings ||= new Map();
      bindings.set(args[0].valueName, audience);
      if (args[0].numberName) bindings.set(args[0].numberName, audience);
    }
    this.pending.push({ id: ++this.sequence, kind, args, ...audience });
  }
  forPlayer(player, pid) {
    return this.pending.filter(event => (event.pid == null || event.pid === pid) &&
      (!event.faction || side(event.faction) === side(player.faction)));
  }
}

export function scriptControls(game) {
  const controls = game.scriptUI;
  return {
    visibility: (name, on) => controls?.visibility(String(name), on !== false && on !== 0),
    enable: (name, on) => controls?.enable(String(name), on !== false && on !== 0),
    text: (name, text) => controls?.text(String(name), String(text ?? '')),
    color: (name, ...values) => controls?.color(String(name), ...values),
    textColor: (name, ...values) => controls?.textColor(String(name), ...values),
    blink: (name, on) => controls?.blink(String(name), !!on),
    flash(name, perpetual, duration, count) {
      if (/^b_story_arc/i.test(String(name)) && !controls?.elements?.(String(name)).length) game.storyButtonFlash?.(true);
      else controls?.flash(String(name), !!perpetual, +duration || 0, +count || 0);
    },
    stopFlash(name) {
      if (/^b_story_arc/i.test(String(name))) game.storyButtonFlash?.(false);
      controls?.stopFlash(String(name));
    },
    play: (name, animation, at, loop) => controls?.play(String(name), 0, !!loop),
    stopAnim: name => controls?.stopAnim(String(name)),
    icon: (name, icon, ...values) => controls?.icon(String(name), String(icon), ...values)
  };
}

export function presentCampaignEvent(game, kind, args) {
  switch (kind) {
    case 'control': {
      const [method, ...values] = args;
      const controls = scriptControls(game);
      if (Object.hasOwn(controls, method)) return controls[method](...values);
      break;
    }
    case 'press': return game.scriptUI?.showPress(...args);
    case 'screen': return game.showScreenText?.(...args);
    case 'speech': return game.audio?.speech?.replace(...args);
    case 'movie': return game.movies?.play(...args);
    case 'stopMovie': return game.movies?.stop();
    case 'storyMovie': return game.playStoryMovie?.(...args);
    case 'scriptMovie': return game.playScriptMovie?.(...args);
    case 'stopScriptMovie': return game.storyMovie?.stop();
    case 'message': return game.message?.(...args);
    case 'sound': return game.audio?.play(...args);
    case 'locate': return game.galacticLog?.locate(...args);
    case 'log': return game.galacticLog?.message(...args);
    case 'summary': return game.pendingBattle?.netResult(...args);
    case 'panel': return game.openRemotePanel?.(...args);
  }
}

export function storyView(game, pid) {
  const faction = side(game.setup.players[pid]?.faction);
  const story = game.story;
  const goals = (story?.storyGoals || []).filter(goal => !goal.audience || side(goal.audience) === faction);
  const holds = [...(game.holds || [])].filter(([, readers]) => readers.has(pid)).map(([id]) => id);
  const choices = [];
  for (const [id, choice] of story?.choices || []) {
    if (choice.owner !== faction) continue;
    const rows = choice.rows.map(row => ({ type: row.type.name, active: row.active, cost: row.cost, valid: row.valid }));
    choices.push([id, rows]);
  }
  const values = [];
  for (const [name, audience] of game.campaignEvents?.bindings || []) {
    if (audience.faction && side(audience.faction) !== faction) continue;
    const value = story.values.get(name);
    if (typeof value === 'string' || Number.isFinite(value)) values.push([name, value]);
  }
  // the effects scripts have hung on planets, so a player who joins later gets those that are still there as well
  const effects = [...(game.attachedEffects || [])].map(([id, { type, planet, bone }]) => [id, planet, type.name, bone ?? null]);
  return { goals, holds, choices, values, effects, waiting: story?.choices?.values().next().value?.owner };
}

function showAttachedEffects(game, effects) {
  const shown = (game.hostEffects ||= new Map()),
    wanted = new Set(effects.map(([id]) => id));
  for (const [id, effect] of shown)
    if (!wanted.has(id)) {
      effect?.end();
      shown.delete(id);
    }
  for (const [id, planet, type, bone] of effects)
    if (!shown.has(id)) shown.set(id, game.attachParticle?.(game.galaxy.planets[planet], type, bone));
}

export function applyStoryView(game, view, lookup) {
  const story = game.story;
  if (!story) return;
  showAttachedEffects(game, view.effects || []);
  const read = new Set(story.storyGoals.filter(goal => goal.read).map(goal => goal.id));
  story.storyGoals = structuredClone(view.goals);
  for (const goal of story.storyGoals) if (read.has(goal.id)) goal.read = true;
  game.holds = new Map(view.holds.map(id => [id, new Set([game.localPid])]));
  const owner = side(game.localFaction ?? game.me);
  if (story.openChoice != null && !view.choices.some(([id]) => id === story.openChoice)) story.removeChoice(story.openChoice);
  story.choices = new Map(view.choices.map(([id, rows]) => [id, {
    owner, rows: rows.map(row => ({ ...row, type: lookup(row.type) }))
  }]));
  story.waitingFor = view.waiting;
  story.values = new Map(view.values);
  game.screenText?.refreshValues();
  story.showNextChoice();
  game.watchHolds?.();
}
