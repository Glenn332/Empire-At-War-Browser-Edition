// What is on the board of a player in a VR headset (headsetboard.js): at the table of a battle what can be built, what is
// being built, the units that wait to be called in and the abilities of the selection, and before a flight in
// Battlefront the craft and ships to choose from. All of it goes the way of the buttons on the screen.
import { ownLine, ownText } from '../ownlabels.js';
import { iconNameFor } from './hud.js';
import { STEP_NAMES } from './spaceshooter.js';
import { buildCost, buildTime, isUpgradeType, spacePop } from './sim.js';
import { SEAT_NAMES } from './spacegunner.js';
import { abilityIconName, typeName } from './ui.js';

const BUILD_ROWS = 3;
const MANY = 5;

function countOf(list) {
  const counts = new Map();
  for (const entry of list) counts.set(entry, (counts.get(entry) || 0) + 1);
  return counts;
}

const inLine = parts => parts.filter(Boolean).join('  ·  ');
const section = (key, title, items, rows = 1) => ({ key, title, items, rows });

function buildItems(game, builder) {
  const { world, ui } = game,
    { player } = ui,
    queued = countOf(world.queuesOf(builder, player).flatMap(([, queue]) => queue.map(({ type }) => type)));
  return world.buildOptions(builder, player).map(type => {
    const isDone = isUpgradeType(type) && player.upgrades.has(type.name.toUpperCase()),
      why = isDone ? '' : world.cantBuild(builder, type, player),
      pop = spacePop(type);
    return {
      key: type.name,
      icon: iconNameFor(type),
      label: typeName(type),
      corner: queued.has(type) ? String(queued.get(type)) : '',
      foot: isDone ? '✓' : String(buildCost(type)),
      isOff: !!why,
      isChosen: isDone,
      info: inLine([
        typeName(type),
        ownText('{cost} credits', { cost: buildCost(type) }),
        `${Math.round(buildTime(type))}s`,
        pop && ownText('{pop} pop', { pop }),
        why && ownLine(why)
      ]),
      press(isMany) {
        const answer = game.command({ c: 'build', b: builder.id, type: type.name, n: isMany ? MANY : 1 });
        if (!answer?.why) game.audio.play('GUI_Button_Press_2_SFX');
      }
    };
  });
}

function queueItems(game) {
  const { world, ui } = game,
    { player } = ui,
    items = [];
  for (const unit of world.units) {
    if (unit.dead || !unit.buildQueues.size) continue;
    for (const [name, queue] of world.queuesOf(unit, player))
      queue.forEach((order, index) => {
        const { type, left, total } = order;
        items.push({
          key: `${unit.id}:${name}:${index}`,
          icon: iconNameFor(type),
          label: typeName(type),
          foot: index ? '' : `${Math.ceil(left)}s`,
          share: 1 - left / total,
          info: inLine([typeName(type), ownText('Pull the trigger to cancel')]),
          press: () => game.command({ c: 'cancel', b: unit.id, q: name, i: queue.indexOf(order), type: type.name })
        });
      });
  }
  return items;
}

function reinforcementItems({ ui }) {
  const chosen = countOf(ui.placing?.onPlace ? [] : (ui.placing?.list ?? []));
  return [...countOf(ui.player.reinforcements)].map(([type, count]) => ({
    key: type.name,
    icon: iconNameFor(type),
    label: typeName(type),
    corner: count > 1 ? String(count) : '',
    foot: chosen.has(type) ? `+${chosen.get(type)}` : '',
    isChosen: chosen.has(type),
    info: inLine([typeName(type), ownText('Pull the trigger here, then point at the table and pull it again')]),
    press: () => ui.addPlacing(type)
  }));
}

function abilityItems({ ui }) {
  const states = new Map();
  for (const unit of ui.mine()) for (const state of unit.abilities) if (!states.has(state.def.kind)) states.set(state.def.kind, state);
  return [...states].map(([kind, { def, active, cooldown }]) => ({
    key: kind,
    icon: abilityIconName(kind, def.icon),
    label: ownText(def.label),
    foot: cooldown > 0 ? `${Math.ceil(cooldown)}s` : '',
    isOff: cooldown > 0,
    isChosen: active || ui.armed === `ability:${kind}`,
    info: inLine([ownText(def.label), def.target !== 'none' && ownText('Then point at its target and pull the trigger')]),
    press: () => ui.useAbility(kind)
  }));
}

