import { ticketPosition } from './battlefronttickets.js';
import { changeableLayouts, changeFlightKeys, flightKeyName } from './flightkeys.js';
import { modeTweakPages, offeredModes, pausePage, settingValue, storeSetting } from './gamemodes.js';
import { expansion } from '../edition.js';
import { languageChoices, chooseLanguage, LANGUAGE_TIP } from '../languagechoice.js';
import { activeLanguage } from '../language.js';
import { movieSubtitles, setMovieSubtitles } from './subtitles.js';
import { db } from '../gamedata.js';
import { openDialog, loadDialogs } from './dialogs.js';
import { battlefrontResolver } from './battlefrontresolve.js';
import { popCapSliders, battleChecks, battleRows, localCraftScale } from './campaignsettings.js';
import { toMainMenu, loadSaved } from './transit.js';
import { gfx, storeGfx, presets, shadowReach, SHADOW_RANGE_MAX, SUPERSAMPLE_STEPS, supersampling, frameCap } from '../gfx.js';
import { particleCap, setParticleCap } from '../particles.js';
import { PARTICLE_CAP } from '../particlesim.js';
import { snapshot, snapshotNow, listSaves, putSave, getSave, deleteSave, downloadSave, importSaveFile } from './savegame.js';
import { SCRIPTS_LOST_WARNING } from './tacticalsave.js';
import { STRATEGIC_FRAMES, STRATEGIC_DEFAULT, TACTICAL_DEFAULT, strategicIndexOf, strategicMultiplier, saveStrategicIndex, tacticalIndex, saveTacticalIndex } from './galacticspeed.js';
import { inApp } from '../platform.js';
import '../bugreportui.js';
import { loadContent, contentDifferences } from '../content.js';
import { readReplayFile, startReplay, REPLAY_EXT } from './replay.js';
import { enterFullscreen, exitFullscreen, fullscreen, fullscreenCapture, setFullscreenCapture } from '../pointertrap.js';
import { rawMouseInput, setRawMouseInput } from '../rawmouse.js';
import { padSetting, setPadSetting } from '../padsettings.js';
import { headsetOption, setHeadsetOption } from '../headsetsettings.js';
import { BUTTON_COUNT, PAD_LAYOUTS, assignPadButton, buttonName, listenForPadButton, padKey, padLayout, padText, resetPadLayout } from '../padlayouts.js';
import { FLIGHT_AXES, assignControl, controlName, flightDeviceNames, flightLayout, invertAxis, listenForControl, resetFlightLayout } from '../flightstick.js';
import { FLIGHT_ACTIONS } from './flightkeys.js';
import { hardwareMouse, setHardwareMouse } from '../softcursor.js';
import { EXTRA_FX_NAME, EXTRA_FX_TIP, extraFxOn, setExtraFx } from './extrafx.js';
import { windowSizes, pickWindowSize } from '../windowsize.js';
import {
  ACTIONS,
  MAX_KEYS,
  bindings,
  defaultBindings,
  setBindings,
  modifierOf,
  comboFrom,
  sameCombo,
  keyName,
  keyNames,
  actionName,
  bothButtonsRotate,
  setBothButtonsRotate,
  rightButtonScroll,
  setRightButtonScroll,
  edgePan,
  scrollSpeed,
  setScrollSpeed,
  galacticZoomSpeed,
  setGalacticZoomSpeed,
  setEdgePan,
  mouseCode,
  isMouseAction
} from './keybinds.js';
import { ownLine, ownText } from '../ownlabels.js';
import { openSetupScreen } from './setupscreen.js';

const T = (id, fallback) => db.t(id) || ownText(fallback);
const $ = id => document.getElementById(id);
const QUIT_AGAIN = 20000; // ms within which quitting again skips what a mode's script would show

function setInput(id, value) {
  const el = $(id);
  if (!el) return;
  if (el.type === 'checkbox') {
    el.checked = !!value;
    el.dispatchEvent(new Event('change'));
  } else {
    el.value = value;
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  }
}

const percent = value => `${value}%`;
const battleSettings = (setup, modes) => setup.modes?.find(entry => modes.includes(entry.id))?.settings;

// A setting for the VR headset that is one of a few.
const headsetChoice = (id, name, label, tip, choices) => ({
  id,
  label,
  tip,
  listChoices: () => choices.map(([value, text]) => ({ value, label: ownText(text) })),
  chosen: () => headsetOption(name),
  choose: async value => setHeadsetOption(name, value)
});

const TWEAK_PAGES = [
  {
    name: 'Interface',
    section: 'General',
    groups: [
      {
        title: 'Language',
        settings: [
          { id: 'IDC_TWEAK_LANGUAGE', label: 'Text and voices', tip: LANGUAGE_TIP, listChoices: languageChoices, chosen: () => activeLanguage, choose: chooseLanguage }
        ]
      },
      {
        title: 'Battle display',
        settings: [
          { id: 'IDC_TWEAK_CAPTURE_BARS', input: 'optCaptureBars', label: 'Show capture progress bars' },
          { id: 'IDC_TWEAK_ALL_UNIT_ICONS', input: 'optAllUnitIcons', label: 'Show icons above all units' },
          { id: 'IDC_TWEAK_HARDPOINT_BARS', input: 'optHardpointBars', label: 'Show health bars on hardpoints' },
          { id: 'IDC_TWEAK_KEY_LABELS', input: 'optKeyLabels', label: 'Show hotkeys on HUD buttons' }
        ]
      },
      {
        title: 'Effects and recording',
        settings: [
          { id: 'IDC_TWEAK_PARTICLE_COUNT', label: 'Particle limit', ...PARTICLE_CAP, show: value => value.toLocaleString('en-US') },
          { id: 'IDC_TWEAK_RECORD_BATTLES', input: 'optRecordBattles', label: 'Record space skirmishes for bug reports' },
          { id: 'IDC_TWEAK_DISCORD', input: 'optDiscord', label: 'Show what you are playing on Discord', app: true }
        ]
      }
    ]
  },
  {
    name: 'Controllers',
    groups: [
      {
        title: 'Controller',
        settings: [
          { id: 'IDC_TWEAK_PAD_POINTER', pad: 'pointerSpeed', label: 'Pointer speed', min: 40, max: 250, step: 10, show: percent },
          { id: 'IDC_TWEAK_PAD_DEAD', pad: 'deadZone', label: 'Stick dead zone', min: 5, max: 40, step: 1, show: percent },
          { id: 'IDC_TWEAK_PAD_RUMBLE', pad: 'vibration', label: 'Vibration' },
          { id: 'IDC_TWEAK_PAD_BUTTONS', label: 'Change the buttons', opens: 'padButtons' }
        ]
      },
      {
        title: 'Touch',
        settings: [
          { id: 'IDC_TWEAK_PAD_SCREEN', pad: 'onScreen', label: 'Show a controller on the screen when playing by touch' },
          { id: 'IDC_TWEAK_PAD_SIZE', pad: 'onScreenSize', label: 'Size on the screen', min: 60, max: 140, step: 5, show: percent }
        ]
      },
      {
        title: 'Flight stick (space Battlefront)',
        settings: [{ id: 'IDC_TWEAK_FLIGHT_STICK', label: 'Set up stick and throttle', opens: 'flightStick' }]
      }
    ]
  },
  {
    name: 'VR headset',
    groups: [
      {
        title: 'Headset',
        settings: [{ id: 'IDC_TWEAK_HEADSET', input: 'optHeadset', label: 'Offer battles in a VR headset (test)' }]
      },
      {
        title: 'Against motion sickness',
        settings: [
          {
            id: 'IDC_TWEAK_VR_NARROWING',
            headset: 'narrowing',
            label: 'Narrow the view in motion',
            tip: 'Darkens the edges of the view while you walk, drive or turn, which helps most against motion sickness. Higher values leave less of the view.',
            min: 0,
            max: 100,
            step: 10,
            show: value => (value > 0 ? percent(value) : ownText('Off'))
          },
          {
            id: 'IDC_TWEAK_VR_LEVEL',
            headset: 'isLevel',
            label: 'Keep the horizon level in fighters',
            tip: 'You stay upright while the fighter and its cockpit roll around you.'
          },
          {
            id: 'IDC_TWEAK_VR_STILL',
            headset: 'turnsAlong',
            label: 'Turn the view with the ship or vehicle you steer',
            tip: 'Off, the view keeps its direction while a ship you command or a vehicle you drive turns. The right stick still turns it.'
          },
          {
            id: 'IDC_TWEAK_VR_BLINK',
            headset: 'blinks',
            label: 'Darken the view for a moment when it jumps',
            tip: 'When you turn in steps, centre the view or change places, as into a fighter.'
          }
        ]
      },
      {
        title: 'Turning and walking',
        settings: [
          headsetChoice('IDC_TWEAK_VR_TURNING', 'turning', 'Turn with the stick', 'On foot, in vehicles and on ships. Steps are easier on the stomach.', [
            ['steps', 'In steps'],
            ['smooth', 'Smoothly']
          ]),
          { id: 'IDC_TWEAK_VR_STEP', headset: 'turnStep', label: 'Size of a step', min: 15, max: 90, step: 15, show: value => `${value}°` },
          { id: 'IDC_TWEAK_VR_SPEED', headset: 'turnSpeed', label: 'Smooth turning speed', min: 30, max: 240, step: 10, show: value => `${value}°/s` },
          headsetChoice('IDC_TWEAK_VR_WALK', 'walks', 'Walk towards', 'Which way is ahead when you push the stick on foot. The other hand is the one without the weapon.', [
            ['head', 'Where you look'],
            ['hand', 'Where the other hand points']
          ])
        ]
      },
      {
        title: 'Hands',
        settings: [
          headsetChoice('IDC_TWEAK_VR_HAND', 'mainHand', 'Main hand', 'The hand that points, steers and holds the weapon. The two controllers change places with all their buttons and sticks.', [
            ['right', 'Right'],
            ['left', 'Left']
          ]),
          {
            id: 'IDC_TWEAK_VR_STEERING',
            headset: 'steering',
            label: 'Steering sensitivity',
            tip: 'How little you have to turn your closed hand, or move the stick of a cockpit, to steer all the way.',
            min: 50,
            max: 200,
            step: 10,
            show: percent
          },
          {
            id: 'IDC_TWEAK_VR_GRIP',
            headset: 'gripStays',
            label: 'Press the grip once to steer, and again to let go',
            tip: 'In fighters and as the captain of a ship, so you need not hold the grip of the main hand.'
          },
          {
            id: 'IDC_TWEAK_VR_VIBRATION',
            headset: 'vibration',
            label: 'Controller vibration',
            min: 0,
            max: 100,
            step: 10,
            show: value => (value > 0 ? percent(value) : ownText('Off'))
          }
        ]
      },
      {
        title: 'Gamepad and flight stick',
        settings: [
          headsetChoice('IDC_TWEAK_VR_PLAY', 'plays', 'Play with', 'A gamepad, and in fighters a flight stick with a throttle, work in VR beside the two VR controllers. Choose the second to leave the VR controllers out, so you can put them down.', [
            ['all', 'VR controllers and all others'],
            ['others', 'Only a gamepad or flight stick']
          ]),
          headsetChoice('IDC_TWEAK_VR_POINT', 'points', 'Point and aim', 'With a gamepad or flight stick: on the table, on boards, on foot and in gunner seats. The VR controller needs to be in your main hand. Without one you always aim where you look.', [
            ['head', 'Where you look'],
            ['hand', 'With the VR controller']
          ]),
          { id: 'IDC_TWEAK_VR_PAD_BUTTONS', label: 'Change the buttons', opens: 'padButtons' },
          { id: 'IDC_TWEAK_VR_FLIGHT_STICK', label: 'Set up stick and throttle', opens: 'flightStick' }
        ]
      },
      {
        title: 'View',
        settings: [
          {
            id: 'IDC_TWEAK_VR_HEIGHT',
            headset: 'height',
            label: 'Seat height',
            tip: 'Seats you higher or lower over the table, in the cockpit and on foot.',
            min: -40,
            max: 40,
            step: 5,
            show: value => `${value > 0 ? '+' : ''}${value} cm`
          },
          {
            id: 'IDC_TWEAK_VR_PANELS',
            headset: 'panels',
            label: 'Size of boards and screens',
            tip: 'Of the board over your other hand, and of the deploy screens and scoreboards of mods.',
            min: 70,
            max: 150,
            step: 10,
            show: percent
          },
          {
            id: 'IDC_TWEAK_VR_SHARPNESS',
            headset: 'sharpness',
            label: 'Picture sharpness',
            tip: 'How many pixels are drawn for each eye, of what the headset asks for. Lower it if the picture stutters. Counts from the next time you enter VR.',
            min: 50,
            max: 150,
            step: 10,
            show: percent
          }
        ]
      }
    ]
  },
  {
    name: 'Unit orders',
    groups: [
      {
        title: 'Reinforcements',
        settings: [
          { id: 'IDC_TWEAK_MULTI_PLACE', input: 'optMultiPlace', label: 'Call in several reinforcements at once' },
          { id: 'IDC_TWEAK_REINFORCE_TURN', input: 'optReinforceTurn', label: 'Rotate reinforcements with the wheel or by dragging' }
        ]
      },
      {
        title: 'Movement and combat',
        settings: [
          { id: 'IDC_TWEAK_LINE_MOVE', input: 'optLineMove', label: 'Right-drag to move units into a line' },
          { id: 'IDC_TWEAK_DIRECT_CONTROL', input: 'optDirectControl', label: 'Allow direct control of a unit' },
          { id: 'IDC_TWEAK_CLEAR_SHOTS', input: 'optClearShots', label: 'Land units move to get a clear shot' },
          { id: 'IDC_TWEAK_SINGLE_UNITS', input: 'optSingleUnits', label: 'Order each fighter and soldier on its own' }
        ]
      }
    ]
  },
  {
    name: 'Galactic Conquest',
    groups: [
      {
        title: 'Galaxy map',
        settings: [
          { id: 'IDC_TWEAK_PLANET_FINDER', input: 'optPlanetFinder', label: 'Show planet finder and events panel' }
        ]
      },
      {
        title: 'Autosaves',
        settings: [
          { id: 'IDC_TWEAK_AUTOSAVE', input: 'optAutosave', label: 'Save every', min: 0, max: 60, step: 1, show: value => (value > 0 ? ownText('{value} min', { value }) : ownText('Off')) },
          { id: 'IDC_TWEAK_AUTOSAVE_KEEP', input: 'optAutosaveKeep', label: 'Autosaves to keep', min: 1, max: 20, step: 1, show: String }
        ]
      }
    ]
  }
];

