// The host's options of the Starfighter modes: what each mode offers and its window. (The plain skirmish has its own,
// lobby.js advancedOptions, none of which counts in these modes.)
import { openDialog } from './dialogs.js';
import { DS_VARIANTS, SF_MODES, findRaidMaps, raidMapsKnown, sfSquadsPerSide } from './sfmodes.js';
import { SF_MAP_DEFAULTS } from './sfscenery.js';

// The map's own objects a battle has (sfscenery.js), in every mode but Flight Academy: each a tick of its own.
const MAP_TICKS = [
  ['scenery', 'mapScenery', 'Scenery'],
  ['asteroids', 'mapAsteroids', 'Asteroids'],
  ['nebulae', 'mapNebulae', 'Nebulae, ion storms'],
  ['structures', 'mapStructures', 'Structures']
];
// (titled so a tick plainly means the thing is there, an empty box that it is taken away)
const mapGroup = below => ({
  title: 'Shown on map',
  below,
  ticks: MAP_TICKS.map(([, key, label]) => ({ label, on: st => !!(st[key] ?? SF_OPTION_DEFAULTS[key]), pick: (st, on) => (st[key] = on) }))
});

// The Map ticks that are on, for the lobby's list of the battle's settings.
export const sfMapSummary = st => MAP_TICKS.filter(([, key]) => st?.[key] ?? SF_OPTION_DEFAULTS[key]).map(([, , label]) => label).join(' · ') || 'Nothing';

// Escape presses a set-up screen's own way out, as it goes back in the menus before it; not while anything is open over it.
export function escapeLeaves(dlg, id) {
  const key = e => {
    if (!dlg.veil.isConnected) return removeEventListener('keydown', key, true);
    if (e.code !== 'Escape' || dlg.veil.style.display === 'none' || [...document.querySelectorAll('.dlg-veil')].pop() !== dlg.veil) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const drop = [...dlg.veil.querySelectorAll('.dlg-drop')].find(d => !d.hidden);
    if (drop) drop.hidden = true;
    else dlg.ctl(id)?.click();
  };
  addEventListener('keydown', key, true);
}

// Sets the title of a screen shared with the other modes. (Remake's have it under another id.)
export function setTitle(dlg, text) {
  for (const id of ['IDC_INTERNET_DIALOG_HEADER', 'IDC_STATIC_HEADER'])
    if (dlg.def.controls.some(c => c.id === id)) return dlg.setText(id, text);
}

