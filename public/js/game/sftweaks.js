import { SF_SENS, SF_SENS_RANGE, setSfSens } from './sfplayerflight.js';
import { SF_PREFS, setSfPref } from './sfprefs.js';

// Our page of the Tweaks screen (menus.js TWEAK_PAGES).

const STEP = 0.05;

// A slider for one of the pilot's own sensitivities (kept in this browser: sfplayerflight.js SF_SENS).
const sens = (kind, id, label, tip) => ({
  id,
  label,
  tip,
  min: SF_SENS_RANGE[kind][0],
  max: SF_SENS_RANGE[kind][1],
  step: STEP,
  show: value => (kind === 'centre' && value <= 0 ? 'Off' : `${value.toFixed(2)}x`),
  get: () => SF_SENS[kind],
  set: value => setSfSens(kind, Math.round(value / STEP) * STEP)
});

export const SF_TWEAKS = {
  name: 'Starfighter Command',
  groups: [
    {
      title: 'Flight controls',
      settings: [
        sens('mouse', 'IDC_TWEAK_SF_MOUSE', 'Mouse sensitivity', "How far the mouse moves your craft's stick in the Starfighter modes."),
        sens(
          'pad',
          'IDC_TWEAK_SF_PAD',
          'Controller sensitivity',
          'How the aim stick answers in the Starfighter modes: higher turns harder from a small push, lower is finer near the middle. Full push is always a full turn.'
        ),
        sens(
          'centre',
          'IDC_TWEAK_SF_CENTRE',
          'Stick centring',
          'How fast the mouse stick springs back to the middle when you stop moving the mouse, in the Starfighter modes. Off: it stays where you left it, so the craft keeps turning until you move the mouse back.'
        )
      ]
    },
    {
      title: 'In flight',
      settings: [
        {
          id: 'IDC_TWEAK_SF_MINIMAP',
          label: 'Minimap while flying',
          tip: "The battle's map in the corner while you fly in the Starfighter modes. The radar beside your craft's card stays either way.",
          min: 0,
          max: 1,
          step: 1,
          show: value => (value ? 'On' : 'Off'),
          get: () => SF_PREFS.minimap,
          set: value => setSfPref('minimap', value)
        },
        {
          id: 'IDC_TWEAK_SF_HIT_SOUND',
          label: 'Hit sound',
          tip: 'What you hear when you hit an enemy in the Starfighter modes: a light tick on shields, a knock on the hull, a heavier one for a torpedo or missile, and a thump when one is destroyed. Hardcore has none.',
          min: 0,
          max: 1,
          step: 0.1,
          show: value => (value > 0 ? `${Math.round(value * 100)}%` : 'Off'),
          get: () => SF_PREFS.hitSound,
          set: value => setSfPref('hitSound', Math.round(value * 10) / 10)
        },
        {
          id: 'IDC_TWEAK_SF_WATER',
          label: 'Detailed water',
          tip: "In a Deep Strike on a ground base, the water's reflections are drawn at full size every frame and show craft flying low. Turn it off if battles over water run slowly.",
          min: 0,
          max: 1,
          step: 1,
          show: value => (value ? 'On' : 'Off'),
          get: () => SF_PREFS.water,
          set: value => setSfPref('water', value)
        }
      ]
    },
    {
      title: 'Space battles',
      settings: [{ id: 'IDC_TWEAK_SPACE_BATTLEFRONT', input: 'optSpaceBattlefront', label: 'Squadron piloting' }]
    }
  ]
};
