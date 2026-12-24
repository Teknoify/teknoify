// CSP crawl: every page × {desktop, touch} × consent {accept, reject} × winter {on, off}, scrolled top to bottom.
// Fails on any CSP violation, console error, exception, failed request, non-200 page or missing enforced CSP header.
// A load that fails on the network is retried (lib/retry.mjs); none of the faults above is.
// Usage: npm run e2e:csp -- <origin>      Env: PAGES=/,/pages/kvkk  E2E_CONCURRENCY=4
import { launch, visitor, pool, originArg, finish } from './lib/browser.mjs';
import { openPage, startSummary, endSummary } from './lib/retry.mjs';
import { PAGES } from './lib/pages.mjs';

const origin = originArg();
startSummary('CSP crawl');
const browser = await launch();
const problems = [];
let hitsAfterReject = 0;

const variants = [];
for (const touch of [false, true]) for (const consent of ['accept', 'reject']) for (const winter of ['on', 'off']) variants.push({ touch, consent, winter });

const pages = process.env.PAGES ? process.env.PAGES.split(',') : PAGES;
let loads = 0;

async function load(ctx, v, path) {
    loads++;
    const label = `${path} [${v.touch ? 'touch' : 'desktop'}, consent ${v.consent}, winter ${v.winter}]`;
    const { page, errors, res } = await openPage(ctx, `${origin}${path}?winter=${v.winter}`, label);
    if (res) try {
        if (res.status() !== 200) problems.push(`${label}: HTTP ${res.status()}`);
        if (!res.headers()['content-security-policy']) problems.push(`${label}: no enforced Content-Security-Policy header`);
        if (v.winter === 'on' && path === '/') await page.waitForFunction(() => document.documentElement.classList.contains('winter-on'), null, { timeout: 10000 }).catch(() => {});
        const state = await page.evaluate(async () => {
            for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.7) {
                scrollTo(0, y);
                await new Promise((r) => setTimeout(r, 110));
            }
            await new Promise((r) => setTimeout(r, 600));
            return { csp: window.__csp, winter: document.documentElement.classList.contains('winter-on') };
        });
        for (const c of state.csp) problems.push(`${label}: CSP ${c}`);
        if (v.winter === 'off' && state.winter) problems.push(`${label}: winter theme on despite ?winter=off`);
        if (path === '/' && v.winter === 'on' && !state.winter) problems.push(`${label}: winter theme did not start`);
    } catch (e) {
        problems.push(`${label}: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of errors) problems.push(`${label}: ${e}`);
    await page.close();
}

// One visitor per variant walks through all pages, so shared files come from the cache as they do for people.
await pool(variants.map((v) => async () => {
    const { ctx, hits } = await visitor(browser, { ...(v.touch ? { width: 390, height: 844, touch: true } : {}), consent: v.consent });
    for (const p of pages) await load(ctx, v, p);
    if (v.consent === 'reject') hitsAfterReject += hits.length;
    await ctx.close();
}), Number(process.env.E2E_CONCURRENCY) || 4);
await browser.close();
if (hitsAfterReject) problems.push(`${hitsAfterReject} analytics hit(s) attempted although consent was rejected`);
finish('CSP crawl', problems, `${loads} page loads, 0 violations, 0 errors`);
endSummary(problems);