// What a mode offers, as titled groups of ticks: `on` reads a tick from the lobby's settings, `pick` sets it there. In a
// group with `one` a single tick is on at a time. A group with `below` stands under the one before it in the window.
export function sfOptionGroups(kind, { multiplayer = false } = {}) {
  if (kind === 'flight_academy') return [];
  if (kind !== 'bf2_fleet_battle' && kind !== 'deep_strike') return [mapGroup(false)];
  if (kind === 'bf2_fleet_battle')
    return [
      {
        title: 'Squadrons',
        one: true,
        ticks: SF_MODES[kind].sizes.map(squads => ({
          label: `${squads} a side`,
          on: st => sfSquadsPerSide(kind, { squads: st.fbSquadrons }) === squads,
          pick: st => (st.fbSquadrons = squads)
        }))
      },
      {
        title: 'Battle',
        below: true,
        ticks: [
          { label: 'No command ships', on: st => !!st.fbNoCommand, pick: (st, on) => (st.fbNoCommand = on) },
          { label: 'No dreadnoughts', on: st => !!st.fbNoDread, pick: (st, on) => (st.fbNoDread = on) }
        ]
      },
      {
        title: 'Background battle',
        one: true,
        ticks: [
          ['Full', false, false],
          ['Half', true, false],
          ['None', false, true]
        ].map(([label, half, none]) => ({
          label,
          on: st => !!st.fbNoBackdrop === none && (none || !!st.fbHalfBackdrop === half),
          pick: st => {
            st.fbHalfBackdrop = half;
            st.fbNoBackdrop = none;
          }
        }))
      },
      {
        title: 'Layout',
        one: true,
        below: true,
        ticks: [
          ['Melee', false],
          ['Battle lines', true]
        ].map(([label, lines]) => ({ label, on: st => !!st.fbLines === lines, pick: st => (st.fbLines = lines) }))
      },
      {
        title: 'Capital ships',
        one: true,
        ticks: [
          ['30 a side', false],
          ['60 a side', true]
        ].map(([label, more]) => ({ label, on: st => !!st.fbMoreShips === more, pick: st => (st.fbMoreShips = more) }))
      },
      mapGroup(true)
    ];
  if (kind === 'deep_strike')
    return [
      {
        title: 'Target',
        one: true,
        ticks: [['', 'Random'], ...Object.entries(DS_VARIANTS).filter(([k]) => k !== 'ground' || raidMapsKnown()?.length)].map(([key, label]) => ({
          label,
          on: st => (DS_VARIANTS[st.dsVariant] ? st.dsVariant : '') === key,
          pick: st => (st.dsVariant = key)
        }))
      },
      // (on one's own it is the role picked for the battle)
      ...(multiplayer
        ? [
            {
              title: 'Attackers',
              one: true,
              ticks: [0, 1].map(team => ({ label: `Team ${team + 1}`, on: st => (st.dsAttacker === 1 ? 1 : 0) === team, pick: st => (st.dsAttacker = team) }))
            }
          ]
        : []),
      mapGroup(false)
    ];
  return [];
}
// The settings of every mode's options as a new lobby has them.
export const SF_OPTION_DEFAULTS = {
  fbSquadrons: SF_MODES.bf2_fleet_battle.squads,
  fbLines: false,
  fbNoBackdrop: false,
  fbHalfBackdrop: false,
  fbNoCommand: false,
  fbNoDread: false,
  fbMoreShips: false,
  dsVariant: '',
  dsAttacker: 0,
  ...Object.fromEntries(MAP_TICKS.map(([kind, key]) => [key, SF_MAP_DEFAULTS[kind]]))
};
// Those of them in `from` (a lobby's settings, or the ones saved from the last).
// (`fbFewer`, saved by earlier builds, asked for fewer squadrons: the 32 a side it meant)
export const sfOptionsIn = from => {
  const was = from?.fbFewer === true && from.fbSquadrons === undefined ? { ...from, fbSquadrons: 32 } : from;
  return Object.fromEntries(Object.entries(SF_OPTION_DEFAULTS).map(([k, v]) => [k, typeof was?.[k] === typeof v ? was[k] : v]));
};

// A battle's set-up options (setup.sfOptions) from a lobby's settings, or undefined. `attackerTeam`: Deep Strike's.
export function sfSetupOptions(st, kind, attackerTeam = 0) {
  // (the Map ticks, where they differ from SF_MAP_DEFAULTS)
  const changed = MAP_TICKS.filter(([kind, key]) => typeof st?.[key] === 'boolean' && st[key] !== SF_MAP_DEFAULTS[kind]),
    map = changed.length && kind !== 'flight_academy' ? { map: Object.fromEntries(changed.map(([kind, key]) => [kind, st[key]])) } : {};
  if (kind === 'deep_strike') return { attackerTeam, ...(DS_VARIANTS[st.dsVariant] ? { variant: st.dsVariant } : {}), ...map };
  if (kind !== 'bf2_fleet_battle') return map.map ? map : undefined;
  return {
    ...map,
    squads: sfSquadsPerSide(kind, { squads: st.fbSquadrons }),
    ...(st.fbLines ? { lines: true } : {}),
    ...(st.fbNoBackdrop ? { noBackdrop: true } : st.fbHalfBackdrop ? { halfBackdrop: true } : {}),
    ...(st.fbNoCommand ? { noCommand: true } : {}),
    ...(st.fbNoDread ? { noDread: true } : {}),
    ...(st.fbMoreShips ? { moreShips: true } : {})
  };
}

// A mod's own label colour can be too dark to read as a heading on its window (Galactic Civil War's dark grey on blue):
// a light one instead then.
function keepReadable(el) {
  const colours = `${el.style.backgroundImage} ${el.style.color}`.match(/rgb\([^)]*\)/g) || [];
  if (!colours.length || colours.some(c => Math.max(...c.match(/\d+/g).map(Number)) > 140)) return;
  Object.assign(el.style, { backgroundImage: 'none', color: '#c9d2e6' });
}

