// A pilot's controls in flight: mouse as a virtual stick, keyboard and controller, for turn, pitch, roll, throttle,
// boost and S-foils. State and arithmetic only, so it runs in the page and in Node tests alike.

import { sbfLog, sbfThrottle } from './sflog.js';
import { activePad } from './padcursor.js';
import { actionAllowed } from './keybinds.js';
import { BOOST_REGEN, STARFIGHTER_PROFILES, TURN_AT_SPEED, starfighterHasSFoils, starfighterProfileForType } from './sfdefs.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const THROTTLE_PRESETS = [0, 0.33, 0.66, 1.0];
// In the Starfighter modes the throttle stops at the speed a craft turns best at (TURN_AT_SPEED.bestThrottle) until it
// has been pushed this much further (a share of the whole throttle: about a tenth of a second on the keys).
export const NOTCH_GRIP = 0.12;
export const FOTG_XWING_PHYSICS = STARFIGHTER_PROFILES.xwing;
export const playerPhysicsForShip = starfighterProfileForType;
export const shipHasSFoils = starfighterHasSFoils;

// The pilot's own sensitivity settings (player settings, not the battle's: Options > Tweaks), kept in this browser.
// `mouse` scales how far the mouse moves the virtual stick; `pad` shapes the controller's aim stick (above 1 it answers
// sooner near the middle, below 1 it is finer there), always reaching full turn at full deflection. `centre`: how fast
// the mouse's stick springs back to the middle once the mouse stops (0: it stays where the mouse left it).
export const SF_SENS = { mouse: 1, pad: 1, centre: 1 };
export const SF_SENS_RANGE = { mouse: [0.25, 3], pad: [0.5, 2], centre: [0, 2] };
const SENS_KEY = { mouse: 'sbf.mouseSens', pad: 'sbf.padSens', centre: 'sbf.stickCentre' };
try {
  if (typeof localStorage !== 'undefined')
    for (const k of Object.keys(SF_SENS)) {
      const v = localStorage.getItem(SENS_KEY[k]);
      if (v !== null && v !== '' && Number.isFinite(+v)) SF_SENS[k] = clamp(+v, ...SF_SENS_RANGE[k]);
    }
} catch {}
export function setSfSens(kind, v) {
  SF_SENS[kind] = clamp(Number.isFinite(+v) ? +v : 1, ...SF_SENS_RANGE[kind]);
  try {
    localStorage.setItem(SENS_KEY[kind], String(SF_SENS[kind]));
  } catch {}
  return SF_SENS[kind];
}
const padCurve = a => (SF_SENS.pad === 1 ? a : Math.sign(a) * Math.pow(Math.abs(a), 1 / SF_SENS.pad));

function applyStickCurve(x, y, deadzone, power) {
  const mag = Math.hypot(x, y);
  if (mag <= deadzone) return { x: 0, y: 0 };
  const norm = clamp((mag - deadzone) / (1 - deadzone), 0, 1);
  const curved = Math.pow(norm, power);
  const scale = curved / mag;
  return { x: clamp(x * scale, -1, 1), y: clamp(y * scale, -1, 1) };
}

// The controller's actions and the controls (keybinds.js) they are, for Flight Academy's lessons. AIM, FIRE and
// ALT_FIRE are the stick or mouse, the trigger and the torpedo or alternate fire.
const PAD_ACTIONS = {
  firing: 'FIRE',
  boost: 'FLIGHT_BOOST',
  freeLook: 'AIM',
  lookBehind: 'FLIGHT_LOOK_BEHIND',
  autoLevel: 'FLIGHT_LEVEL',
  cycleThrottle: 'FLIGHT_THROTTLE_UP',
  fireTorp: 'ALT_FIRE',
  altHeld: 'ALT_FIRE',
  targetLock: 'FLIGHT_TARGET',
  lockNearest: 'FLIGHT_NEAREST',
  toggleCamera: 'FLIGHT_CAMERA',
  cinePrev: 'FLIGHT_CINEMA',
  cineNext: 'FLIGHT_CINEMA',
  toggleHud: 'FLIGHT_HUD',
  toggleSFoils: 'FLIGHT_SFOILS',
  heroAbility: 'FLIGHT_HERO_ABILITY',
  toggleInvertPitch: 'FLIGHT_INVERT',
  cycleHardpoint: 'FLIGHT_HARDPOINT',
  wingAttack: 'FLIGHT_WING_ATTACK',
  wingCover: 'FLIGHT_WING_COVER',
  wingForm: 'FLIGHT_WING_FORM',
  wingFormation: 'FLIGHT_WING_FORMATION',
  wingSpacing: 'FLIGHT_WING_SPACING',
  hopSquadPrev: 'FLIGHT_SQUAD_PREV',
  hopSquadNext: 'FLIGHT_SQUAD_NEXT'
};

