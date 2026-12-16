import { db } from '../gamedata.js';
import { componentFont, loadComponentFont, paintNativeText } from '../nativefont.js';
import { fontPixels } from '../fontpolicy.js';
import { textPixelRatio } from './dialogtext.js';
import { languageRevision } from '../language.js';

// The win/lose line at the end of a tactical battle, space and land alike: drawn in the game's
// Win_Lose_Message_Font at Win_Lose_Message_Font_Size, coloured by Win_Message_Color or Lose_Message_Color,
// centred across the screen at 40% of its height, as in the original game.
const messageFace = () => db.constants.str('Win_Lose_Message_Font');
const messagePoint = () => db.constants.num('Win_Lose_Message_Font_Size');

export function preloadVictoryFont() {
  const face = messageFace(),
    point = messagePoint();
  if (face && point) loadComponentFont(face, fontPixels(Math.round(innerHeight * textPixelRatio()), point));
}

export class VictoryNotice {
  constructor() {
    this.element = null;
    this.text = '';
    this.won = true;
    this.paintedKey = null;
    this.pendingKey = null;
    preloadVictoryFont();
  }

  show(text, won) {
    this.text = text;
    this.won = won;
    if (!this.element) {
      this.element = document.createElement('div');
      this.element.style.cssText = 'position:fixed;pointer-events:none;z-index:12;white-space:pre';
      this.element.setAttribute('role', 'status');
      document.body.appendChild(this.element);
    }
    this.render();
  }

  // repaints only when the text, size or language changed; cheap to call every frame
  render() {
    if (!this.element || !this.text) return;
    const face = messageFace(),
      point = messagePoint(),
      text = this.text,
      // rasterized for the screen's real pixels, as the original sizes it from the physical screen height
      pixelRatio = textPixelRatio(),
      screenHeight = Math.round(innerHeight * pixelRatio),
      height = fontPixels(screenHeight, point),
      key = JSON.stringify([face, height, pixelRatio, text, this.won, innerWidth, innerHeight, languageRevision]);
    if (!face || !point || this.paintedKey === key) return;
    const font = componentFont(face, height);
    if (!font) {
      if (this.pendingKey !== key) {
        this.pendingKey = key;
        loadComponentFont(face, height).then(loaded => {
          if (loaded) this.render();
        });
      }
      return;
    }
    if (!font.has(text)) {
      font.ensure(text).then(() => this.render());
      return;
    }
    this.paintedKey = key;
    const color = db.constants
      .str(this.won ? 'Win_Message_Color' : 'Lose_Message_Color')
      .split(/[\s,]+/)
      .map(Number);
    const width = (font.measure(text) + Math.floor(screenHeight / 600 + 0.5)) / pixelRatio;
    this.element.style.left = Math.floor((innerWidth - width) / 2 + 0.5) - 0.5 + 'px';
    this.element.style.top = Math.floor(innerHeight * 0.4 + 0.5) - 0.5 + 'px';
    paintNativeText(this.element, text, font, { scaleX: pixelRatio, outline: true, top: color, screenHeight });
  }

  remove() {
    this.element?.remove();
    this.element = null;
    this.text = '';
    this.paintedKey = null;
  }
}