// The window, over the plain skirmish's own: true once accepted, false if it was cancelled.
export async function sfAdvancedOptions(st, kind, { multiplayer = false } = {}) {
  if (kind === 'deep_strike' && !raidMapsKnown()) await findRaidMaps();
  const groups = sfOptionGroups(kind, { multiplayer });
  if (!groups.length) return false;
  const dlg = await openDialog('IDD_INTERNET_STAGING_DIALOG_ADVANCED_SKIRMISH_OPTIONS');
  if (!dlg) return false;
  const was = { ...SF_OPTION_DEFAULTS, ...st },
    tick = dlg.def.controls.find(c => c.id === 'IDC_ALLOW_HEROES'),
    all = [],
    // the label the titles are copies of (a mod's own window may have it unnamed, as the Remake's has every label)
    label = dlg.ctl('IDC_SKIRMISH_CREDITS_TEXT') ? 'IDC_SKIRMISH_CREDITS_TEXT' : 'IDC_STATIC',
    // the columns' places across the window, and the last one's right edge (three: the last has the longest labels)
    columns = groups.filter(g => !g.below).length,
    wide = Math.min(525, dlg.def.w - 2 * tick.x),
    across = (columns > 2 ? [0, 160, 325, 525] : [0, 270, 525]).map(x => Math.round((x * wide) / 525)),
    // the first tick's height, or higher where the mod's window has it low down
    from = Math.min(tick.y, 54);
  // (rows a little closer in a window whose fullest column has more than five ticks, so it still fits; closer again
  // past six)
  const filled = [];
  groups.forEach(g => (g.below ? (filled[filled.length - 1] += g.ticks.length) : filled.push(g.ticks.length)));
  const most = Math.max(...filled),
    gap = most > 6 ? 26 : most > 5 ? 30 : 34,
    pitch = most > 6 ? 24 : most > 5 ? 27 : 31,
    apart = most > 6 ? 14 : 20;
  let column = -1,
    down = 0;
  groups.forEach((group, g) => {
    if (group.below) down += gap + pitch * groups[g - 1].ticks.length + apart;
    else {
      column++;
      down = 0;
    }
    const x = tick.x + across[column],
      top = from + down,
      title = `IDC_SF_GROUP_${g}`;
    const head = dlg.clone(label, title, x, top);
    if (head) head.style.textAlign = 'left';
    dlg.setText(title, group.title);
    if (head) keepReadable(head);
    group.ticks.forEach((t, i) => {
      const id = `IDC_SF_TICK_${g}_${i}`,
        el = dlg.clone('IDC_ALLOW_HEROES', id, x, top + gap + pitch * i);
      el.classList.remove('off');
      el.style.width = `${across[column + 1] - across[column] - 10}px`;
      // (not setText, which looks words up in the game's text: the Remake has an empty one for NONE)
      el.lastChild.textContent = t.label;
      dlg.check(id, t.on(st), on => {
        t.pick(st, group.one || on);
        show();
      });
      all.push([el, t]);
    });
  });
  const show = () => {
    for (const [el, t] of all) {
      el.classList.toggle('on', !!t.on(st));
      el.setAttribute('aria-checked', String(!!t.on(st)));
    }
  };
  for (const id of [
    'IDC_SKIRMISH_CREDITS_TEXT',
    'IDC_SKIRMISH_CREDITS_SLIDER',
    'IDC_SKIRMISH_CREDITS_VALUE',
    'IDC_ALLOW_HEROES',
    'IDC_ALLOW_STARTING_UNIT_PURCHASE',
    'IDC_ALLOW_SUPER_WEAPONS',
    'IDC_PRE_BUILT_BASE',
    'IDC_WIN_CONDITION_TEXT',
    'IDC_WIN_CONDITION_COMBO'
  ])
    dlg.show(id, false);
  if (label === 'IDC_STATIC') for (const el of dlg.el.querySelectorAll('[data-id="IDC_STATIC"]')) el.hidden = true;
  escapeLeaves(dlg, 'IDC_CANCEL_BUTTON');
  return new Promise(done => {
    dlg.on('IDC_BUTTON_ACCEPT', () => {
      dlg.close();
      done(true);
    });
    dlg.on('IDC_CANCEL_BUTTON', () => {
      Object.assign(st, was);
      dlg.close();
      done(false);
    });
    dlg.on('IDC_DEFAULTS_BUTTON', () => {
      // (only this mode's own)
      const fresh = { ...SF_OPTION_DEFAULTS };
      for (const { one, ticks } of groups) for (const t of ticks) if (!one || t.on(fresh)) t.pick(st, !!t.on(fresh));
      show();
    });
  });
}
