// Redraws the stills of the 3D animals after their models change.
// Run: CHROME_BIN=/path/to/chrome node packages/teacher/scripts/animalPictures.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { pretendGraphicsCard } from '../e2e/graphicsCard.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const folder = `${root}src/features/widgets/sticker/`;
mkdirSync(`${folder}animals`, { recursive: true });
const server = await createServer({ root, server: { port: 0, open: false } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  await page.addInitScript(pretendGraphicsCard);
  await page.goto(new URL('robots.txt', server.resolvedUrls.local[0]).href);
  for (const theme of ['light', 'dark']) {
    const pictures = await page.evaluate(async (theme) => {
      const { drawAnimal, HEADROOM } = await import('/src/features/scene3d/animals.ts');
      const { ANIMALS } = await import('/src/features/scene3d/animalModels.ts');
      const { paint } = await import('/src/features/scene3d/stage.ts');
      const names = Object.keys(ANIMALS), cell = 128, still = 320;
      const strip = Object.assign(document.createElement('canvas'), { width: cell * names.length, height: cell });
      const large = document.createElement('canvas'), box = still * 2;
      // Drawn at twice the size, then the sticker's box is cut out of it.
      large.width = large.height = Math.round(box * HEADROOM);
      const pictures = {};
      const cut = (canvas, x, size) => {
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(large, (large.width - box) / 2, large.height - box, box, box, x, 0, size, size);
      };
      const encode = (canvas, quality) => canvas.toDataURL('image/webp', quality).split(',')[1];
      names.forEach((name, i) => {
        paint(large, (stage, width, height) => drawAnimal(stage, width, height, name, {}, theme));
        cut(strip, i * cell, cell);
        const single = Object.assign(document.createElement('canvas'), { width: still, height: still });
        cut(single, 0, still);
        pictures[`animals/${name}-${theme}.webp`] = encode(single, 0.82);
      });
      pictures[`animals-${theme}.webp`] = encode(strip, 0.6);
      return pictures;
    }, theme);
    for (const [name, picture] of Object.entries(pictures)) {
      const bytes = Buffer.from(picture, 'base64');
      writeFileSync(folder + name, bytes);
      console.log(name, bytes.length);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
