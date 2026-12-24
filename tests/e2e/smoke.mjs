// Functional smoke check of the public site: does each interactive part still do its job, on every page?
// A page load that fails on the network is retried (lib/retry.mjs); a failed expectation or a page error is not.
// Usage: npm run e2e:smoke -- <origin>
import { launch, visitor, pool, originArg, finish } from './lib/browser.mjs';
import { openPage, startSummary, endSummary } from './lib/retry.mjs';
import { PAGES } from './lib/pages.mjs';

const origin = originArg();
startSummary('Smoke check');
const browser = await launch();
const problems = [];
let ran = 0;

/** One check: opens `path` as a fresh visitor and runs `body(page)`, which returns a list of failed expectations. */
const check = (name, path, options, body) => async () => {
    ran++;
    const { ctx } = await visitor(browser, options);
    const { page, errors, res } = await openPage(ctx, origin + path, name);
    if (res) try {
        if (res.status() !== 200) problems.push(`${name}: HTTP ${res.status()}`);
        await page.waitForTimeout(1200);
        for (const failed of await body(page)) problems.push(`${name}: ${failed}`);
        for (const c of await page.evaluate(() => window.__csp)) problems.push(`${name}: CSP ${c}`);
    } catch (e) {
        problems.push(`${name}: ${String(e.message).split('\n')[0]}`);
    }
    for (const e of errors) problems.push(`${name}: ${e}`);
    await ctx.close();
};
/** Waits until `fn` is true in the page; false after 10 s. Conditions, not fixed sleeps, so a slow runner is no fault. */
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 10000, polling: 100 }).then(() => true, () => false);
/** Turns { 'what should hold': boolean } into the list of expectations that do not hold. */
const expect = (o) => Object.entries(o).filter(([, ok]) => !ok).map(([what]) => `not true: ${what}`);