export class PlayerFlightInput {
  constructor() {
    this.joyX = 0; // -1..1 (mouse virtual stick yaw)
    this.joyY = 0; // -1..1 (mouse virtual stick pitch)
    this.deadzone = 0.025;
    this.sensitivity = 0.0036;
    this.autoLevel = false;
    this.throttle = 0.66; // 0..1
    this.sFoils = true; // true = attack position, false = cruise (+25% speed, weapons locked)
    this.afterburner = 1.0; // 0..1 capacitor
    this.boostTank = 1; // how much a full one holds (boostTankOf the craft being flown)
    this.boosting = false;
    this.boostVisual = 0; // smoothed 0..1 for FOV & speed-streaks
    this.boostLockout = false;
    this.cameraMode = 'chase'; // 'chase' | 'cockpit' | 'hull' | 'cine<digit>' (a cinematic camera: chaseview.js CINE_SHOTS)
    this.invertPitch = false;
    this.notch = false; // the throttle's best-turn notch (Starfighter modes; ui.js sets it)
    this.notchPush = 0; // how far the throttle has been pushed while held at the notch
    this.loadPreferences();
    // Xbox / standard Gamepad state
    this.padConnected = false;
    this.padName = '';
    this.padYaw = 0;
    this.padPitch = 0;
    this.padRoll = 0;
    this.padPrevButtons = [];
  }

  loadPreferences() {
    try {
      if (typeof localStorage === 'undefined') return;
      const inv = localStorage.getItem('sbf.invertPitch');
      if (inv !== null) this.invertPitch = inv === '1';
      const cam = localStorage.getItem('sbf.cameraMode');
      if (cam === 'chase' || cam === 'cockpit' || cam === 'hull') this.cameraMode = cam;
    } catch {}
  }

