import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
const LUA_PATH = 'Data\\Scripts\\Story\\SideTest.lua';
const xml = `<Story_Mode>
  <Event Name="ReadReport"><Event_Type>STORY_CLICK_GUI</Event_Type><Event_Param1>report_button</Event_Param1><Reward_Type>TRIGGER_AI</Reward_Type><Reward_Param1>READ_REPORT</Reward_Param1><Reward_Param2></Reward_Param2><Perpetual>true</Perpetual></Event>
  <Event Name="Briefing"><Event_Type>STORY_AI_NOTIFICATION</Event_Type><Event_Param1>BRIEFING</Event_Param1><Story_Dialog>Report</Story_Dialog><Story_Tag>summary</Story_Tag><Story_Dialog_Popup>True</Story_Dialog_Popup><Perpetual>true</Perpetual></Event>
  <Event Name="Template_Text"><Event_Type>STORY_AI_NOTIFICATION</Event_Type><Event_Param1>SHOW_TEXT</Event_Param1><Perpetual>true</Perpetual><Reward_Type>SCREEN_TEXT</Reward_Type><Reward_Param1></Reward_Param1></Event>
  <Event Name="Intro"><Event_Type>STORY_AI_NOTIFICATION</Event_Type><Event_Param1>WELCOME</Event_Param1></Event>
  <Event Name="Welcome"><Event_Type>STORY_ELAPSED</Event_Type><Event_Param1>0.2</Event_Param1><Story_Dialog>Welcome_Side</Story_Dialog><Prereq>Intro</Prereq></Event>
  <Event Name="Flag"><Event_Type>STORY_AI_NOTIFICATION</Event_Type><Event_Param1>EMPIRE_FLAG</Event_Param1></Event>
  <Event Name="Later"><Event_Type>STORY_ELAPSED</Event_Type><Event_Param1>0.2</Event_Param1><Story_Dialog>Dialog_Side</Story_Dialog><Story_Dialog_Popup>False</Story_Dialog_Popup><Prereq>Flag</Prereq></Event>
  <Event Name="Clicked"><Event_Type>STORY_AI_NOTIFICATION</Event_Type><Event_Param1>CLICKED</Event_Param1><Perpetual>true</Perpetual></Event>
  <Event Name="Pick"><Event_Type>STORY_AI_NOTIFICATION</Event_Type><Event_Param1>PICKED</Event_Param1><Perpetual>true</Perpetual><Reward_Type>TRIGGER_AI</Reward_Type><Reward_Param1>PICKED_FLAG</Reward_Param1><Reward_Param2></Reward_Param2></Event>
</Story_Mode>`;
const lua = `
function Base_Definitions()
  StoryModeEvents = { Clicked = On_Clicked }
end
function Story_Event_Trigger(name)
  if StoryModeEvents[name] then StoryModeEvents[name]() end
end
function Show(text)
  local e = Get_Story_Plot("sidetest.xml").Get_Event("Template_Text")
  e.Set_Reward_Parameter(0, text)
  Story_Event("SHOW_TEXT")
end
function On_Clicked()
  Find_Player("local").Give_Money(7)
  Show("TEXT_CLICK_" .. Find_Player("local").Get_Faction_Name())
end
function main()
  local planets = FindPlanet.Get_All_Planets()
  local home = planets[1]
  local x, y, z = home.Get_Position().Get_XYZ()
  GlobalValue.Set("OFFSET_DISTANCE", home.Get_Distance(Create_Position(x + 3, y + 4, z + 12)))
  local nearby = 0
  for _, planet in ipairs(planets) do
    if home.Get_Distance(planet) <= 300 and home ~= planet then nearby = nearby + 1 end
  end
  GlobalValue.Set("NEARBY_COUNT", nearby)
  local me = Find_Player("local")
  -- each faction's copy names itself on a shared event, as Thrawn's Revenge does for its zoom and filter events
  Get_Story_Plot("sidetest.xml").Get_Event("Pick").Set_Reward_Parameter(1, me.Get_Faction_Name())
  Find_Player("Underworld").Give_Money(100)
  me.Give_Money(1000)
  local briefing = Get_Story_Plot("sidetest.xml").Get_Event("Briefing")
  Get_Story_Plot("sidetest.xml").Get_Event("ReadReport").Set_Reward_Parameter(1, me.Get_Faction_Name())
  briefing.Clear_Dialog_Text()
  briefing.Add_Dialog_Text(me.Get_Faction_Name())
  if GlobalValue.Get("SHARED_CAMPAIGN") then
    if Find_Player("Empire").Is_Human() then Story_Event("WELCOME") end
    for _, faction in ipairs({"Rebel", "Empire", "Underworld"}) do
      local player = Find_Player(faction)
      if player == me then
        player.Give_Money(-20)
      else
        player.Give_Money(-5)
      end
    end
  end
  GlobalValue.Set("ROLL_" .. me.Get_Faction_Name(), GameRandom(1, 1000000))
  GlobalValue.Set("R_" .. me.Get_Faction_Name(), math.random())
  Show("TEXT_SHARED")
  if me == Find_Player("Rebel") then
    Show("TEXT_FOR_REBEL")
  elseif me == Find_Player("Empire") then
    Show("TEXT_FOR_EMPIRE")
    Story_Event("EMPIRE_FLAG")
  end
  while true do
    if Check_Story_Flag(me, "READ_REPORT", nil, true) then
      coroutine.yield()
      GlobalValue.Set("OUTGOING", "show report")
    end
    if GlobalValue.Get("INCOMING") == "show report" then
      Story_Event("BRIEFING")
      GlobalValue.Set("INCOMING", "")
    end
    -- a message another script passes on (TR's crossplot): the answer goes to "local"
    local message = GlobalValue.Get("PRODUCED")
    if message and message ~= "" then
      Find_Player("local").Give_Money(5)
      GlobalValue.Set("PRODUCED", "")
    end
    coroutine.yield()
  end
end
`;
globalThis.fetch = async input => {
  const path = decodeURIComponent(String(input));
  if (/sidetest\.xml$/i.test(path)) return new Response(xml);
  if (/sidetest\.lua$/i.test(path)) return new Response(lua);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(path.slice(11), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n)).concat(LUA_PATH)));
  }
  const at = archive.resolve(path.replace(/^asset\//, '')),
    bytes = at && archive.read(at);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const { loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy } = await import('../public/js/game/galaxy.js');
const { GalacticStoryHost, campaignStoryPlots } = await import('../public/js/game/galacticstory.js');
const { loadFengari } = await import('../public/js/lua.js');
const data = await loadCampaignData();
const fengari = await loadFengari();
const k = x => String(x || '').toUpperCase();

{
  function variant(active, plots, pairs, set = 'Shared') {
    const fields = { Starting_Active_Player: active, Campaign_Set: set, ...plots };
    return { str: name => fields[name] || '', list: name => (name === 'Story_Name' ? pairs : []) };
  }
  const host = variant('Empire', { Empire_Story_Name: 'host.xml', Rebel_Story_Name: 'computer.xml' }, ['Ally', 'computer-ally.xml', 'Other', 'other.xml']);
  const guest = variant('Rebel', { Rebel_Story_Name: 'guest.xml' }, []);
  const ally = variant('Ally', {}, ['Ally', 'ally.xml']);
  const unrelated = variant('Rebel', { Rebel_Story_Name: 'wrong.xml' }, [], 'Different');
  const game = {
    setup: { net: {}, singlePlayerCampaign: true },
    galaxy: { campaign: host, humans: ['EMPIRE', 'REBEL', 'ALLY'] },
    data: { campaigns: [unrelated, host, guest, ally] }
  };
  const files = () => campaignStoryPlots(game).map(plot => plot.file);
  assert.deepEqual(files(), ['ally.xml', 'other.xml', 'guest.xml', 'host.xml']);
  game.setup.singlePlayerCampaign = false;
  assert.deepEqual(files(), ['computer-ally.xml', 'other.xml', 'computer.xml', 'host.xml']);
  game.setup.singlePlayerCampaign = true;
  game.setup.net = null;
  assert.deepEqual(files(), ['computer-ally.xml', 'other.xml', 'computer.xml', 'host.xml']);
}

{
  const game = {
    setup: { net: {}, singlePlayerCampaign: true, players: [{ faction: 'Empire' }, { faction: 'Rebel' }] },
    galaxy: {},
    uiPid: 1,
    isHuman: faction => ['Empire', 'Rebel'].includes(faction)
  };
  const host = new GalacticStoryHost(game, fengari, []);
  for (const owner of ['Empire', 'Rebel', 'Underworld']) await host.readPlot('sidetest.xml', '', owner);
  assert.equal(host.hasSide('REBEL'), true);
  const owners = [];
  host.fire = event => owners.push(event.plot.owner);
  host.clickGUI('report_button');
  assert.deepEqual(owners, ['Rebel', 'Underworld']);
  owners.length = 0;
  game.uiPid = 0;
  host.clickGUI('report_button');
  assert.deepEqual(owners, ['Empire', 'Underworld']);
  game.setup.singlePlayerCampaign = false;
  assert.equal(host.hasSide('REBEL'), false);
}

const linesOf = (host, side) => host.storyGoals.find(goal => goal.tag === 'summary' && goal.audience === side).entries;
function rewriteBriefing(host, side, text, ...params) {
  const plot = [...host.plots.values()].find(candidate => candidate.events.has('BRIEFING'));
  host.asSide(side, () => {
    const briefing = host.eventWrapperOf(plot, plot.events.get('BRIEFING'));
    briefing.Clear_Dialog_Text();
    briefing.Add_Dialog_Text(text, ...params);
  });
}

async function play(me, clicker, singlePlayerCampaign = false) {
  const galaxy = startingGalaxy(data, data.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE'));
  galaxy.humans = ['REBEL', 'EMPIRE'];
  const texts = [];
  const game = {
    galaxy,
    me,
    setup: { net: {}, singlePlayerCampaign },
    scriptUI: {},
    neutralizePopup: { open() {}, close() {} },
    isHuman: f => galaxy.humans.includes(k(f)),
    storyLocal: owner => (owner && galaxy.humans.includes(k(owner)) ? owner : 'Rebel'),
    showScreenText: t => texts.push(t.textId)
  };
  game.storyAudience = owner => k(game.storyLocal(owner)) === k(game.me);
  const host = new GalacticStoryHost(game, fengari, [LUA_PATH]);
  const plot = await host.readPlot('sidetest.xml', 'SideTest', 'Underworld');
  const before = Object.fromEntries(galaxy.players.map(p => [k(p.faction), p.credits]));
  if (singlePlayerCampaign) host.values.set('SHARED_CAMPAIGN', true);
  host.startPlot(plot);
  await host.warm();
  for (let i = 0; i < 30; i++) host.update(1 / 30);
  const after = Object.fromEntries(galaxy.players.map(p => [k(p.faction), p.credits]));
  if (clicker) host.asSide(clicker, () => host.signal('STORY_AI_NOTIFICATION', 'CLICKED'));
  const clicked = Object.fromEntries(galaxy.players.map(p => [k(p.faction), p.credits]));
  return { host, texts, before, after, clicked, errors: Object.fromEntries(host.errors) };
}

{
  const { host, before, after, errors } = await play('Empire', null, true);
  assert.equal(host.values.get('OFFSET_DISTANCE'), 13);
  const planets = host.game.galaxy.planets.filter(planet => !planet.background);
  const [x, y, z] = planets[0].pos;
  const nearby = planets.slice(1).filter(planet => Math.hypot(planet.pos[0] - x, planet.pos[1] - y, planet.pos[2] - z) <= 300);
  assert.equal(host.values.get('NEARBY_COUNT'), nearby.length);
  assert.deepEqual(errors, {});
  assert.equal(host.storyGoals.find(goal => goal.name === 'Welcome_Side')?.audience, 'EMPIRE', 'a delayed welcome follows its human guard');
  for (const faction of ['REBEL', 'EMPIRE']) assert.equal(after[faction] - before[faction], 980, 'each player pays one human bill');
  assert.equal(after.UNDERWORLD - before.UNDERWORLD, 95, 'one shared computer bill');
  host.game.uiPid = 1;
  host.asSide('EMPIRE', () => host.clickGUI('report_button'));
  host.game.uiPid = undefined;
  for (let i = 0; i < 20; i++) host.update(1 / 30);
  const outgoing = host.values.get('OUTGOING');
  assert.equal(outgoing, 'show report');
  host.current = { scoring: true };
  host.writeActor('INCOMING', outgoing);
  host.values.set('INCOMING', outgoing);
  host.current = null;
  for (let i = 0; i < 20; i++) host.update(1 / 30);
  const reports = host.storyGoals.filter(goal => goal.tag === 'summary');
  assert.equal(reports.length, 1);
  assert.equal(reports[0].audience, 'EMPIRE');
  assert.equal(reports[0].entries[0].text, 'EMPIRE');
  for (const side of ['REBEL', 'EMPIRE']) host.asSide(side, () => host.signal('STORY_AI_NOTIFICATION', 'BRIEFING'));
  assert.equal(host.storyGoals.filter(goal => goal.tag === 'summary').length, 2, 'one tagged report per faction');
  rewriteBriefing(host, 'EMPIRE', 'TEXT_SEDITION', 25);
  assert.deepEqual(linesOf(host, 'EMPIRE'), [{ text: 'TEXT_SEDITION', params: [25] }], 'the log shows the lines its script wrote last');
  assert.equal(linesOf(host, 'REBEL')[0].text, 'REBEL', 'the log of the other player keeps its own lines');
}

const asEmpire = await play('Empire', 'EMPIRE');
assert.deepEqual(asEmpire.errors, {}, 'the scripts run without errors');
assert.equal(asEmpire.host.storyGoals.find(r => r.name === 'Dialog_Side')?.audience, 'EMPIRE', 'a timed event after a side copy story event keeps that side');
assert.equal(asEmpire.host.instances.filter(i => i.side === 'EMPIRE').length, 1, 'one copy for the second human side');
assert.deepEqual(asEmpire.texts.slice(0, 2), ['TEXT_SHARED', 'TEXT_FOR_EMPIRE'], 'the second side sees the shared text and its own branch');
assert.ok(!asEmpire.texts.includes('TEXT_FOR_REBEL'), 'the second side does not see the host side branch');
const values = asEmpire.host.values;
assert.equal(values.get('ROLL_REBEL'), values.get('ROLL_EMPIRE'), 'GameRandom is shared, not rolled twice');
assert.equal(values.get('R_REBEL'), values.get('R_EMPIRE'), 'math.random replays the main copy draws');
assert.ok(asEmpire.texts.includes('TEXT_CLICK_EMPIRE') && !asEmpire.texts.includes('TEXT_CLICK_REBEL'), 'a click reaches only the side that clicked');
assert.equal(asEmpire.clicked.EMPIRE - asEmpire.after.EMPIRE, 7);
assert.equal(asEmpire.clicked.REBEL, asEmpire.after.REBEL, 'the click does not run in the host side script');

// a shared event each copy named its own faction on raises the flag for the faction whose player fired it
const pick = host => {
  host.aiFlags.clear();
  for (const side of ['EMPIRE', 'REBEL']) host.asSide(side, () => host.signal('STORY_AI_NOTIFICATION', 'PICKED'));
  host.signal('STORY_AI_NOTIFICATION', 'PICKED');
  return Object.fromEntries([...host.aiFlags].map(([f, ids]) => [f, [...ids]]));
};
assert.deepEqual(pick(asEmpire.host), { EMPIRE: ['PICKED_FLAG|'], REBEL: ['PICKED_FLAG|'] }, 'each side gets its own flag');
asEmpire.host.aiFlags.clear();
asEmpire.host.asSide('EMPIRE', () => asEmpire.host.signal('STORY_AI_NOTIFICATION', 'PICKED'));
assert.deepEqual([...asEmpire.host.aiFlags.keys()], ['EMPIRE'], 'the second side firing reaches only the second side');

// Two reports can arrive in the opposite order from the planets in the galaxy.
{
  const host = Object.create(asEmpire.host);
  const first = { planet: { type: { name: 'Kuat' } } };
  const second = { planet: { type: { name: 'Kuat_Outer' } } };
  host.objectIndex = () => ({ byType: new Map([['CONTRACT', [first, second]]]) });
  host.game = { ...host.game, setup: { net: {}, singlePlayerCampaign: true } };
  host.values = new Map();
  host.current = { scoring: true };
  const message = 'return {args={"KUAT_OUTER","CONTRACT"}}';
  host.writeActor('REPORT', message);
  host.values.set('REPORT', message);
  host.current = { side: 'EMPIRE' };
  host.trackStoryValue(host.current, 'REPORT', message);
  assert.equal(host.firstStoryObject('CONTRACT'), second, 'the handler finds the item on the reported planet');
  host.writeActor('REPORT', '');
  assert.equal(host.firstStoryObject('CONTRACT'), first, 'ordinary lookups retain their order');
}

// a production message the scoring script passes on names its builder: every copy answers that player, once
{
  const host = asEmpire.host,
    galaxy = host.game.galaxy,
    credits = () => Object.fromEntries(galaxy.players.map(p => [k(p.faction), p.credits]));
  host.scoring ||= { scoring: true, state: 'run' };
  const scoringScript = host.scoring;
  const pass = (side, text) => {
    host.noteActor(side, ['YAGA_MINOR', 'MAAREK_SET']);
    host.current = scoringScript;
    host.writeActor('PRODUCED', text);
    host.values.set('PRODUCED', text);
    host.current = null;
    for (let i = 0; i < 10; i++) host.update(1 / 30);
  };
  let before = credits();
  pass('Empire', 'return {args={[1]="YAGA_MINOR",[2]="MAAREK_SET"}}');
  let after = credits();
  assert.equal(after.EMPIRE - before.EMPIRE, 5, 'the builder gets the answer');
  assert.equal(after.REBEL, before.REBEL, 'the host side copy does not answer for itself');
  before = after;
  pass('Rebel', 'return {args={[1]="YAGA_MINOR",[2]="MAAREK_SET"}}');
  after = credits();
  assert.deepEqual([after.REBEL - before.REBEL, after.EMPIRE - before.EMPIRE], [5, 0], 'the host builder gets the answer');
  before = after;
  host.current = scoringScript;
  host.writeActor('PRODUCED', 'some other message');
  host.values.set('PRODUCED', 'some other message');
  host.current = null;
  for (let i = 0; i < 10; i++) host.update(1 / 30);
  after = credits();
  assert.deepEqual([after.REBEL - before.REBEL, after.EMPIRE - before.EMPIRE], [5, 5], 'a message naming no production goes to every side');
  if (scoringScript.env === undefined) host.scoring = null;
}

const asRebel = await play('Rebel', null);
assert.deepEqual(asRebel.texts, ['TEXT_SHARED', 'TEXT_FOR_REBEL'], 'the host side sees only its own story');
assert.equal(asRebel.after.EMPIRE, asEmpire.after.EMPIRE, 'both machines agree on the world');
assert.equal(asRebel.after.REBEL, asEmpire.after.REBEL);
assert.equal(asRebel.after.UNDERWORLD, asEmpire.after.UNDERWORLD);
const gain = side => asRebel.after[side] - asRebel.before[side];
console.log('gains', gain('REBEL'), gain('EMPIRE'), gain('UNDERWORLD'));
assert.equal(gain('UNDERWORLD'), 100, 'shared effects happen once');
const { saveStory, restoreStory } = await import('../public/js/game/galacticstorysave.js');
const { GalacticPlanning } = await import('../public/js/game/galacticplanning.js');
const { installPlanPersistence } = await import('../public/js/game/galacticplansave.js');
const plans = Object.assign(Object.create(GalacticPlanning.prototype), {
  host: asEmpire.host, game: asEmpire.host.game
});
installPlanPersistence(plans);
const destination = plans.game.galaxy.planets[0];
asEmpire.host.values.set('pursuit', plans.target(destination));
// The tactical result can remove the entire surface before the campaign scripts resume.
const campaignHost = asEmpire.host;
const surface = plans.game.galaxy.planets.find(planet =>
  planet.garrison.some(company => campaignHost.membersOf(company).length)
);
const company = surface.garrison.find(record => campaignHost.membersOf(record).length);
const soldier = campaignHost.membersOf(company)[0];
campaignHost.values.set('defender', campaignHost.object(soldier, surface));
const saved = JSON.parse(JSON.stringify(saveStory(campaignHost)));
surface.garrison = [];
surface.destroyed = true;
const again = new GalacticStoryHost(asEmpire.host.game, fengari, [LUA_PATH]);
await restoreStory(again, saved);
const defender = again.values.get('defender');
assert.equal(defender?.Is_Valid(), false, 'A destroyed garrison member remains an invalid object');
assert.equal(defender.__object.type, soldier.type);
assert.equal(defender.__object.owner, company.owner);
const pursuit = again.values.get('pursuit');
assert.equal(pursuit?.Get_Game_Object?.(), again.planet(destination), 'A mission target restores before planning starts');
assert.equal(pursuit, GalacticPlanning.prototype.target.call({ host: again }, destination));
await again.fetchSources();
const [mainAgain, copyAgain] = again.instances;
assert.equal(copyAgain.side, 'EMPIRE', 'the copy keeps its side through a save');
assert.equal(copyAgain.main, mainAgain);
assert.deepEqual(mainAgain.copies, [copyAgain]);
assert.equal(mainAgain.plot.instance, mainAgain, 'the plot keeps its main script');
assert.deepEqual(pick(again), { EMPIRE: ['PICKED_FLAG|'], REBEL: ['PICKED_FLAG|'] }, 'the per-side values survive a save');
again.asSide('EMPIRE', () => again.signal('STORY_AI_NOTIFICATION', 'BRIEFING'));
assert.equal(again.storyGoals[0].entries[0].text, 'EMPIRE', 'restoring keeps the dialog text of each faction');
for (const named of [true, false]) {
  const goals = again.storyGoals;
  // a save from before the log named its plot, with the lines the log had when it was added
  if (!named) again.storyGoals = goals.map(goal => ({ ...goal, plot: undefined, plotOwner: undefined, entries: [] }));
  const save = JSON.parse(JSON.stringify(saveStory(again)));
  again.storyGoals = goals;
  const loaded = new GalacticStoryHost(asEmpire.host.game, fengari, [LUA_PATH]);
  await restoreStory(loaded, save);
  assert.equal(linesOf(loaded, 'EMPIRE')[0].text, 'EMPIRE', 'a loaded log shows the lines of its event');
  rewriteBriefing(loaded, 'EMPIRE', 'TEXT_AFTER_LOAD', 20);
  assert.deepEqual(linesOf(loaded, 'EMPIRE'), [{ text: 'TEXT_AFTER_LOAD', params: [20] }], 'a loaded log still follows its script');
}
const textsBefore = asEmpire.texts.length;
again.asSide('EMPIRE', () => again.signal('STORY_AI_NOTIFICATION', 'CLICKED'));
assert.equal(asEmpire.texts.at(-1), 'TEXT_CLICK_EMPIRE', 'the restored copy still answers its side');
assert.equal(asEmpire.texts.length, textsBefore + 1);
console.log('story side copies ok');