// The actions of a craft a button of a flight stick can have.
const FLIGHT_STICK_BUTTONS = [
  'Fire',
  'Second_Weapon',
  'Target_Ahead',
  'Next_Enemy',
  'Target_Attacker',
  'Next_Hardpoint',
  'Boost',
  'Drift',
  'Countermeasures',
  'Switch_Guns',
  'Switch_Launcher',
  'Wing_Switch',
  'Change_View',
  'Look_Around',
  'Focus',
  'Power_Engines',
  'Power_Weapons',
  'Power_Shields',
  'Power_Balance',
  'Ability_1',
  'Ability_2',
  'Land'
];

const NATIVE = { nativeImages: true, nativeFonts: true, nativeLists: true };
const checkBox = (id, x, y, w, h) => ({ kind: 'CONTROL', text: '', id, cls: 'Button', style: 'BS_AUTOCHECKBOX | WS_TABSTOP', x, y, w, h });
const HARDWARE_MOUSE_TIP =
  'Windows draws the mouse pointer, the smoothest way. Turn it off if the pointer disappears after Alt+Tab while the mouse still works: the game then draws the pointer itself, which keeps it visible but moves it at the game frame rate.';
const FULLSCREEN_MOUSE_TIP =
  'Keeps the mouse inside the game so it cannot slip onto another monitor: in fullscreen, and in the desktop app in a window too. Esc or Alt+Tab frees it.';
const FRAME_CAP_TIP =
  'Draws the galaxy map and battles at most 60 times a second instead of at the screen refresh rate, which cuts graphics card load on fast monitors and laptops. The battle behind the main menu draws at most 30 times a second either way.';
const APP_VSYNC_TIP =
  'Draws at most once per screen refresh, in step with the screen. Off, battles draw as fast as the graphics card allows, which can stutter badly on built-in graphics. Takes effect when the app restarts.';
const EDGE_PAN_TIP = 'Moving the mouse against the edge of the screen pans the camera, in space and land battles and on the galaxy map.';

// Where the added keyboard rows go on a keyboard options page: the two columns of the page's own key boxes, the
// labels inside the frame and left of the divider, and rows that stay inside the frame. The Forces of Corruption and
// Empire at War pages differ in width, so everything is read from the page.
function keyboardGrid(def) {
  const controls = def?.controls || [];
  const groups = controls.filter(c => c.kind === 'GROUPBOX').sort((a, b) => b.w - a.w);
  const frame = groups[0] || { x: 15, y: 45, w: 851, h: 378 },
    divider = groups[1] || { x: 435 };
  const edits = controls.filter(c => c.kind === 'EDITTEXT').map(c => c.x);
  const leftEditX = edits.length ? Math.min(...edits) : 303,
    rightEditX = edits.length ? Math.max(...edits) : 729;
  return {
    labelX: [frame.x + 15, divider.x + 24],
    editX: [leftEditX, rightEditX],
    firstRowY: frame.y + 20,
    lastRowY: frame.y + frame.h - 33
  };
}

// A line of a mod: what its script says now, else the words of the row.
function showInfo(dialog, { id, label, info }, texts) {
  dialog.setText(id + '_LABEL', () => ownText(label));
  dialog.setText(id + '_VALUE', () => ownLine(String(texts?.get(info.name) ?? info.text)));
}

// The row of a mod can go further or finer than the setting of the game it changes. The input then does too, or it would
// not keep the value; data-kept is the one that was stored, which the input may have cut to its own range.
export function widenInput(input, { min, max, step }) {
  if (input?.type !== 'range' || !Number.isFinite(min)) return;
  const isWider = min < +input.min || max > +input.max || step < +input.step;
  if (!isWider) return;
  input.min = Math.min(min, +input.min);
  input.max = Math.max(max, +input.max);
  input.step = Math.min(step, +input.step || 1);
  if (input.dataset.kept) input.value = input.dataset.kept;
}

// A setting picked from a list that drops down.
function bindChoice(dialog, { id, label, tip, choices, chosen, choose }) {
  dialog.setText(id + '_LABEL', () => ownText(label));
  setTip(dialog, [id, id + '_LABEL'], tip);
  const list = dialog.combo(id, choices, chosen(), value =>
    choose(value).catch(error => {
      console.warn(label, error);
      list.set(chosen());
    })
  );
}

// Where the settings of the controller and of the VR headset keep their values; everything else about such a row is that of
// any other.
const KEPT = { pad: [padSetting, setPadSetting], headset: [headsetOption, setHeadsetOption] };

function bindKeptTweak(dialog, kind, setting) {
  const { id, label, tip, min, max, step, show } = setting,
    name = setting[kind],
    [read, store] = KEPT[kind];
  setTip(dialog, show ? [id, id + '_LABEL'] : [id], tip);
  if (!show) {
    dialog.setText(id, () => ownText(label), '#fff5db');
    dialog.check(id, read(name), checked => store(name, checked));
    return;
  }
  const steps = (max - min) / step,
    display = value => dialog.setText(id + '_VALUE', () => show(value));
  dialog.setText(id + '_LABEL', () => ownText(label));
  display(read(name));
  dialog.slider(
    id,
    (read(name) - min) / (max - min),
    fraction => {
      const value = min + Math.round(fraction * steps) * step;
      store(name, value);
      display(value);
    },
    steps + 1
  );
}

// What a row says under the pointer, in the language the game is in.
function setTip(dialog, ids, tip) {
  if (!tip) return;
  const show = () => {
    for (const id of ids) dialog.ctl(id).title = ownText(tip);
  };
  show();
  dialog.onLanguageRefresh(show);
}

function bindTweak(dialog, setting, texts) {
  const kept = Object.keys(KEPT).find(kind => setting[kind]);
  if (kept) return bindKeptTweak(dialog, kept, setting);
  if (setting.info) return showInfo(dialog, setting, texts);
  if (setting.choices) return bindChoice(dialog, setting);
  const { id, label, min, max, step, show } = setting;
  if (setting.opens) return;
  const input = setting.input && $(setting.input);
  const own = setting.setting;
  if (setting.input) widenInput(input, setting);
  const tip = setting.tip || (own ? '' : setting.input ? input?.parentElement?.title : PARTICLE_TIP);
  setTip(dialog, show ? [id, id + '_LABEL'] : [id], tip);
  if (!show) {
    dialog.setText(id, () => ownText(label), '#fff5db');
    dialog.check(id, own ? settingValue(own) : !!input?.checked, checked => (own ? storeSetting(own, checked) : setInput(setting.input, checked)));
    return;
  }
  dialog.setText(id + '_LABEL', () => ownText(label));
  const current = own ? settingValue(own) : setting.input ? Number(input?.value ?? min) : particleCap();
  const display = value => dialog.setText(id + '_VALUE', () => show(value));
  display(current);
  const values = setting.values;
  const steps = values ? values.length - 1 : (max - min) / step;
  dialog.slider(
    id,
    values ? ticketPosition(values, current) / steps : (current - min) / (max - min),
    fraction => {
      const index = Math.round(fraction * steps);
      const value = values ? values[index] : min + index * step;
      if (own) {
        storeSetting(own, value);
        display(value);
      } else if (setting.input) {
        setInput(setting.input, value);
        display(value);
      } else display(setParticleCap(value));
    },
    steps + 1
  );
}

const PARTICLE_TIP = 'Higher limits keep more smoke and sparks visible in large battles, at a cost in frame rate.';
const CHOICE_HEIGHT = 26;

// The page with the lists of its settings read, which are not known before the menu opens.
async function withChoices(page) {
  const readSetting = async setting => (setting.listChoices ? { ...setting, choices: await setting.listChoices() } : setting),
    readGroup = async group => ({ ...group, settings: await Promise.all(group.settings.map(readSetting)) });
  return { ...page, groups: await Promise.all(page.groups.map(readGroup)) };
}

function tweakPage(page, index) {
  const controls = [];
  const settings = [];
  let y = 62;
  for (const group of page.groups) {
    controls.push({ kind: 'LTEXT', id: 'IDC_TWEAK_GROUP_' + index + '_' + controls.length, text: group.title, x: 265, y, w: 450, h: 22 });
    y += 28;
    for (const setting of group.settings) {
      if (setting.app && !inApp()) continue;
      settings.push(setting);
      const { id } = setting;
      if (setting.info) {
        const extra = Math.min(200, setting.extraWidth || 0);
        controls.push({ kind: 'LTEXT', id: id + '_LABEL', x: 265, y: y + 4, w: 270 - extra, h: 22 }, { kind: 'RTEXT', id: id + '_VALUE', x: 540 - extra, y: y + 4, w: 180 + extra, h: 22 });
      } else if (setting.choices) {
        controls.push(
          { kind: 'LTEXT', id: id + '_LABEL', x: 265, y: y + 4, w: 220, h: 22 },
          { kind: 'COMBOBOX', id, x: 490, y, w: 215, h: 27 + setting.choices.length * CHOICE_HEIGHT }
        );
      } else if (setting.show) {
        const extra = setting.extraWidth || 0;
        controls.push(
          { kind: 'LTEXT', id: id + '_LABEL', x: 265, y: y + 4, w: 220, h: 22 },
          { kind: 'CONTROL', id, cls: 'msctls_trackbar32', style: 'TBS_HORZ', x: 490, y: y + 2, w: 158 - extra, h: 20 },
          { kind: 'RTEXT', id: id + '_VALUE', x: 654 - extra, y: y + 4, w: 66 + extra, h: 22 }
        );
      } else if (setting.opens) controls.push({ kind: 'PUSHBUTTON', id, x: 265, y, w: 240, h: 23 });
      else controls.push(checkBox(id, 265, y, 455, 23));
      y += 31;
    }
    y += 13;
  }
  for (const note of page.notes || []) {
    controls.push({ kind: 'LTEXT', id: 'IDC_TWEAK_NOTE_' + index + '_' + controls.length, note, x: 265, y, w: 450, h: 22 });
    y += 24;
  }
  return { ...page, button: 'IDC_TWEAK_PAGE_' + index, scroll: 'IDC_TWEAK_SCROLL_' + index, controls, settings };
}

const scrollBar = (id, x, y, h) => ({ kind: 'CONTROL', text: '', id, cls: 'msctls_trackbar32', style: 'TBS_VERT', x, y, w: 14, h });
const TWEAK_ROW = 31;
// (the height of a list that drops down has the open list in it)
const heightOf = ({ kind, h }) => (kind === 'COMBOBOX' ? 27 : h);
const tweakList = { left: 26, right: 244, top: 53, bottom: 394 };
const tweakPanel = { left: 246, right: 739, top: 58, bottom: 388 };

// Scrolls a column of a dialog's controls with the wheel, anywhere over it, and with the game's own scroll bar. The bar
// only shows when the rows do not fit; active says whether this column is the one on screen.
function scrollRows(dialog, bar, rows, area, active = () => true) {
  const lowest = Math.max(area.top, ...rows.map(row => row.y + row.h)),
    most = Math.ceil((lowest - area.bottom) / TWEAK_ROW);
  dialog.scroll(bar, most, step => {
    const scale = dialog.el.offsetWidth / dialog.def.w,
      moved = step * TWEAK_ROW;
    for (const row of rows) {
      const control = dialog.ctl(row.id);
      if (!control) continue;
      const y = row.y - moved;
      control.style.transform = `translateY(${-moved * scale}px)`;
      control.style.visibility = y < area.top || y + heightOf(row) > area.bottom ? 'hidden' : '';
    }
  });
  if (most <= 0) return false;
  for (const row of rows) if (row.y + heightOf(row) > area.bottom) dialog.ctl(row.id).style.visibility = 'hidden';
  dialog.el.addEventListener(
    'wheel',
    event => {
      const control = dialog.ctl(bar);
      if (!active() || control.contains(event.target)) return;
      const box = dialog.el.getBoundingClientRect(),
        scale = box.width / dialog.def.w,
        x = (event.clientX - box.left) / scale,
        y = (event.clientY - box.top) / scale;
      if (x < area.left || x > area.right || y < area.top || y > area.bottom) return;
      control.dispatchEvent(new WheelEvent('wheel', { deltaY: event.deltaY, cancelable: true }));
    },
    { passive: true }
  );
  return true;
}