  savePreferences() {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem('sbf.invertPitch', this.invertPitch ? '1' : '0');
      // (a cinematic camera is not kept: the next flight starts in the view the camera key last chose)
      if (!this.cameraMode.startsWith('cine')) localStorage.setItem('sbf.cameraMode', this.cameraMode);
    } catch {}
  }

  reset() {
    this.joyX = 0;
    this.joyY = 0;
    this.padYaw = 0;
    this.padPitch = 0;
    this.padRoll = 0;
    this.throttle = 0.66;
    this.sFoils = true;
    this.afterburner = 1.0;
    this.boosting = false;
    this.boostVisual = 0;
    this.boostLockout = false;
    this.loadPreferences();
    sbfLog('FlightInput', 'reset', { invertPitch: this.invertPitch, cameraMode: this.cameraMode });
  }

  // Counter-steer aware mouse virtual joystick:
  // Pulling opposite to current deflection snaps cleanly back toward center instead of fighting the player.
  onMouseMove(dx, dy) {
    if (Math.abs(dx) + Math.abs(dy) > 0.5) this.usingGamepad = false;
    if (!actionAllowed('AIM')) return;
    const mx = dx * this.sensitivity * SF_SENS.mouse;
    const my = dy * this.sensitivity * SF_SENS.mouse;
    const kx = mx !== 0 && this.joyX !== 0 && Math.sign(mx) !== Math.sign(this.joyX) ? 2.4 : 1.0;
    const ky = my !== 0 && this.joyY !== 0 && Math.sign(my) !== Math.sign(this.joyY) ? 2.4 : 1.0;
    this.joyX = clamp(this.joyX + mx * kx, -1, 1);
    this.joyY = clamp(this.joyY + my * ky, -1, 1);
  }

  // Polls the controller being played with (activePad, padcursor.js).
  // Layout (each button's action is beside it in `actions` below; LB (4) held is the modifier):
  // - Left Stick: Y = Throttle up/down, X = Roll; Right Stick: X = Yaw, Y = Pitch (LB held: free look)
  // - RT (7): Fire Blasters, RB (5): Torpedo / alternate fire, LT (6): Target Ahead, L3 (10): Boost, R3 (11): Look Behind
  // - Y (3): Camera View, X (2): S-Foils, B (1): Auto-Level (tap), A (0): Cycle Hardpoint
  // - D-Pad Up (12): Attack My Target, Down (13): Cover Me, Left (14): Form Up, Right (15): Cycle Formation
  // - View (8): Controls Help, Menu (9): Pause; LB + D-Pad Left/Right: hop squadron, or the cinematic cameras in the
  //   Starfighter modes
  pollGamepad(dt, gamepads = null, paused = false) {
    const pads = gamepads || (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null);
    const pad = pads ? activePad(pads) : null;
    if (!pad) {
      if (this.padConnected) {
        this.padConnected = false;
        this.usingGamepad = false;
        this.padYaw = this.padPitch = this.padRoll = 0;
        this.padPrevButtons.length = 0;
        sbfLog('Gamepad', 'disconnected');
      }
      return null;
    }
    if (!this.padConnected) {
      this.padConnected = true;
      this.usingGamepad = true;
      this.padName = pad.id || 'Gamepad';
      sbfLog('Gamepad', `connected: ${this.padName}`);
    }
    const ax = pad.axes || [];
    const btns = pad.buttons || [];
    const pressed = i => !!(btns[i] && (btns[i].pressed || btns[i].value > 0.35));
    const justPressed = i => pressed(i) && !this.padPrevButtons[i];

    // Left stick: X = roll (left = +1, right = -1 to match A/D), Y = throttle step (up = -1 -> increase)
    // Freeze flight axes and throttle while paused so acceleration cannot be changed during pause.
    let freeLookX = 0,
      freeLookY = 0;
    const lbHeld = pressed(4);
    const rs = applyStickCurve(ax[2] || 0, ax[3] || 0, 0.14, 1.4);
    if (lbHeld) {
      freeLookX = rs.x;
      freeLookY = rs.y;
    }
    if (!paused) {
      const ls = applyStickCurve(ax[0] || 0, ax[1] || 0, 0.14, 1.35);
      this.padRoll = actionAllowed('FLIGHT_ROLL_LEFT') ? -ls.x : 0;
      if (Math.abs(ls.y) > 0.01 && actionAllowed('FLIGHT_THROTTLE_UP')) this.stepThrottle(-ls.y * dt * 0.95);

      // Right stick: X = yaw, Y = pitch, or 360 deg Free Look while holding LB (Action Modifier).
      if (lbHeld || !actionAllowed('AIM')) {
        this.padYaw = 0;
        this.padPitch = 0;
      } else {
        this.padYaw = rs.x;
        this.padPitch = rs.y;
      }
    }

    // Track Hold-B (0.45s) for clean Return to RTS without needing an LB combo.
    const bNow = !lbHeld && pressed(1);
    const bJustReleased = !lbHeld && !bNow && !!this.padPrevButtons[1];
    this.bHoldTimer = bNow ? (this.bHoldTimer || 0) + dt : 0;
    const exitToRts = (bNow && this.bHoldTimer >= 0.45 && (this.bHoldTimer - dt) < 0.45) || (lbHeld && justPressed(1));
    const autoLevelTap = bJustReleased && (this.prevBHoldTimer || 0) < 0.45;
    this.prevBHoldTimer = this.bHoldTimer;

    const actions = {
      firing: pressed(7), // RT = Fire Lasers
      boost: pressed(10), // L3 = Afterburner Boost (Hold)
      freeLook: lbHeld && (Math.abs(freeLookX) > 0.01 || Math.abs(freeLookY) > 0.01),
      freeLookX,
      freeLookY,
      lookBehind: pressed(11), // R3 (Hold) = Look Behind (classic flight/racing sim)
      exitToRts, // Hold B (0.45s) = Return to RTS
      autoLevel: autoLevelTap || (bNow && this.bHoldTimer < 0.45 && this.bHoldTimer > 0.08),
      cycleThrottle: lbHeld && justPressed(0), // LB + A = Speed Preset
      fireTorp: !lbHeld && justPressed(5), // RB = Fire Proton Torpedo
      altHeld: !lbHeld && pressed(5), // (RB held: charging the alternate fire)
      heroAbility: lbHeld && justPressed(5), // LB + RB = Hero Ability (Starfighter modes)
      targetLock: !lbHeld && justPressed(6), // LT = Lock Ahead / Nearest
      lockNearest: lbHeld && justPressed(6), // LB + LT = Target Nearest Enemy
      toggleCamera: !lbHeld && justPressed(3), // Y = next camera view (chase, cockpit, hull)
      toggleHud: lbHeld && justPressed(3), // LB + Y = Toggle HUD
      toggleSFoils: !lbHeld && justPressed(2), // X = Toggle S-Foils
      toggleInvertPitch: lbHeld && justPressed(2), // LB + X = Invert Pitch
      cycleHardpoint: !lbHeld && justPressed(0), // A = Cycle Hardpoint / Sub-Target
      toggleHelp: !lbHeld && justPressed(8), // View = Controls Menu
      togglePause: !lbHeld && justPressed(9), // Menu = Pause / Unpause (single player)
      menuHeld: !lbHeld && pressed(9), // Menu (Hold) = Live Scoreboard (multiplayer, which cannot pause)
      openMenu: lbHeld && justPressed(9), // LB + Menu = Game Options / Quit Menu (MP & SP)
      scoreHeld: lbHeld && pressed(8), // LB + View (Hold) = Live Scoreboard (MP & SP)
      wingAttack: !lbHeld && justPressed(12), // D-Pad Up = Wing: Attack
      wingCover: !lbHeld && justPressed(13), // D-Pad Down = Wing: Cover Me
      wingForm: !lbHeld && justPressed(14), // D-Pad Left = Wing: Form Up
      wingFormation: !lbHeld && justPressed(15), // D-Pad Right = Cycle Formation
      wingSpacing: lbHeld && (justPressed(12) || justPressed(13)), // LB + D-Pad Up/Down = Cycle Spacing
      hopSquadPrev: lbHeld && justPressed(14), // LB + D-Pad Left = Prev Squadron
      hopSquadNext: lbHeld && justPressed(15), // LB + D-Pad Right = Next Squadron
      // (the same buttons step through the cinematic cameras in the Starfighter modes, where there is no squadron to hop to)
      cinePrev: lbHeld && justPressed(14), // LB + D-Pad Left = Previous Cinematic Camera
      cineNext: lbHeld && justPressed(15) // LB + D-Pad Right = Next Cinematic Camera
    };

    // (a control Flight Academy has not taught yet does nothing: keybinds.js actionAllowed)
    for (const k in PAD_ACTIONS) if (actions[k] && !actionAllowed(PAD_ACTIONS[k])) actions[k] = false;
    this.padPrevButtons.length = btns.length;
    let anyBtn = false;
    for (let i = 0; i < btns.length; i++) {
      const p = pressed(i);
      this.padPrevButtons[i] = p;
      if (p) anyBtn = true;
    }
    if (anyBtn || Math.abs(this.padYaw) > 0.02 || Math.abs(this.padPitch) > 0.02 || Math.abs(this.padRoll) > 0.02) {
      this.usingGamepad = true;
    }
    return actions;
  }

  // Applies deadzone + non-linear precision curve and returns [-1..1] pitch & yaw commands.
  stickAxes() {
    const pSign = this.invertPitch ? -1 : 1;
    if (this.padConnected && (Math.abs(this.padYaw) > 0.001 || Math.abs(this.padPitch) > 0.001)) {
      return { yaw: padCurve(this.padYaw), pitch: padCurve(this.padPitch) * pSign };
    }
    const c = applyStickCurve(this.joyX, this.joyY, this.deadzone, 1.25);
    return { yaw: c.x, pitch: c.y * pSign };
  }

  toggleInvertPitch() {
    this.invertPitch = !this.invertPitch;
    this.savePreferences();
    sbfLog('FlightInput', `invert pitch ${this.invertPitch ? 'ON' : 'OFF'}`);
    return this.invertPitch;
  }

  cycleThrottlePreset() {
    const presets = [0.33, 0.66, 1.0];
    const next = presets.find(v => v > this.throttle + 0.06) ?? presets[0];
    this.throttle = next;
    sbfLog('FlightInput', 'throttle preset cycled', { throttle: Math.round(this.throttle * 100) + '%' });
    return this.throttle;
  }

  stepThrottle(delta) {
    const prev = this.throttle;
    let next = clamp(prev + delta, 0, 1);
    if (this.notch && delta) {
      const N = TURN_AT_SPEED.bestThrottle;
      if (prev === N) {
        // held at the notch: pushed far enough one way, it goes on by what was pushed past the grip
        this.notchPush = (Math.sign(this.notchPush) === Math.sign(delta) ? this.notchPush : 0) + delta;
        if (Math.abs(this.notchPush) < NOTCH_GRIP) return;
        next = clamp(N + Math.sign(delta) * Math.max(1e-3, Math.abs(this.notchPush) - NOTCH_GRIP), 0, 1);
        this.notchPush = 0;
      } else if ((prev - N) * (next - N) <= 0) {
        next = N;
        this.notchPush = 0;
      }
    }
    this.throttle = next;
    if (Math.abs(this.throttle - prev) > 0.01) {
      sbfThrottle('throttle', 400, 'FlightInput', 'throttle changed', { throttle: Math.round(this.throttle * 100) + '%' });
    }
  }

  setThrottlePreset(index) {
    const i = clamp(index | 0, 0, THROTTLE_PRESETS.length - 1);
    this.throttle = THROTTLE_PRESETS[i];
    sbfLog('FlightInput', 'throttle preset', { throttle: Math.round(this.throttle * 100) + '%' });
  }

  toggleSFoils() {
    this.sFoils = !this.sFoils;
    sbfLog('FlightInput', `S-Foils ${this.sFoils ? 'OPEN (Attack)' : 'CLOSED (Cruise)'}`);
    return this.sFoils;
  }

  // The camera key: chase, then cockpit, then (outside the Starfighter modes, `sf` false) the hull camera on the craft's
  // back, then chase again. In the Starfighter modes the hull camera is one of the cinematic cameras instead, and the key
  // brings any of them back to the chase view.
  toggleCameraMode(sf = false) {
    const m = this.cameraMode;
    this.cameraMode = m === 'chase' ? 'cockpit' : m === 'cockpit' && !sf ? 'hull' : 'chase';
    this.savePreferences();
    sbfLog('Camera', `switched to ${this.cameraMode} view`);
    return this.cameraMode;
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    this.savePreferences();
    sbfLog('Camera', `switched to ${this.cameraMode} view`);
    return this.cameraMode;
  }

  // Updates capacitor & writes 6DoF commands into `D` (`directState()`).
  applyToDirect(D, dt, rollAxis, boostHeld) {
    const { yaw, pitch } = this.stickAxes();
    const combinedRoll = Math.abs(rollAxis) > 0.05 ? rollAxis : this.padConnected ? this.padRoll : 0;

    if (this.afterburner <= 0.02) this.boostLockout = true;
    else if (this.boostLockout && this.afterburner >= 0.25 && !boostHeld) this.boostLockout = false;

    const canBoost = boostHeld && !this.boostLockout && this.afterburner > 0.02;
    if (canBoost) {
      this.boosting = true;
      this.afterburner = Math.max(0, this.afterburner - (dt * 0.28) / this.boostTank);
      if (this.afterburner <= 0.02) this.boostLockout = true;
    } else {
      this.boosting = false;
      const regen = ((this.throttle < 0.98 ? 0.18 : 0.06) * BOOST_REGEN) / this.boostTank;
      this.afterburner = Math.min(1, this.afterburner + dt * regen);
    }

    // Smooth visual boost ramp
    const bvTarget = this.boosting ? 1 : 0;
    const bvRate = this.boosting ? 1.45 : 0.9;
    this.boostVisual += (bvTarget - this.boostVisual) * Math.min(1, dt * bvRate);

    D.battlefront = true;
    D.turn = yaw;
    D.pitch = pitch;
    D.roll = clamp(combinedRoll, -1, 1);
    D.throttle = this.throttle * 2 - 1;
    D.boost = this.boosting;
    D.sFoils = this.sFoils;

    // Crisp auto-centering so the ship stops turning promptly when mouse stops moving (as strong as the pilot's stick
    // centring setting: off, the stick stays where the mouse left it).
    const mag = Math.hypot(this.joyX, this.joyY);
    const decayRate = (mag < 0.2 ? 3.8 : 2.2) * SF_SENS.centre;
    const decay = Math.exp(-decayRate * dt);
    this.joyX *= decay;
    this.joyY *= decay;
    if (Math.abs(this.joyX) < 1e-4) this.joyX = 0;
    if (Math.abs(this.joyY) < 1e-4) this.joyY = 0;
  }
}
