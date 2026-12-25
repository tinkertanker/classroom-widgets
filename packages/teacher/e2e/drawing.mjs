// Run: CHROME_BIN=/path/to/chrome pnpm --filter @classroom-widgets/teacher e2e:drawing
// Failure modes: D opening while the teacher types or under a dialog, sticker
// mode surviving the pen button, keys or focus reaching the covered board
// (Cmd+K launcher) while drawing, shapes landing away from the pointer, fast
// strokes ending short and fast eraser sweeps skipping lines, Shift not
// constraining, colour and thickness keys not reaching the next stroke, the
// eraser removing untouched shapes, undo/redo/clear losing work or being
// reverted by a gesture in progress, panel clicks drawing ink, the panel not
// fitting a phone, and drawings lost when the layer is closed and reopened.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createStepLog, newTeacherContext, prepareEvidence, startStack } from './harness.mjs';

const evidence = prepareEvidence('drawing', ['drawing.txt', 'white.png', 'see-through.png', 'black.png', 'shortcuts.png', 'phone.png']);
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

  // A "d" typed into the widget search, or pressed on a launcher item, belongs
  // to the dialog, not the drawing layer.
  await page.keyboard.press('Control+k');
  const search = page.getByRole('textbox', { name: 'Search widgets' });
  await search.fill('Timer');
  await search.press('d');
  assert.equal(await search.inputValue(), 'Timerd', 'the search box receives the d');
  await search.fill('Timer');
  await search.press('ArrowDown');
  await page.keyboard.press('d');
  await page.waitForTimeout(500);
  assert.equal(await layer.count(), 0, 'D under an open dialog leaves the drawing layer closed');
  await search.fill('Timer');
  await search.press('Enter');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  step('PASS: D typed into the widget search or on a launcher item does not open drawing');

  // The pen button replaces sticker mode, whose banner would cover the panel.
  await page.evaluate(() => window.setStickerMode(true, 'star'));
  await page.getByText('Sticker Mode Active').waitFor();
  await page.getByRole('button', { name: 'Draw on screen' }).click();
  await layer.waitFor();
  assert.equal(await page.getByText('Sticker Mode Active').count(), 0);
  assert.equal(await layer.getAttribute('data-background'), 'white');
  assert.equal(await page.getByRole('button', { name: 'Pen', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'toolbar', 'focus moves to the panel');
  assert.ok(await page.evaluate(() => Boolean(document.querySelector('.board-scroll-container')?.closest('[inert]'))), 'covered board is inert');
  step('PASS: the pen button ends sticker mode and opens a white layer that takes focus from the covered board');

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

  // A fast pen flick with one move event still ends under the pointer.
  await page.keyboard.press('p');
  await drag([200, 700], [600, 700], { steps: 1 });
  near((await shapes())[3].box.right, 600, 12, 'fast stroke reaches the release point');
  await page.keyboard.press('Control+z');
  step('PASS: a one-move pen flick ends at the release point');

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

  // One fast move from above the arrow to below it still erases it.
  await drag([350, 570], [350, 630], { steps: 1 });
  assert.equal((await shapes()).length, 3, 'a sweep across the arrow erases it');
  await page.keyboard.press('Control+z');
  assert.equal((await shapes()).length, 4);
  step('PASS: a fast eraser sweep across a thin arrow erases it');

  await page.keyboard.press('Control+z');
  assert.equal((await shapes()).length, 5);
  await page.keyboard.press('Control+Shift+z');
  assert.equal((await shapes()).length, 4);
  await page.keyboard.press('Delete');
  assert.equal((await shapes()).length, 0);
  await page.keyboard.press('Control+z');
  assert.equal((await shapes()).length, 4);
  step('PASS: undo restores the erased rectangle, redo erases it again, Delete clears and undo brings everything back');

  // Delete pressed mid-erase waits for the gesture instead of being reverted by it.
  await page.mouse.move(1100, 150);
  await page.mouse.down();
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  await page.mouse.up();
  assert.equal((await shapes()).length, 4);
  // The earlier Delete is still redoable: the gesture kept redo history.
  await page.keyboard.press('Control+Shift+z');
  assert.equal((await shapes()).length, 0, 'redo history survives the gesture');
  await page.keyboard.press('Control+z');
  assert.equal((await shapes()).length, 4);
  step('PASS: Delete and undo during an erase gesture change nothing and keep redo history');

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
  await page.getByTitle('More widgets (⌘K)').waitFor();
  await page.waitForTimeout(500);
  assert.equal(await page.getByRole('dialog').count(), 0, 'Cmd/Ctrl+K pressed while drawing does not open the launcher later');
  step('PASS: ? shows the shortcut list; Escape closes it, then the layer, and the widget bar returns without a leaked launcher');

  await page.keyboard.press('d');
  await layer.waitFor();
  assert.equal((await shapes()).length, 4);
  step('PASS: D reopens the layer with the drawing kept');

  // On a phone the panel wraps, and Stop drawing stays on screen for touch.
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await page.getByRole('toolbar', { name: 'Drawing tools' }).boundingBox();
  assert.ok(panel.x >= 0 && panel.x + panel.width <= 390, `panel fits the phone width: ${JSON.stringify(panel)}`);
  await page.screenshot({ path: join(evidence, 'phone.png') });
  await page.getByRole('button', { name: 'Stop drawing' }).click({ trial: false });
  await layer.waitFor({ state: 'detached' });
  step('PASS: at 390 px the panel fits and Stop drawing closes the layer');

  assert.deepEqual(errors, []);
  step('PASS: no page errors');
} finally {
  write();
  await browser?.close();
  await stack?.stop();
}
