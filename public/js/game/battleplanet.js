import { db } from '../gamedata.js';

export function battlePlanetName(game) {
  const campaign = game.setup && game.setup.campaign,
    type = campaign && db.type(campaign.planetType);
  const own = type && (db.t(type.str('Text_ID')) || '');
  if (own) return own;
  // a skirmish map shows the planet it is set at (Kuat for "Shipyards of Kuat"), named by that planet's type when the
  // game has one
  const planet = game.map.planet && db.type(game.map.planet),
    planetName = (planet && db.t(planet.str('Text_ID'))) || game.map.planet;
  if (planetName) return planetName;
  return (db.t(game.map.textId) || '').replace(/^.*?[-–:]\s*/, '');
}
