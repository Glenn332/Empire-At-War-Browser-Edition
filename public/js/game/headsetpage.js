// What the page on the screen shows of a battle in a VR headset: the button into it, and while it is on a panel over the
// battle with the controls and how fast it runs, which a tester can copy.
import { ownText } from '../ownlabels.js';

const LOOK_EVERY = 300; // milliseconds between looks at whether the button is in the way
const COUNTED = 600; // frames the numbers are taken from
const LATE = 1.5; // a frame that took this many times the usual one is a late one

const middleOf = sorted => sorted[sorted.length >> 1] || 0;
const graphicsName = gl => gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
const inOrder = values => [...values].sort((a, b) => a - b);

// frames: [when it began, how long the page worked on it], in milliseconds
export function frameNumbers(frames) {
  const gaps = frames.slice(1).map(([from], index) => from - frames[index][0]),
    work = inOrder(frames.map(([, took]) => took)),
    usual = middleOf(inOrder(gaps)),
    whole = gaps.reduce((sum, gap) => sum + gap, 0);
  return {
    perSecond: whole > 0 ? Math.round((gaps.length / whole) * 1000) : 0,
    work: +middleOf(work).toFixed(1),
    worst: +(work[Math.floor(work.length * 0.99)] || 0).toFixed(1),
    late: gaps.length ? Math.round((gaps.filter(gap => gap > usual * LATE).length / gaps.length) * 100) : 0
  };
}

function element(kind, className, text = '') {
  const made = document.createElement(kind);
  made.className = className;
  made.textContent = text;
  return made;
}

function button(text, press) {
  const made = element('button', '', text);
  made.type = 'button';
  // (a battle takes the mouse of the whole window)
  for (const event of ['mousedown', 'mouseup']) made.addEventListener(event, e => e.stopPropagation());
  made.onclick = press;
  return made;
}

const spaceControls = () => [
  ownText('In the headset you see the battle on a table. Left stick: move it. Right stick: turn and zoom.'),
  ownText('With Battlefront on, press A to fly the marked craft and Menu to return to the table.'),
  ownText('Hold View to centre the view.'),
  ownText('With the left hand as your main hand, left and right change places in all of this.'),
  ownText(
    'With two VR controllers, point with the right one. Trigger: select, or draw a circle round units. A: move or attack. B: attack move. Grips: move, turn and size the table.'
  ),
  ownText('Left VR controller. Trigger (hold): add to the selection. X: select all. Y: use the ability. Press the stick: stop.'),
  ownText(
    'The board over the left VR controller: point at a picture and pull the trigger to build, to cancel, to use an ability or to take a reinforcement, then pull it over the table to call that in. Hold the left trigger to build five. Hold Y to hide the board.'
  ),
  ownText(
    'In a fighter, the right trigger fires and the left one launches missiles. Hold the right grip and turn that hand to steer, or use the sticks. A: boost. B: target what you look at. X: countermeasures.'
  ),
  ownText(
    'As the captain of a ship, point at an enemy or a part of it and pull the right trigger to put the guns on it. Left trigger: volley. Left stick: turn and speed, or hold the right grip and turn that hand. Right stick: turn the view. The board has the abilities, the fleet, the guns and the speed.'
  ),
  ownText(
    'On foot in a hangar, the left stick walks and the right stick turns. X or A: get in the craft beside you, or go through a door. Right trigger: fire where that hand points. Left grip: hold and let go to throw a detonator.'
  ),
  ownText('In a gunner seat the guns fire where the right hand points. Hold Y to go back to the table.'),
  ownText('In a fighter, Y is the next enemy and, held, the way back to the table. Press the right stick to centre the view.'),
  ownText(
    'With a gamepad, the dot in the middle of your view points. At the table, A: select. B: move or attack. X: attack move. Y: ability. RB: select all. LB (hold): add to the selection. RT chooses a craft to start from and presses the pictures of the board. In fighters, ships and on foot its buttons are the usual ones.'
  ),
  ownText('A flight stick with a throttle flies the fighters. At the table and on the board its trigger chooses what you look at.')
];

