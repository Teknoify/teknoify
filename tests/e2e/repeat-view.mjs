// Repeat view: load a page twice in one profile. On the second view every hashed CSS/JS/font/sprite file must come
// from the browser cache, without a download or a revalidation request.
// Usage: npm run e2e:repeat -- <origin>
import { launch, visitor, pool, originArg, finish } from './lib/browser.mjs';

const origin = originArg();
const browser = await launch();
const problems = [];
let total = 0;
const hashed = (u) => u.startsWith(`${origin}/`) && /\.[0-9a-f]{8}\.(css|js|woff2|svg)$/.test(new URL(u).pathname);

const check = (p) => async () => {
    const { ctx } = await visitor(browser);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    let second = false;
    const urls = new Map();
    const responses = new Map();
    const fromMemory = new Set();
    cdp.on('Network.requestWillBeSent', (e) => { if (second) urls.set(e.requestId, e.request.url); });
    cdp.on('Network.requestServedFromCache', (e) => fromMemory.add(e.requestId));
    cdp.on('Network.responseReceived', (e) => responses.set(e.requestId, e.response));
    for (const view of [1, 2]) {
        second = view === 2;
        await page.goto('about:blank');
        await page.goto(`${origin}${p}`, { waitUntil: 'load', timeout: 60000 });
        await page.waitForTimeout(2500);
    }
    let n = 0;
    for (const [id, url] of urls) {
        if (!hashed(url)) continue;
        n++;
        if (!fromMemory.has(id) && !responses.get(id)?.fromDiskCache) problems.push(`${p}: ${new URL(url).pathname} fetched again (HTTP ${responses.get(id)?.status ?? '?'})`);
    }
    if (!n) problems.push(`${p}: no hashed asset seen; are asset names still content-hashed?`);
    total += n;
    await ctx.close();
};
await pool(['/', '/pages/kvkk', '/pages/investment-analytics', '/pages/ai-agent', '/demo/'].map(check), 3);
await browser.close();
finish('Repeat view', problems, `${total} hashed asset requests, all from cache`);