const alone = (task) => Object.assign(task, { alone: true });
const checks = [
    check('cookie banner', '/', { consent: 'none' }, async (page) => {
        const reject = page.locator('[data-consent-choice="reject"]');
        await reject.waitFor({ state: 'visible', timeout: 8000 });
        await reject.click();
        return expect({
            'the banner closes': await reject.waitFor({ state: 'hidden', timeout: 10000 }).then(() => true, () => false),
            'the choice is stored': !!(await page.evaluate(() => localStorage.getItem('teknoify_cookie_consent')))
        });
    }),
    check('desktop dropdown', '/', {}, async (page) => {
        await page.locator('.nav-item.dropdown > a').first().hover();
        return expect({ 'the menu opens on hover': await page.locator('.dropdown-menu a').first().waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false) });
    }),
    ...['on', 'off'].map((q) => check(`winter=${q}`, `/?winter=${q}`, {}, async (page) => {
        const on = q === 'on'
            ? await until(page, () => document.documentElement.classList.contains('winter-on'))
            : await page.evaluate(() => document.documentElement.classList.contains('winter-on'));
        return expect({ [`the winter theme is ${q}`]: on === (q === 'on') });
    })),
    alone(check('journey (scrolling)', '/?winter=off', {}, async (page) => {
        const seen = await page.evaluate(async () => {
            const journey = document.querySelector('[data-journey]');
            const top = journey.getBoundingClientRect().top + scrollY;
            const steps = [];
            for (let k = 0; k <= 40; k++) {
                scrollTo(0, top - innerHeight * 0.2 + journey.offsetHeight * (k / 40));
                await new Promise((r) => setTimeout(r, 200));
                const step = journey.querySelector('[aria-current="true"], [aria-selected="true"], .is-active')?.textContent.trim()[0] ?? '-';
                if (steps.at(-1) !== step) steps.push(step);
            }
            return steps.join('>');
        });
        return seen === '1>2>3>4' ? [] : [`steps were ${seen}, expected 1>2>3>4`];
    })),
    alone(check('journey (auto-scroll)', '/?winter=off', {}, async (page) => {
        const reached = await page.evaluate(async () => {
            const journey = document.querySelector('[data-journey]');
            const audience = document.querySelector('[data-audience]');
            scrollTo(0, journey.getBoundingClientRect().top + scrollY + 2);
            for (const t0 = performance.now(); performance.now() - t0 < 40000;) {
                await new Promise((r) => setTimeout(r, 250));
                const box = audience.getBoundingClientRect();
                if (box.top < innerHeight * 0.5 && box.bottom > 0) return true;
            }
            return false;
        });
        return expect({ 'the journey plays through to the next section within 40 s': reached });
    })),
    check('mobile menu', '/pages/kvkk', { width: 390, height: 844, touch: true }, async (page) => {
        const button = page.locator('button.hamburger');
        await button.click();
        await page.waitForTimeout(500);
        return expect({
            'aria-expanded is true': (await button.getAttribute('aria-expanded')) === 'true',
            'the menu links are visible': await page.locator('#navMenu a').first().isVisible()
        });
    }),
    check('chatbot', '/pages/investment-analytics', {}, async (page) => {
        const foreign = new Set();
        page.on('request', (r) => { if (new URL(r.url()).origin !== origin) foreign.add(new URL(r.url()).host); });
        await page.click('[data-chatbot-toggle]');
        await page.waitForTimeout(500);
        const messages = page.locator('[data-chatbot-messages] > *');
        const before = await messages.count();
        const open = (await page.getAttribute('[data-chatbot-panel]', 'aria-hidden')) === 'false';
        await page.locator('[data-chatbot-suggestion]').first().click();
        await page.waitForTimeout(3000);
        return expect({
            'the panel opens': open,
            'a suggestion gets an answer': (await messages.count()) > before,
            [`it stays local (contacted ${[...foreign]})`]: foreign.size === 0
        });
    }),
    check('comparison widget', '/pages/webscraping', {}, async (page) => {
        await page.locator('[data-compare]').scrollIntoViewIfNeeded();
        await page.waitForTimeout(800);
        const before = await page.textContent('[data-cmp-diff]');
        await page.locator('[data-compare] [data-product]').nth(1).click();
        await page.waitForTimeout(600);
        return expect({ 'another product changes the difference': (await page.textContent('[data-cmp-diff]')) !== before });
    }),
    check('subscription toggle', '/pages/subscription', {}, async (page) => {
        const prices = () => page.evaluate(() => ['[data-starter-price]', '[data-premium-price]'].map((s) => document.querySelector(s).textContent.trim()));
        const monthly = await prices();
        await page.click('[data-billing-option="yearly"]');
        await page.waitForTimeout(300);
        const yearly = await prices();
        return expect({ 'both prices change with the billing period': monthly.every((p, i) => /^₺[\d.,]+$/.test(yearly[i]) && p !== yearly[i]) });
    }),
    check('satisfaction counter', '/pages/ai-assistant', {}, async (page) => {
        await page.locator('#card-satisfaction').scrollIntoViewIfNeeded();
        await page.waitForTimeout(2800);
        return expect({ 'the counter leaves 0': Number(await page.textContent('#counter-sat')) > 0 });
    }),
    check('demo', '/demo/', {}, async (page) => expect({ 'the demo starts': await page.evaluate(() => !!document.querySelector('.wp')?.classList.contains('is-ready')) })),
    // Every page: icons draw something, and Turkish letters come from the site's own fonts rather than a fallback.
    ...PAGES.map((p) => check(`page ${p}`, p, {}, async (page) => {
        const broken = await page.evaluate(async () => {
            for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) {
                scrollTo(0, y);
                await new Promise((r) => setTimeout(r, 100));
            }
            for (const [id, from, weight] of [['tr-heading', 'h1', 600], ['tr-body', 'p', 400]]) {
                const el = Object.assign(document.createElement('span'), { id, textContent: 'ğĞşŞıİçÇöÖüÜ Işık çağrı' });
                el.style.cssText = `position:absolute;left:0;top:0;font-size:20px;font-weight:${weight};font-family:${getComputedStyle(document.querySelector(from)).fontFamily}`;
                document.body.append(el);
            }
            const visible = [...document.querySelectorAll('svg.icon')].filter((e) => e.getClientRects().length);
            return visible.filter((e) => !e.querySelector('use')?.getBBox().width).length;
        });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
        const fallback = [];
        for (const selector of ['#tr-heading', '#tr-body']) {
            const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
            const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
            fallback.push(...fonts.filter((f) => !f.isCustomFont).map((f) => f.familyName));
        }
        return expect({
            [`all icons draw (${broken} empty)`]: broken === 0,
            [`Turkish letters use the web fonts (fallback: ${fallback})`]: fallback.length === 0
        });
    }))
];
// The two journey checks measure motion over time, so they run on their own; everything else shares the machine.
const [timed, rest] = [checks.filter((c) => c.alone), checks.filter((c) => !c.alone)];
for (const c of timed) await c();
await pool(rest, Number(process.env.E2E_CONCURRENCY) || 3);
await browser.close();
finish('Smoke check', problems, `${ran} checks passed`);
endSummary(problems);
