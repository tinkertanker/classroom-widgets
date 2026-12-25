// Run: CHROME_BIN=/path/to/chrome pnpm --filter @classroom-widgets/teacher e2e:drawing
// Failure modes: D opening while the teacher types, keys leaking to the board
// (Cmd+K launcher) while drawing, shapes landing away from the pointer, Shift
// not constraining, colour and thickness keys not reaching the next stroke,
// the eraser removing untouched shapes, undo/redo/clear losing work, panel
// clicks drawing ink, and drawings lost when the layer is closed and reopened.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createStepLog, newTeacherContext, prepareEvidence, startStack } from './harness.mjs';

const evidence = prepareEvidence('drawing', ['drawing.txt', 'white.png', 'see-through.png', 'black.png', 'shortcuts.png']);
const { step, write } = createStepLog(join(evidence, 'drawing.txt'));
let stack;
let browser;

try {
  stack = await startStack();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  const context = await newTeacherContext(browser, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(stack.teacherUrl);
  await page.getByTitle('More widgets (⌘K)').waitFor();

  const layer = page.getByTestId('drawing-layer');
  const shapes = () => page.locator('svg[aria-label="Drawing canvas"] > path').evaluateAll(paths => paths.map(path => {
    const box = path.getBBox();
    return {
      fill: path.getAttribute('fill'),
      stroke: path.getAttribute('stroke'),
      width: Number(path.getAttribute('stroke-width')),
      opacity: Number(path.getAttribute('opacity')),
      box: { x: box.x, y: box.y, right: box.x + box.width, bottom: box.y + box.height },
    };
  }));
  const drag = async (from, to, { shift = false, steps = 12 } = {}) => {
    await page.mouse.move(...from);
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.down();
    await page.mouse.move(...to, { steps });
    await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
  };
  const near = (actual, expected, slack, label) => assert.ok(Math.abs(actual - expected) <= slack, `${label}: ${actual} not within ${slack} of ${expected}`);

  // Typing a "d" in the widget search must not open the drawing layer.
  await page.keyboard.press('Control+k');
  const search = page.getByRole('textbox', { name: 'Search widgets' });
  await search.fill('Timer');
  await search.press('d');
  assert.equal(await layer.count(), 0, 'D while typing leaves the drawing layer closed');
  await search.fill('Timer');
  await search.press('Enter');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  step('PASS: D typed into the widget search does not open drawing');

  await page.keyboard.press('d');
  await layer.waitFor();
  assert.equal(await layer.getAttribute('data-background'), 'white');
  assert.equal(await page.getByRole('button', { name: 'Pen', exact: true }).getAttribute('aria-pressed'), 'true');
  step('PASS: D opens a white drawing layer with the pen selected');

  // A wavy pen stroke with the default colour and size.
  await page.mouse.move(200, 330);
  await page.mouse.down();
  for (let x = 200; x <= 420; x += 5) await page.mouse.move(x, 330 + Math.sin((x - 200) / 25) * 30);
  await page.mouse.up();
  let drawn = await shapes();
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0].fill, '#e03131', 'default pen is red');
  near(drawn[0].box.x, 200, 10, 'pen starts under the pointer');
  near(drawn[0].box.right, 420, 10, 'pen ends under the pointer');
  step('PASS: pen stroke follows the pointer in red');

  // Colour 6 (blue), thicker by two steps, then a rectangle.
  await page.keyboard.press('6');
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  await page.keyboard.press('r');
  await drag([500, 200], [700, 300]);
  drawn = await shapes();
  assert.equal(drawn.length, 2);
  assert.equal(drawn[1].stroke, '#1971c2');
  assert.equal(drawn[1].width, 24, 'two ] steps from medium reach extra thick');
  assert.deepEqual(drawn[1].box, { x: 500, y: 200, right: 700, bottom: 300 });
  step('PASS: 6, ] ] and R draw a blue extra-thick rectangle exactly between the drag corners');

  // Shift makes a square from an uneven drag; [ thins the stroke again.
  await page.keyboard.press('[');
  await page.keyboard.press('[');
  await page.keyboard.press('o');
  await drag([800, 450], [900, 600], { shift: true });
  drawn = await shapes();
  const oval = drawn[2].box;
  near(oval.right - oval.x, 150, 1, 'Shift circle width');
  near(oval.bottom - oval.y, 150, 1, 'Shift circle height');
  assert.equal(drawn[2].width, 6);
  step('PASS: Shift+drag with O draws a circle sized by the longer side');

  await page.keyboard.press('a');
  await drag([200, 600], [500, 600]);
  await page.keyboard.press('h');
  await drag([200, 500], [500, 500], { steps: 20 });
  drawn = await shapes();
  assert.equal(drawn.length, 5);
  assert.ok(drawn[3].box.y < 600 && drawn[3].box.bottom > 600, 'arrow head spans both sides of the shaft');
  assert.equal(drawn[4].opacity, 0.4, 'highlighter is translucent');
  step('PASS: A draws an arrow with a head; H draws a translucent highlighter');

  // A click on a shape tool draws nothing; panel clicks never draw.
  await page.keyboard.press('l');
  await page.mouse.click(1000, 300);
  await page.getByRole('button', { name: 'Green' }).click();
  assert.equal((await shapes()).length, 5);
  step('PASS: clicks with the line tool and on the panel leave no ink');

  // Cmd/Ctrl+K must not open the launcher underneath the drawing.
  await page.keyboard.press('Control+k');
  assert.equal(await page.getByRole('textbox', { name: 'Search widgets' }).count(), 0);
  step('PASS: Cmd/Ctrl+K stays inside the drawing layer');

  await page.screenshot({ path: join(evidence, 'white.png') });

  // Eraser removes only the rectangle it crosses.
  await page.keyboard.press('e');
  await drag([600, 180], [600, 220]);
  drawn = await shapes();
  assert.equal(drawn.length, 4);
  assert.ok(!drawn.some(shape => shape.stroke === '#1971c2' && shape.width === 24), 'rectangle erased');
  step('PASS: eraser removes only the shape it touches');

  await page.keyboard.press('Control+z');
  assert.equal((await shapes()).length, 5);
  await page.keyboard.press('Control+Shift+z');
  assert.equal((await shapes()).length, 4);
  await page.keyboard.press('Delete');
  assert.equal((await shapes()).length, 0);
  await page.keyboard.press('Control+z');
  assert.equal((await shapes()).length, 4);
  step('PASS: undo restores the erased rectangle, redo erases it again, Delete clears and undo brings everything back');

  await page.keyboard.press('b');
  assert.equal(await layer.getAttribute('data-background'), 'clear');
  await page.screenshot({ path: join(evidence, 'see-through.png') });
  await page.keyboard.press('b');
  assert.equal(await layer.getAttribute('data-background'), 'black');
  await page.screenshot({ path: join(evidence, 'black.png') });
  await page.keyboard.press('b');
  assert.equal(await layer.getAttribute('data-background'), 'white');
  step('PASS: B cycles white, see-through and black backgrounds');

  await page.keyboard.press('?');
  await page.getByRole('region', { name: 'Drawing shortcuts' }).waitFor();
  await page.screenshot({ path: join(evidence, 'shortcuts.png') });
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('region', { name: 'Drawing shortcuts' }).count(), 0);
  assert.equal(await layer.count(), 1, 'first Escape only closes the shortcut list');
  await page.keyboard.press('Escape');
  await layer.waitFor({ state: 'detached' });
  step('PASS: ? shows the shortcut list; Escape closes it, then the drawing layer');

  await page.getByRole('button', { name: 'Draw on screen' }).click();
  await layer.waitFor();
  assert.equal((await shapes()).length, 4);
  step('PASS: the top bar button reopens the layer with the drawing kept');

  assert.deepEqual(errors, []);
  step('PASS: no page errors');
} finally {
  write();
  await browser?.close();
  await stack?.stop();
}
