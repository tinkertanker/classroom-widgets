// Run: CHROME_BIN=/path/to/chrome pnpm --filter @classroom-widgets/teacher e2e:3d
// Failure modes: the wheel's pointer, its
// caption and the removed name disagree; a second draw or roll starts during
// the first; dice and their total disagree or are lost on reload; a drag pokes
// an animal, or a click or key does not; an animal does not return to rest;
// fireworks block the board, cannot be stopped or leave something behind;
// a press during their fade-out flashes the board; anything draws while the
// board is idle; reduced motion still moves; a
// browser without WebGL, or whose driver rejects the shaders, shows a blank or
// a board stuck under a night sky; a wheel opened after a draw on the reel
// points at another name; one of two Celebrate widgets misses the show's end;
// a damaged saved roll hangs the page; the timer's running animal costs a
// frame of script, is lost on reload, or takes the timer down with it when its
// code or WebGL is missing. widgetLoading.mjs checks that boards
// without 3D download none of it, which only a production build can show.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createStepLog, newTeacherContext, prepareEvidence, startStack, waitUntil } from './harness.mjs';
import { pretendGraphicsCard } from './graphicsCard.mjs';
import { STORAGE_KEY, WidgetType, timerState, workspaceStorage } from './perf/fixtures.mjs';

const evidence = prepareEvidence('scene3d', ['scene3d.txt', 'board.png', 'fireworks.png', 'reduced-motion.png', 'no-webgl.png', 'no-graphics-card.png', 'shaders-fail.png', 'timer-animal.png', 'timer-digits.png']);
const { step, check, failures, write } = createStepLog(join(evidence, 'scene3d.txt'));
const STAMP = 10, DICE = 28, CELEBRATE = 29;
const at = (x, y, width, height) => ({ position: { x, y }, size: { width, height } });
const wheel = (names) => ({ type: WidgetType.RANDOMISER, ...at(30, 70, 350, 300), state: { input: names.join('\n'), choices: names, removedChoices: [], view: 'wheel' } });
const dice = { type: DICE, ...at(410, 70, 350, 330) };
const animal = { type: STAMP, ...at(800, 260, 150, 150), state: { stickerType: 'frog' } };
const celebrate = { type: CELEBRATE, ...at(800, 70, 300, 130) };
const timer = { type: WidgetType.TIMER, ...at(1050, 260, 250, 306), state: timerState({ seconds: 300, running: true }) };

let stack, browser;
const errors = [];

async function openBoard(widgets, { init, hasCard = true, ...options } = {}) {
  const context = await newTeacherContext(browser, options);
  await context.addInitScript(([key, value]) => { if (!localStorage.getItem(key)) localStorage.setItem(key, value); }, [STORAGE_KEY, JSON.stringify(workspaceStorage(widgets))]);
  // Counts every frame asked for and every WebGL draw.
  await context.addInitScript(() => {
    window.work = { frames: 0, draws: 0 };
    const request = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) => { window.work.frames++; return request.call(window, callback); };
    for (const name of ['drawElementsInstanced', 'drawArraysInstanced']) {
      const draw = WebGL2RenderingContext.prototype[name];
      WebGL2RenderingContext.prototype[name] = function (...args) { window.work.draws++; return draw.apply(this, args); };
    }
  });
  if (hasCard) await context.addInitScript(pretendGraphicsCard);
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(stack.teacherUrl);
  return page;
}
// The control bars appear on hover; a click in the page reaches them either way.
const press = (page, name) => page.evaluate((text) => {
  const button = [...document.querySelectorAll('button')].find((b) => (b.textContent.trim() || b.title) === text);
  if (!button) throw new Error(`No button ${text}`);
  const isOff = button.disabled || button.ariaDisabled === 'true';
  button.click();
  return !isOff;
}, name);
const saved = (page, type) => page.evaluate(([key, wanted]) => {
  const { workspaces, currentWorkspaceId } = JSON.parse(localStorage.getItem(key));
  const { widgets, widgetStates } = workspaces[currentWorkspaceId];
  return new Map(widgetStates).get(widgets.find((widget) => widget.type === wanted).id);
}, [STORAGE_KEY, type]);
const isStill = async (page, ms = 1500) => {
  const before = await page.evaluate(() => ({ ...window.work }));
  await page.waitForTimeout(ms);
  const after = await page.evaluate(() => ({ ...window.work }));
  return { frames: after.frames - before.frames, draws: after.draws - before.draws };
};
const picture = (page, name) => page.getByRole('button', { name }).locator('canvas').first()
  .evaluate((canvas) => canvas.toDataURL());

