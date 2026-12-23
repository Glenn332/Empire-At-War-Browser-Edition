// Starfighter music and calls, with no game data: a new piece fades in, a Hero's theme waits for the opening's
// piece and plays on a Hero's first arrival only, and a faction without the base game's announcements still hears a
// call every game has.
import assert from 'node:assert/strict';
const { db } = await import('../public/js/gamedata.js');
db.music = new Map();
db.sfx = new Map();
db.faction = () => null;
const { SfMusic } = await import('../public/js/game/sfmusic.js');

const lists = [];
const audio = { music: null, setPlaylist: (files, fade, once, at, fadeIn) => { lists.push({ files, fadeIn }); audio.music = {}; } };
const mode = { matchLive: false };
const world = { time: 0, teams: [{ id: 0, factionName: 'Rebel' }, { id: 1, factionName: 'Empire' }], starfighterMode: mode, lastViewerCombat: -1 };
const music = new SfMusic({ world, human: { factionName: 'Rebel' } }, audio);
const state = () => music.state;
assert.equal(state(), '', 'nothing plays while the battle loads');
music.update();
assert.equal(state(), 'theme', 'the Hangar theme once the loading screen is gone');
music.battle = ['b1.mp3', 'b2.mp3'];

// a Hero picked for the opening waits for the opening's piece
music.state = 'theme';
music.onEvent('sfPlayerSpawned', { entry: { hero: true, key: 'Red_Squadron' }, player: { team: world.teams[0] } });
assert.equal(state(), 'theme', "a Hero's theme does not cut the opening's piece");
assert.ok(music.later, 'it waits');
mode.matchLive = true;
music.update();
world.time = 100;
music.update();
assert.equal(state(), 'hero', 'and plays once the piece is over');
assert.ok(lists.at(-1).fadeIn > 0, 'every new piece fades in');

// the same Hero again: no restart
world.time = 200;
music.update();
assert.equal(state(), 'battle');
music.hero('Red_Squadron', world.teams[0]);
assert.equal(state(), 'battle', "a Hero's return does not play its theme again");
music.hero('Red_Squadron', world.teams[1]);
assert.equal(state(), 'hero', 'the other side bringing in its own does');

// calls: a faction with no announcements of its own hears its announcer's line, or a sound every game has
const { UI } = await import('../public/js/game/ui.js');
const played = [];
const ui = Object.create(UI.prototype);
const tags = { SFXEvent_Mission_Added: 'EHD_Mission_Updated' };
Object.defineProperty(ui, 'player', { value: { faction: { str: t => tags[t] || '' } } });
Object.defineProperty(ui, 'game', { value: { audio: { play: n => played.push(n) } } });
for (const n of ['EHD_Unit_Destroyed', 'EHD_Bombard_Incoming', 'EHD_Mission_Updated', 'GUI_Button_Press_2_SFX', 'GUI_Enemy_Fleet_Alarm']) db.sfx.set(n.toUpperCase(), {});
assert.equal(ui.announcer(), 'EHD', 'the announcer from any of its announcements');
ui.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Unit_Destroyed']);
ui.playStrikeVoice(false);
ui.playCall([], ['*_Enemy_Fleet', 'GUI_Enemy_Fleet_Alarm']);
assert.deepEqual(played, ['EHD_Unit_Destroyed', 'EHD_Bombard_Incoming', 'GUI_Enemy_Fleet_Alarm']);
tags.SFXEvent_HUD_Advisor_Urgent = 'GUI_Button_Press_2_SFX';
played.length = 0;
ui.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Unit_Destroyed']);
assert.deepEqual(played, ['GUI_Button_Press_2_SFX'], "the faction's own comes first");
// an Imperial officer's side does not hear R2's beeps: its own officer's line instead
db.sfx.set('GUI_R2_URGENT_HINT_SFX', {});
tags.SFXEvent_HUD_Advisor_Urgent = 'GUI_R2_Urgent_Hint_SFX';
played.length = 0;
ui.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated']);
assert.deepEqual(played, ['EHD_Mission_Updated'], 'no R2 for the Empire');
// end lines: a defeat never plays a recording named as a victory, and a side with its own lines uses them
const { sfEndLine, craftVoice } = await import('../public/js/game/sfvoice.js');
const lost = { name: 'Republic_Battle_Lost', list: k => (k === 'Samples' ? ['RepDefeat1.wav', 'RepVictory2.wav', 'RepVictory3.wav'] : []) };
db.sfx.set('REPUBLIC_BATTLE_LOST', lost);
const rep = { name: 'Empire', str: t => (t === 'SFXEvent_HUD_Lost_Space_Battle' ? 'Republic_Battle_Lost' : '') };
const line = sfEndLine(rep, 'SFXEvent_HUD_Lost_Space_Battle');
assert.deepEqual(db.sfx.get(line).list('Samples'), ['RepDefeat1.wav'], 'a defeat without its victory recordings');
assert.equal(sfEndLine({ name: 'Rebel', str: () => 'RHD_Won' }, 'SFXEvent_HUD_Won_Space_Battle'), 'RHD_Won', 'the base game as it was');
assert.equal(craftVoice({ name: 'X', str: () => 'Unit_Select_X' }, 'SFXEvent_Select'), 'Unit_Select_X', "a craft's own voice first");
// one shared turbolaser sound is deeper from a bigger ship; a mod's own sound, and a craft's, are left alone
{
  const { sfGunPitch } = await import('../public/js/game/sfvoice.js');
  const at = (hitA, name = 'Unit_Turbo_Fire', isFighter = false) => sfGunPitch({ hitA, isFighter }, name);
  assert.ok(at(50) > at(120) && at(120) > at(500) && at(500) > at(2000), 'the bigger the ship, the deeper its guns');
  assert.ok(at(1) <= 1.12 && at(1e6) >= 0.7, 'within bounds');
  assert.equal(at(500, 'Unit_Ultra_Turbo_Fire'), 1, "a mod's own heavy gun keeps its sound");
  assert.equal(at(500, 'Unit_X_Wing_Fire'), 1);
  assert.equal(at(500, 'Unit_Ion_Fire', true), 1, 'a craft keeps its own');
  assert.equal(sfGunPitch(null, 'Unit_Turbo_Fire'), 1);
}
console.log('sf sound: ok (fade-in, Hero themes after the opening and once each, calls for every faction, end lines, voices, gun pitch)');
process.exit(0);
