// A single-player conquest played by several people: each person's story also sets the tech level of the other sides,
// and may not set another person back (the Remake mod's Empire story gives the Sith level 2 when the Empire reaches 3).
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { GalacticStoryHost } from '../public/js/game/galacticstory.js';
import { isHumanFaction } from '../public/js/game/galaxy.js';

db.types = new Map();

function makeStory({ humans, net = {}, singlePlayerCampaign = true }) {
  const galaxy = {
    humans,
    players: ['Sith', 'Empire', 'Rebel'].map(faction => ({ faction, tech: 1, maxTech: 5, unlockedTypes: [] }))
  };
  const game = { me: 'Sith', galaxy, setup: { net, singlePlayerCampaign }, isHuman: faction => isHumanFaction(galaxy, faction) };
  const story = Object.assign(Object.create(GalacticStoryHost.prototype), { game, errors: new Map(), eventTypes: new Map() });
  game.story = story;
  // the two stories: reaching a level [0] sets another side to a level [1]
  const reactions = {
    Sith: [[2, 'Empire', 2], [3, 'Empire', 3], [3, 'Rebel', 3]],
    Empire: [[3, 'Sith', 2], [5, 'Sith', 3]]
  };
  const fired = new Set();
  const setLevel = (owner, faction, level) =>
    story.reward({ name: 'tech', reward: 'SET_TECH_LEVEL', rewards: [faction, String(level)], plot: { owner } });
  story.signalTech = (owner, level) => {
    for (const reaction of reactions[owner] || []) {
      if (level < reaction[0] || fired.has(reaction)) continue;
      fired.add(reaction);
      setLevel(owner, reaction[1], reaction[2]);
    }
  };
  const levelOf = faction => galaxy.players.find(player => player.faction === faction).tech;
  const research = (faction, level) => {
    galaxy.players.find(player => player.faction === faction).tech = level;
    story.signalTech(faction, level);
  };
  return { setLevel, levelOf, research };
}

{
  const { setLevel, levelOf, research } = makeStory({ humans: ['SITH', 'EMPIRE'] });
  research('Sith', 2);
  assert.equal(levelOf('Empire'), 2, 'one player raises the other');
  research('Sith', 3);
  assert.equal(levelOf('Empire'), 3);
  assert.equal(levelOf('Sith'), 3, 'the other player\'s story does not take the researched level back');
  research('Empire', 5);
  assert.equal(levelOf('Sith'), 3);
  setLevel('Empire', 'Sith', 4);
  assert.equal(levelOf('Sith'), 4, 'another player\'s story can still raise the level');
  setLevel('Sith', 'Sith', 1);
  assert.equal(levelOf('Sith'), 1, 'a player\'s own story can lower the level');
  setLevel('Empire', 'Rebel', 1);
  assert.equal(levelOf('Rebel'), 1, 'a computer side follows the story as before');
}

for (const [label, options] of [
  ['a computer side\'s story', { humans: ['SITH'] }],
  ['a conquest made for several players', { humans: ['SITH', 'EMPIRE'], singlePlayerCampaign: false }],
  ['single player', { humans: ['SITH', 'EMPIRE'], net: null }]
]) {
  const { setLevel, levelOf } = makeStory(options);
  setLevel('Sith', 'Sith', 3);
  setLevel('Empire', 'Sith', 2);
  assert.equal(levelOf('Sith'), 2, label + ' sets the level it says');
}

console.log('story shared tech ok');
