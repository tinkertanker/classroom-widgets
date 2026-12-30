// Redraws the stills of the 3D animals after their models change.
// Run: CHROME_BIN=/path/to/chrome node packages/teacher/scripts/animalPictures.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, server: { port: 0, open: false } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  await page.goto(new URL('robots.txt', server.resolvedUrls.local[0]).href);
  for (const theme of ['light', 'dark']) {
    const picture = await page.evaluate(async (theme) => {
      const { drawAnimal, HEADROOM } = await import('/src/features/scene3d/animals.ts');
      const { ANIMALS } = await import('/src/features/scene3d/animalModels.ts');
      const { paint } = await import('/src/features/scene3d/stage.ts');
      const names = Object.keys(ANIMALS), cell = 128;
      const strip = Object.assign(document.createElement('canvas'), { width: cell * names.length, height: cell });
      const large = document.createElement('canvas');
      // Drawn at four times the size, then the sticker's box is cut out of it.
      large.width = large.height = Math.round(cell * 4 * HEADROOM);
      const context = strip.getContext('2d');
      context.imageSmoothingQuality = 'high';
      names.forEach((name, i) => {
        paint(large, (stage, width, height) => drawAnimal(stage, width, height, name, {}, theme));
        context.drawImage(large, (large.width - cell * 4) / 2, large.height - cell * 4, cell * 4, cell * 4, i * cell, 0, cell, cell);
      });
      return strip.toDataURL('image/webp', 0.6).split(',')[1];
    }, theme);
    const file = `${root}src/features/widgets/sticker/animals-${theme}.webp`;
    writeFileSync(file, Buffer.from(picture, 'base64'));
    console.log(file, Buffer.from(picture, 'base64').length);
  }
} finally {
  await browser.close();
  await server.close();
}