// An animal is a still picture until the pointer reaches it.
async function wakeFrog(page) {
  const frog = page.getByRole('button', { name: 'Frog sticker' });
  await frog.locator('img').waitFor();
  assert.equal(await frog.locator('canvas').count(), 0);
  await page.mouse.move(5, 5);
  await frog.hover();
  await frog.locator('canvas').waitFor();
  await waitUntil(() => frog.locator('img').evaluate((img) => getComputedStyle(img).opacity === '0'), 'the live animal takes over');
}

try {
  stack = await startStack();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] });

  for (const names of [['Aisha', 'Ben'], ['Al', '王小明', 'فاطمة', '🦊 Fox'], Array.from({ length: 200 }, (_, i) => `Student ${i + 1}`)]) {
    await check(`wheel with ${names.length} names: pointer, caption and removed name agree`, async () => {
      const page = await openBoard([wheel(names)]);
      await page.getByText('Ready to spin').waitFor({ state: 'attached' });
      await page.waitForTimeout(500);
      assert.ok(await press(page, 'Randomise!!'));
      await waitUntil(() => page.evaluate(() => document.querySelector('[data-testid="wheel-caption"]')), 'the caption appears');
      await page.evaluate(() => {
        // The passing caption is read from the wheel's angle, so its last value is the pointer's.
        const caption = document.querySelector('[data-testid="wheel-caption"]');
        new MutationObserver(() => { window.pointedAt = caption.textContent; }).observe(caption, { childList: true, characterData: true, subtree: true });
      });
      await page.waitForTimeout(1000);
      assert.equal(await press(page, 'Loading').catch(() => false), false, 'no second draw during the first');
      const winner = page.locator('[data-winner]');
      await winner.waitFor({ timeout: 8000 });
      const name = await winner.textContent();
      assert.ok(names.includes(name));
      assert.equal(await page.evaluate(() => window.pointedAt), name, 'the pointer rests on the winner');
      assert.equal(await page.getByRole('status').filter({ hasText: 'was picked' }).textContent(), `${name} was picked`);
      await press(page, 'Remove option');
      await waitUntil(async () => (await saved(page, WidgetType.RANDOMISER)).removedChoices.length === 1, 'the removal is saved');
      const state = await saved(page, WidgetType.RANDOMISER);
      assert.deepEqual([state.removedChoices, state.view], [[name], 'wheel']);
      await page.context().close();
    });
  }

  const page = await openBoard([wheel(['Aisha', 'Ben', 'Chloe', 'Dev', 'Ethan', 'Farah']), dice, animal, celebrate, timer]);
  await wakeFrog(page);
  await page.waitForTimeout(2000);

  await check('dice show, state and save the same numbers, and keep them on reload', async () => {
    for (let i = 0; i < 3; i++) await page.evaluate(() => document.querySelector('[aria-label="More dice"]').click());
    assert.ok(await press(page, 'Roll'));
    await page.waitForTimeout(200);
    assert.equal(await press(page, 'Roll'), false, 'no second roll during the first');
    await page.getByRole('status').filter({ hasText: 'total' }).waitFor({ state: 'attached', timeout: 6000 });
    const { values } = await saved(page, DICE);
    const total = values.reduce((sum, value) => sum + value, 0);
    assert.equal(values.length, 5);
    assert.equal(await page.getByRole('status').filter({ hasText: 'total' }).textContent(), `${values.join(' and ')}, total ${total}`);
    assert.equal(await page.getByTestId('dice-total').textContent(), `${values.join(' + ')} = ${total}`);
    await page.reload();
    await waitUntil(async () => await page.getByTestId('dice-total').count() && await page.getByTestId('dice-total').textContent() === `${values.join(' + ')} = ${total}`, 'the total survives a reload');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(evidence, 'board.png') });
  });

  await check('an animal answers a click, Enter and Space but not a drag, and returns to rest', async () => {
    const frog = page.getByRole('button', { name: 'Frog sticker' });
    await wakeFrog(page);
    const rest = await picture(page, 'Frog sticker');
    const moves = async () => {
      await page.waitForTimeout(400);
      return await picture(page, 'Frog sticker') !== rest;
    };
    await frog.click();
    assert.ok(await moves(), 'a click starts a trick');
    await frog.click();
    await page.waitForTimeout(2500);
    assert.equal(await picture(page, 'Frog sticker'), rest, 'the rest pose returns, even after an interrupted trick');
    for (const key of ['Enter', ' ']) {
      await frog.press(key);
      assert.ok(await moves(), `${key} starts a trick`);
      await page.waitForTimeout(2500);
    }
    const box = await frog.boundingBox();
    await page.mouse.move(box.x + 75, box.y + 75);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 150, { steps: 6 });
    await page.mouse.up();
    assert.equal(await moves(), false, 'a drag is not a poke');
    assert.ok((await frog.boundingBox()).y > box.y + 50, 'the drag moved the animal');
  });

  await check('a tap on a touch screen pokes an animal, and a touch drag moves it without waking it', async () => {
    const touch = await openBoard([animal], { hasTouch: true });
    const frog = touch.getByRole('button', { name: 'Frog sticker' });
    await frog.locator('img').waitFor();
    const { x, y } = await frog.boundingBox();
    const cdp = await touch.context().newCDPSession(touch);
    const send = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await send('touchStart', { x: x + 75, y: y + 75 });
    for (let i = 1; i <= 6; i++) await send('touchMove', { x: x + 75 + i * 10, y: y + 75 + i * 10 });
    await send('touchEnd');
    await waitUntil(async () => (await frog.boundingBox()).y > y + 40, 'the drag moved the animal');
    assert.equal(await frog.locator('canvas').count(), 0, 'a drag leaves the still picture');
    const moved = await frog.boundingBox();
    await touch.touchscreen.tap(moved.x + 75, moved.y + 75);
    await frog.locator('canvas').waitFor();
    await touch.waitForTimeout(400);
    const during = await picture(touch, 'Frog sticker');
    await touch.waitForTimeout(2500);
    assert.notEqual(during, await picture(touch, 'Frog sticker'), 'a tap starts a trick');
    await touch.context().close();
  });

  await check('fireworks leave the board usable, stop on Escape or the button, and clean up', async () => {
    const overlays = () => page.locator('body > canvas').count();
    const clock = page.locator('.react-draggable').filter({ has: page.getByTestId('timer-face') });
    for (const stop of [() => page.keyboard.press('Escape'), () => page.getByRole('button', { name: 'Stop fireworks' }).click()]) {
      await page.getByRole('button', { name: 'Fireworks' }).click();
      await page.getByRole('button', { name: 'Stop fireworks' }).waitFor();
      const before = await clock.textContent();
      await page.waitForTimeout(2600);
      assert.notEqual(await clock.textContent(), before, 'the timer keeps counting');
      await page.getByRole('button', { name: 'One more!' }).click();
      if (stop.toString().includes('Escape')) await page.screenshot({ path: join(evidence, 'fireworks.png') });
      await stop();
      await waitUntil(async () => await overlays() === 0, 'the overlay goes', { tries: 60 });
      assert.equal(await page.getByRole('button', { name: 'Stop fireworks' }).count(), 0);
    }
  });

  await check('a press while the night sky fades does not bring it back, which would flash the board', async () => {
    await page.getByRole('button', { name: 'Fireworks' }).click();
    await page.getByRole('button', { name: 'Stop fireworks' }).waitFor();
    await page.waitForTimeout(1500);
    await page.keyboard.press('Escape');
    assert.ok(await press(page, '🎆One more!'));
    await waitUntil(async () => await page.getByRole('button', { name: 'Stop fireworks' }).count() === 0, 'the show still ends', { tries: 30 });
  });

  await check('nothing is drawn while the board is idle', async () => {
    const quiet = await openBoard([wheel(['Aisha', 'Ben', 'Chloe']), dice, animal, celebrate]);
    await wakeFrog(quiet);
    await press(quiet, 'Randomise!!');
    await press(quiet, 'Roll');
    await quiet.locator('[data-winner]').waitFor({ timeout: 8000 });
    await waitUntil(async () => await quiet.locator('body > canvas').count() === 1, 'confetti starts');
    await waitUntil(async () => await quiet.locator('body > canvas').count() === 0, 'confetti ends', { tries: 300 });
    await quiet.waitForTimeout(500);
    assert.deepEqual(await isStill(quiet, 5000), { frames: 0, draws: 0 });
    await quiet.context().close();
  });

  await check('reduced motion gives results without movement', async () => {
    const calm = await openBoard([wheel(['Aisha', 'Ben', 'Chloe']), dice, animal, celebrate], { reducedMotion: 'reduce' });
    await wakeFrog(calm);
    await calm.waitForTimeout(1500);
    await calm.evaluate(() => { window.work.draws = 0; });
    await press(calm, 'Randomise!!');
    await calm.waitForTimeout(800);
    assert.ok(await calm.evaluate(() => window.work.draws) < 40, 'the wheel is drawn once or twice, not animated');
    await calm.locator('[data-winner]').waitFor();
    await press(calm, 'Roll');
    await calm.getByRole('status').filter({ hasText: 'total' }).waitFor({ state: 'attached', timeout: 1000 });
    await calm.getByRole('button', { name: 'Frog sticker' }).click();
    await calm.waitForTimeout(400);
    await calm.screenshot({ path: join(evidence, 'reduced-motion.png') });
    await calm.context().close();
  });

  await check('without WebGL each element shows its flat version', async () => {
    const flat = await openBoard([wheel(['Aisha', 'Ben', 'Chloe']), dice, animal, celebrate], {
      init: () => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type.startsWith('webgl') ? null : original.call(this, type, ...rest); };
      },
    });
    await flat.getByRole('button', { name: 'Frog sticker' }).waitFor();
    await flat.waitForTimeout(1000);
    await press(flat, 'Randomise!!');
    await press(flat, 'Roll');
    await flat.getByRole('status').filter({ hasText: 'total' }).waitFor({ state: 'attached', timeout: 6000 });
    await flat.getByRole('button', { name: 'Remove option' }).waitFor({ state: 'attached', timeout: 8000 });
    await flat.getByRole('button', { name: 'Fireworks' }).click();
    await flat.waitForTimeout(300);
    await flat.screenshot({ path: join(evidence, 'no-webgl.png') });
    await flat.context().close();
  });

  await check('a wheel opened after a draw on the reel points at the name drawn', async () => {
    const reel = wheel(['Aisha', 'Ben']);
    delete reel.state.view;
    const page = await openBoard([reel]);
    await page.getByRole('button', { name: 'Randomise!!' }).waitFor({ state: 'attached' });
    // Draws Ben, whose wedge is yellow; Aisha's, the first on the wheel, is red.
    await page.evaluate(() => { Math.random = () => 0; });
    await press(page, 'Randomise!!');
    await page.getByRole('button', { name: 'Remove option' }).waitFor({ state: 'attached', timeout: 8000 });
    for (let i = 0; i < 2; i++) {
      await press(page, 'Show as a 3D wheel');
      assert.equal(await page.locator('[data-winner]').textContent(), 'Ben');
      await page.waitForTimeout(1200);
      const [red, green, blue] = await page.locator('.prize-wheel canvas').evaluate((canvas) => {
        const { width, height } = canvas;
        // Just above the name, a little inside the rim at three o'clock.
        return [...canvas.getContext('2d').getImageData(Math.round(width * 0.68), Math.round(height * 0.43), 1, 1).data];
      });
      assert.ok(red > 180 && green > 140 && blue < 150, `the wedge at the pointer is Ben's: ${[red, green, blue]}`);
      await press(page, 'Show as a reel');
    }
    await page.context().close();
  });

  await check('two Celebrate widgets share a show and both hear it end', async () => {
    const page = await openBoard([celebrate, { ...celebrate, ...at(400, 400, 300, 130) }]);
    await page.getByRole('button', { name: 'Fireworks' }).nth(1).waitFor();
    await page.getByRole('button', { name: 'Fireworks' }).first().click();
    await page.getByRole('button', { name: 'One more!' }).waitFor();
    await page.getByRole('button', { name: 'Fireworks', exact: false }).filter({ hasNotText: 'Stop' }).first().click();
    await waitUntil(async () => await page.getByRole('button', { name: 'One more!' }).count() === 2, 'both join the show');
    await page.keyboard.press('Escape');
    await waitUntil(async () => await page.getByRole('button', { name: 'One more!' }).count() === 0, 'both reset');
    await page.context().close();
  });

  await check('a damaged saved roll starts afresh', async () => {
    for (const values of [[], [0, 9], 'x']) {
      const page = await openBoard([{ ...dice, state: { values, hasRolled: true } }]);
      await page.getByText('Ready to roll').waitFor({ timeout: 8000 });
      await page.context().close();
    }
  });

  const runner = (page) => page.getByRole('button', { name: /^Timer runner/ });
  const runnerName = async (page) => (await runner(page).getAttribute('aria-label')).match(/runner: (\w+)/)[1];
  const runnerArt = (page) => page.locator('.react-draggable img[src^="blob:"]').filter({ visible: true });
  const drawnRunner = async (page) => await runnerArt(page).count() === 1;
  const nextRunner = (page) => runner(page).dispatchEvent('click');

  await check('clicking the timer runner reaches a 3D animal, which is saved and runs without script', async () => {
    const page = await openBoard([timer]);
    await runner(page).waitFor();
    assert.equal(await runnerName(page), 'Hamster');
    await nextRunner(page);
    assert.equal(await runnerName(page), 'Cat');
    await waitUntil(() => drawnRunner(page), 'the cat is drawn');
    await waitUntil(async () => (await saved(page, WidgetType.TIMER)).creature === 'cat', 'the cat is saved');
    await page.reload();
    await runner(page).waitFor();
    assert.equal(await runnerName(page), 'Cat');
    await waitUntil(() => drawnRunner(page), 'the cat is drawn again');
    await runner(page).focus();
    for (const name of ['Dog', 'Bunny']) {
      await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label').match(/runner: (\w+)/)?.[1]), name, 'focus stays on the runner');
      await page.getByRole('status').filter({ hasText: name }).waitFor({ state: 'attached' });
    }
    await page.waitForTimeout(1500);
    assert.equal((await isStill(page, 3000)).draws, 0, 'running needs no WebGL');
    await page.screenshot({ path: join(evidence, 'timer-animal.png') });
    await page.context().close();
  });

  await check('the timer toolbar changes the runner, or removes it, while the timer runs', async () => {
    const page = await openBoard([timer]);
    await runner(page).waitFor();
    await page.getByTestId('timer-face').hover({ force: true });
    await page.getByRole('button', { name: 'Choose timer runner' }).click();
    const picker = page.getByRole('group', { name: 'Timer runner' });
    await picker.getByRole('button', { name: 'Elephant' }).click();
    assert.equal(await runnerName(page), 'Elephant');
    await waitUntil(() => drawnRunner(page), 'the elephant is drawn');
    await page.screenshot({ path: join(evidence, 'timer-runner-picker.png') });
    await picker.getByRole('button', { name: 'No runner' }).click();
    assert.equal(await runner(page).count(), 0);
    await waitUntil(async () => (await saved(page, WidgetType.TIMER)).creature === 'none', 'no runner is saved');
    await page.reload();
    await page.getByRole('button', { name: 'Pause' }).waitFor({ state: 'attached' });
    assert.equal(await runner(page).count(), 0, 'and stays away after a reload');
    await page.context().close();
  });

  await check('the timer ring always has a runner: on load, after a pause and across the picker', async () => {
    const page = await openBoard([{ ...timer, state: timerState({ seconds: 300, running: true, creature: 'dog' }) }], {
      init: () => {
        window.emptyRing = 0;
        const look = () => {
          const ring = document.querySelector('[aria-label^="Timer runner:"]')?.parentElement;
          const hasArt = ring && (ring.querySelector('svg') || [...ring.querySelectorAll('img')].some((picture) => getComputedStyle(picture).visibility === 'visible'));
          if (ring && !hasArt) window.emptyRing++;
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }
    });
    await waitUntil(() => drawnRunner(page), 'the dog is drawn');
    assert.equal(await page.evaluate(() => window.emptyRing), 0, 'on load');
    await page.getByRole('button', { name: 'Pause' }).dispatchEvent('click');
    await waitUntil(async () => await runner(page).count() === 0, 'the runner leaves');
    await page.getByRole('button', { name: 'Resume' }).dispatchEvent('click');
    await waitUntil(() => drawnRunner(page), 'the dog is back');
    assert.equal(await page.evaluate(() => window.emptyRing), 0, 'after a pause');
    await page.getByTestId('timer-face').hover({ force: true });
    await page.getByRole('button', { name: 'Choose timer runner' }).click();
    const picker = page.getByRole('group', { name: 'Timer runner' });
    for (const name of ['Hamster', 'Panda']) {
      await picker.getByRole('button', { name, exact: true }).click();
      await waitUntil(async () => await drawnRunner(page) === (name === 'Panda'), `the ${name} shows`);
    }
    assert.equal(await page.evaluate(() => window.emptyRing), 0, 'across the picker');
    await page.context().close();
  });

  await check('no running animal reaches the digits of the smallest timer', async () => {
    // 44:44 is the widest time. These animals come closest to it.
    const animals = ['cat', 'bunny', 'panda', 'chick'];
    const page = await openBoard(animals.map((creature, i) => ({ type: WidgetType.TIMER, ...at(20 + i * 260, 100, 250, 306), state: timerState({ seconds: 2699, running: true, creature }) })));
    const pictures = page.locator('[aria-label^="Timer runner:"]').locator('..').locator('img');
    await waitUntil(async () => await pictures.count() === animals.length * 2, 'the animals are drawn');
    await page.addStyleTag({ content: 'html { background: #fff !important } * { visibility: hidden !important } .digits, .digits * { visibility: visible !important; color: #000 !important }' });
    const ring = await page.locator('.react-draggable').first().getByText(/^44:\d\d$/).evaluate((time) => {
      // A copy, which the countdown does not change.
      const copy = time.cloneNode(true);
      copy.className += ' digits';
      copy.lastElementChild.textContent = '44';
      time.after(copy);
      time.style.display = 'none';
      const { x, y, width, height } = copy.closest('[data-testid="timer-visual-shell"]').getBoundingClientRect();
      return { x, y, width, height };
    });
    const ink = (await page.screenshot({ clip: ring, path: join(evidence, 'timer-digits.png') })).toString('base64');
    // An animal passes every angle, so only distances from the ring's centre matter.
    const reach = await page.evaluate(async (ink) => {
      const pixels = async (src) => {
        const image = Object.assign(new Image(), { src });
        await image.decode();
        const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const distances = ({ data, width, height }, isDrawn, scale, centreY) => {
        const found = [];
        for (let i = 0; i < width * height; i++) {
          if (isDrawn(data, i * 4)) found.push(Math.hypot(i % width + 0.5 - width / 2, Math.floor(i / width) + 0.5 - centreY) * scale);
        }
        return found;
      };
      const digits = await pixels(`data:image/png;base64,${ink}`);
      const farthestDigit = distances(digits, (data, i) => data[i] < 128, 1, digits.height / 2).reduce((a, b) => Math.max(a, b), 0);
      const nearestAnimal = [];
      for (const picture of document.querySelectorAll('[data-testid="timer-visual-shell"] img')) {
        const art = await pixels(picture.src);
        const scale = picture.clientWidth / art.width;
        const cell = picture.parentElement.parentElement;
        // Turned upside down, so the top of the picture is its nearest edge to the centre.
        const centreY = (cell.offsetTop + picture.clientHeight - cell.offsetParent.clientHeight / 2) / scale;
        nearestAnimal.push(distances(art, (data, i) => data[i + 3] > 64, scale, centreY).reduce((a, b) => Math.min(a, b)));
      }
      return { farthestDigit, nearestAnimal };
    }, ink);
    step(`the digits reach ${reach.farthestDigit.toFixed(1)} px from the centre, the animals come to ${reach.nearestAnimal.map((d) => d.toFixed(1)).join(', ')}`);
    assert.ok(reach.farthestDigit > 50, 'the digits are seen');
    assert.ok(Math.min(...reach.nearestAnimal) > reach.farthestDigit + 1);
    await page.context().close();
  });

  await check('quick clicks on the timer runner do not freeze the page', async () => {
    const page = await openBoard([timer]);
    await runner(page).waitFor();
    await page.waitForTimeout(1000);
    const answers = (action) => Promise.race([action, new Promise((_, reject) => { setTimeout(reject, 5000, new Error('the page froze')); })]);
    for (let i = 0; i < 60; i++) await answers(page.evaluate(() => document.querySelector('[aria-label^="Timer runner"]').click()));
    assert.equal(await answers(runnerName(page)), 'Panda');
    await page.context().close();
  });

  await check('a board saved with the flat penguin keeps it', async () => {
    const page = await openBoard([{ ...timer, state: timerState({ seconds: 300, running: true, creature: 'penguin' }) }]);
    await runner(page).waitFor();
    assert.equal(await runnerName(page), 'Cartoon');
    await page.waitForTimeout(1000);
    assert.equal(await drawnRunner(page), false);
    await page.context().close();
  });

  await check('with reduced motion the timer runner stands still, also when the setting changes', async () => {
    const page = await openBoard([{ ...timer, state: timerState({ seconds: 300, running: true, creature: 'cat' }) }]);
    await waitUntil(() => drawnRunner(page), 'the cat is drawn');
    const moving = () => page.evaluate(() => document.getAnimations().filter((a) => a.effect.getTiming().iterations === Infinity && a.effect.target.closest('.react-draggable')).length);
    const strides = () => runnerArt(page).evaluate(async (picture) => (await (await fetch(picture.src)).text()).includes('acTL'));
    assert.equal(await moving(), 1);
    assert.equal(await strides(), true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await waitUntil(async () => await moving() === 0 && !await strides(), 'it stops');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await waitUntil(async () => await moving() === 1 && await strides(), 'it runs again');
    await page.context().close();
  });

  await check('without a graphics card the flat versions show', async () => {
    const page = await openBoard([wheel(['Aisha', 'Ben', 'Chloe']), dice, animal, celebrate, { ...timer, state: timerState({ seconds: 300, running: true, creature: 'cat' }) }], { hasCard: false });
    await page.getByRole('button', { name: 'Frog sticker' }).click();
    await press(page, 'Roll');
    await press(page, 'Randomise!!');
    await page.getByRole('button', { name: 'Fireworks' }).click();
    await page.getByRole('button', { name: 'Remove option' }).waitFor({ state: 'attached', timeout: 8000 });
    await waitUntil(async () => await runnerName(page) === 'Pip', 'a flat creature runs');
    assert.equal(await page.evaluate(() => window.work.draws), 0);
    await page.screenshot({ path: join(evidence, 'no-graphics-card.png') });
    await page.context().close();
  });

  await check('a timer whose animal cannot load or draw keeps counting with a flat runner', async () => {
    for (const kind of ['no code', 'no WebGL']) {
      const page = await openBoard([], { init: kind === 'no WebGL' ? () => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type.startsWith('webgl') ? null : original.call(this, type, ...rest); };
      } : undefined });
      if (kind === 'no code') await page.route(/RunningAnimal/, (route) => route.abort());
      await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [STORAGE_KEY, JSON.stringify(workspaceStorage([{ ...timer, state: timerState({ seconds: 300, running: true, creature: 'cat' }) }]))]);
      await page.reload();
      await runner(page).waitFor();
      await waitUntil(async () => await runnerName(page) === 'Pip', `${kind}: a flat creature takes over`);
      const face = page.locator('.react-draggable').filter({ has: page.getByTestId('timer-face') });
      const before = await face.textContent();
      await page.waitForTimeout(1500);
      assert.notEqual(await face.textContent(), before, `${kind}: the timer keeps counting`);
      await nextRunner(page);
      assert.equal(await runnerName(page), 'Tortoise', `${kind}: a click still changes the runner`);
      await page.context().close();
    }
  });

  await check('where the shaders fail, each element falls back and nothing covers the board', async () => {
    const page = await openBoard([wheel(['Aisha', 'Ben', 'Chloe']), dice, animal, celebrate], {
      init: () => {
        const read = WebGL2RenderingContext.prototype.getProgramParameter;
        WebGL2RenderingContext.prototype.getProgramParameter = function (program, name) {
          return name === this.LINK_STATUS ? false : read.call(this, program, name);
        };
      },
    });
    const frog = page.getByRole('button', { name: 'Frog sticker' });
    await frog.click();
    await press(page, 'Roll');
    await page.getByRole('status').filter({ hasText: 'total' }).waitFor({ state: 'attached', timeout: 6000 });
    await press(page, 'Randomise!!');
    await page.getByRole('button', { name: 'Remove option' }).waitFor({ state: 'attached', timeout: 8000 });
    for (let i = 0; i < 2; i++) {
      await page.getByRole('button', { name: 'Fireworks' }).click();
      await waitUntil(() => page.evaluate(() => document.querySelectorAll('body > div[aria-hidden="true"]').length >= 60), 'paper squares fall instead');
      assert.equal(await page.getByRole('button', { name: 'Stop fireworks' }).count(), 0);
      await waitUntil(() => page.evaluate(() => document.querySelectorAll('body > div[aria-hidden="true"], body > canvas').length === 0), 'the board is clear again', { tries: 100 });
    }
    assert.equal(await page.locator('.prize-wheel').count(), 0);
    assert.equal(await frog.locator('canvas').count(), 0);
    assert.ok(Number(await frog.locator('img').evaluate((img) => getComputedStyle(img).opacity)) === 1);
    await page.screenshot({ path: join(evidence, 'shaders-fail.png') });
    await page.context().close();
  });

  await check('no browser errors', () => assert.deepEqual(errors, []));
  step(`Evidence: ${evidence}`);
  assert.deepEqual(failures, []);
} finally {
  write();
  await browser?.close();
  await stack?.stop();
}
