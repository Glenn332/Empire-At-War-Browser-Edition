import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rasterAvailable = process.argv.includes('--raster');
const makeEl = () => ({
  hidden: true,
  src: '',
  alt: '',
  className: '',
  style: { setProperty() {} },
  dataset: {},
  attrs: {},
  children: [],
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  },
  getAttribute(k) {
    return this.attrs[k];
  },
  appendChild(child) {
    this.children.push(child);
  },
  getContext() {
    return {
      font: '',
      measureText(text) {
        return { width: String(text).length * 7 };
      }
    };
  }
});

globalThis.document = {
  body: { classList: { add() {} }, insertBefore() {} },
  fonts: { add() {} },
  createElement: makeEl
};
globalThis.window = { devicePixelRatio: 1, innerWidth: 1024, innerHeight: 768 };
globalThis.innerWidth = 1024;
globalThis.innerHeight = 768;
globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = () => 1;
globalThis.fetch = async input => {
  const path = decodeURIComponent(String(input));
  if (path.startsWith('api/find?q=')) return new Response('[]');
  if (path.includes('Data/Fonts/Raster/') && rasterAvailable) {
    const height = +path.split('~')[1];
    const advance = 5,
      glyphHeight = height + 4;
    return new Response(
      JSON.stringify({
        height: glyphHeight,
        ascent: height,
        face: 'Arial',
        widths: Array(256).fill(advance),
        offsets: Array.from({ length: 256 }, (_, i) => i * advance * glyphHeight),
        mask: Buffer.alloc(256 * advance * glyphHeight).toString('base64')
      })
    );
  }
  return new Response(null, { status: 404 });
};

const { db } = await import('../public/js/gamedata.js');
db.constants = {
  str: name =>
    ({
      Corruption_Choice_Name: 'Choice0',
      Corruption_Choice_Icon_Name: 'icon0.tga',
      Corruption_Choice_Benefit: 'TEXT_BENEFIT',
      Corruption_Mission_Requirement_Icon_Name: 'req0.tga'
    })[name] || ''
};
db.text.set('TEXT_BENEFIT', 'Alpha beta gamma delta epsilon zeta eta theta iota kappa');
db.text.set('TEXT_CORRUPTION_REQUIRED', 'Bring a Defiler unit to corrupt this planet.');
db.text.set('TEXT_PLANETARY_CORRUPTION_INFO', 'Corruption Info');
db.text.set('TEXT_CORRUPTION_TITLE', 'Corrupt Planet');
db.text.set('TEXT_CORRUPTION_REQUIREMENT', 'Requirements');
db.text.set('CHOICE0', 'Intimidation');

const { CorruptionPanel } = await import('../public/js/game/corruptionpanel.js');

const makePanel = () => {
  const signals = [];
  const texts = new Map();
  const game = {
    battle: null,
    mouse: { in: true },
    keys: new Set(['KeyA']),
    galaxy: { players: [{ faction: 'Underworld', credits: 5000 }], fleets: [] },
    me: 'Underworld',
    story: { signal: (name, value) => signals.push([name, value]) }
  };
  const panel = Object.create(CorruptionPanel.prototype);
  panel.game = game;
  panel.open = false;
  panel.state = null;
  panel.root = makeEl();
  panel.blocker = makeEl();
  panel.picture = makeEl();
  panel.title = makeEl();
  panel.planetName = makeEl();
  panel.defiler = [makeEl(), makeEl()];
  panel.textLabels = new Map(panel.defiler.map(el => [el, {}]));
  panel.comps = new Map([
    ['CORRUPT_PLANET_DEFILER_00', { val: () => '2 100' }],
    ['CORRUPT_TEXT00A', { val: () => '4 120' }]
  ]);
  panel.columns = [
    {
      button: { el: makeEl(), img: makeEl() },
      title: makeEl(),
      cost: makeEl(),
      text: [makeEl(), makeEl(), makeEl(), makeEl()],
      header: makeEl(),
      slots: Array.from({ length: 8 }, () => ({ img: makeEl(), text: makeEl() }))
    }
  ];
  panel.setText = (el, value) => texts.set(el, value);
  panel.reflowText = () => {};
  panel.refresh = () => {};
  return { panel, signals, texts };
};

const planet = {
  type: { name: 'Honoghr', str: () => '' },
  currentCorruption: -1,
  corruptionKind: null,
  destroyed: false
};
const actor = { owner: 'Underworld', dead: false };
const choices = [{ type: 0, cost: 500, missionType: -1, missionCount: 0, units: [], planets: [] }];

if (rasterAvailable) {
  const loaded = makePanel();
  assert.equal(await loaded.panel.show({ actor, planet, choices, info: true }), true);
  assert(loaded.panel.wrapFont !== null, 'loads bitmap font when raster JSON exists');
  assert(loaded.panel.wrapFont8 !== null, 'loads 8pt bitmap font when raster JSON exists');
  assert(loaded.texts.get(loaded.panel.columns[0].text[0]).length > 0);
  assert(loaded.texts.get(loaded.panel.columns[0].text[1]).length > 0);
  assert(loaded.texts.get(loaded.panel.defiler[0]).length > 0);
  console.log('CorruptionPanel loaded-font case passed');
} else {
  // Missing raster fonts (playeaw.com web build): panel must still open and wrap text via canvas measurement.
  const missing = makePanel();
  assert.equal(await missing.panel.show({ actor, planet, choices, info: true }), true);
  assert.equal(missing.panel.open, true);
  assert.equal(missing.panel.wrapFont, null);
  assert.equal(missing.panel.wrapFont8, null);
  assert.equal(missing.panel.root.hidden, false);
  assert.deepEqual(missing.signals, [['STORY_OPEN_CORRUPTION', 'Honoghr']]);
  assert(missing.texts.get(missing.panel.columns[0].text[0]).length > 0);
  assert(missing.texts.get(missing.panel.columns[0].text[1]).length > 0, 'benefit text wraps across lines without raster font');
  assert(missing.texts.get(missing.panel.defiler[0]).length > 0);
  assert(missing.texts.get(missing.panel.defiler[1]).length > 0, 'info text wraps across lines without raster font');

  // Already open: show() must still return false.
  assert.equal(await missing.panel.show({ actor, planet, choices }), false);

  // Run the loaded-font case in a clean process because loadNativeFont caches font lookups per module instance.
  execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--raster'], { stdio: 'inherit' });
  console.log('CorruptionPanel opens and wraps text with and without raster fonts');
}