const groundControls = () => [
  ownText('In the headset you see the battlefield on a table. Left stick: move it. Right stick: turn and zoom.'),
  ownText(
    'The board over the left VR controller has what you can start as. Point at a picture or at a ring on the table and pull the right trigger to choose, and again to deploy. A: deploy. Grips: move, turn and size the table.'
  ),
  ownText(
    'On foot, the left stick walks where you look (press it to run) and the right stick turns you. Your weapon is in the right hand: the trigger fires where it points.'
  ),
  ownText('Right VR controller. A: jump. B: crouch. Press the stick to centre the view.'),
  ownText(
    'Left VR controller. Trigger: steady aim. Grip: hold and let go to throw a detonator. X: get in or out of a vehicle. Y: dodge, and held it hides the board with your health and abilities.'
  ),
  ownText('In a vehicle the left stick drives, and its guns fire where the right hand points.'),
  ownText('With a gamepad, the dot in the middle of your view points: RT chooses and presses, and its other buttons are the usual ones. Menu: show or hide the board.'),
  ownText('With the left hand as your main hand, left and right change places in all of this.')
];

export class HeadsetPage {
  constructor(battle) {
    this.battle = battle;
    this.frames = [];
    this.entry = element('div', 'headset-entry');
    this.entry.append(button(ownText('Enter VR'), () => battle.enter()));
    this.panel = element('div', 'headset-panel hidden');
    this.numbers = element('p', 'headset-numbers');
    const controls = element('ul', '');
    for (const line of battle.isOnGround ? groundControls() : spaceControls()) controls.append(element('li', '', line));
    const buttons = element('div', 'headset-buttons');
    buttons.append(
      button(ownText('Leave VR'), () => battle.leave()),
      button(ownText('Centre the view'), () => (battle.isCentred = false)),
      button(ownText('VR settings'), () => battle.game.menus?.tweaks('VR headset')),
      button(ownText('Copy the numbers'), () => navigator.clipboard?.writeText(this.report()).catch(() => {}))
    );
    this.panel.append(element('h2', '', ownText('This battle is in your VR headset')), controls, this.numbers, buttons);
    document.body.append(this.entry, this.panel);
    this.timer = setInterval(() => this.look(), LOOK_EVERY);
    this.look();
  }

  look() {
    const { battle } = this;
    // (the loading screen with its Begin button is a dialog too)
    const isInTheWay = battle.isOn || document.pointerLockElement || battle.game.menus?.open || document.querySelector('.dlg-veil.modal');
    this.entry.classList.toggle('hidden', !!isInTheWay);
    this.panel.classList.toggle('hidden', !battle.isOn || !!battle.game.menus?.open);
    if (battle.isOn) this.numbers.textContent = this.line();
  }

  begin() {
    this.frames.length = 0;
    this.look();
  }

  end() {
    this.look();
  }

  count(from, took) {
    this.frames.push([from, took]);
    if (this.frames.length > COUNTED) this.frames.shift();
  }

  line() {
    const { perSecond, work, worst, late } = frameNumbers(this.frames);
    return ownText('{perSecond} frames a second, {late}% late. Work for a frame: {work} ms, at worst {worst} ms.', {
      perSecond,
      late,
      work,
      worst
    });
  }

  // For the one who reads it, so always in English.
  report() {
    const { battle } = this,
      { game, layer, session } = battle,
      { perSecond, work, worst, late } = frameNumbers(this.frames);
    return [
      `VR test, ${battle.post ?? 'table'}`,
      `frames a second: ${perSecond} (headset asks for ${session?.frameRate || 'unknown'}), late: ${late}%`,
      `page work a frame: ${work} ms, worst 1%: ${worst} ms`,
      `picture for both eyes: ${layer?.framebufferWidth} x ${layer?.framebufferHeight}`,
      `units: ${game.world.units.length}, shots: ${battle.shots}`,
      `graphics: ${graphicsName(battle.renderer.getContext())}`,
      `browser: ${navigator.userAgent}`
    ].join('\n');
  }

  dispose() {
    clearInterval(this.timer);
    this.entry.remove();
    this.panel.remove();
  }
}
