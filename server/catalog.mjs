// What the install and its mods offer a room: maps, campaigns, factions, and what players must have the same.
export async function openCatalog() {
  const [
    { db },
    { skirmishMaps, mapHeader },
    { multiplayerCampaigns, dataFingerprint },
    { planetaryPairs },
    { controlModes, frontModes, runningMods }
  ] = await Promise.all([
    import('../public/js/gamedata.js'),
    import('../public/js/ted.js'),
    import('../public/js/game/multiplayer.js'),
    import('../public/js/game/lobby.js'),
    import('../public/js/game/gamemodes.js')
  ]);
  const { custom, ...official } = await skirmishMaps(),
    maps = { land: [...official.land, ...custom.land], space: [...official.space, ...custom.space] },
    campaigns = (await multiplayerCampaigns()).filter(entry => !entry.heading),
    pairs = new Map([...planetaryPairs(official, custom), ...planetaryPairs(custom, official)]);
  return {
    data: dataFingerprint(),
    factions: [...db.factions.values()].filter(faction => faction.bool('Is_Playable')).map(faction => faction.name),
    constants: db.constants,
    maps,
    campaigns,
    // the space map over a land map, for the two fronts of a Planetary battle
    orbitOf: surface => pairs.get(surface),
    playersOn: map => mapHeader(map)?.players || 2,
    rulesFor: async type => (type === 'planetaryRTS' ? await frontModes() : type === 'planetary' ? await controlModes() : [])[0],
    runningMods
  };
}

const plain = text =>
  String(text)
    .toUpperCase()
    .replace(/\.TED$/, '');

export function findNamed(entries, wanted, nameOf = entry => entry) {
  const name = plain(wanted);
  return entries.find(entry => plain(nameOf(entry)) === name) ?? entries.find(entry => plain(nameOf(entry)).includes(name));
}
