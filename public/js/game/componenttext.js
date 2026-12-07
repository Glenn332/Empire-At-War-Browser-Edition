import { componentFont, loadComponentFont, paintNativeText } from '../nativefont.js';
import { fontFamily } from '../fonts.js';
import { db } from '../gamedata.js';
import { dialogFontPixels, textPixelRatio, uiTextHeight } from './dialogtext.js';
import { LANGUAGES, activeLanguage, languageRevision } from '../language.js';
import { wrapScreenText } from './galacticscreentext.js';

const DOT_GROUPED_LANGUAGES = new Set(['FRENCH', 'SPANISH', 'ITALIAN']);
// the credit reserve is grouped in the player's own number format, as in the original game; French, Spanish and
// Italian game text always groups with dots
export const groupedCredits = credits => {
  const text = Math.trunc(credits).toLocaleString(undefined, { maximumFractionDigits: 0 });
  return DOT_GROUPED_LANGUAGES.has(LANGUAGES[activeLanguage]) ? text.replace(/,/g, '.') : text;
};

const yes = s => /^(true|yes|1)$/i.test(s || '');
export const componentTextAlign = (c, left = null) =>
  left === true || yes(c?.val('Left_Justified')) ? 'left' : yes(c?.val('Right_Justified')) ? 'right' : 'center';

let measureContext = null;
export function componentTextWidth(c, text, scale = 1) {
  text = String(text ?? '');
  const fallbackPoint = Math.trunc(db.constants?.num('Text_Button_Default_Font_Size', 7) ?? 7),
    ownFace = c?.val('Font_Name').trim(),
    face = ownFace || db.constants?.str('Text_Button_Default_Font_Name') || 'EmpireAtWar-Medium',
    point = ownFace ? Math.trunc(c?.num('Font_Point_Size', fallbackPoint) ?? fallbackPoint) : fallbackPoint,
    textScale = c?.num('Scale', 1) ?? 1,
    pixels = dialogFontPixels(uiTextHeight(), point),
    font = componentFont(face, pixels);
  if (font?.has(text)) return (font.measure(text) / scale) * textScale;
  if (typeof document === 'undefined') return text.length * pixels * 0.5;
  measureContext ||= document.createElement('canvas').getContext('2d');
  measureContext.font = `700 ${pixels}px ${fontFamily(face)}`;
  return (measureContext.measureText(text).width / scale) * textScale;
}

export function componentLines(c, text, scale = 1) {
  const size = String(c?.val('Size') || '')
    .trim()
    .split(/\s+/)
    .map(Number);
  if (!(size[0] > 0 && size[1] > 0)) return [String(text ?? '')];
  return wrapScreenText(String(text ?? ''), size[0] * size[1], t => componentTextWidth(c, t, scale));
}

export function setComponentText(
  el,
  c,
  value,
  { scale = 1, align = componentTextAlign(c), bottom = false, secondary = false, tint = null, height: textHeight = null } = {}
) {
  value = String(value ?? '');
  const fallbackPoint = Math.trunc(db.constants?.num('Text_Button_Default_Font_Size', 7) ?? 7);
  const ownFace = c?.val('Font_Name').trim(),
    face = ownFace || db.constants?.str('Text_Button_Default_Font_Name') || 'EmpireAtWar-Medium',
    point = ownFace ? Math.trunc(c?.num('Font_Point_Size', fallbackPoint) ?? fallbackPoint) : fallbackPoint;
  const textScale = c?.num('Scale', 1) ?? 1,
    maxWidth = c?.num('Max_Text_Width', 0) ?? 0;
  const outline = yes(c?.val('Text_Outline')),
    emboss = yes(c?.val('Text_Emboss'));
  const colorName = secondary ? 'Text_Color2' : 'Text_Color',
    color =
      tint ||
      (c?.val(colorName)?.trim()
        ? c
            .val(colorName)
            .trim()
            .split(/[\s,]+/)
            .map(Number)
        : [255, 255, 255, 255]);
  const height = textHeight ? Math.round(textHeight) : uiTextHeight(),
    pr = textPixelRatio(),
    rasterHeight = Math.round(height * pr),
    key = JSON.stringify([value, face, point, height, pr, scale, textScale, maxWidth, outline, emboss, color, align, bottom, languageRevision]);
  if (el._componentText?.key === key) return el._componentText;
  const state = { key, value, point, font: null };
  el._componentText = state;
  el._nativeTextVersion = (el._nativeTextVersion || 0) + 1;
  el.setAttribute('aria-label', value);
  el.dataset.guiSnap = '';
  const position = width => {
    let x = align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%';
    // half the width is rounded down in the screen's real pixels, as the engine places it
    if (/^Text$/i.test(c?.val('Type') || '') && align !== 'center')
      x = `calc(-50% + ${(Math.trunc((width * pr) / 2) / pr) * (align === 'left' ? 1 : -1)}px)`;
    el.style.transform = `translate(${x},${bottom ? '50%' : '-50%'})`;
  };
  Object.assign(el.style, {
    fontFamily: fontFamily(face),
    fontSize: (dialogFontPixels(height, point) * textScale) / scale + 'px',
    fontWeight: '700',
    fontKerning: 'none',
    letterSpacing: '0',
    whiteSpace: 'pre',
    lineHeight: '1',
    color: `rgba(${color.slice(0, 3).join(',')},${(color[3] ?? 255) / 255})`
  });
  el.style.filter = '';
  el.style.textShadow = '';
  el.textContent = value;
  position(0);
  if (!value || !textScale) {
    el._nativeTextVersion = (el._nativeTextVersion || 0) + 1;
    el.replaceChildren();
    return state;
  }
  const render = () => {
    if (el._componentText !== state) return;
    for (let pt = point; ; pt--) {
      const pixels = dialogFontPixels(rasterHeight, pt),
        font = componentFont(face, pixels);
      if (!font) {
        loadComponentFont(face, pixels).then(font => {
          if (font) render();
        });
        return;
      }
      if (!font.has(value)) {
        font.ensure(value).then(render);
        return;
      }
      if (ownFace && maxWidth && (font.measure(value) / scale / pr) * textScale > maxWidth && pt > 6) continue;
      state.point = pt;
      state.font = font;
      paintNativeText(el, value, font, {
        scaleX: (scale * pr) / textScale,
        scaleY: (scale * pr) / textScale,
        top: color,
        outline,
        emboss,
        screenHeight: rasterHeight,
        quadScale: textScale
      });
      position((Math.max(2, Math.ceil(font.measure(value) / 2) * 2) + (outline ? 2 : emboss ? 1 : 0)) / pr);
      return;
    }
  };
  render();
  return state;
}