// The pause menu with a row more, below Options, for the page of settings a mode of a mod has there.
async function roomForButton() {
  const def = (await loadDialogs()).dialogs.get('IDD_GAME_OPTIONS_DIALOG'),
    placeOf = id => def.controls.find(control => control.id === id),
    options = placeOf('IDC_INGAME_OPTIONS'),
    row = options.y - placeOf('IDC_LOAD_GAME').y;
  return {
    size: { w: def.w, h: def.h + row },
    extra: [{ ...options, id: 'IDC_SWR_MODE_PAGE', y: options.y + row }],
    adjust: control => (control.id !== 'IDC_SWR_MODE_PAGE' && control.y > options.y ? { ...control, y: control.y + row } : undefined)
  };
}

export class Menus {
  constructor(game) {
    this.game = game;
    this.stack = [];
    this.listening = false;
    this.wasPaused = false;
    this.pauseHeld = false;
    this.quitAt = -Infinity;
    this.ready = loadDialogs()
      .then(d => !!(d && d.dialogs.has('IDD_GAME_OPTIONS_DIALOG')))
      .catch(() => false);
  }

  get open() {
    return this.stack.length > 0;
  }

  async push(id, opts) {
    const dlg = await openDialog(id, { ...NATIVE, ...opts });
    if (!dlg) return null;
    const below = this.stack[this.stack.length - 1];
    if (below) below.veil.style.display = 'none';
    this.stack.push(dlg);
    return dlg;
  }

  async swap(id, opts) {
    const dlg = await openDialog(id, { ...NATIVE, ...opts });
    if (!dlg) return null;
    const old = this.stack.pop();
    if (old) old.close();
    this.stack.push(dlg);
    return dlg;
  }

  pop() {
    const dlg = this.stack.pop();
    if (dlg) dlg.close();
    const below = this.stack[this.stack.length - 1];
    if (below) below.veil.style.display = '';
    else this.releasePause();
  }

  closeAll() {
    while (this.stack.length) this.stack.pop().close();
    this.releasePause();
  }

  releasePause() {
    if (!this.pauseHeld) return;
    this.pauseHeld = false;
    if (this.game.pauseGalactic) this.game.pauseGalactic(false);
    else if (!this.game.lock) this.game.paused = this.wasPaused;
    this.game.setUIPause?.('menu', false);
  }

  async toggle() {
    if (this.open) {
      this.pop();
      return true;
    }
    if (!(await this.ready)) return false;
    return this.main();
  }

