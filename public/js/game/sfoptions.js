// The host's options of the Starfighter modes: what each mode offers and its window. (The plain skirmish has its own,
// lobby.js advancedOptions, none of which counts in these modes.)
import { openDialog } from './dialogs.js';
import { DS_VARIANTS, sfSquadsPerSide } from './sfmodes.js';

// What a mode offers, as titled groups of ticks: `on` reads a tick from the lobby's settings, `pick` sets it there. In a
// group with `one` a single tick is on at a time.
export function sfOptionGroups(kind, { multiplayer = false } = {}) {
  if (kind === 'bf2_fleet_battle')
    return [
      {
        title: 'Squadrons',
        one: true,
        ticks: [false, true].map(fewer => ({
          label: `${sfSquadsPerSide(kind, { fewer })} a side`,
          on: st => !!st.fbFewer === fewer,
          pick: st => (st.fbFewer = fewer)
        }))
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
export const SF_OPTION_DEFAULTS = { fbFewer: false, dsVariant: '', dsAttacker: 0 };

// The window, over the plain skirmish's own: true once accepted, false if it was cancelled.
export async function sfAdvancedOptions(st, kind, { multiplayer = false } = {}) {
  const groups = sfOptionGroups(kind, { multiplayer });
  if (!groups.length) return false;
  const dlg = await openDialog('IDD_INTERNET_STAGING_DIALOG_ADVANCED_SKIRMISH_OPTIONS');
  if (!dlg) return false;
  const was = { ...SF_OPTION_DEFAULTS, ...st },
    tick = dlg.def.controls.find(c => c.id === 'IDC_ALLOW_HEROES'),
    all = [];
  groups.forEach((group, g) => {
    const x = tick.x + g * 270,
      title = `IDC_SF_GROUP_${g}`;
    dlg.clone('IDC_SKIRMISH_CREDITS_TEXT', title, x, tick.y).style.textAlign = 'left';
    dlg.setText(title, group.title);
    group.ticks.forEach((t, i) => {
      const id = `IDC_SF_TICK_${g}_${i}`,
        el = dlg.clone('IDC_ALLOW_HEROES', id, x, tick.y + 34 + 31 * i);
      el.classList.remove('off');
      el.style.width = '250px';
      dlg.setText(id, t.label);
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
