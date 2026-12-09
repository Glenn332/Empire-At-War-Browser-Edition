import { db } from '../gamedata.js';
import { fontFamily } from '../fonts.js';
import { loadNativeFont, nativeFont, nativeTextMask, nativeTextPixels } from '../nativefont.js';
import { dialogFontPixels } from './dialogtext.js';
import { historyChart, logColor } from './galacticlogdata.js';

export function historyLabels(ends, height, screenHeight = 0) {
  const labels = ends.map((value, i) => {
    const y = screenHeight ? (Math.floor(screenHeight * value + 0.5) - 0.5) / screenHeight : value;
    return { i, y: y + height > 1 ? y - height : y, compare: y + height > 1 ? y + height : y };
  });
  if (labels.length === 2) {
    const gap = Math.abs(labels[0].compare - labels[1].compare);
    if (gap < height) labels[0].y += height - gap;
  }
  if (labels.length === 3) {
    const order = labels.slice().sort((a, b) => b.compare - a.compare),
      gap1 = order[0].compare - order[1].compare,
      gap2 = order[1].compare - order[2].compare;
    if (gap1 < height) order[0].y += height - gap1;
    if (gap2 < height) order[2].y -= height - gap2;
  }
  // More than three sides (mods): the engine's three-label rule generalised. The middle label stays put and
  // the others are pushed outward until no two overlap; names pushed past the bottom or top of the chart image
  // (0 to 1.05) are stacked back inside, moving only as many as needed. When there are more names than fit,
  // they share the height evenly instead.
  if (labels.length > 3) {
    const order = labels.slice().sort((a, b) => b.compare - a.compare || a.i - b.i),
      mid = order.length >> 1,
      top = 0,
      bottom = 1.05 - height;
    if (bottom - top < (order.length - 1) * height) {
      const step = (bottom - top) / (order.length - 1);
      order.forEach((l, k) => (l.y = bottom - k * step));
    } else {
      for (let k = mid - 1; k >= 0; k--) order[k].y = Math.max(order[k].y, order[k + 1].y + height);
      for (let k = mid + 1; k < order.length; k++) order[k].y = Math.min(order[k].y, order[k - 1].y - height);
      order[0].y = Math.min(order[0].y, bottom);
      for (let k = 1; k < order.length; k++) order[k].y = Math.min(order[k].y, order[k - 1].y - height);
      order.at(-1).y = Math.max(order.at(-1).y, top);
      for (let k = order.length - 2; k >= 0; k--) order[k].y = Math.max(order[k].y, order[k + 1].y + height);
    }
  }
  return labels.map(({ i, y }) => ({ i, y }));
}
// `front` is the series drawn last (on top), as when its name is hovered. The canvas carries each label's box in
// canvas pixels (`labels`) so the dialog can tell which name the mouse is over.
export function drawHistory(chart, game, front = -1) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 512, 256);
  const point = p => [256 * p.x, (256 * (p.y + 0.05)) / 1.1],
    half = 5 / 1024;
  const colors = [],
    order = chart.series.map((_, i) => i).filter(i => i !== front);
  if (chart.series[front]) order.push(front);
  for (const series of chart.series) {
    const f = db.faction(series.player.faction),
      mine = series.player.faction === game.me,
      color =
        game.simplifiedFactionColors && (mine || (f.bool('Is_Playable') && !f.bool('Is_Neutral')))
          ? db.constants.vec(mine ? 'Player_Color' : 'Enemy_Color', f.vec('Color', [255, 255, 255]))
          : f.vec('Color', [255, 255, 255]);
    colors.push(logColor(color));
  }
  for (const index of order) {
    const series = chart.series[index];
    ctx.fillStyle = colors[index];
    for (let i = 1; i < series.points.length; i++) {
      const a = series.points[i - 1],
        b = series.points[i],
        dx = b.x - a.x,
        dy = b.y - a.y,
        length = Math.hypot(dx, dy);
      if (!length) continue;
      const ox = (-dy / length) * half,
        oy = (dx / length) * half;
      const corners = [
        { x: a.x + ox, y: a.y + oy },
        { x: b.x + ox, y: b.y + oy },
        { x: b.x - ox, y: b.y - oy },
        { x: a.x - ox, y: a.y - oy }
      ].map(point);
      ctx.beginPath();
      ctx.moveTo(...corners[0]);
      for (const p of corners.slice(1)) ctx.lineTo(...p);
      ctx.closePath();
      ctx.fill();
    }
  }
  const size = dialogFontPixels(innerHeight, 24),
    bitmap = nativeFont('EmpireAtWar-Bold', size);
  canvas.labels = [];
  for (const label of historyLabels(
    chart.series.map(s => s.points.at(-1).y),
    (bitmap?.height || size) / innerHeight,
    innerHeight
  )) {
    const series = chart.series[label.i],
      f = db.faction(series.player.faction),
      last = point({ x: (Math.floor(innerWidth * 1.51 + 0.5) - 0.5) / innerWidth, y: label.y });
    const name = db.t(f.str('Text_ID')) || f.name;
    ctx.save();
    ctx.fillStyle = colors[label.i];
    ctx.translate(...last);
    ctx.scale(256 / innerWidth, 256 / 1.1 / innerHeight);
    ctx.font = `${size}px ${fontFamily('EmpireAtWar-Bold')}`;
    ctx.textBaseline = 'top';
    let glyphs = null,
      width,
      height = bitmap?.height || size;
    if (bitmap) {
      const image = nativeTextPixels(nativeTextMask(bitmap, name), { top: colors[label.i] });
      glyphs = document.createElement('canvas');
      glyphs.width = width = image.width;
      glyphs.height = height = image.height;
      glyphs.getContext('2d').putImageData(new ImageData(image.pixels, image.width, image.height), 0, 0);
    } else width = ctx.measureText(name).width;
    // Mod faction names can be longer than the space right of the chart: narrow them to fit, not cut them off.
    const room = ((512 - 1 - last[0]) * innerWidth) / 256,
      squeeze = width > room ? room / width : 1;
    ctx.scale(squeeze, 1);
    if (glyphs) ctx.drawImage(glyphs, 0, 0);
    else ctx.fillText(name, 0, 0);
    ctx.restore();
    canvas.labels.push({
      i: label.i,
      x: last[0],
      y: last[1],
      w: (width * squeeze * 256) / innerWidth,
      h: (height * 256) / 1.1 / innerHeight
    });
  }
  return canvas;
}
export async function renderHistory(owner, d) {
  const prepare = async () => {
    const bitmap = await loadNativeFont('EmpireAtWar-Bold', dialogFontPixels(innerHeight, 24));
    await bitmap?.ensure(
      historyChart(owner.game.galaxy, owner.historyMetric)
        ?.series.map(series => {
          const faction = db.faction(series.player.faction);
          return db.t(faction.str('Text_ID')) || faction.name;
        })
        .join('') || ''
    );
  };
  await prepare();
  if (owner.dialog !== d) return;
  // Hovering a faction name draws that faction's line on top of the others.
  let shown = null,
    labels = [],
    front = -1;
  const paint = () => {
    if (!shown) return;
    const canvas = drawHistory(shown, owner.game, front);
    labels = canvas.labels;
    d.setImage('IDC_DATA_CHART_IMAGE', canvas.toDataURL());
  };
  const control = d.ctl('IDC_DATA_CHART_IMAGE'),
    image = control?._image || control;
  const hover = e => {
    let next = -1;
    if (e && image) {
      const r = image.getBoundingClientRect(),
        x = ((e.clientX - r.left) / r.width) * 512,
        y = ((e.clientY - r.top) / r.height) * 256;
      next = labels.find(l => x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h)?.i ?? -1;
    }
    if (next === front) return;
    front = next;
    paint();
  };
  const leave = () => hover(null);
  image?.addEventListener('pointermove', hover);
  image?.addEventListener('pointerleave', leave);
  const refresh = () => {
    const metric = owner.historyMetric,
      // every side's line in multiplayer too: the galaxy is the same on every page, so nothing is hidden by it
      chart = historyChart(owner.game.galaxy, metric);
    const captions = {
      economy: 'TEXT_AXIS_ECONOMY',
      military: 'TEXT_AXIS_MILITARY',
      planets: 'TEXT_AXIS_PLANETS',
      tech: 'TEXT_AXIS_TECH_LEVEL'
    };
    if (!chart) {
      shown = null;
      labels = [];
      d.setText('IDC_Y_CAPTION', '');
      d.setImage('IDC_DATA_CHART_IMAGE', '');
      for (const id of ['IDC_STATIC_START', 'IDC_STATIC_MIDDLE', 'IDC_STATIC_END', 'IDC_Y_MIN', 'IDC_Y_MAX']) d.setText(id, '');
      return;
    }
    d.setText('IDC_Y_CAPTION', db.t(captions[metric]));
    shown = chart;
    paint();
    d.imageFrame('IDC_DATA_CHART_IMAGE', true);
    d.setText('IDC_STATIC_START', '0');
    d.setText('IDC_STATIC_MIDDLE', String(Math.trunc(chart.cycles / 2)));
    d.setText('IDC_STATIC_END', String(chart.cycles));
    d.setText('IDC_Y_MIN', metric === 'military' ? '0%' : '0');
    d.setText('IDC_Y_MAX', metric === 'military' ? '100%' : String(Math.trunc(chart.maximum)));
  };
  const kinds = { IDC_RADIO_ECONOMY: 'economy', IDC_RADIO_MILITARY: 'military', IDC_RADIO_PLANETS: 'planets', IDC_RADIO_TECH: 'tech' };
  d.radios(
    Object.keys(kinds),
    Object.keys(kinds).find(id => kinds[id] === owner.historyMetric),
    id => {
      owner.state.metric = owner.historyMetric = kinds[id];
      refresh();
    }
  );
  refresh();
  let generation = 0;
  const resize = async () => {
    const version = ++generation;
    await prepare();
    if (version === generation && owner.dialog === d) refresh();
  };
  addEventListener('resize', resize);
  const unsubscribe = d.onLanguageRefresh(resize);
  return () => {
    generation++;
    image?.removeEventListener('pointermove', hover);
    image?.removeEventListener('pointerleave', leave);
    unsubscribe();
    removeEventListener('resize', resize);
  };
}
