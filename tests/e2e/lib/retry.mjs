// Retries for the weekly production check: a page load is tried again only when the network failed (timeout, reset,
// DNS...). Anything the site itself did wrong is final at once: a status code, a CSP violation, a console error, an
// exception, a certificate error or a redirect loop. Every retry is printed and written to the GitHub job summary.
import { appendFileSync } from 'node:fs';
import { watch } from './browser.mjs';

export const RETRIES = 2;
const DELAY = Number(process.env.E2E_RETRY_DELAY ?? 3000);
const LOAD_TIMEOUT = Number(process.env.E2E_LOAD_TIMEOUT) || 60000;

const CHROME = 'ERR_(TIMED_OUT|DNS_TIMED_OUT|CONNECTION_(TIMED_OUT|RESET|REFUSED|CLOSED|ABORTED|FAILED)|EMPTY_RESPONSE|SOCKET_NOT_CONNECTED|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|NETWORK_CHANGED|INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE|HTTP2_PROTOCOL_ERROR|HTTP2_PING_FAILED|QUIC_PROTOCOL_ERROR)';
const CHROME_ERROR = new RegExp(`net::${CHROME}(?![A-Z_])`);
const CHROME_NOISE = new RegExp(`^(request: |console: Failed to load resource: )net::${CHROME}(?![A-Z_])`);
const NODE_ERROR = /^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|UND_ERR_(SOCKET|CONNECT_TIMEOUT|HEADERS_TIMEOUT|BODY_TIMEOUT))$/;

/** Is this error (from page.goto or fetch) a timeout or a network fault? An allow-list: anything unknown is not. */
export const isNetworkError = (e) => e.name === 'TimeoutError' || NODE_ERROR.test(e.cause?.code ?? '') || CHROME_ERROR.test(e.message);

const summary = (text) => {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
};
let title = '';
let retries = 0;

/** Written at once, not at the end, so that the retries are on record even if the job is stopped. */
export function reportRetry(what, attempt, reason) {
    console.log(`  ↻ retry ${attempt} of ${RETRIES}: ${what}: ${reason}`);
    if (!retries++) summary(`### ${title}: retried page loads\n\n| Page | Retry | Reason |\n| --- | --- | --- |\n`);
    summary(`| ${[what, `${attempt} of ${RETRIES}`, reason].map((s) => s.replace(/[|<>`]/g, (c) => `&#${c.charCodeAt(0)};`)).join(' | ')} |\n`);
}
export function startSummary(name) {
    title = name;
}
/** Call after finish(): adds the outcome to the job summary. */
export function endSummary(problems) {
    summary(`\n**${title}:** ${problems.length ? `failed, ${problems.length} problem(s), see the log` : 'passed'}; ${retries || 'no'} ${retries === 1 ? 'retry' : 'retries'}.\n`);
}
export const pause = () => new Promise((r) => setTimeout(r, DELAY));

/**
 * Opens `url` in a new page and waits for the load event. Returns { page, errors, res }; when the page could not be
 * loaded, `res` is missing and `errors` says why. A failed attempt that also showed a real fault is not repeated.
 */
export async function openPage(ctx, url, what) {
    for (let attempt = 1; ; attempt++) {
        const page = await ctx.newPage();
        const errors = watch(page);
        try {
            return { page, errors, res: await page.goto(url, { waitUntil: 'load', timeout: LOAD_TIMEOUT }) };
        } catch (e) {
            const reason = String(e.message).split('\n')[0];
            // An unresponsive page cannot be asked; the browser reports violations as console errors as well.
            const csp = await Promise.race([page.evaluate(() => window.__csp ?? []).catch(() => []), new Promise((r) => setTimeout(r, 3000, []))]);
            const real = [...errors.filter((x) => !CHROME_NOISE.test(x)), ...csp.map((c) => `CSP ${c}`)];
            if (attempt > RETRIES || real.length || !isNetworkError(e)) return { page, errors: [`${reason} (attempt ${attempt})`, ...real] };
            reportRetry(what, attempt, reason);
            await page.close();
            await pause();
        }
    }
}
