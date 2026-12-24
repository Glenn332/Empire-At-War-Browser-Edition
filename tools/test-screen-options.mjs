// What a script can ask of its screens besides the elements themselves: windows that stay, live sliders, hints, texts of
// scenes, several fonts and locked boxes that answer. The page that draws a screen can be another player's, so what comes
// from another machine is checked too.
import assert from 'node:assert/strict';
import { LuaRef } from '../public/js/lua.js';
import { acceptedInput, cleanScreen, inputsOf, packScreen, ScreenBook } from '../public/js/game/modescreendata.js';

const call = () => Object.create(LuaRef.prototype);
const read = table => new ScreenBook().read('Test', table);
const sent = data => cleanScreen(JSON.parse(JSON.stringify(packScreen(data))));

const table = {
  Frame: 'Window',
  Stay_Open: true,
  On_Close: call(),
  Look: { Font: 'Eurostile, Bank Gothic, Segoe UI' },
  1: { Type: 'Slider', Low: 0, High: 359, Live: true, On_Change: call() },
  2: { Type: 'Button', Text: 'Wedge', Hint: 'The heaviest ship leads' },
  3: { Type: 'Text', Text: 'Standard', Hints: true },
  4: { Type: 'Plan', Loading: 'Preparing', On_Area: call(), Pieces: [] },
  5: { Type: 'Model', Object: 'X', Loading: 'Loading', Missing: 'No model' },
  6: { Type: 'Choice', Options: [{ Text: 'Hunt', Value: 'A', Tip: 'Looks for enemies' }, 'Plain'], On_Change: call() }
};
for (const data of [read(table), sent(read(table))]) {
  const [slider, button, line, plan, model, choice] = data.children;
  assert.equal(data.stay, true);
  assert.equal(data.look.Font, 'Eurostile, Bank Gothic, Segoe UI');
  assert.equal(slider.live, true);
  assert.equal(button.hint, 'The heaviest ship leads');
  assert.equal(line.hints, true);
  assert.equal(plan.loading, 'Preparing');
  assert.deepEqual([model.loading, model.missing], ['Loading', 'No model']);
  assert.deepEqual(choice.options.map(option => option.tip), ['Looks for enemies', undefined]);
  // "select all" is a box around everything
  const area = inputsOf(data).get(plan.area);
  assert.ok(acceptedInput(area, [-1e9, -1e9, 1e9, 1e9, false]));
}
assert.equal(read({ Frame: 'Window' }).stay, false, 'other windows close on a click beside them');
assert.equal(read({ Look: { Font: 'A"; } body { display: none' } }).look.Font, undefined);

// a locked box answers only when the script has something to say, a heading never
const boxes = read({ 1: { Type: 'Diagram', 1: { Type: 'Node', State: 'Locked', Value: 'a', On_Click: call() }, 2: { Type: 'Node', State: 'Heading', On_Click: call() }, 3: { Type: 'Node', State: 'Locked' } } }),
  [locked, heading, silent] = boxes.children[0].children,
  inputs = inputsOf(boxes);
assert.ok(acceptedInput(inputs.get(locked.click), ['a']));
assert.ok(!inputs.has(heading.click));
assert.equal(silent.click, undefined);
console.log('screen options ok');
