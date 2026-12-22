// Settled full-page screenshots of every page at 1440x900 and 390x844 (reduced motion, winter off, consent stored).
// Usage: npm run e2e:shots -- <origin> <outdir>      Env: PAGES=/,/pages/kvkk  VIEWPORTS=1440x900
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, visitor, pool, originArg } from './lib/browser.mjs';
import { PAGES, pageName } from './lib/pages.mjs';

const origin = originArg();
const outdir = process.argv[3];
if (!outdir) {
    console.error('Usage: shots.mjs <origin> <outdir>');
    process.exit(2);
}
mkdirSync(outdir, { recursive: true });
const pages = process.env.PAGES ? process.env.PAGES.split(',') : PAGES;
const viewports = (process.env.VIEWPORTS || '1440x900,390x844').split(',').map((v) => v.split('x').map(Number));
const browser = await launch();
const shoot = (p, [width, height]) => async () => {
    const { ctx } = await visitor(browser, { width, height, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(`${origin}${p}?winter=off`, { waitUntil: 'load', timeout: 60000 });
    await page.evaluate(async () => {
        await document.fonts.ready;
        for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) {
            scrollTo(0, y);
            // two painted frames, so observers fire here even on a busy machine
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 60))));
        }
        scrollTo(0, 0);
    });
    await page.waitForTimeout(2500);
    // Settled means two captures in a row are identical (counters have finished, text has its final position).
    let image = await page.screenshot({ fullPage: true });
    for (let tries = 0; tries < 6; tries++) {
        await page.waitForTimeout(700);
        const next = await page.screenshot({ fullPage: true });
        const settled = next.equals(image);
        image = next;
        if (settled) break;
    }
    writeFileSync(path.join(outdir, `${pageName(p)}-${width}.png`), image);
    await ctx.close();
};
const tasks = viewports.flatMap((v) => pages.map((p) => shoot(p, v)));
await pool(tasks, Number(process.env.E2E_CONCURRENCY) || 4);
await browser.close();
console.log(`${tasks.length} screenshots in ${outdir}`);
