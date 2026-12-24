// Broken-link check over the sitemap (plus /demo/): every link, script, stylesheet and image on every listed page, and
// every #fragment on this site. One request per distinct URL, four at a time. No dependencies, no browser.
// A request that fails on the network is retried (../e2e/lib/retry.mjs); an error status is not.
// Usage: npm run monitor:links -- <origin>
import { pool, originArg, finish } from '../e2e/lib/browser.mjs';
import { RETRIES, isNetworkError, reportRetry, startSummary, endSummary, pause } from '../e2e/lib/retry.mjs';

const origin = originArg();
startSummary('Broken links');
const SITE = 'https://teknoify.com'; // canonical origin used by absolute URLs in the pages
const UA = { 'user-agent': 'teknoify-link-check' };
const problems = [];
const warnings = [];

/** { status, url, text }: text only for this site's own HTML and XML answered with 200. status 0 with `error` when nothing answered. */
async function get(url, method = 'GET') {
    for (let attempt = 1; ; attempt++) {
        try {
            const res = await fetch(url, { method, headers: UA, redirect: 'follow', signal: AbortSignal.timeout(20000) });
            // An error status is final here, before the body: a body that breaks off must not turn it into a retry.
            const wanted = res.status === 200 && new URL(url).origin === origin && /html|xml/.test(res.headers.get('content-type') || '');
            if (wanted) return { status: res.status, url: res.url, text: await res.text() };
            await res.body?.cancel();
            return { status: res.status, url: res.url };
        } catch (e) {
            const error = e.cause?.code || e.name;
            if (attempt > RETRIES || !isNetworkError(e)) return { status: 0, error };
            reportRetry(url, attempt, error);
            await pause();
        }
    }
}
const decode = (s) => s.replaceAll('&amp;', '&').replaceAll('&#38;', '&');
const local = (url) => (url.startsWith(`${SITE}/`) ? origin + url.slice(SITE.length) : url);

const sitemap = await get(`${origin}/sitemap.xml`);
const listed = sitemap.status === 200 ? [...(sitemap.text ?? '').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => local(decode(m[1]))) : [];
if (!listed.length) problems.push(`sitemap.xml lists no pages (HTTP ${sitemap.status || sitemap.error})`);

const pages = new Map(); // url -> html
const targets = new Map(); // url -> first page that uses it
const fragments = []; // [page, url, id]
await pool([...new Set([...listed, `${origin}/demo/`])].map((url) => async () => {
    const res = await get(url);
    if (res.status !== 200) {
        problems.push(`${url}: HTTP ${res.status || res.error} (listed page)`);
        return;
    }
    if (new URL(res.url).pathname !== new URL(url).pathname) problems.push(`${url}: the sitemap URL redirects to ${res.url}`);
    pages.set(url, res.text ?? '');
}), 4);

for (const [page, html] of pages) {
    const markup = html.replace(/<!--[\s\S]*?-->/g, '');
    for (const [tag, value] of markup.matchAll(/<[a-z][^>]*?\s(?:href|src)="([^"]*)"[^>]*>/gi)) {
        if (/\srel="(?:preconnect|dns-prefetch)"/.test(tag)) continue; // a host to warm up, not a document
        if (value === '#cerez-tercihleri') continue; // opens the cookie banner (js/cookies.js); ga-consent.mjs covers it
        let url;
        try {
            url = new URL(local(new URL(decode(value), page).href));
        } catch {
            problems.push(`${page}: malformed URL "${value}"`);
            continue;
        }
        if (!/^https?:$/.test(url.protocol)) continue; // mailto:, tel:, data:
        const id = decodeURIComponent(url.hash.slice(1));
        url.hash = '';
        if (!targets.has(url.href)) targets.set(url.href, page);
        if (id && url.origin === origin) fragments.push([page, url.href, id]);
    }
}

await pool([...targets].filter(([url]) => !pages.has(url)).map(([url, page]) => async () => {
    const external = new URL(url).origin !== origin;
    let res = await get(url, external ? 'HEAD' : 'GET');
    if (external && [400, 403, 404, 405, 501].includes(res.status)) res = await get(url); // some hosts reject HEAD
    if (res.text !== undefined) pages.set(url, res.text);
    if (res.status >= 200 && res.status < 400) return;
    const line = `${page} -> ${url}: HTTP ${res.status || res.error}`;
    // Other companies' sites answer bots with 401/403/429/999 or fail now and then: report, but only "gone" is a fault.
    if (external && ![404, 410].includes(res.status) && res.error !== 'ENOTFOUND') warnings.push(line);
    else problems.push(line);
}), 4);

for (const [page, url, id] of fragments) {
    const html = pages.get(url);
    if (html && !new RegExp(`\\s(?:id|name)="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(html)) problems.push(`${page} -> ${url}#${id}: no element with that id`);
}
for (const w of new Set(warnings)) console.warn(`  ! ${w}`);
finish('Links', [...new Set(problems)], `${listed.length} sitemap pages, ${targets.size} distinct URLs, ${fragments.length} fragments`);
endSummary(problems);