export function fleetMenu(game) {
  const { ui } = game,
    { player, placing } = ui,
    builder = ui.builder(),
    // The board is laid out from below, so what changes by itself is at the top and moves nothing under the pointer.
    sections = [
      section('queue', ownText('Under construction'), queueItems(game)),
      section('reinforce', ownText('Reinforcements'), reinforcementItems(game)),
      section('ability', ownText('Abilities'), abilityItems(game)),
      builder && section('build', builder.name, buildItems(game, builder), BUILD_ROWS)
    ];
  return {
    title: ownText('{cost} credits', { cost: Math.floor(player.credits) }),
    note: ownText('Units {pop} / {popCap}', { pop: player.pop, popCap: player.popCap }),
    info: placing ? ownLine(placing.why) || ownText('Trigger: call them here. Hold and draw: which way they face. B: cancel.') : '',
    sections: sections.filter(entry => entry?.items.length)
  };
}

// ---- Battlefront ----

const percent = (value, whole) => Math.round((100 * Math.max(0, value)) / Math.max(1, whole));

const conditionOf = ship =>
  inLine([
    ownText('Hull {percent}%', { percent: Math.round(100 * ship.healthFrac) }),
    ship.maxShield > 0 && ownText('Shields {percent}%', { percent: percent(ship.shield, ship.maxShield) })
  ]);

// The craft, ships and gunner seats the player can take, in the sections of the deploy screen.
export function craftMenu(shooter) {
  const { cands, pick } = shooter,
    itemOf = craft => {
      const isPick = craft === pick,
        count = craft.isHangar ? craft.ready : 0;
      return {
        key: craft.id,
        icon: craft.type && iconNameFor(craft.type),
        label: craft.name || typeName(craft.type),
        corner: count ? String(count) : '',
        foot: `${Math.round(100 * shooter.healthOf(craft))}%`,
        isChosen: isPick,
        info: inLine([
          craft.isHangar ? ownText('Hangar') : craft.name || typeName(craft.type),
          isPick ? ownText('Pull the trigger again to take it') : ownText('Pull the trigger to choose it')
        ]),
        press: () => (isPick ? shooter.launch() : shooter.choose(craft, false))
      };
    };
  return {
    title: ownText('Choose what to fly'),
    note: '',
    info: shooter.waitWave ? ownText('Joining the next wave') : pick ? pick.name : '',
    sections: shooter
      .groups()
      .map(([key, title]) => section(key, title, cands.filter(craft => shooter.groupOf(craft) === key).map(itemOf)))
      .filter(({ items }) => items.length)
  };
}

export function captainMenu(shooter) {
  const { me, ent, target, sub, step } = shooter,
    press = code => () => shooter.press(code, false),
    button = (key, label, act, isChosen = false) => ({ key, label: ownText(label), isChosen, info: ownText(label), press: act }),
    part = target?.hardpoints?.[sub];
  return {
    title: me.name || typeName(me.type),
    note: conditionOf(me),
    info:
      target && !target.dead
        ? inLine([target.name || typeName(target.type), part?.name, conditionOf(target)])
        : ownText('Point at an enemy and pull the trigger to put the guns on it'),
    sections: [
      section(
        'ability',
        ownText('Abilities'),
        (ent.abilities ?? []).map(({ def, active, cooldown }, index) => ({
          key: def.kind,
          icon: abilityIconName(def.kind, def.icon),
          label: ownText(def.label),
          foot: cooldown > 0 ? `${Math.ceil(cooldown)}s` : '',
          isOff: cooldown > 0,
          isChosen: active,
          info: ownText(def.label),
          press: () => shooter.ability(index)
        }))
      ),
      section('fleet', ownText('Fleet'), [
        button('attack', 'Attack my target', () => shooter.fleetOrder('attack')),
        button('follow', 'Follow me', () => shooter.fleetOrder('follow')),
        button('free', 'Free to act', () => shooter.fleetOrder('free'))
      ]),
      section('guns', ownText('Guns'), [
        button('will', 'Fire at will', press('KeyF'), shooter.fireAtWill),
        button('focus', 'Focus fire', press('Space'), shooter.focus),
        button('helm', 'Turn guns to target', press('KeyB'), shooter.helm),
        button('volley', 'Volley', press('KeyV'))
      ]),
      section(
        'speed',
        ownText('Speed'),
        STEP_NAMES.map((name, index) => button(`speed${index}`, name, () => shooter.setStep(index), index === step))
      )
    ].filter(({ items }) => items.length)
  };
}

export function gunnerMenu(shooter) {
  const { ship, key, aimUnit } = shooter.gun;
  return {
    title: ownText(SEAT_NAMES[key]),
    note: conditionOf(ship),
    info: aimUnit ? inLine([aimUnit.name || typeName(aimUnit.type), conditionOf(aimUnit)]) : '',
    sections: [
      section('seat', ship.name || typeName(ship.type), [
        { key: 'leave', label: ownText('Leave the seat'), info: ownText('Leave the seat'), press: () => shooter.leaveGun() }
      ])
    ]
  };
}
