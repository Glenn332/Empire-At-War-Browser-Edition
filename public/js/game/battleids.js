// A battle on a thread of its own counts its units apart from the page. Scripts name units by the battle's numbers.
export const unitById = (game, id) => (game.mirror ? game.mirror.byW.get(id) : [...game.world.units, ...game.world.squads].find(unit => unit.id === id)) || null;
export const battleIdOf = (game, unit) => (game.mirror ? game.mirror.toW.get(unit) : unit.id);
