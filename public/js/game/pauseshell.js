import { db } from '../gamedata.js';
import { ScriptUI } from './scriptui.js';
import { setComponentText } from './componenttext.js';
import { snapNativeText } from '../nativefont.js';

const overlayScale = () => Math.min(innerWidth / 1024, innerHeight / 768);

// The player's pause shows the command bar's pause_shell at the top middle of the screen: "Game Paused" on its
// TEXT_ATTACK bone and a Resume button, as in the original game, in galactic and tactical modes alike.
export function openPauseShell(scriptUI, open, scale = overlayScale) {
  scriptUI.visibility('PAUSE_SHELL', !!open);
  if (!open) return;
  scriptUI.text('attack_button', 'TEXT_BUTTON_RESUME_GAME');
  scriptUI.visibility('attack_button', true);
  scriptUI.ready().then(() => {
    const shell = scriptUI.shells.get('PAUSE_SHELL');
    if (!scriptUI.states.get('PAUSE_SHELL')?.visible || !shell) return;
    scriptUI.place('PAUSE_SHELL', [0, Math.max(768, (1024 * innerHeight) / innerWidth) / 2]);
    scriptUI.play('PAUSE_SHELL');
    const bone = shell.origins.get('TEXT_ATTACK'),
      component = scriptUI.comps.get('TEXT_ATTACK');
    if (!bone || !shell.root) return;
    let label = scriptUI.pauseLabel;
    if (!label || label.parentNode !== shell.root) {
      label = scriptUI.pauseLabel = document.createElement('div');
      label.dataset.control = 'TEXT_ATTACK';
      label.className = 'ht';
      label.style.position = 'absolute';
      shell.root.appendChild(label);
      const index = shell.model?.bones.findIndex(b => b.name.toUpperCase() === 'TEXT_ATTACK');
      if (index >= 0) label.dataset.bone = index;
    }
    const offset = (component?.val('Text_Offset') || '').split(/[\s,]+/).map(Number);
    label.style.left = bone.x + (offset[0] || 0) + 'px';
    label.style.top = -bone.y - (offset[1] || 0) + 'px';
    setComponentText(label, component, db.t('TEXT_GAME_PAUSED'), { scale: scale() });
    snapNativeText(shell.root);
  });
}

// Space and land battles have no script-driven command bar of their own, so the pause shell gets a small one that
// holds only it. Shown while the battle is held by a player's pause (the pause button, its key, or another player's
// pause in multiplayer), not while a menu, the advisor or the end screen holds it.
export class TacticalPauseShell {
  constructor(game, comps) {
    this.game = game;
    this.open = false;
    const host = {
      ui: { root: document.createElement('div') },
      overlayScale,
      get paused() {
        return game.paused;
      },
      get audio() {
        return game.audio;
      },
      tinted: () => null
    };
    this.scriptUI = new ScriptUI(host, { comps, shell: new Map() });
    this.scriptUI.handlers = new Map([['ATTACK_BUTTON', () => this.resume()]]);
    this.onResize = () => {
      this.scriptUI.resize();
      if (this.open) openPauseShell(this.scriptUI, true);
    };
    addEventListener('resize', this.onResize);
  }

  resume() {
    if (this.game.paused && this.game.userPaused) this.game.togglePause();
  }

  update() {
    const game = this.game;
    if (!game.paused) game.userPaused = false;
    const shown = !!game.paused && !!game.userPaused && !game.over;
    if (shown === this.open) return;
    this.open = shown;
    openPauseShell(this.scriptUI, shown);
  }

  dispose() {
    removeEventListener('resize', this.onResize);
    this.scriptUI.dispose();
  }
}
