// The host's options of the Starfighter modes: what each mode offers and its window. (The plain skirmish has its own,
// lobby.js advancedOptions, none of which counts in these modes.)
import { openDialog } from './dialogs.js';
import { DS_VARIANTS, SF_MODES, sfSquadsPerSide } from './sfmodes.js';

// What a mode offers, as titled groups of ticks: `on` reads a tick from the lobby's settings, `pick` sets it there. In a
// group with `one` a single tick is on at a time. A group with `below` stands under the one before it in the window.
export function sfOptionGroups(kind, { multiplayer = false } = {}) {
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
        title: 'Layout',
        one: true,
        below: true,
        ticks: [
          ['Melee', false],
          ['Battle lines', true]
        ].map(([label, lines]) => ({ label, on: st => !!st.fbLines === lines, pick: st => (st.fbLines = lines) }))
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
        title: 'Battle',
        ticks: [
          ['fbNoCommand', 'No command ships'],
          ['fbMoreShips', 'More capital ships']
        ].map(([key, label]) => ({ label, on: st => !!st[key], pick: (st, on) => (st[key] = on) }))
      }
    ];
  if (kind === 'deep_strike')
    return [
      {
        title: 'Target',
        one: true,
        ticks: [['', 'Random'], ...Object.entries(DS_VARIANTS)].map(([key, label]) => ({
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
        : [])
    ];
  return [];
}
// The settings of every mode's options as a new lobby has them.
export const SF_OPTION_DEFAULTS = { fbSquadrons: SF_MODES.bf2_fleet_battle.squads, fbLines: false, fbNoBackdrop: false, fbHalfBackdrop: false, fbNoCommand: false, fbMoreShips: false, dsVariant: '', dsAttacker: 0 };
// Those of them in `from` (a lobby's settings, or the ones saved from the last).
// (`fbFewer`, saved by earlier builds, asked for fewer squadrons: the fewest there are now)
export const sfOptionsIn = from => {
  const was = from?.fbFewer === true && from.fbSquadrons === undefined ? { ...from, fbSquadrons: Math.min(...SF_MODES.bf2_fleet_battle.sizes) } : from;
  return Object.fromEntries(Object.entries(SF_OPTION_DEFAULTS).map(([k, v]) => [k, typeof was?.[k] === typeof v ? was[k] : v]));
};

// A battle's set-up options (setup.sfOptions) from a lobby's settings, or undefined. `attackerTeam`: Deep Strike's.
export function sfSetupOptions(st, kind, attackerTeam = 0) {
  if (kind === 'deep_strike') return { attackerTeam, ...(DS_VARIANTS[st.dsVariant] ? { variant: st.dsVariant } : {}) };
  if (kind !== 'bf2_fleet_battle') return undefined;
  return {
    squads: sfSquadsPerSide(kind, { squads: st.fbSquadrons }),
    ...(st.fbLines ? { lines: true } : {}),
    ...(st.fbNoBackdrop ? { noBackdrop: true } : st.fbHalfBackdrop ? { halfBackdrop: true } : {}),
    ...(st.fbNoCommand ? { noCommand: true } : {}),
    ...(st.fbMoreShips ? { moreShips: true } : {})
  };
}

// The window, over the plain skirmish's own: true once accepted, false if it was cancelled.
export async function sfAdvancedOptions(st, kind, { multiplayer = false } = {}) {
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
  let column = -1,
    down = 0;
  groups.forEach((group, g) => {
    if (group.below) down += 34 + 31 * groups[g - 1].ticks.length + 20;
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
    group.ticks.forEach((t, i) => {
      const id = `IDC_SF_TICK_${g}_${i}`,
        el = dlg.clone('IDC_ALLOW_HEROES', id, x, top + 34 + 31 * i);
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
