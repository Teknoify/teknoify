// Shared browser plumbing for the e2e scripts.
//
// Playwright is deliberately NOT a dependency of this repository. The npm scripts run these files through
// `npx --package=playwright-core@<pinned>`, which puts <npx cache>/node_modules/.bin on PATH; importTool() resolves
// packages from there (or from a normal node_modules, if one exists).
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function importTool(name) {
    const roots = [process.cwd()];
    for (const dir of (process.env.PATH || process.env.Path || '').split(path.delimiter)) {
        if (/node_modules[\\/]\.bin[\\/]?$/.test(dir)) roots.push(path.resolve(dir, '..', '..'));
    }
    for (const root of roots) {
        if (!existsSync(path.join(root, 'node_modules', name))) continue;
        const file = createRequire(path.join(root, 'noop.js')).resolve(name);
        const mod = await import(pathToFileURL(file).href);
        return mod.default ?? mod;
    }
    throw new Error(`${name} not found. Run this through the npm script (npm run e2e:...), which fetches it with npx.`);
}

// Analytics must never receive a hit from an automated run: the browser is started so that it cannot resolve the
// collection hosts, whatever sends the request (fetch, beacon, image). Attempts are still visible as request events, and
// the page's CSP is still applied to them. Playwright's request interception is deliberately not used: it would
// switch the HTTP cache off, which repeat-view.mjs depends on, and it needs a pattern for every kind of hit.
const HIT = /^https:\/\/([\w-]+\.)*(google-analytics\.com|analytics\.google\.com|doubleclick\.net)\/|^https:\/\/www\.google\.[a-z.]+\/(g|ccm|pagead|ads)\//;
export const isAnalyticsHit = (url) => HIT.test(url);
const NO_RESOLVE = ['*.google-analytics.com', 'google-analytics.com', '*.analytics.google.com', 'analytics.google.com', '*.doubleclick.net', 'www.google.com']
    .map((h) => `MAP ${h} ~NOTFOUND`)
    .join(',');

export async function launch() {
    const { chromium } = await importTool('playwright-core');
    const args = [`--host-resolver-rules=${NO_RESOLVE}`];
    if (process.env.E2E_BROWSER) return chromium.launch({ executablePath: process.env.E2E_BROWSER, args });
    const errors = [];
    for (const channel of ['chrome', 'msedge']) {
        try {
            return await chromium.launch({ channel, args });
        } catch (e) {
            errors.push(`${channel}: ${String(e.message).split('\n')[0]}`);
        }
    }
    throw new Error(`No Chrome or Edge found (set E2E_BROWSER to an executable).\n${errors.join('\n')}`);
}

/**
 * A fresh visitor profile.
 * consent: 'accept' | 'reject' (stored choice) or 'none' (first visit, the banner shows).
 * Returns the context plus `hits`: the URLs of analytics hits the page tried to send (they never leave the machine).
 */
export async function visitor(browser, { width = 1440, height = 900, touch = false, consent = 'reject', reducedMotion } = {}) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch, reducedMotion });
    const hits = [];
    ctx.on('request', (r) => { if (isAnalyticsHit(r.url())) hits.push(r.url()); });
    await ctx.addInitScript((choice) => {
        if (window !== window.top) return; // a blocked frame has no storage, and no page of the site uses frames
        if (choice !== 'none') localStorage.setItem('teknoify_cookie_consent', JSON.stringify({ v: 1, analytics: choice === 'accept', ts: Date.now() }));
        window.__csp = [];
        document.addEventListener('securitypolicyviolation', (e) => {
            // Deploy previews only: Netlify injects a collaboration drawer (script and frame) that the site's CSP (correctly) blocks.
            if (/\/\.netlify\/scripts\//.test(`${e.blockedURI} ${e.sourceFile}`)) return;
            window.__csp.push(`${e.disposition} ${e.effectiveDirective} ${e.blockedURI} @${(e.sourceFile || '').replace(location.origin, '')}:${e.lineNumber}`);
        });
    }, consent);
    return { ctx, hits };
}

/** Collects console errors, uncaught exceptions and failed or 4xx/5xx requests of a page. */
export function watch(page) {
    const errors = [];
    const ignore = (url) => isAnalyticsHit(url) || /\/\.netlify\/scripts\//.test(url);
    page.on('console', (m) => {
        if (m.type() === 'error' && !ignore(m.location().url || '')) errors.push(`console: ${m.text().slice(0, 200)}`);
    });
    page.on('pageerror', (e) => errors.push(`exception: ${String(e).slice(0, 200)}`));
    page.on('requestfailed', (r) => {
        // ERR_ABORTED: the page itself cancelled the request (navigation, media preload), not a fault.
        if (!ignore(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(`request: ${r.failure()?.errorText} ${r.url().slice(0, 160)}`);
    });
    page.on('response', (r) => {
        if (r.status() >= 400 && !ignore(r.url())) errors.push(`request: ${r.status()} ${r.url().slice(0, 160)}`);
    });
    return errors;
}

/** Runs tasks (functions) with a fixed number in flight; a throwing task becomes a rejection of the whole pool. */
export async function pool(tasks, size) {
    const results = new Array(tasks.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(size, tasks.length) }, async () => {
        while (next < tasks.length) {
            const i = next++;
            results[i] = await tasks[i]();
        }
    }));
    return results;
}

export function originArg() {
    const arg = process.argv[2];
    if (!arg || !/^https?:\/\//.test(arg)) {
        console.error('Usage: <script> <origin>, for example https://teknoify.com or http://localhost:8080');
        process.exit(2);
    }
    return new URL(arg).origin;
}

/** Prints problems and sets the exit code: 0 clean, 1 problems. */
export function finish(title, problems, summary) {
    if (problems.length) {
        console.error(`\n✗ ${title}: ${problems.length} problem(s)`);
        for (const p of problems) console.error(`  - ${p}`);
        process.exitCode = 1;
    } else {
        console.log(`✓ ${title}: ${summary}`);
    }
}
