// Consent: nothing analytics-related is requested before a choice or after "Reddet"; after "Kabul et" the tag loads and
// page_view is attempted. The hosts are unresolvable in this browser (lib/browser.mjs): nothing reaches Google Analytics.
// Usage: npm run e2e:consent -- <origin>
import { launch, visitor, watch, originArg, finish } from './lib/browser.mjs';

const origin = originArg();
const browser = await launch();
const problems = [];

async function firstVisit(path, choice) {
    const label = `${path} ${choice}`;
    const { ctx, hits } = await visitor(browser, { consent: 'none' });
    const page = await ctx.newPage();
    const errors = watch(page);
    const tags = [];
    page.on('request', (r) => {
        if (new URL(r.url()).hostname === 'www.googletagmanager.com') tags.push(r.url());
    });
    await page.goto(origin + path, { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(2000);
    if (hits.length || tags.length) problems.push(`${label}: ${hits.length} hit(s) and ${tags.length} tag request(s) before any choice`);
    const button = page.locator(`[data-consent-choice="${choice}"]`);
    if (!(await button.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false))) {
        problems.push(`${label}: the cookie banner is not shown to a first-time visitor`);
        await ctx.close();
        return;
    }
    hits.length = tags.length = 0;
    await button.click();
    if (choice === 'accept') {
        for (let i = 0; i < 40 && !hits.length; i++) await page.waitForTimeout(250);
        if (!tags.length) problems.push(`${label}: the Google tag was not requested after consent`);
        if (!hits.some((u) => /[?&]en=page_view/.test(u))) problems.push(`${label}: no page_view after consent (${hits.length} hit(s))`);
    } else {
        await page.evaluate(() => scrollBy(0, 1500));
        await page.waitForTimeout(3000);
        if (hits.length || tags.length) problems.push(`${label}: ${hits.length} hit(s) and ${tags.length} tag request(s) after rejecting`);
    }
    const stored = JSON.parse((await page.evaluate(() => localStorage.getItem('teknoify_cookie_consent'))) || 'null');
    if (!stored || stored.analytics !== (choice === 'accept')) problems.push(`${label}: stored consent is ${JSON.stringify(stored)}`);
    if (!(await button.waitFor({ state: 'hidden', timeout: 10000 }).then(() => true, () => false))) problems.push(`${label}: the banner stays open after a choice`);
    for (const e of errors) problems.push(`${label}: ${e}`);
    for (const c of await page.evaluate(() => window.__csp)) problems.push(`${label}: CSP ${c}`);
    await ctx.close();
}

await Promise.all(['/', '/pages/ai-agent'].flatMap((p) => [firstVisit(p, 'accept'), firstVisit(p, 'reject')]));
await browser.close();
finish('GA consent', problems, 'no request before a choice or after rejecting; page_view only after accepting');
