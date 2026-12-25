// Run: CHROME_BIN=/path/to/chrome pnpm --filter @classroom-widgets/teacher e2e:whiteboard
// Failure modes: ink landing away from the pointer (worst when the board is
// zoomed), resizing stretching the ink, the canvas swallowing the drag that
// should move the widget, the board colour not following the theme or not
// toggling, black ink vanishing on the blackboard, the whiteboard's keys
// leaking to the app (D opening the drawing layer) or two whiteboards sharing
// tools or ink, undo losing work, ink lost on reload, and the desktop panel
// not reporting strokes to the native shell.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createStepLog, newTeacherContext, prepareEvidence, startStack, waitUntil } from './harness.mjs';

const evidence = prepareEvidence('whiteboard', ['whiteboard.txt', 'whiteboard.png', 'blackboard.png', 'two-boards.png', 'small-help.png', 'panel.png']);
const { step, write } = createStepLog(join(evidence, 'whiteboard.txt'));
const STORAGE_KEY = 'classroom-widgets-storage-v2';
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

  const addWhiteboard = async () => {
    await page.keyboard.press('Control+k');
    const search = page.getByRole('textbox', { name: 'Search widgets' });
    await search.fill('Whiteboard');
    await search.press('Enter');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
  };
  const boards = page.locator('[data-board]');
  const wrapperOf = board => board.locator('xpath=ancestor::div[contains(@class, "widget-wrapper")][1]');
  const canvasOf = board => board.locator('svg[aria-label="Drawing canvas"]');
  // Shapes in the canvas's own units, with their colours.
  const shapesOf = board => canvasOf(board).locator('path').evaluateAll(paths => paths.map(path => {
    const box = path.getBBox();
    return {
      fill: path.getAttribute('fill'),
      stroke: path.getAttribute('stroke'),
      box: { x: box.x, y: box.y, right: box.x + box.width, bottom: box.y + box.height },
    };
  }));
  // Canvas units to page pixels, through any board zoom.
  const toClient = async (board, [x, y]) => {
    const metrics = await canvasOf(board).evaluate(svg => {
      const box = svg.getBoundingClientRect();
      return { left: box.left, top: box.top, scale: box.width / svg.clientWidth };
    });
    return [metrics.left + x * metrics.scale, metrics.top + y * metrics.scale];
  };
  const drag = async (board, from, to, { steps = 12 } = {}) => {
    const start = await toClient(board, from);
    const end = await toClient(board, to);
    await page.mouse.move(...start);
    await page.mouse.down();
    await page.mouse.move(...end, { steps });
    await page.mouse.up();
  };
  const near = (actual, expected, slack, label) => assert.ok(Math.abs(actual - expected) <= slack, `${label}: ${actual} not within ${slack} of ${expected}`);
  const backgroundOf = board => board.evaluate(element => getComputedStyle(element).backgroundColor);

  await addWhiteboard();
  const first = boards.first();
  await first.waitFor();
  assert.equal(await first.getAttribute('data-board'), 'white');
  assert.equal(await backgroundOf(first), 'rgb(255, 255, 255)');
  step('PASS: the chooser adds a Whiteboard, white in light mode');

  // A wavy pen stroke in the default black lands under the pointer.
  const wave = [];
  for (let x = 50; x <= 250; x += 5) wave.push([x, 120 + Math.sin((x - 50) / 25) * 25]);
  await page.mouse.move(...await toClient(first, wave[0]));
  await page.mouse.down();
  for (const point of wave) await page.mouse.move(...await toClient(first, point));
  await page.mouse.up();
  let drawn = await shapesOf(first);
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0].fill, '#1e1e1e', 'default ink is black');
  near(drawn[0].box.x, 50, 10, 'stroke starts under the pointer');
  near(drawn[0].box.right, 250, 10, 'stroke ends under the pointer');
  step('PASS: a pen stroke on the board follows the pointer in black');

  // Keys reach this board once it is focused: 6 (blue), R, then a rectangle.
  await page.keyboard.press('6');
  await page.keyboard.press('r');
  await drag(first, [300, 60], [450, 160]);
  drawn = await shapesOf(first);
  assert.equal(drawn.length, 2);
  assert.equal(drawn[1].stroke, '#1971c2');
  assert.deepEqual(drawn[1].box, { x: 300, y: 60, right: 450, bottom: 160 });
  await page.keyboard.press('Control+z');
  assert.equal((await shapesOf(first)).length, 1);
  await page.keyboard.press('Control+Shift+z');
  assert.equal((await shapesOf(first)).length, 2);
  step('PASS: 6 and R draw a blue rectangle exactly between the drag corners; undo and redo work');

  // With voice control on, two quick undos are chords, not a double-Ctrl
  // press. A lone double Ctrl still opens it, so the check can see it.
  const voiceHeading = page.getByRole('heading', { name: 'Voice Control' });
  await page.getByTitle('Menu', { exact: true }).click();
  await page.getByRole('menu').getByText('Voice Control').click();
  await page.keyboard.press('Escape');
  await first.getByTestId('whiteboard-grip').click();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  assert.equal(await voiceHeading.count(), 0, 'two quick undos do not start voice control');
  assert.equal((await shapesOf(first)).length, 0, 'both undos reached the board');
  await page.keyboard.press('Control');
  await page.keyboard.press('Control');
  await voiceHeading.waitFor();
  await page.getByRole('button', { name: 'Close' }).last().click();
  await voiceHeading.waitFor({ state: 'detached' });
  await page.getByTitle('Menu', { exact: true }).click();
  await page.getByRole('menu').getByText('Voice Control').click();
  await page.keyboard.press('Escape');
  await first.getByTestId('whiteboard-grip').click();
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+Shift+z');
  assert.equal((await shapesOf(first)).length, 2);
  step('PASS: with voice control on, two quick undos undo twice and do not start it; a double Ctrl does');

  // D picks the pen here instead of opening the full-screen drawing layer.
  await page.keyboard.press('d');
  assert.equal(await first.getByRole('button', { name: 'Pen', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByTestId('drawing-layer').count(), 0, 'D stays inside the focused whiteboard');
  assert.equal(await page.getByTitle('More widgets (⌘K)').count(), 1, 'the widget bar stays');
  step('PASS: D picks the pen in the focused whiteboard and does not open the drawing layer');
  await page.screenshot({ path: join(evidence, 'whiteboard.png') });

  // B turns it into a blackboard, where black ink and the black swatch show white.
  await page.keyboard.press('b');
  assert.equal(await first.getAttribute('data-board'), 'black');
  assert.equal(await backgroundOf(first), 'rgb(31, 42, 36)');
  assert.equal((await shapesOf(first))[0].fill, '#ffffff', 'black ink shows white on the blackboard');
  await page.keyboard.press('1');
  assert.equal(await first.getByRole('button', { name: 'White', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.screenshot({ path: join(evidence, 'blackboard.png') });
  step('PASS: B switches to a chalkboard-green blackboard with black ink shown white');

  // With the board zoomed to 150%, a line still lands under the pointer.
  for (let i = 0; i < 5; i++) await page.getByTitle('Zoom in').click();
  await page.getByTitle('Reset zoom').filter({ hasText: '150%' }).waitFor();
  await first.getByTestId('whiteboard-grip').click();
  await page.keyboard.press('l');
  await drag(first, [100, 220], [320, 220]);
  drawn = await shapesOf(first);
  assert.equal(drawn.length, 3);
  near(drawn[2].box.x, 100, 1, 'zoomed line start');
  near(drawn[2].box.right, 320, 1, 'zoomed line end');
  await page.getByTitle('Reset zoom').click();
  await page.getByTitle('Reset zoom').filter({ hasText: '100%' }).waitFor();
  step('PASS: at 150% board zoom a line lands under the pointer');

  // Resizing gives more room without stretching the ink.
  // Ink as drawn on screen, relative to the canvas, which a scaling bug changes.
  const renderedOf = board => canvasOf(board).evaluate(svg => {
    const origin = svg.getBoundingClientRect();
    return [...svg.querySelectorAll('path')].map(path => {
      const box = path.getBoundingClientRect();
      return [box.left - origin.left, box.top - origin.top, box.width, box.height].map(Math.round);
    });
  });
  const renderedBefore = await renderedOf(first);
  const before = await shapesOf(first);
  const svgBefore = await canvasOf(first).evaluate(svg => [svg.clientWidth, svg.clientHeight]);
  const wrapperBox = await wrapperOf(first).boundingBox();
  await page.mouse.move(wrapperBox.x + wrapperBox.width - 2, wrapperBox.y + wrapperBox.height - 2);
  await page.mouse.down();
  await page.mouse.move(wrapperBox.x + wrapperBox.width + 150, wrapperBox.y + wrapperBox.height + 60, { steps: 10 });
  await page.mouse.up();
  const svgAfter = await canvasOf(first).evaluate(svg => [svg.clientWidth, svg.clientHeight]);
  assert.ok(svgAfter[0] > svgBefore[0] + 100 && svgAfter[1] > svgBefore[1] + 30, `canvas grew: ${svgBefore} -> ${svgAfter}`);
  assert.deepEqual(await shapesOf(first), before, 'ink keeps its size and place');
  assert.deepEqual(await renderedOf(first), renderedBefore, 'ink is drawn at the same size and place');
  step('PASS: resizing grows the canvas and leaves the ink unscaled');

  // The grip moves the widget; a drag on the canvas draws instead.
  const grip = await first.getByTestId('whiteboard-grip').boundingBox();
  const movedFrom = await wrapperOf(first).boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 120, grip.y + grip.height / 2 + 80, { steps: 10 });
  await page.mouse.up();
  const movedTo = await wrapperOf(first).boundingBox();
  near(movedTo.x - movedFrom.x, 120, 2, 'grip moves the widget across');
  near(movedTo.y - movedFrom.y, 80, 2, 'grip moves the widget down');
  const count = (await shapesOf(first)).length;
  await drag(first, [60, 260], [200, 300]);
  assert.deepEqual(await wrapperOf(first).boundingBox(), movedTo, 'a canvas drag does not move the widget');
  assert.equal((await shapesOf(first)).length, count + 1);
  step('PASS: the grip moves the widget and a canvas drag draws without moving it');

  // A second whiteboard has its own ink, tools and colour.
  await addWhiteboard();
  await waitUntil(async () => (await boards.count()) === 2, 'second whiteboard appears');
  const second = boards.nth(1);
  assert.equal(await second.getAttribute('data-board'), 'white');
  assert.equal(await second.getByRole('button', { name: 'Pen', exact: true }).getAttribute('aria-pressed'), 'true');
  await drag(second, [40, 80], [180, 90]);
  await page.keyboard.press('2');
  assert.equal(await second.getByRole('button', { name: 'Red', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.equal(await first.getByRole('button', { name: 'Red', exact: true }).getAttribute('aria-pressed'), 'false', 'keys only reach the focused board');
  assert.equal((await shapesOf(second)).length, 1);
  assert.equal((await shapesOf(first)).length, count + 1);
  await page.screenshot({ path: join(evidence, 'two-boards.png') });
  step('PASS: two whiteboards keep separate ink, tools and colours');

  // A busy drawing: 40 strokes of about 60 points, to measure what it saves.
  const storedLength = () => page.evaluate(key => (localStorage.getItem(key) || '').length, STORAGE_KEY);
  const emptySize = await storedLength();
  await page.keyboard.press('p');
  for (let stroke = 0; stroke < 40; stroke++) {
    const y = 20 + (stroke % 20) * 9;
    const xStart = stroke < 20 ? 20 : 300;
    await page.mouse.move(...await toClient(second, [xStart, y]));
    await page.mouse.down();
    for (let x = xStart; x < xStart + 240; x += 4) await page.mouse.move(...await toClient(second, [x, y + Math.sin(x / 12) * 4]));
    await page.mouse.up();
  }
  assert.equal((await shapesOf(second)).length, 41);
  const savedShapeCounts = () => page.evaluate(key => {
    const stored = JSON.parse(localStorage.getItem(key) || '{}');
    const states = Object.values(stored.state?.workspaces ?? stored.workspaces ?? {}).flatMap(workspace => workspace.widgetStates ?? []);
    return states.map(([, state]) => state?.shapes?.length).filter(count => count !== undefined);
  }, STORAGE_KEY);
  await waitUntil(async () => (await savedShapeCounts()).includes(41), 'all 41 strokes are saved');
  const busyBytes = (await storedLength()) - emptySize;
  step(`PASS: a 40-stroke drawing adds ${busyBytes.toLocaleString('en')} characters to saved state`);

  // Ink and board colour survive a reload.
  const firstShapes = await shapesOf(first);
  await page.reload();
  await waitUntil(async () => (await boards.count()) === 2, 'both whiteboards come back');
  assert.equal(await boards.first().getAttribute('data-board'), 'black');
  assert.deepEqual(await shapesOf(boards.first()), firstShapes);
  assert.equal((await shapesOf(boards.nth(1))).length, 41);
  step('PASS: after a reload both boards keep their ink and the blackboard stays black');

  // A board just under its ink budget refuses a stroke that crosses it, rather
  // than growing saved state toward the browser's quota; clearing makes room.
  await page.evaluate(key => {
    const stored = JSON.parse(localStorage.getItem(key));
    for (const workspace of Object.values(stored.workspaces)) {
      for (const [, state] of workspace.widgetStates) {
        if (state?.shapes?.length === 41) {
          // Five points short of the 30,000-point budget, so the next stroke crosses it.
          const used = state.shapes.reduce((total, shape) => total + shape.points.length, 0);
          state.shapes.push({ id: 1, tool: 'pen', color: '#1e1e1e', size: 3, points: Array.from({ length: 30_000 - 5 - used }, (_, i) => [10 + (i % 100) / 10, 300, 0.5]) });
        }
      }
    }
    localStorage.setItem(key, JSON.stringify(stored));
  }, STORAGE_KEY);
  await page.reload();
  await waitUntil(async () => (await shapesOf(boards.nth(1))).length === 42, 'the nearly full board loads');
  const fullBoard = boards.nth(1);
  const fullMessage = fullBoard.getByRole('status');
  await fullBoard.getByTestId('whiteboard-grip').click();
  // A dot (three points) still fits under the budget.
  await page.mouse.click(...await toClient(fullBoard, [380, 200]));
  assert.equal((await shapesOf(fullBoard)).length, 43, 'a stroke within the budget is kept');
  assert.equal(await fullMessage.count(), 0);
  await drag(fullBoard, [400, 250], [600, 300], { steps: 30 });
  await fullMessage.waitFor();
  assert.match(await fullMessage.textContent(), /This board is full/);
  assert.equal((await shapesOf(fullBoard)).length, 43, 'the stroke over budget is not kept');
  await page.keyboard.press('Delete');
  assert.equal((await shapesOf(fullBoard)).length, 0);
  assert.equal(await fullMessage.count(), 0, 'clearing makes room and removes the message');
  await drag(fullBoard, [400, 250], [600, 300]);
  assert.equal((await shapesOf(fullBoard)).length, 1);
  step('PASS: just under its ink budget a board keeps a dot, refuses the stroke that crosses it with a message, and clearing it makes room');

  // On the smallest board the shortcut list scrolls inside it to its last row.
  const small = fullBoard;
  const smallBox = await wrapperOf(small).boundingBox();
  await page.mouse.move(smallBox.x + smallBox.width - 2, smallBox.y + smallBox.height - 2);
  await page.mouse.down();
  await page.mouse.move(smallBox.x + 100, smallBox.y + 100, { steps: 10 });
  await page.mouse.up();
  await small.getByTestId('whiteboard-grip').click();
  await page.keyboard.press('?');
  const help = small.getByRole('region', { name: 'Drawing shortcuts' });
  await help.evaluate(element => { element.scrollTop = element.scrollHeight; });
  const lastRow = await help.getByText('Whiteboard or blackboard').boundingBox();
  const boardBox = await small.boundingBox();
  assert.ok(boardBox.height <= 250, `board shrank to its minimum: ${boardBox.height}`);
  assert.ok(lastRow.y + lastRow.height <= boardBox.y + boardBox.height, 'the last shortcut is inside the board');
  await page.screenshot({ path: join(evidence, 'small-help.png') });
  await page.keyboard.press('Escape');
  step('PASS: on a minimum-size board the shortcut list scrolls to its last row inside the board');

  // Desktop panel: the same widget, themed by the dashboard, reporting each
  // stroke to the native shell through the panel bridge.
  const panelContext = await newTeacherContext(browser, { viewport: { width: 800, height: 480 }, deviceScaleFactor: 2 });
  await panelContext.addInitScript(() => {
    window.__CLASSROOM_WIDGETS_LINUX__ = true;
    window.__CLASSROOM_WIDGETS_LINUX_VERSION__ = 'e2e';
    window.panelMessages = [];
    window.classroomNativeBridge = {
      postMessage(message) {
        window.panelMessages.push(message);
        if (message.type === 'panel-ready') {
          setTimeout(() => window.classroomWidgetPanel?.receiveSnapshot({
            schemaVersion: 1, workspaceId: 'w', revision: 1, stateRevision: 1, widgetId: 'board-1', widgetType: 27,
            title: 'Whiteboard', preferredSize: { width: 800, height: 480 }, minimumSize: { width: 360, height: 280 },
            maximumSize: null, isResizable: true, maintainsAspectRatio: false, hidden: false,
            state: null, theme: 'dark', savedRandomiserLists: [],
          }), 0);
        }
      },
    };
  });
  const panel = await panelContext.newPage();
  panel.on('pageerror', error => errors.push(error.message));
  await panel.goto(`${stack.teacherUrl}/?surface=widget-panel&widgetId=board-1`);
  const panelBoard = panel.locator('[data-board]');
  await panelBoard.waitFor();
  assert.equal(await panelBoard.getAttribute('data-board'), 'black', 'a dark dashboard starts a blackboard');
  assert.equal(await panel.getByTestId('whiteboard-grip').count(), 0, 'panels move by their own title bar');
  await panel.keyboard.press('o');
  const panelCanvas = await canvasOf(panelBoard).boundingBox();
  await panel.mouse.move(panelCanvas.x + 60, panelCanvas.y + 60);
  await panel.mouse.down();
  await panel.mouse.move(panelCanvas.x + 220, panelCanvas.y + 160, { steps: 8 });
  await panel.mouse.up();
  await waitUntil(() => panel.evaluate(() => window.panelMessages.some(m => m.type === 'panel-state-change')), 'panel reports the stroke');
  const reported = await panel.evaluate(() => window.panelMessages.filter(m => m.type === 'panel-state-change').at(-1));
  assert.equal(reported.widgetId, 'board-1');
  assert.equal(reported.state.shapes.length, 1);
  assert.equal(reported.state.shapes[0].tool, 'ellipse', 'O reached the panel');
  // The shell has not echoed the first stroke; a second one still adds to it.
  await panel.keyboard.press('a');
  await panel.mouse.move(panelCanvas.x + 300, panelCanvas.y + 200);
  await panel.mouse.down();
  await panel.mouse.move(panelCanvas.x + 520, panelCanvas.y + 120, { steps: 8 });
  await panel.mouse.up();
  assert.equal(await canvasOf(panelBoard).locator('path').count(), 2, 'the oval and the arrow both show before any echo');
  await panel.screenshot({ path: join(evidence, 'panel.png') });

  // The shell echoes the first stroke; the panel then sends the queued second.
  const stateChanges = () => panel.evaluate(() => window.panelMessages.filter(m => m.type === 'panel-state-change'));
  assert.equal((await stateChanges()).length, 1, 'the second stroke waits for the first to be acknowledged');
  const snapshot = (revision, state) => ({
    schemaVersion: 1, workspaceId: 'w', revision, stateRevision: revision, widgetId: 'board-1', widgetType: 27,
    title: 'Whiteboard', preferredSize: { width: 800, height: 480 }, minimumSize: { width: 360, height: 280 },
    maximumSize: null, isResizable: true, maintainsAspectRatio: false, hidden: false,
    state, theme: 'dark', savedRandomiserLists: [],
  });
  await panel.evaluate(s => window.classroomWidgetPanel.receiveSnapshot(s), snapshot(2, reported.state));
  await waitUntil(async () => (await stateChanges()).length === 2, 'the queued stroke is reported');
  const queued = (await stateChanges())[1];
  assert.equal(queued.baseRevision, 2);
  assert.deepEqual(queued.state.shapes.map(shape => shape.tool), ['ellipse', 'arrow']);
  assert.equal(await canvasOf(panelBoard).locator('path').count(), 2, 'the echo of the first stroke does not drop the second');
  await panel.evaluate(s => window.classroomWidgetPanel.receiveSnapshot(s), snapshot(3, queued.state));
  assert.equal(await canvasOf(panelBoard).locator('path').count(), 2);

  // A restarted panel draws the ink the shell hands it.
  const restarted = await panelContext.newPage();
  restarted.on('pageerror', error => errors.push(error.message));
  await restarted.goto(`${stack.teacherUrl}/?surface=widget-panel&widgetId=board-1`);
  const restartedBoard = restarted.locator('[data-board]');
  await restartedBoard.waitFor();
  await restarted.evaluate(s => window.classroomWidgetPanel.receiveSnapshot(s), snapshot(4, { ...queued.state, board: 'white' }));
  await waitUntil(async () => (await canvasOf(restartedBoard).locator('path').count()) === 2, 'the restarted panel shows the saved ink');
  assert.equal(await restartedBoard.getAttribute('data-board'), 'white', 'a chosen board colour beats the dark theme');
  step('PASS: in a desktop panel the board follows the dark theme, takes keys, shows strokes at once, sends them in order as the shell acknowledges, and restores them after a restart');

  assert.deepEqual(errors, []);
  step('PASS: no page errors');
} finally {
  write();
  await browser?.close();
  await stack?.stop();
}