  async main() {
    const g = this.game,
      wasPaused = g.paused,
      page = g.over ? null : await pausePage(g.setup).catch(() => null),
      dlg = await this.push('IDD_GAME_OPTIONS_DIALOG', page ? await roomForButton() : undefined);
    if (!dlg) return false;
    this.wasPaused = wasPaused;
    this.pauseHeld = true;
    if (g.pauseGalactic) g.pauseGalactic(true);
    else if (!g.lock) g.paused = true;
    g.setUIPause?.('menu', true);
    dlg.enable('IDC_SAVE_GAME', !g.over && !g.setup.benchmark && !g.noSave && !(g.setup.net && g.setup.campaign && !g.galactic));
    const rehost = g.setup.net?.rehost;
    dlg.enable('IDC_LOAD_GAME', !g.setup.net || !!rehost);
    if (rehost) dlg.setText('IDC_LOAD_GAME', () => ownText('Back to Game Setup'));
    dlg.on('IDC_SAVE_GAME', () => this.save());
    dlg.on('IDC_LOAD_GAME', () => (rehost ? this.confirm(ownText('Bring every player back to the game setup?'), () => rehost()) : this.load()));
    dlg.on('IDC_INGAME_OPTIONS', () => this.options());
    dlg.on('IDC_GAME_OPTIONS_QUIT', () => this.confirm(T('TEXT_QUIT_SURE', 'Quit Current Game?'), () => this.quit()));
    dlg.on('IDC_GAME_OPTIONS_RESUME', () => this.pop());
    if (page) {
      dlg.setText('IDC_SWR_MODE_PAGE', page.name);
      dlg.on('IDC_SWR_MODE_PAGE', () => this.modePage(page, dlg));
    }
    // One extra button in the gap above Quit, made from Resume: the battle report once a battle is over, and auto
    // resolve during a Battlefront battle that offers it.
    const extraButton = (id, label, onClick) => {
      const px = (cid, k) => parseFloat(dlg.ctl(cid)?.style[k]) || 0,
        h = px('IDC_GAME_OPTIONS_RESUME', 'height'),
        last = page ? 'IDC_SWR_MODE_PAGE' : 'IDC_INGAME_OPTIONS',
        above = px(last, 'top') + px(last, 'height'),
        below = px('IDC_GAME_OPTIONS_QUIT', 'top'),
        y = below - above >= h + 8 ? (above + below - h) / 2 : px('IDC_GAME_OPTIONS_RESUME', 'top') + h + 8;
      if (!dlg.clone('IDC_GAME_OPTIONS_RESUME', id, null, y)) return;
      dlg.setText(id, label === label.toUpperCase() ? label.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()) : label);
      dlg.on(id, onClick);
    };
    const resolver = !g.over && battlefrontResolver(g);
    if (g.over && g.reopenReport)
      extraButton('IDC_SWR_BATTLE_REPORT', T('TEXT_BATTLE_REPORT', 'Battle Report'), () => {
        this.pop();
        g.reopenReport();
      });
    else if (resolver) {
      const retreatDialog = (await loadDialogs())?.dialogs.get('IDD_RETREAT_DIALOG'),
        key = retreatDialog?.controls.find(c => c.id === 'IDC_AUTORESOLVE')?.text,
        label = (key && (db.text.get(String(key).toUpperCase()) ?? key)) || ownText('Auto Resolve');
      extraButton('IDC_SWR_AUTO_RESOLVE', label, () =>
        this.confirm(ownText('Auto resolve this battle now?'), () => {
          this.pop();
          resolver.autoResolve();
        })
      );
    }
    return true;
  }

  // The page of a mode in the pause menu: the mode's own screen for it, or the one in the Tweaks.
  async modePage(page, dialog) {
    const room = {
      dialog,
      isBattle: true,
      isHost: false,
      isShared: !!(this.game.setup.net || this.game.setup.shooterNet),
      factions: [],
      maps: () => [],
      map: () => null,
      seats: () => [],
      isReady: () => false,
      problem: () => '',
      values: () => battleSettings(this.game.setup, page.modes),
      start: () => this.pop()
    };
    let screen = null;
    for (const id of page.modes) screen ||= await openSetupScreen(id, room);
    if (!screen) this.tweaks(page.name);
  }

  // A mode's script can have something to show first (On_Quit). Who quits again soon after does so, so nobody is
  // kept in a battle.
  quit() {
    const { game } = this,
      now = performance.now(),
      isFirst = now - this.quitAt > QUIT_AGAIN;
    this.quitAt = now;
    if (!game.over && isFirst && game.scripts?.modes?.ask?.('On_Quit')) return this.closeAll();
    toMainMenu();
  }

  async confirm(question, yes) {
    const dlg = await this.push('IDD_DIALOG_BOX_QUIT_CONFIRM');
    if (!dlg) {
      yes();
      return;
    }
    dlg.setText('IDC_CAPTION', question);
    for (const id of ['IDC_USER_TEXT_STRING_1', 'IDC_USER_TEXT_STRING_2', 'IDC_USER_TEXT_STRING_3']) dlg.show(id, false);
    dlg.setText('IDC_DIALOG_BOX_BUTTON_LEFT', T('TEXT_BUTTON_YES', 'Yes'));
    dlg.setText('IDC_DIALOG_BOX_BUTTON_RIGHT', T('TEXT_BUTTON_NO', 'No'));
    dlg.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => {
      this.pop();
      yes();
    });
    dlg.on('IDC_DIALOG_BOX_BUTTON_RIGHT', () => this.pop());
  }

  async notify(text) {
    const dlg = await this.push('IDD_DIALOG_BOX_QUIT_CONFIRM');
    if (!dlg) return;
    dlg.setText('IDC_CAPTION', text);
    for (const id of ['IDC_USER_TEXT_STRING_1', 'IDC_USER_TEXT_STRING_2', 'IDC_USER_TEXT_STRING_3']) dlg.show(id, false);
    dlg.setText('IDC_DIALOG_BOX_BUTTON_LEFT', T('TEXT_BUTTON_OK', 'OK'));
    dlg.show('IDC_DIALOG_BOX_BUTTON_RIGHT', false);
    dlg.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => this.pop());
  }

  // A longer text than notify's, in the wide message box. Returns whether the box could be shown.
  async inform(text) {
    const dlg = await this.push('IDD_DIALOG_BOX');
    if (!dlg) return false;
    dlg.setText('IDC_CAPTION', text);
    for (const id of [
      'IDC_DIALOG_CLOSE_BUTTON',
      'IDC_USER_TEXT_STRING_1',
      'IDC_USER_TEXT_STRING_2',
      'IDC_USER_TEXT_STRING_3',
      'IDC_DIALOG_BOX_BUTTON_LEFT',
      'IDC_DIALOG_BOX_BUTTON_RIGHT'
    ])
      dlg.show(id, false);
    dlg.setText('IDC_DIALOG_BOX_BUTTON_CENTER', T('TEXT_BUTTON_OK', 'OK'));
    dlg.on('IDC_DIALOG_BOX_BUTTON_CENTER', () => this.pop());
    return true;
  }

  async playReplay(replay) {
    const differences = contentDifferences(replay.content, await loadContent());
    if (!differences.length) {
      startReplay(replay);
      return;
    }
    const shown = differences.slice(0, 3).join(', ') + (differences.length > 3 ? ownText(' and {count} more', { count: differences.length - 3 }) : '');
    this.choose(ownText('This replay was recorded with a different setup: {shown}. It will not play back the same. Play it anyway?', { shown }), () => startReplay(replay));
  }

  // yesLabel/noLabel: the two buttons' text; yesWithoutDialog: whether yes still happens when the dialog is missing
  async choose(text, yes, { yesLabel = null, noLabel = null, yesWithoutDialog = true } = {}) {
    const dlg = await this.push('IDD_DIALOG_BOX');
    if (!dlg) {
      if (yesWithoutDialog) yes();
      return;
    }
    dlg.setText('IDC_CAPTION', text);
    for (const id of ['IDC_DIALOG_CLOSE_BUTTON', 'IDC_USER_TEXT_STRING_1', 'IDC_USER_TEXT_STRING_2', 'IDC_USER_TEXT_STRING_3', 'IDC_DIALOG_BOX_BUTTON_CENTER'])
      dlg.show(id, false);
    dlg.setText('IDC_DIALOG_BOX_BUTTON_LEFT', yesLabel || T('TEXT_BUTTON_YES', 'Yes'));
    dlg.setText('IDC_DIALOG_BOX_BUTTON_RIGHT', noLabel || T('TEXT_BUTTON_NO', 'No'));
    dlg.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => {
      this.pop();
      yes();
    });
    dlg.on('IDC_DIALOG_BOX_BUTTON_RIGHT', () => this.pop());
  }

  async ask(caption, lines, yes, no = null) {
    const dlg = await this.push('IDD_DIALOG_BOX_QUIT_CONFIRM');
    if (!dlg) {
      yes();
      return;
    }
    dlg.setText('IDC_CAPTION', caption);
    ['IDC_USER_TEXT_STRING_1', 'IDC_USER_TEXT_STRING_2', 'IDC_USER_TEXT_STRING_3'].forEach((id, i) => {
      if (lines[i]) dlg.setText(id, lines[i]);
      else dlg.show(id, false);
    });
    dlg.setText('IDC_DIALOG_BOX_BUTTON_LEFT', T('TEXT_BUTTON_YES', 'Yes'));
    dlg.setText('IDC_DIALOG_BOX_BUTTON_RIGHT', T('TEXT_BUTTON_NO', 'No'));
    dlg.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => {
      this.pop();
      yes();
    });
    dlg.on('IDC_DIALOG_BOX_BUTTON_RIGHT', () => {
      this.pop();
      if (no) no();
    });
  }

  // A mouse action (a camera drag) takes a mouse button with any modifier keys held; the other actions take keys.
  // `single`: one key by itself, as a mode's flight keys are (flightkeys.js).
  listenKeys(command, current, mouse = false, single = false) {
    return new Promise(async done => {
      const LEFT = 'IDC_DIALOG_BOX_BUTTON_LEFT',
        ADD = 'IDC_DIALOG_BOX_BUTTON_SWR_ADD',
        UNSET = 'IDC_DIALOG_BOX_BUTTON_SWR_UNSET',
        RIGHT = 'IDC_DIALOG_BOX_BUTTON_RIGHT';
      const at = { [LEFT]: 14, [ADD]: 92, [UNSET]: 170, [RIGHT]: 248 };
      const dlg = await this.push('IDD_DIALOG_BOX_QUIT_CONFIRM', {
        extra: [ADD, UNSET].map(id => ({ kind: 'PUSHBUTTON', text: '', id, x: at[id], y: 95, w: 75, h: 24, style: '' })),
        adjust: c => (c.id in at ? { ...c, x: at[c.id], w: 75 } : null)
      });
      if (!dlg) {
        done(null);
        return;
      }
      const held = new Set();
      let mods = [],
        codes = [];
      const combo = () => (codes.length ? comboFrom(mods, codes) : null);
      const paint = () => {
        const c = combo();
        dlg.setText('IDC_USER_TEXT_STRING_2', c ? (single ? flightKeyName(c) : keyName(c)) : '...');
        dlg.enable(LEFT, !!c);
        dlg.enable(ADD, !!c && current.length > 0 && current.length < MAX_KEYS && !current.some(k => sameCombo(k, c)));
      };
      const finish = r => {
        this.listening = false;
        removeEventListener('keydown', down, true);
        removeEventListener('keyup', up, true);
        removeEventListener('blur', lost);
        if (mouse) {
          removeEventListener('mousedown', press, true);
          removeEventListener('mouseup', swallow, true);
          removeEventListener('auxclick', swallow, true);
          removeEventListener('contextmenu', swallow, true);
        }
        this.pop();
        done(r);
      };
      const down = e => {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.code === 'Escape') {
          finish(null);
          return;
        }
        const m = modifierOf(e.code);
        if (e.repeat || m === null) return;
        if (!held.size) {
          mods = [];
          codes = [];
        }
        held.add(e.code);
        if (single) codes = [e.code];
        else if (m) {
          if (!mods.includes(m)) mods.push(m);
        } else if (!mouse && !codes.includes(e.code) && codes.length < 4) codes.push(e.code);
        paint();
      };
      // A left click needs a modifier held, so a plain click still presses the dialog's buttons.
      const press = e => {
        const code = mouseCode(e.button);
        if (!code || (e.button === 0 && !e.ctrlKey && !e.shiftKey && !e.altKey)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        mods = [e.ctrlKey && 'Ctrl', e.shiftKey && 'Shift', e.altKey && 'Alt'].filter(Boolean);
        codes = [code];
        paint();
      };
      const swallow = e => {
        if (e.button === 0 && e.type !== 'contextmenu') return;
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      const up = e => {
        e.preventDefault();
        e.stopImmediatePropagation();
        held.delete(e.code);
      };
      const lost = () => held.clear();
      this.listening = true;
      addEventListener('keydown', down, true);
      addEventListener('keyup', up, true);
      addEventListener('blur', lost);
      if (mouse) {
        addEventListener('mousedown', press, true);
        addEventListener('mouseup', swallow, true);
        addEventListener('auxclick', swallow, true);
        addEventListener('contextmenu', swallow, true);
      }
      dlg.setText('IDC_CAPTION', command);
      dlg.setText(
        'IDC_USER_TEXT_STRING_1',
        () =>
          mouse
            ? ownText('Hold any modifiers and press a mouse button.')
            : single
              ? ownText('Press the key for this command.')
              : ownText('Hold the keys for this command together.')
      );
      dlg.setText('IDC_USER_TEXT_STRING_3', () => ownText('Now: ') + (single && current.length ? current.map(flightKeyName).join(', ') : keyNames(current)));
      dlg.setText(LEFT, () => ownText('Set'));
      dlg.setText(ADD, () => ownText('Add'));
      dlg.setText(UNSET, () => ownText('Unset'));
      dlg.setText(RIGHT, T('TEXT_BUTTON_CANCEL', 'Cancel'));
      dlg.enable(UNSET, current.length > 0);
      dlg.on(LEFT, () => {
        const c = combo();
        if (c) finish({ combo: c, add: false });
      });
      dlg.on(ADD, () => {
        const c = combo();
        if (c) finish({ combo: c, add: true });
      });
      dlg.on(UNSET, () => finish({ combo: null }));
      dlg.on(RIGHT, () => finish(null));
      paint();
    });
  }

  async keyboard(page = 0, work = bindings(), swap = false) {
    const PAGES = [
      'IDD_KEYBOARD_OPTIONS_DIALOG',
      'IDD_KEYBOARD_OPTIONS_DIALOG_2',
      'IDD_KEYBOARD_OPTIONS_DIALOG_3',
      'IDD_KEYBOARD_OPTIONS_DIALOG_4',
      'IDD_KEYBOARD_OPTIONS_DIALOG_5',
      'IDD_KEYBOARD_OPTIONS_DIALOG_4'
    ];
    const TABS = [
      'IDC_KEYBOARD_OPTIONS_1',
      'IDC_KEYBOARD_OPTIONS_2',
      'IDC_KEYBOARD_OPTIONS_3',
      'IDC_KEYBOARD_OPTIONS_4',
      'IDC_KEYBOARD_OPTIONS_5',
      'IDC_KEYBOARD_OPTIONS_SWR'
    ];
    // behind the game's own pages: one for each layout of a mod's modes that players may change (flightkeys.js)
    const modes = await offeredModes(),
      layouts = changeableLayouts(modes),
      layout = layouts[page - PAGES.length];
    layouts.forEach((_, index) => {
      PAGES.push(PAGES[5]);
      TABS.push('IDC_KEYBOARD_OPTIONS_SWR_FLIGHT_' + index);
    });
    const flightRows = layouts.flatMap((layout, index) =>
      layout.actions.map(({ action, text, label, keys, now }, place, all) => {
        const half = Math.ceil(all.length / 2);
        return {
          id: `FLIGHT ${layout.changeAs} ${action}`,
          changes: action,
          page: 6 + index,
          extra: { col: place < half ? 0 : 1, row: place % half },
          label: text,
          unset: label,
          keys,
          now
        };
      })
    );
    for (const { id, now } of flightRows) work[id] ||= now;
    const own = page >= 5,
      rows = (layout ? flightRows : ACTIONS).filter(a => a.page === page),
      nameOf = a => (layout ? a.label : actionName(a.id)),
      namesOf = a => (layout ? work[a.id].map(flightKeyName).join(', ') || a.unset || keyNames([]) : keyNames(work[a.id]));
    const editOf = a => a.edit || 'IDC_EDIT_SWR_' + a.id;
    const placed = rows.filter(a => a.extra);
    const grid = keyboardGrid((await loadDialogs())?.dialogs.get(PAGES[page]));
    const rowCount = Math.max(1, ...placed.map(a => a.extra.row + 1)),
      rowStep = Math.min(23.4375, (grid.lastRowY - grid.firstRowY) / Math.max(1, rowCount - 1)),
      rowY = a => Math.round(grid.firstRowY + rowStep * a.extra.row);
    const extra = [
      {
        kind: 'CONTROL',
        text: '',
        id: TABS[5],
        skin: TABS[0],
        cls: 'Button',
        style: 'BS_AUTORADIOBUTTON | BS_PUSHLIKE',
        x: 246,
        y: 24,
        w: 93,
        h: 18
      },
      // (one tab for all of them, as there is room for one beside the title; a button below turns to the next)
      ...(layouts.length
        ? [
            {
              kind: 'CONTROL',
              text: '',
              id: TABS[layout ? page : 6],
              skin: TABS[0],
              cls: 'Button',
              style: 'BS_AUTORADIOBUTTON | BS_PUSHLIKE',
              x: 142,
              y: 24,
              w: 93,
              h: 18
            }
          ]
        : []),
      ...placed.flatMap(a => [
          { kind: 'LTEXT', text: a.label, id: 'IDC_STATIC_SWR_' + a.id, x: grid.labelX[a.extra.col], y: rowY(a), w: 235, h: 23, style: '' },
          {
            kind: 'EDITTEXT',
            text: '',
            id: editOf(a),
            x: grid.editX[a.extra.col],
            // (a page of many rows has its boxes level with their labels, and tall enough for the name of a key)
            y: layout ? rowY(a) + 1 : rowY(a) - 5,
            w: 108,
            h: layout ? Math.min(19, rowStep - 3) : 15,
            style: 'ES_CENTER | ES_AUTOHSCROLL'
          }
        ])
    ];
    const dlg = swap ? await this.swap(PAGES[page], { extra }) : await this.push(PAGES[page], { extra });
    if (!dlg) return;
    dlg.setText(TABS[5], () => ownText('Other'));
    if (layouts.length) dlg.setText(TABS[layout ? page : 6], () => ownText((layout || layouts[0]).changeAs));
    if (layout && layouts.length > 1) {
      const next = layouts[(page - 5) % layouts.length],
        [left, right] = ['IDC_OK', 'IDC_RESTORE_DEFAULTS'].map(id => dlg.el.querySelector(`[data-id="${id}"]`));
      if (left && right) {
        const between = (Math.min(left.offsetLeft, right.offsetLeft) + left.offsetWidth + right.offsetLeft - right.offsetWidth) / 2;
        this.extra(dlg, 'IDC_RESTORE_DEFAULTS', ownText(next.changeAs), between, null, right.offsetWidth, () =>
          this.keyboard(6 + layouts.indexOf(next), work, true)
        );
      }
    }
    for (const a of rows) if (a.extra) dlg.setText('IDC_STATIC_SWR_' + a.id, () => ownText(a.label));
    const fit = inp => {
      inp.style.fontSize = '';
      const px = parseFloat(getComputedStyle(inp).fontSize);
      for (let k = 0.95; inp.scrollWidth > inp.clientWidth && k >= 0.6; k -= 0.05) inp.style.fontSize = px * k + 'px';
    };
    const show = () => {
      for (const a of rows) {
        const inp = dlg.edit(editOf(a));
        if (inp) {
          inp.value = namesOf(a);
          inp.title = inp.value;
          fit(inp);
        }
      }
    };
    const set = (a, k, from, add) => {
      if (from) work[from.id] = work[from.id].filter(x => !sameCombo(x, k));
      work[a.id] = add ? [...work[a.id].filter(x => !sameCombo(x, k)), k].slice(-MAX_KEYS) : [k];
      show();
    };
    const mine = new Set(rows.map(editOf));
    if (own) {
      // (the tab beside it has the name of the layout)
      dlg.setText('IDC_STATIC_MEDIUM', () => (layout ? ownText('Flight Keys') : ownText('Game Controls')));
      for (const e of dlg.el.querySelectorAll('.dlg-txt[data-id="IDC_STATIC"], .dlg-edit')) if (!mine.has(e.dataset.id)) e.hidden = true;
    }
    for (const c of dlg.def.controls) {
      if (c.kind !== 'EDITTEXT' || mine.has(c.id)) continue;
      dlg.enable(c.id, false);
      const inp = dlg.edit(c.id);
      if (inp) {
        inp.disabled = true;
        inp.value = '';
      }
    }
    for (const a of rows) {
      const inp = dlg.edit(editOf(a));
      if (!inp) continue;
      inp.readOnly = true;
      inp.style.caretColor = 'transparent';
      inp.style.cursor = 'pointer';
      const listen = async () => {
        const r = await this.listenKeys(nameOf(a), work[a.id], isMouseAction(a.id), !!layout);
        if (!r) return;
        if (!r.combo) {
          work[a.id] = [];
          show();
          return;
        }
        const k = r.combo;
        if (!r.add && work[a.id].length === 1 && sameCombo(work[a.id][0], k)) return;
        const own = id => id.startsWith('SHOOTER_');
        const from = (layout ? rows : ACTIONS).find(o => o !== a && own(o.id) === own(a.id) && work[o.id].some(x => sameCombo(x, k)));
        if (!from) {
          set(a, k, null, r.add);
          return;
        }
        const name = layout ? flightKeyName(k) : keyName(k);
        this.ask(
          T('TEXT_KEYBOARD_OPTIONS', 'Keyboard'),
          [
            T('TEXT_KEYBIND_WARNING_0', '##0 is already assigned to the game command ##1.')
              .replace(/##0/g, name)
              .replace(/##1/g, nameOf(from)),
            T('TEXT_KEYBIND_WARNING_1', 'Do you want to re-assign ##0 to game command ##2?')
              .replace(/##0/g, name)
              .replace(/##2/g, nameOf(a))
          ],
          () => set(a, k, from, r.add)
        );
      };
      inp.addEventListener('click', listen);
      inp.addEventListener('keydown', e => {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          listen();
        }
      });
    }
    show();
    dlg.radios(TABS, TABS[page], id => this.keyboard(TABS.indexOf(id), work, true));
    dlg.on('IDC_OK', () => this.pop());
    dlg.on('IDC_APPLY', () => {
      setBindings(work);
      for (const { changeAs } of layouts)
        changeFlightKeys(
          modes,
          changeAs,
          Object.fromEntries(flightRows.filter(a => a.id.startsWith(`FLIGHT ${changeAs} `)).map(a => [a.changes, work[a.id]]))
        );
      this.pop();
    });
    dlg.on('IDC_RESTORE_DEFAULTS', () => {
      Object.assign(work, defaultBindings(), Object.fromEntries(flightRows.map(a => [a.id, a.keys.slice()])));
      show();
    });
  }

  extra(dlg, like, label, x, y, w, fn) {
    const id = `${like}_EXTRA_${String(label).replace(/\W+/g, '_').toUpperCase()}`;
    const button = dlg.clone(like, id, x, y);
    if (!button) return null;
    button.style.width = w + 'px';
    button.classList.remove('off');
    button.hidden = false;
    dlg.setText(id, label);
    button.onclick = fn;
    return button;
  }

  async saveRows() {
    const when = iso => {
      try {
        return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      } catch {
        return '';
      }
    };
    const net = this.game.setup.net,
      type = this.game.setup.type;
    return (await listSaves())
      .filter(s => (net ? s.mp && (!type || s.mp.type === type) : !s.mp))
      .map(s => ({ key: s.id, label: s.name, note: `${(s.summary.factions || []).join(' vs ')}   ${when(s.saved)}`, save: s }));
  }

  async save() {
    const g = this.game,
      dlg = await this.push('IDD_SAVE_GAME_DIALOG');
    if (!dlg) return;
    const name = dlg.edit('IDC_SAVE_GAME_NAME_EDIT');
    name.value = '';
    name.maxLength = 63;
    let list;
    const refresh = async () => {
      list = dlg.list('IDC_SAVE_GAME_LIST', await this.saveRows(), row => {
        name.value = row.label;
        pick();
      });
      pick();
    };
    const pick = () => {
      const on = !!(list && list.selected());
      dlg.enable('IDC_DELETE_GAME_BUTTON', on);
      down.classList.toggle('off', !on);
    };
    const write = async id => {
      if (g.galactic && g.net && !g.net.lock?.campaignStream?.requestSave) {
        g.order({ c: 'save', name: name.value.trim(), slot: id });
        this.pop();
        return;
      }
      let snap;
      try {
        await putSave((snap = await snapshotNow(g, name.value.trim())), id);
      } catch (error) {
        console.error(error);
        g.message(error.message || String(error), 'bad');
        return;
      }
      if (snap.scriptsLost) g.message(SCRIPTS_LOST_WARNING, 'bad');
      else g.message(`${T('TEXT_SAVE_GAME_TITLE', 'Save Game')}: ${name.value.trim()}`, 'good');
      this.pop();
    };
    dlg.on('IDC_SAVE_CANCEL_BUTTON', () => this.pop());
    dlg.on('IDC_SAVE_GAME_BUTTON', () => {
      if (!name.value.trim()) {
        this.notify(T('TEXT_ENTER_SAVE_NAME', 'Please enter a name for your saved game.'));
        return;
      }
      const cur = list && list.selected();
      if (cur && cur.label === name.value.trim()) this.confirm(T('TEXT_SAVE_CONFIRM', 'Overwrite Save Game?'), () => write(cur.key));
      else write(null);
    });
    dlg.on('IDC_DELETE_GAME_BUTTON', () => {
      const cur = list.selected();
      if (cur)
        this.confirm(T('TEXT_DELETE_CONFIRM', 'Delete saved game?'), async () => {
          await deleteSave(cur.key);
          refresh();
        });
    });
    const c = dlg.def.controls.find(x => x.id === 'IDC_SAVE_GAME_LIST');
    const down = this.extra(dlg, 'IDC_SAVE_CANCEL_BUTTON', ownText('Download'), c.x + c.w - 150 * dlg.kx, 38, 150 * dlg.kx, async () => {
      const cur = list.selected();
      const s = cur && (await getSave(cur.key));
      if (s) downloadSave(s);
    });
    await refresh();
    name.focus();
    name.select();
  }

  async load() {
    const dlg = await this.push('IDD_LOAD_GAME_DIALOG');
    if (!dlg) return;
    dlg.show('IDC_CHECK_RECORDINGS', false);
    let list;
    const go = async row => {
      const saved = await getSave(row.key).catch(() => null);
      const differences = contentDifferences(saved?.content, await loadContent());
      if (!differences.length) {
        loadSaved(row.key);
        return;
      }
      const shown = differences.slice(0, 3).join(', ') + (differences.length > 3 ? ownText(' and {count} more', { count: differences.length - 3 }) : '');
      this.choose(ownText('This save was made with a different setup: {shown}. Load it anyway?', { shown }), () => loadSaved(row.key));
    };
    const pick = () => {
      const on = !!(list && list.selected());
      dlg.enable('IDC_LOAD_GAME_BUTTON', on);
      dlg.enable('IDC_DELETE_GAME_BUTTON', on);
      down.classList.toggle('off', !on);
    };
    const refresh = async () => {
      list = dlg.list('IDC_SAVE_GAME_LIST', await this.saveRows(), pick, go);
      pick();
    };
    dlg.on('IDC_LOAD_CANCEL_BUTTON', () => this.pop());
    dlg.on('IDC_LOAD_GAME_BUTTON', () => {
      const cur = list.selected();
      if (cur) go(cur);
    });
    dlg.on('IDC_DELETE_GAME_BUTTON', () => {
      const cur = list.selected();
      if (cur)
        this.confirm(T('TEXT_DELETE_CONFIRM', 'Delete saved game?'), async () => {
          await deleteSave(cur.key);
          refresh();
        });
    });
    const c = dlg.def.controls.find(x => x.id === 'IDC_SAVE_GAME_LIST');
    const down = this.extra(dlg, 'IDC_LOAD_CANCEL_BUTTON', ownText('Download'), c.x + c.w - 150 * dlg.kx, 38, 150 * dlg.kx, async () => {
      const cur = list.selected();
      const s = cur && (await getSave(cur.key));
      if (s) downloadSave(s);
    });
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = `.swrsave,${REPLAY_EXT},.json,application/json`;
    file.hidden = true;
    dlg.el.appendChild(file);
    file.onchange = async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      try {
        const replay = await readReplayFile(f);
        if (replay) {
          this.playReplay(replay);
          return;
        }
        const { id } = await importSaveFile(f);
        await refresh();
        list.select(id);
      } catch (e) {
        this.game.message(e.message, 'bad');
      }
    };
    this.extra(dlg, 'IDC_LOAD_CANCEL_BUTTON', ownText('Import'), c.x + c.w - 310 * dlg.kx, 38, 150 * dlg.kx, () => file.click());
    await refresh();
  }

  async options() {
    const g = this.game,
      def = (await loadDialogs())?.dialogs.get('IDD_IN_GAME_OPTIONS_DIALOG');
    const okC = def && def.controls.find(c => c.id === 'IDC_OK_IN_GAME');
    const above = okC && def.controls.filter(c => /^IDC_IN_GAME_OPTIONS_/.test(c.id) && c.y < okC.y).sort((a, b) => b.y - a.y)[0];
    const ok = okC || { x: 41, y: 275, w: 239, h: 21 },
      step = above ? ok.y - above.y : 43;
    // GC Settings only on the galaxy map: a battle inside a campaign runs as its own game without the galactic flag
    const added = ['IDC_IN_GAME_OPTIONS_TWEAKS', ...(g.galactic && g.galaxy ? ['IDC_IN_GAME_OPTIONS_GC_SETTINGS'] : [])];
    const dlg = await this.push('IDD_IN_GAME_OPTIONS_DIALOG', {
      size: { w: def ? def.w : 321, h: (def ? def.h : 328) + step * added.length },
      extra: added.map((id, i) => ({ kind: 'PUSHBUTTON', text: '', id, x: ok.x, y: ok.y + step * i, w: ok.w, h: ok.h, style: '' })),
      adjust: c => (c.id === 'IDC_OK_IN_GAME' ? { ...c, y: ok.y + step * added.length } : null)
    });
    if (!dlg) return;
    dlg.setText('IDC_IN_GAME_OPTIONS_TWEAKS', () => ownText('Tweaks'));
    dlg.on('IDC_IN_GAME_OPTIONS_TWEAKS', () => this.tweaks());
    if (dlg.ctl('IDC_IN_GAME_OPTIONS_GC_SETTINGS')) {
      dlg.setText('IDC_IN_GAME_OPTIONS_GC_SETTINGS', () => ownText('GC Settings'));
      dlg.on('IDC_IN_GAME_OPTIONS_GC_SETTINGS', () => this.gcSettings());
    }
    dlg.on('IDC_IN_GAME_OPTIONS_AUDIO', () => this.audio());
    dlg.on('IDC_IN_GAME_OPTIONS_VIDEO', () => this.video());
    dlg.on('IDC_IN_GAME_OPTIONS_GAMEPLAY', () => this.gameplay());
    dlg.enable('IDC_IN_GAME_OPTIONS_NETWORK', false);
    dlg.on('IDC_IN_GAME_OPTIONS_KEYBOARD', () => this.keyboard());
    dlg.on('IDC_OK_IN_GAME', () => this.pop());
  }

  // Pop caps for the land and space battles of a running galactic conquest. In multiplayer only the host can change
  // them; the change goes out as an order so every peer sets up its battles alike.
  async gcSettings() {
    const g = this.game,
      galaxy = g.galaxy;
    if (!g.galactic || !galaxy) return;
    // built on the in-game options dialog, measured from whatever version the game or mod ships: its width, its OK
    // button and its title (the stock one has its own title control, some mods only a full-width banner)
    const def = (await loadDialogs())?.dialogs.get('IDD_IN_GAME_OPTIONS_DIALOG'),
      base = def?.w || 321,
      first = def?.controls.filter(c => /^IDC_IN_GAME_OPTIONS_/.test(c.id)).sort((a, b) => a.y - b.y)[0],
      title =
        def?.controls.find(c => c.id === 'IDC_STATIC_IN_GAME_OPTIONS') ||
        def?.controls.filter(c => /^(LTEXT|CTEXT|RTEXT)$/.test(c.kind) && (!first || c.y < first.y)).sort((a, b) => a.y - b.y)[0];
    const W = 520,
      top = Math.max(56, title ? title.y + title.h + 14 : 56),
      row = 34,
      back = top + row * 6 + 24,
      shift = (W - base) / 2,
      wide = title && title.x <= 2 && title.x + title.w >= base - 2;
    const ids = ['IDC_SWR_LAND_POP_CAP', 'IDC_SWR_SPACE_POP_CAP'];
    const dlg = await this.push('IDD_IN_GAME_OPTIONS_DIALOG', {
      size: { w: W, h: back + 53 },
      extra: ids.flatMap((id, i) => [
        { kind: 'LTEXT', text: '', id: id + '_TEXT', x: 24, y: top + row * i + 4, w: 170, h: 20, style: '' },
        { kind: 'CONTROL', text: '', id, cls: 'msctls_trackbar32', style: 'TBS_HORZ', x: 200, y: top + row * i + 2, w: W - 330, h: 20 },
        { kind: 'LTEXT', text: '', id: id + '_VALUE', x: W - 120, y: top + row * i + 4, w: 96, h: 20, style: '' }
      ]).concat(battleRows(W, top + row * 2, row)),
      adjust: c =>
        c.id === 'IDC_OK_IN_GAME'
          ? { ...c, x: c.x + shift, y: back }
          : c === title
            ? wide
              ? { ...c, w: W }
              : { ...c, kind: 'LTEXT', x: 24 }
            : c.id.startsWith('IDC_SWR_BATTLE_') || ids.some(id => c.id.startsWith(id))
              ? null
              : { ...c, x: c.x + shift }
    });
    if (!dlg) return;
    if (title) dlg.setText(title.id, () => ownText('GC Settings'));
    // everything else the dialog carries (the stock option buttons, or a mod's extras) stays out of the way
    for (const c of def?.controls || []) if (c !== title && c.id !== 'IDC_OK_IN_GAME' && c.kind !== 'GROUPBOX' && !/^IDC_STATIC$/.test(c.id)) dlg.show(c.id, false);
    const mayChange = !g.net || !!g.net.host;
    const st = { landPopCap: galaxy.landPopCap || 0, spacePopCap: galaxy.spacePopCap || 0 };
    st.battleModes = galaxy.battleModes;
    battleChecks(dlg, st, modes => g.order({ c: 'battleModes', modes, craftScale: localCraftScale() }), mayChange);
    let sent = { ...st },
      timer = 0;
    // one order per settled value, not one per step of a drag
    const send = () => {
      clearTimeout(timer);
      if (st.landPopCap === sent.landPopCap && st.spacePopCap === sent.spacePopCap) return;
      sent = { ...st };
      g.order({ c: 'popcaps', land: st.landPopCap, space: st.spacePopCap });
    };
    popCapSliders(dlg, st, {
      mark: () => {
        clearTimeout(timer);
        timer = setTimeout(send, 300);
      },
      enabled: mayChange
    });
    const tip = mayChange
      ? ownText("Most units each side may field in this campaign's battles. Default keeps the game's own limits.")
      : ownText('Only the host can change these.');
    for (const id of ids) for (const part of [id + '_TEXT', id]) dlg.ctl(part) && (dlg.ctl(part).title = tip);
    dlg.on('IDC_OK_IN_GAME', () => {
      if (mayChange) send();
      this.pop();
    });
  }

  // What every button of the controller does in each part of the game. A click on a button gives that row another one.
  async padButtons() {
    const width = 765,
      perColumn = BUTTON_COUNT / 2,
      tabWidth = 117,
      tabs = PAD_LAYOUTS.map((layout, index) => ({ layout, id: 'IDC_PAD_TAB_' + index, x: 26 + index * (tabWidth + 2) })),
      places = Array.from({ length: BUTTON_COUNT }, (_, index) => ({ id: 'IDC_PAD_ROW_' + index, x: index < perColumn ? 26 : 392, y: 104 + (index % perColumn) * 36 }));
    const extra = [
      ...tabs.map(({ id, x }) => ({ kind: 'PUSHBUTTON', id, x, y: 50, w: tabWidth, h: 23 })),
      { kind: 'CTEXT', id: 'IDC_PAD_STICKS', x: 26, y: 81, w: 713, h: 20 },
      ...places.flatMap(({ id, x, y }) => [
        { kind: 'LTEXT', id: id + '_LABEL', x, y, w: 222, h: 17 },
        { kind: 'LTEXT', id: id + '_SECOND', x: x + 10, y: y + 16, w: 212, h: 17 },
        { kind: 'PUSHBUTTON', id, x: x + 226, y: y + 4, w: 121, h: 23 }
      ]),
      { kind: 'PUSHBUTTON', id: 'IDC_PAD_RESET', x: 26, y: 407, w: 170, h: 24 },
      { kind: 'PUSHBUTTON', id: 'IDC_PAD_RESET_ALL', x: 569, y: 407, w: 170, h: 24 }
    ];
    const dialog = await this.push('IDD_IN_GAME_OPTIONS_DIALOG', {
      size: { w: width, h: 458 },
      extra,
      adjust: control => {
        if (control.id === 'IDC_OK_IN_GAME') return { ...control, x: (width - control.w) / 2, y: 407 };
        if (control.id === 'IDC_STATIC_IN_GAME_OPTIONS') return { ...control, kind: 'CTEXT', x: 24, w: width - 48 };
      }
    });
    if (!dialog) return;
    dialog.setText('IDC_STATIC_IN_GAME_OPTIONS', () => ownText('Controller Buttons'));
    for (const option of ['AUDIO', 'VIDEO', 'NETWORK', 'KEYBOARD', 'GAMEPLAY']) dialog.show('IDC_IN_GAME_OPTIONS_' + option, false);
    let { layout } = tabs[0];
    const show = () => {
      for (const tab of tabs) {
        const isOpen = tab.layout === layout;
        dialog.ctl(tab.id).setAttribute('aria-pressed', String(isOpen));
        dialog.setText(tab.id, () => ownText(tab.layout.name), isOpen ? '#19160c' : null);
      }
      dialog.setText('IDC_PAD_STICKS', () => padText(layout.id, layout.sticks));
      places.forEach(({ id }, index) => {
        const [usual, does, second] = layout.rows[index] || [];
        for (const part of ['', '_LABEL', '_SECOND']) dialog.show(id + part, !!does);
        if (!does) return;
        dialog.setText(id + '_LABEL', () => padText(layout.id, does));
        dialog.setText(id + '_SECOND', () => (second ? padText(layout.id, second) : ''), '#8fa3b5');
        dialog.setText(id, () => padKey(layout.id, usual), padLayout(layout.id)[usual] === usual ? null : '#ffd76a');
      });
    };
    for (const tab of tabs)
      dialog.on(tab.id, () => {
        layout = tab.layout;
        show();
      });
    places.forEach(({ id }, index) =>
      dialog.on(id, async () => {
        const [usual, does] = layout.rows[index],
          pressed = await this.pickPadButton(padText(layout.id, does));
        if (pressed === undefined) return;
        assignPadButton(layout.id, usual, pressed);
        show();
      })
    );
    dialog.setText('IDC_PAD_RESET', () => ownText('Reset This Page'));
    dialog.on('IDC_PAD_RESET', () => {
      resetPadLayout(layout.id);
      show();
    });
    dialog.setText('IDC_PAD_RESET_ALL', () => ownText('Reset All Buttons'));
    dialog.on('IDC_PAD_RESET_ALL', () => {
      resetPadLayout();
      show();
    });
    dialog.on('IDC_OK_IN_GAME', () => this.pop());
    show();
  }

  // The button the player presses on the controller or clicks here, or undefined when nothing changes.
  async pickPadButton(title) {
    const width = 560,
      perRow = 4,
      idOf = button => 'IDC_PAD_PICK_' + button,
      buttons = Array.from({ length: BUTTON_COUNT }, (_, button) => button);
    const dialog = await this.push('IDD_IN_GAME_OPTIONS_DIALOG', {
      size: { w: width, h: 262 },
      extra: [
        { kind: 'CTEXT', id: 'IDC_PAD_PICK_HINT', x: 24, y: 50, w: width - 48, h: 36 },
        ...buttons.map(button => ({ kind: 'PUSHBUTTON', id: idOf(button), x: 24 + (button % perRow) * 129, y: 92 + Math.floor(button / perRow) * 28, w: 125, h: 23 }))
      ],
      adjust: control => {
        if (control.id === 'IDC_OK_IN_GAME') return { ...control, x: (width - control.w) / 2, y: 214 };
        if (control.id === 'IDC_STATIC_IN_GAME_OPTIONS') return { ...control, kind: 'CTEXT', x: 24, w: width - 48 };
      }
    });
    if (!dialog) return undefined;
    return new Promise(resolve => {
      let stop = null;
      const finish = button => {
        resolve(button);
        stop();
        if (this.stack[this.stack.length - 1] === dialog) this.pop();
      };
      dialog.setText('IDC_STATIC_IN_GAME_OPTIONS', title);
      dialog.setText('IDC_PAD_PICK_HINT', () => ownText('Press a button on the controller, or click one here.'));
      for (const option of ['AUDIO', 'VIDEO', 'NETWORK', 'KEYBOARD', 'GAMEPLAY']) dialog.show('IDC_IN_GAME_OPTIONS_' + option, false);
      for (const button of buttons) {
        dialog.setText(idOf(button), () => buttonName(button));
        dialog.on(idOf(button), () => finish(button));
      }
      dialog.setText('IDC_OK_IN_GAME', T('TEXT_BUTTON_CANCEL', 'Cancel'));
      dialog.on('IDC_OK_IN_GAME', () => finish(undefined));
      stop = listenForPadButton(finish);
      const { close } = dialog;
      dialog.close = (...details) => {
        stop();
        resolve(undefined);
        return close.apply(dialog, details);
      };
    });
  }

  // Which axis or button of the player's flight stick, throttle and pedals does what. A click on a row waits for the
  // control to be moved.
  async flightStick() {
    const rows = [
      ...FLIGHT_AXES.map(([action, label]) => ({ kind: 'axes', action, label: ownText(label) })),
      ...FLIGHT_STICK_BUTTONS.map(action => ({ kind: 'buttons', action, label: action === 'Wing_Switch' ? ownText('Wingmen: cover / attack') : ownText(FLIGHT_ACTIONS[action][1]) }))
    ];
    const perColumn = Math.ceil(rows.length / 2),
      rowHeight = 24;
    rows.forEach((row, index) => {
      row.id = 'IDC_FLIGHT_' + row.action;
      row.x = index < perColumn ? 26 : 392;
      row.y = 78 + (index % perColumn) * rowHeight;
    });
    const width = 765,
      extra = [{ kind: 'CTEXT', id: 'IDC_FLIGHT_FOUND', x: 26, y: 50, w: 713, h: 20 }];
    for (const { id, x, y, kind } of rows) {
      const isAxis = kind === 'axes';
      extra.push({ kind: 'LTEXT', id: id + '_LABEL', x, y: y + 3, w: isAxis ? 118 : 208, h: 20 }, { kind: 'PUSHBUTTON', id, x: x + (isAxis ? 120 : 210), y, w: isAxis ? 112 : 137, h: 21 });
      if (isAxis) extra.push({ kind: 'PUSHBUTTON', id: id + '_INVERT', x: x + 235, y, w: 112, h: 21 });
    }
    extra.push({ kind: 'PUSHBUTTON', id: 'IDC_FLIGHT_RESET', x: 26, y: 407, w: 150, h: 24 });
    const dialog = await this.push('IDD_IN_GAME_OPTIONS_DIALOG', {
      size: { w: width, h: 458 },
      extra,
      adjust: control => {
        if (control.id === 'IDC_OK_IN_GAME') return { ...control, x: (width - control.w) / 2, y: 407 };
        if (control.id === 'IDC_STATIC_IN_GAME_OPTIONS') return { ...control, kind: 'CTEXT', x: 24, w: width - 48 };
      }
    });
    if (!dialog) return;
    dialog.setText('IDC_STATIC_IN_GAME_OPTIONS', () => ownText('Flight Stick'));
    for (const option of ['AUDIO', 'VIDEO', 'NETWORK', 'KEYBOARD', 'GAMEPLAY']) dialog.show('IDC_IN_GAME_OPTIONS_' + option, false);
    const show = () => {
      const layout = flightLayout(),
        found = flightDeviceNames().map((name, index) => `${index + 1}: ${name}`);
      dialog.setText('IDC_FLIGHT_FOUND', () => found.length ? ownText('Connected: ') + found.join(', ') : ownText('No flight stick seen yet. Connect it and press one of its buttons.'));
      for (const { id, kind, action, label } of rows) {
        const control = layout[kind][action];
        dialog.setText(id + '_LABEL', label);
        dialog.setText(id, controlName(control, true));
        dialog.ctl(id).title = controlName(control);
        if (kind === 'axes') dialog.setText(id + '_INVERT', () => control?.isInverted ? ownText('Inverted') : ownText('Normal'));
      }
    };
    for (const { id, kind, action, label } of rows) {
      dialog.on(id, async () => {
        const control = await this.listenFlightControl(kind, label);
        if (control === undefined) return;
        assignControl(kind, action, control);
        show();
      });
      if (kind === 'axes')
        dialog.on(id + '_INVERT', () => {
          invertAxis(action);
          show();
        });
    }
    dialog.setText('IDC_FLIGHT_RESET', () => ownText('Usual Layout'));
    dialog.on('IDC_FLIGHT_RESET', () => {
      resetFlightLayout();
      show();
    });
    dialog.on('IDC_OK_IN_GAME', () => this.pop());
    show();
    addEventListener('gamepadconnected', show);
    addEventListener('gamepaddisconnected', show);
    const { close } = dialog;
    dialog.close = (...details) => {
      removeEventListener('gamepadconnected', show);
      removeEventListener('gamepaddisconnected', show);
      return close.apply(dialog, details);
    };
  }

  // The control the player moves, null to unset it, or undefined when nothing changes.
  async listenFlightControl(kind, label) {
    const dialog = await this.push('IDD_DIALOG_BOX_QUIT_CONFIRM');
    if (!dialog) return undefined;
    return new Promise(resolve => {
      let stop = null;
      const finish = control => {
        stop();
        if (this.stack[this.stack.length - 1] === dialog) this.pop();
        resolve(control);
      };
      dialog.setText('IDC_CAPTION', label);
      dialog.setText('IDC_USER_TEXT_STRING_1', () => kind === 'axes' ? ownText('Move the stick, lever or pedal all the way.') : ownText('Press the button or push the hat.'));
      for (const id of ['IDC_USER_TEXT_STRING_2', 'IDC_USER_TEXT_STRING_3']) dialog.show(id, false);
      dialog.setText('IDC_DIALOG_BOX_BUTTON_LEFT', () => ownText('Unset'));
      dialog.setText('IDC_DIALOG_BOX_BUTTON_RIGHT', T('TEXT_BUTTON_CANCEL', 'Cancel'));
      stop = listenForControl(kind, finish);
      dialog.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => finish(null));
      dialog.on('IDC_DIALOG_BOX_BUTTON_RIGHT', () => finish(undefined));
      const { close } = dialog;
      dialog.close = (...details) => {
        stop();
        return close.apply(dialog, details);
      };
    });
  }

  // first: the name of the page to begin with
  async tweaks(first) {
    const pages = (await Promise.all([...TWEAK_PAGES, ...(await modeTweakPages().catch(() => []))].map(withChoices))).map(tweakPage);
    const extra = [{ kind: 'GROUPBOX', id: 'IDC_TWEAK_PANEL', x: 245, y: 45, w: 495, h: 348 }];
    let y = 54;
    const list = [];
    for (const page of pages) {
      if (page.section) {
        list.push({ id: page.button + '_TITLE', y: y + 7, h: 22 });
        extra.push({ kind: 'CTEXT', id: page.button + '_TITLE', text: page.section, x: 26, y: y + 7, w: 200, h: 22 });
        y += 31;
      }
      list.push({ id: page.button, y, h: 23 });
      extra.push({ kind: 'PUSHBUTTON', id: page.button, x: 26, y, w: 200, h: 23 }, ...page.controls, scrollBar(page.scroll, 722, 58, 330));
      y += 28;
    }
    extra.push(scrollBar('IDC_TWEAK_SCROLL_LIST', 229, 54, 339));
    const width = 765;
    const dialog = await this.push('IDD_IN_GAME_OPTIONS_DIALOG', {
      size: { w: width, h: 458 },
      extra,
      adjust: control => {
        if (control.id === 'IDC_OK_IN_GAME') return { ...control, x: (width - control.w) / 2, y: 407 };
        if (control.id === 'IDC_STATIC_IN_GAME_OPTIONS') return { ...control, kind: 'CTEXT', x: 24, w: width - 48 };
      }
    });
    if (!dialog) return;
    dialog.setText('IDC_STATIC_IN_GAME_OPTIONS', () => ownText('Tweaks'));
    for (const option of ['AUDIO', 'VIDEO', 'NETWORK', 'KEYBOARD', 'GAMEPLAY']) dialog.show('IDC_IN_GAME_OPTIONS_' + option, false);
    dialog.ctl('IDC_TWEAK_PANEL').style.backgroundColor = 'rgba(0, 0, 0, 0.44)';
    const highlight = '#ffda66';
    for (const control of extra) {
      if (control.text) dialog.setText(control.id, () => ownText(control.text).toUpperCase(), highlight);
      if (control.note) dialog.setText(control.id, () => ownText(control.note));
    }
    let current = pages[0];
    const select = selected => {
      current = selected;
      for (const page of pages) {
        const active = page === selected;
        dialog.ctl(page.button).setAttribute('aria-pressed', String(active));
        dialog.setText(page.button, () => ownText(page.name), active ? '#19160c' : null);
        for (const control of page.controls) dialog.show(control.id, active);
        dialog.show(page.scroll, active && page.scrolls);
      }
    };
    for (const page of pages) {
      const button = dialog.ctl(page.button);
      button.setAttribute('role', 'button');
      button.tabIndex = 0;
      button.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        button.click();
      });
      dialog.on(page.button, () => select(page));
      for (const setting of page.settings) {
        bindTweak(dialog, setting, this.game?.modeDisplay?.values);
        if (!setting.opens) continue;
        dialog.setText(setting.id, () => ownText(setting.label));
        dialog.on(setting.id, () => this[setting.opens]());
      }
      page.scrolls = scrollRows(dialog, page.scroll, page.controls, tweakPanel, () => current === page);
    }
    select(pages.find(page => page.name === first) || pages[0]);
    scrollRows(dialog, 'IDC_TWEAK_SCROLL_LIST', list, tweakList);
    dialog.on('IDC_OK_IN_GAME', () => this.pop());
  }

  async audio() {
    const A = this.game.audio,
      dlg = await this.push('IDD_AUDIO_OPTIONS_DIALOG');
    if (!dlg) return;
    const was = { master: A.masterVolume, sfx: A.sfxVolume, voice: A.voiceVolume, music: A.musicVolume };
    const storeMaster = () => {
      try {
        localStorage.setItem('swr-master', String(A.masterVolume));
      } catch {}
    };
    const show = () => {
      dlg.slider('IDC_SLIDER_MASTER_VOLUME', A.masterVolume, v => A.setMasterVolume(v));
      dlg.slider('IDC_SLIDER_SOUND_EFFECTS_VOLUME', A.sfxVolume, v => setInput('sfxVol', v));
      dlg.slider('IDC_SLIDER_DIALOG_VOLUME', A.voiceVolume, v => setInput('voiceVol', v));
      dlg.slider('IDC_SLIDER_MUSIC_VOLUME', A.musicVolume, v => setInput('musicVol', v));
    };
    show();
    const wasHeadphones = A.headphones;
    const technology = dlg.combo(
      'IDC_AUDIO_3D_TECHNOLOGY_COMBOBOX',
      [
        { value: 'headphones', label: ownText('Headphones (3D)') },
        { value: 'speakers', label: ownText('Speakers') }
      ],
      A.headphones ? 'headphones' : 'speakers',
      value => A.setHeadphones(value === 'headphones')
    );
    dlg.show('IDC_TEXT_AUDIO_3D_TECHNOLOGY', !!technology);
    dlg.show('IDC_AUDIO_3D_TECHNOLOGY_COMBOBOX', !!technology);
    dlg.check('IDC_USE_MOVIE_SUBTITLES', movieSubtitles(), on => setMovieSubtitles(on));
    const put = v => {
      A.setMasterVolume(v.master);
      setInput('sfxVol', v.sfx);
      setInput('voiceVol', v.voice);
      setInput('musicVol', v.music);
    };
    dlg.on('IDC_OK', () => {
      storeMaster();
      this.pop();
    });
    dlg.on('IDC_CANCEL', () => {
      put(was);
      A.setHeadphones(wasHeadphones);
      this.pop();
    });
    dlg.on('IDC_RESTORE_DEFAULT', () => {
      put({ master: 1, sfx: 0.7, voice: 0.9, music: 0.45 });
      A.setHeadphones(true);
      technology?.set?.('headphones');
      show();
    });
  }

  async video() {
    const videoDialog = (await loadDialogs())?.dialogs.get('IDD_VIDEO_OPTIONS_DIALOG'),
      controls = videoDialog?.controls,
      win = controls?.find(c => c.id === 'IDC_WINDOWED_MODE'),
      wide = controls?.find(c => c.id === 'IDC_WIDESCREEN'),
      vsync = inApp() ? await appVsync() : null;
    // the desktop app's VSync sits under Widescreen, as Capture the mouse sits under Windowed Mode
    const extra = [
      ...(win ? [checkBox('IDC_FULLSCREEN_MOUSE_CAPTURE', win.x, win.y + 22, win.w + 40, win.h)] : []),
      ...(win ? [checkBox('IDC_RAW_MOUSE_INPUT', win.x, win.y + 44, win.w + 40, win.h)] : []),
      ...(vsync && wide ? [checkBox('IDC_APP_VSYNC', wide.x, wide.y + 22, wide.w, wide.h)] : [])
    ];
    const buttons = controls?.filter(control => ['IDC_OK', 'IDC_APPLY', 'IDC_CANCEL'].includes(control.id)) || [];
    const gap = win ? Math.max(0, win.y + 44 + win.h + 16 - Math.min(...buttons.map(button => button.y))) : 0;
    const dlg = await this.push('IDD_VIDEO_OPTIONS_DIALOG', {
      extra,
      size: gap ? { h: videoDialog.h + gap } : null,
      adjust: control => gap && buttons.includes(control) ? { ...control, y: control.y + gap } : null
    });
    if (!dlg) return;
    if (vsync && wide) this.appVsyncBox(dlg, vsync);
    const was = { ...gfx },
      wasCapture = fullscreenCapture(),
      wasRawInput = rawMouseInput(),
      wasHardware = hardwareMouse();
    dlg.setText('IDC_RAW_MOUSE_INPUT', () => ownText('Raw Mouse Input'));
    const rawInputBox = dlg.ctl('IDC_RAW_MOUSE_INPUT');
    if (rawInputBox) rawInputBox.title = ownText('Use mouse movement without system acceleration in all modes, including direct control, where supported. Applies on the next mouse capture.');
    dlg.setText('IDC_FULLSCREEN_MOUSE_CAPTURE', () => ownText('Capture the mouse'));
    const captureBox = dlg.ctl('IDC_FULLSCREEN_MOUSE_CAPTURE');
    if (captureBox) captureBox.title = ownText(FULLSCREEN_MOUSE_TIP);
    const hardwareBox = dlg.ctl('IDC_HARDWARE_MOUSE');
    if (hardwareBox) hardwareBox.title = ownText(HARDWARE_MOUSE_TIP);
    dlg.setText('IDC_VSYNC_ENABLED', () => ownText('Limit frame rate to 60 fps'));
    const capBox = dlg.ctl('IDC_VSYNC_ENABLED');
    if (capBox) capBox.title = ownText(FRAME_CAP_TIP);
    const apply = () => {
      storeGfx();
      if (window.applyGraphics) window.applyGraphics(window.game && window.game.renderer);
    };
    const levels = await presets();
    const dpr = Math.min(devicePixelRatio, 2),
      scales = [1, 0.85, 0.75, 0.66, 0.5];
    let res = null,
      sized = null,
      filling = 0;
    const fill = async () => {
      const n = ++filling,
        list = !fullscreen() ? await windowSizes() : null;
      if (n !== filling || !dlg.veil.isConnected) return;
      sized = list;
      res = sized
        ? dlg.list(
            'IDC_RESOLUTION_LIST',
            sized.list.map(([w, h]) => ({ key: w + 'x' + h, label: w + ' x ' + h, note: '' })),
            row => {
              if (fullscreen()) return;
              const [w, h] = row.key.split('x').map(Number);
              pickWindowSize(w, h).then(() => window.applyGraphics && window.applyGraphics(window.game && window.game.renderer));
            }
          )
        : dlg.list(
            'IDC_RESOLUTION_LIST',
            scales.map(k => ({
              key: k,
              label: Math.round(innerWidth * dpr * k) + ' x ' + Math.round(innerHeight * dpr * k),
              note: Math.round(k * 100) + '%'
            })),
            row => {
              if (gfx.scale !== row.key) {
                gfx.scale = row.key;
                apply();
              }
            }
          );
      if (res && sized) res.select(sized.now[0] + 'x' + sized.now[1]);
      else if (res) res.select(scales.reduce((best, k) => (Math.abs(k - gfx.scale) < Math.abs(best - gfx.scale) ? k : best), 1));
    };
    await fill();
    const refill = () => {
      if (!dlg.veil.isConnected) return document.removeEventListener('fullscreenchange', refill);
      setTimeout(fill, 250);
    };
    document.addEventListener('fullscreenchange', refill);
    const show = () => {
      const aaSteps = SUPERSAMPLE_STEPS.length;
      const aaStep = gfx.aa === false ? 0 : 1 + Math.max(0, SUPERSAMPLE_STEPS.indexOf(supersampling()));
      dlg.slider(
        'IDC_ANTI_ALIAS_SLIDER',
        aaStep / aaSteps,
        v => {
          const step = Math.round(v * aaSteps);
          const on = step > 0,
            supersample = SUPERSAMPLE_STEPS[Math.max(0, step - 1)];
          if (on === (gfx.aa !== false) && supersample === gfx.supersample) return;
          gfx.aa = on;
          gfx.supersample = supersample;
          apply();
        },
        aaSteps + 1
      );
      dlg.slider('IDC_GAMMA_SLIDER', gfx.gamma, v => {
        gfx.gamma = v;
        apply();
      });
      if (levels.length > 1)
        dlg.slider('IDC_DETAIL_LEVEL_SLIDER', gfx.level >= 0 ? gfx.level / (levels.length - 1) : 1, v => {
          const i = Math.round(v * (levels.length - 1));
          if (i === gfx.level) return;
          Object.assign(gfx, levels[i], { level: i });
          apply();
        });
      dlg.check('IDC_FULLSCREEN_MOUSE_CAPTURE', fullscreenCapture(), setFullscreenCapture);
      dlg.check('IDC_RAW_MOUSE_INPUT', rawMouseInput(), setRawMouseInput);
      dlg.check('IDC_HARDWARE_MOUSE', hardwareMouse(), setHardwareMouse);
      dlg.check('IDC_VSYNC_ENABLED', frameCap() > 0, on => {
        gfx.fpsCap = on ? 60 : 0;
        apply();
      });
      dlg.check('IDC_WINDOWED_MODE', !fullscreen(), on => {
        try {
          if (on) exitFullscreen();
          else enterFullscreen();
        } catch {}
      });
    };
    show();
    if (levels.length < 2) dlg.enable('IDC_DETAIL_LEVEL_SLIDER', false);
    for (const id of ['IDC_WIDESCREEN', 'IDC_AUTO_DETECT']) dlg.enable(id, false);
    dlg.show('IDC_DEVICE_DESC_STATIC', false);
    dlg.on('IDC_ADVANCED', () => this.videoAdvanced());
    dlg.on('IDC_OK', () => this.pop());
    dlg.on('IDC_APPLY', () => {});
    dlg.on('IDC_CANCEL', () => {
      Object.assign(gfx, was);
      apply();
      if (fullscreenCapture() !== wasCapture) setFullscreenCapture(wasCapture);
      if (rawMouseInput() !== wasRawInput) setRawMouseInput(wasRawInput);
      if (hardwareMouse() !== wasHardware) setHardwareMouse(wasHardware);
      this.pop();
    });
  }

  // The desktop app's VSync box: saved at once, used from the next start of the app, which it offers to do now.
  appVsyncBox(dlg, vsync) {
    const label = saved => (saved === vsync.running ? 'VSync' : ownText('VSync (after a restart)'));
    dlg.setText('IDC_APP_VSYNC', label(vsync.vsync));
    const box = dlg.ctl('IDC_APP_VSYNC');
    if (box) box.title = ownText(APP_VSYNC_TIP);
    dlg.check('IDC_APP_VSYNC', vsync.vsync, async on => {
      const saved = await setAppVsync(on);
      if (!saved) return;
      vsync.vsync = saved.vsync;
      dlg.setText('IDC_APP_VSYNC', label(saved.vsync));
      if (saved.vsync === saved.running) return;
      this.choose(
        ownText('VSync changes when the app restarts. Restart now? A battle or galaxy in progress ends without being saved.'),
        restartApp,
        { yesLabel: ownText('Restart now'), noLabel: ownText('Later'), yesWithoutDialog: false }
      );
    });
  }

  async videoAdvanced() {
    const def = (await loadDialogs())?.dialogs.get('IDD_ADVANCED_VIDEO_OPTIONS_DIALOG'),
      row = def?.controls.find(c => c.id === 'IDC_SHADOW_DETAIL'),
      bar = def?.controls.find(c => c.id === 'IDC_SHADOW_DETAIL_SLIDER'),
      ends = def?.controls.filter(c => c.kind === 'LTEXT' && c.id === 'IDC_STATIC' && c.y === row?.y),
      buttons = def ? Math.min(...def.controls.filter(c => /PUSHBUTTON$/.test(c.kind) && c.id !== 'IDC_AUTO_DETECT').map(c => c.y)) : 0,
      title = def?.controls.find(c => c.id === 'IDC_STATIC_MEDIUM'),
      gap = row && bar ? 30 : 0,
      at = row && bar ? Math.min(row.y, bar.y) + gap : 0,
      moved = y => (gap && y >= at && y < buttons ? y + gap : y);
    const dlg = await this.push(
      'IDD_ADVANCED_VIDEO_OPTIONS_DIALOG',
      gap
        ? {
            extra: [
              { ...row, id: 'IDC_SHADOW_RANGE', text: '', fontOf: row.id, y: row.y + gap, placed: true },
              { ...bar, id: 'IDC_SHADOW_RANGE_SLIDER', fontOf: bar.id, y: bar.y + gap, placed: true },
              ...ends.map(c => ({ ...c, y: c.y + gap, placed: true }))
            ],
            adjust: c => (!c.placed && moved(c.y) !== c.y ? { ...c, y: moved(c.y) } : null),
            scroll: { top: title ? title.y + title.h + 20 : 40, bottom: buttons - 8 }
          }
        : undefined
    );
    if (!dlg) return;
    if (gap) dlg.setText('IDC_SHADOW_RANGE', () => ownText('Shadow Distance'));
    const was = { ...gfx };
    const apply = () => {
      storeGfx();
      if (window.applyGraphics) window.applyGraphics(window.game && window.game.renderer);
    };
    const checks = { IDC_SOFT_SHADOWS: 'shadows', IDC_BLOOM: 'bloom', IDC_HEAT_DISTORTIONS: 'heat' };
    const step = (id, key, max, flip = false) =>
      dlg.slider(id, flip ? 1 - gfx[key] / max : gfx[key] / max, v => {
        const n = Math.round((flip ? 1 - v : v) * max);
        if (n !== gfx[key]) {
          gfx[key] = n;
          apply();
        }
      });
    const heat = dlg.def.controls.find(c => c.id === 'IDC_HEAT_DISTORTIONS'),
      bloom = dlg.def.controls.find(c => c.id === 'IDC_BLOOM');
    const shadowsBox = dlg.def.controls.find(c => c.id === 'IDC_SOFT_SHADOWS'),
      detect = dlg.def.controls.find(c => c.id === 'IDC_AUTO_DETECT'),
      below = moved(heat.y) + (heat.y - bloom.y);
    const extra = (id, label, x, y, flip) => {
      const c = dlg.clone('IDC_HEAT_DISTORTIONS', id, x, y);
      if (!c) return null;
      dlg.setText(id, label);
      c.onclick = () => {
        flip();
        show();
      };
      return c;
    };
    const flare = extra('IDC_LENS_FLARE', () => ownText('Lens Flare'), null, below, () => {
      gfx.flare = !gfx.flare;
      apply();
    });
    const soft = extra('IDC_SOFT_PARTICLES', () => ownText('Soft Particles'), detect ? detect.x : null, moved(shadowsBox.y), () => {
      gfx.soft = gfx.soft === false;
      apply();
    });
    const cine = extra('IDC_CINEMATIC_LIGHTING', EXTRA_FX_NAME, detect ? detect.x : null, below, () => {
      setExtraFx(!extraFxOn());
      const box = document.getElementById('optExtraFx');
      if (box) box.checked = extraFxOn();
    });
    if (cine) cine.title = EXTRA_FX_TIP();
    const show = () => {
      for (const id in checks)
        dlg.check(id, gfx[checks[id]], on => {
          gfx[checks[id]] = on;
          apply();
        });
      flare?.classList.toggle('on', !!gfx.flare);
      soft?.classList.toggle('on', gfx.soft !== false);
      cine?.classList.toggle('on', extraFxOn());
      dlg.slider('IDC_PARTICLE_DETAIL_SLIDER', gfx.particle, v => {
        gfx.particle = Math.round(v * 20) / 20;
        apply();
      });
      step('IDC_TEXTURE_MIP_DETAIL_SLIDER', 'texMip', 2, true);
      step('IDC_SHADER_DETAIL_SLIDER', 'shader', 3);
      step('IDC_SHADOW_DETAIL_SLIDER', 'shadow', 3);
      dlg.slider(
        'IDC_SHADOW_RANGE_SLIDER',
        (shadowReach() - 1) / (SHADOW_RANGE_MAX - 1),
        v => {
          const n = Math.round((1 + v * (SHADOW_RANGE_MAX - 1)) * 2) / 2;
          if (n !== gfx.shadowRange) {
            gfx.shadowRange = n;
            apply();
          }
        },
        (SHADOW_RANGE_MAX - 1) * 2 + 1
      );
    };
    show();
    const alwaysHighest = ['IDC_MESH_DETAIL_SLIDER', 'IDC_WATER_DETAIL_SLIDER', 'IDC_ENVIRONMENT_DETAIL_SLIDER'];
    for (const id of alwaysHighest) dlg.slider(id, 1, () => {}, 0, false);
    for (const id of [...alwaysHighest, 'IDC_AUTO_DETECT']) dlg.enable(id, false);
    dlg.on('IDC_OK', () => this.pop());
    dlg.on('IDC_APPLY', () => {});
    dlg.on('IDC_CANCEL', () => {
      Object.assign(gfx, was);
      apply();
      this.pop();
    });
  }

  async gameplay() {
    const g = this.game,
      def = (await loadDialogs())?.dialogs.get('IDD_GAMEPLAY_OPTIONS_DIALOG'),
      after = def?.controls.find(c => c.id === 'IDC_ABSOLUTE_SCROLLING'),
      below = after && def.controls.filter(c => c.y > after.y && c.cls === 'Button').sort((a, b) => a.y - b.y)[0],
      room = after && below ? below.y - after.y : 0,
      at = after ? after.y + room : 0,
      // ours: a galactic zoom speed row under the scroll speed one, spaced like the two game speed rows
      speedRow = def?.controls.find(c => c.id === 'IDC_SCROLL_SPEED_SLIDER'),
      speedText = def?.controls.find(c => c.id === 'IDC_SCROLL_SPEED'),
      speedGap = (def?.controls.find(c => c.id === 'IDC_STRATEGIC_GAME_SPEED_SLIDER')?.y ?? 0) - (def?.controls.find(c => c.id === 'IDC_GAME_SPEED_SLIDER')?.y ?? 0),
      zoomRoom = speedRow && speedText && speedGap > 0 ? speedGap : 0,
      zoomAt = speedRow ? speedRow.y + speedRow.h + 1 : 0,
      grow = room + zoomRoom,
      shift = y => (zoomRoom && y >= zoomAt ? zoomRoom : 0) + (room && y >= at ? room : 0),
      ours = new Set(['IDC_EDGE_PAN', 'IDC_GALACTIC_ZOOM_SPEED_SLIDER', 'IDC_GALACTIC_ZOOM_SPEED']),
      dlg = await this.push(
        'IDD_GAMEPLAY_OPTIONS_DIALOG',
        grow
          ? {
              size: { w: def.w, h: def.h + grow },
              extra: [
                ...(room ? [checkBox('IDC_EDGE_PAN', after.x, at + zoomRoom, after.w, after.h)] : []),
                ...(zoomRoom
                  ? [
                      { ...speedRow, id: 'IDC_GALACTIC_ZOOM_SPEED_SLIDER', y: speedRow.y + zoomRoom },
                      { ...speedText, id: 'IDC_GALACTIC_ZOOM_SPEED', text: '', y: speedText.y + zoomRoom }
                    ]
                  : [])
              ],
              adjust: c =>
                ours.has(c.id)
                  ? null
                  : c.kind === 'GROUPBOX' && c.y < zoomAt && c.y + c.h > zoomAt
                    ? { ...c, h: c.h + grow }
                    : shift(c.y)
                      ? { ...c, y: c.y + shift(c.y) }
                      : null
            }
          : undefined
      );
    if (!dlg) return;
    dlg.setText('IDC_EDGE_PAN', () => ownText('Pan the camera at the screen edges'));
    const edgeBox = dlg.ctl('IDC_EDGE_PAN');
    if (edgeBox) edgeBox.title = ownText(EDGE_PAN_TIP);
    dlg.setText('IDC_GALACTIC_ZOOM_SPEED', () => ownText('Galactic Zoom Speed'));
    let simplified = false;
    try {
      simplified = localStorage.getItem('swr-simplified-faction-colors') === '1';
    } catch {}
    let delayed = !!g.delayTooltips;
    if (g.delayTooltips === undefined) {
      try {
        delayed = localStorage.getItem('swr-delay-tooltips') === '1';
      } catch {}
      g.delayTooltips = delayed;
    }
    let autoResolve = !!g.autoResolveOption;
    const setAutoResolve = on => {
      autoResolve = on;
      g.autoResolveOption = on;
      try {
        localStorage.setItem('swr-auto-resolve', on ? '1' : '0');
      } catch {}
    };
    const strategic = !!g.galactic,
      was = { speed: g.speed, tactical: tacticalIndex(), auto: $('optAutofire').checked, simplified, autoResolve, delayed, both: bothButtonsRotate(), rightScroll: rightButtonScroll(), edge: edgePan(), scroll: scrollSpeed(), zoom: galacticZoomSpeed() };
    const setDelayed = on => {
      delayed = on;
      g.delayTooltips = on;
      try {
        localStorage.setItem('swr-delay-tooltips', on ? '1' : '0');
      } catch {}
    };
    const setSimplified = on => {
      simplified = on;
      g.simplifiedFactionColors = on || !expansion();
      try {
        localStorage.setItem('swr-simplified-faction-colors', on ? '1' : '0');
      } catch {}
    };
    const show = () => {
      if (strategic)
        dlg.slider(
          'IDC_STRATEGIC_GAME_SPEED_SLIDER',
          strategicIndexOf(g.speed) / (STRATEGIC_FRAMES.length - 1),
          v => {
            const i = Math.round(v * (STRATEGIC_FRAMES.length - 1));
            g.setSpeed(strategicMultiplier(i));
            saveStrategicIndex(i);
          },
          STRATEGIC_FRAMES.length,
          !g.speedLocked?.()
        );
      // battles: the engine's five steps, saved for the next battle too
      else
        dlg.slider(
          'IDC_GAME_SPEED_SLIDER',
          strategicIndexOf(g.speed) / (STRATEGIC_FRAMES.length - 1),
          v => {
            const i = Math.round(v * (STRATEGIC_FRAMES.length - 1));
            saveTacticalIndex(i);
            g.setSpeed?.(strategicMultiplier(i));
          },
          STRATEGIC_FRAMES.length
        );
      dlg.check('IDC_ABILITIES_DEFAULT_TO_AUTOFIRE', $('optAutofire').checked, on => setInput('optAutofire', on));
      dlg.check('IDC_SIMPLIFIED_FACTION_COLORS', simplified, setSimplified);
      dlg.check('IDC_DELAY_TOOLTIPS', delayed, setDelayed);
      dlg.check('IDC_RIGHT_BUTTON_SCROLL', rightButtonScroll(), setRightButtonScroll);
      dlg.check('IDC_BOTH_MOUSE_BUTTONS_ROTATE', bothButtonsRotate(), setBothButtonsRotate);
      dlg.check('IDC_EDGE_PAN', edgePan(), setEdgePan);
      dlg.slider('IDC_SCROLL_SPEED_SLIDER', scrollSpeed(), setScrollSpeed);
      dlg.slider('IDC_GALACTIC_ZOOM_SPEED_SLIDER', galacticZoomSpeed(), setGalacticZoomSpeed);
      if (g.galactic) dlg.check('IDC_AUTORESOLVE', autoResolve, setAutoResolve);
    };
    show();
    for (const id of [
      ...(strategic ? ['IDC_GAME_SPEED_SLIDER'] : ['IDC_STRATEGIC_GAME_SPEED_SLIDER']),
      'IDC_ALTERNATE_MOUSE_CONTROLS',
      'IDC_ABSOLUTE_SCROLLING',
      ...(g.galactic ? [] : ['IDC_AUTORESOLVE']),
      'IDC_GALACTIC_GAME_SPEED_TEXT'
    ])
      dlg.enable(id, false);
    const levels = ['easy', 'medium', 'hard'],
      radios = ['IDC_RADIO_EASY', 'IDC_RADIO_MEDIUM', 'IDC_RADIO_HARD'],
      pickDifficulty = !!g.galactic && !g.net;
    for (const id of [...radios, 'IDC_RADIO_BLANK', 'IDC_RADIO_BLANK2', 'IDC_RADIO_BLANK3']) dlg.show(id, pickDifficulty);
    let difficulty = levels.includes(g.setup?.difficulty) ? g.setup.difficulty : 'medium';
    const showDifficulty = () => {
      if (pickDifficulty) dlg.radios(radios, radios[levels.indexOf(difficulty)], id => (difficulty = levels[radios.indexOf(id)]));
    };
    showDifficulty();
    dlg.on('IDC_BUTTON_ACCEPT', () => {
      if (pickDifficulty && difficulty !== g.setup?.difficulty) g.setDifficulty?.(difficulty);
      this.pop();
    });
    dlg.on('IDC_CANCEL_BUTTON', () => {
      if (strategic) {
        g.setSpeed?.(was.speed);
        saveStrategicIndex(strategicIndexOf(was.speed));
      } else {
        saveTacticalIndex(was.tactical);
        if (g.speed !== was.speed) g.setSpeed?.(was.speed);
      }
      setInput('optAutofire', was.auto);
      setSimplified(was.simplified);
      setDelayed(was.delayed);
      setBothButtonsRotate(was.both);
      setRightButtonScroll(was.rightScroll);
      setEdgePan(was.edge);
      setScrollSpeed(was.scroll);
      setGalacticZoomSpeed(was.zoom);
      if (g.galactic) setAutoResolve(was.autoResolve);
      this.pop();
    });
    dlg.on('IDC_DEFAULTS_BUTTON', () => {
      if (strategic) {
        g.setSpeed(strategicMultiplier(STRATEGIC_DEFAULT));
        saveStrategicIndex(STRATEGIC_DEFAULT);
      } else {
        saveTacticalIndex(TACTICAL_DEFAULT);
        g.setSpeed?.(strategicMultiplier(TACTICAL_DEFAULT));
      }
      setInput('optAutofire', true);
      difficulty = 'medium';
      showDifficulty();
      setSimplified(false);
      setDelayed(false);
      setBothButtonsRotate(false);
      setRightButtonScroll(false);
      setEdgePan(false);
      setScrollSpeed(0.5);
      setGalacticZoomSpeed(0.5);
      if (g.galactic) setAutoResolve(false);
      show();
    });
  }
}

// The desktop app's VSync setting: { vsync: saved in settings.json, running: what this run of the app started with }
async function appVsync() {
  return fetch('api/vsync')
    .then(response => (response.ok ? response.json() : null))
    .catch(() => null);
}

async function setAppVsync(on) {
  return fetch('api/vsync?set=' + (on ? 'on' : 'off'), { method: 'POST', headers: { 'x-swr': '1' } })
    .then(response => (response.ok ? response.json() : null))
    .catch(() => null);
}

function restartApp() {
  fetch('api/restart', { method: 'POST', headers: { 'x-swr': '1' } }).catch(() => {});
}
