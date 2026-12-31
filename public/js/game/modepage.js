// What the scripts of a mod show on this page, and what a click there does.
import { showModeHud, viewerOf } from './modehud.js';
import { showModeScreen } from './modescreens.js';
import { meant, shareOf } from './modshare.js';

// What every kind of game does with what its scripts show: this page takes its part, the other players theirs. The game
// brings runModeInput(mode, number, values, player, person) and showModeLine(text, good).
const personAt = game => (game.galactic ? game.localPid : undefined);
export const modePage = {
  showModeHud(elements) {
    showModeHud(this, elements);
  },
  showModeScreen(mode, id, data) {
    showModeScreen(this, mode, id, data);
  },
  modeHud(elements) {
    this.showModeHud(elements);
    shareOf(this).showHud(elements);
  },
  modeScreen(mode, id, data, player, person) {
    if (meant(player, viewerOf(this)) && meant(person, personAt(this))) this.showModeScreen(mode, id, data);
    shareOf(this).showScreen(mode, id, data, player, person);
  },
  modeMessage(text, player, good) {
    if (meant(player, viewerOf(this))) this.showModeLine(text, good);
    shareOf(this).say(text, player, good);
  },
  // The player used an element of a script's screen.
  modeInput(mode, number, values) {
    const share = shareOf(this);
    if (share.guest) share.link.send(0, { k: 'modClick', mode, n: number, values });
    else this.runModeInput(mode, number, values, viewerOf(this), personAt(this));
  }
};
