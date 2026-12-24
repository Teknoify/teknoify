// Proves that every check can fail. Each case breaks one thing in a copy of dist/ (or in a check's input) and expects
// the check to exit 1 and name that fault; the unbroken copy must pass everything first.
// Usage: npm run build:public && npm run e2e:selftest
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import http from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

if (!existsSync('dist/index.html')) {
    console.error('Run npm run build:public first.');
    process.exit(2);
}
const work = mkdtempSync(path.join(tmpdir(), 'teknoify-selftest-'));
const servers = [];
let failed = 0;

const run = (args, env = {}) => new Promise((resolve) => {
    const child = spawn(process.execPath, args, { env: { ...process.env, ...env } });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => resolve({ code, output }));
});
const freePort = () => new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
        const { port } = s.address();
        s.close(() => resolve(port));
    });
});
/** Copies dist/, applies `mutate(dir)` and serves it. */
async function site(name, mutate = () => {}) {
    const dir = path.join(work, name);
    cpSync('dist', dir, { recursive: true });
    mutate(dir);
    const port = await freePort();
    const child = spawn(process.execPath, ['tests/e2e/serve.mjs', dir, String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
    servers.push(child);
    await new Promise((resolve) => child.stdout.once('data', resolve));
    return { dir, origin: `http://localhost:${port}` };
}
/**
 * A proxy in front of `target` that lets `fault(req, res, n)` answer the n-th page request (from 1) instead; everything
 * else, and every page request for which it returns false, passes through unchanged. /never-answers does what it says.
 */
async function faulty(target, fault) {
    let n = 0;
    const server = http.createServer((req, res) => {
        if (req.headers['sec-fetch-dest'] === 'document' && fault(req, res, ++n) !== false) return;
        if (req.url === '/never-answers') return;
        http.get(target + req.url, { headers: { ...req.headers, host: new URL(target).host } }, (up) => {
            res.writeHead(up.statusCode, up.headers);
            up.pipe(res);
        }).on('error', () => res.destroy());
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push({ kill: () => { server.closeAllConnections(); server.close(); } });
    return { origin: `http://localhost:${server.address().port}` };
}
const edit = (dir, file, from, to) => {
    const f = path.join(dir, file);
    const before = readFileSync(f, 'utf8');
    const after = before.replaceAll(from, to);
    if (after === before) throw new Error(`selftest is out of date: ${file} does not contain ${from}`);
    writeFileSync(f, after);
};
const hashedName = (dir, folder, stem) => `${folder}/${readdirSync(path.join(dir, folder)).find((f) => f.startsWith(`${stem}.`))}`;
// Browser suites queue behind each other: several at once starve the pages of CPU and time-based checks turn red.
let queue = Promise.resolve();
const inTurn = (fn) => (queue = queue.then(fn, fn));
const e2e = (script, origin, env = {}) => inTurn(() => run([`tests/e2e/${script}.mjs`, origin], env));
const report = (name, ok, output) => {
    console.log(`${ok ? '✓' : '✗'} ${name}`);
    if (!ok) {
        failed++;
        console.log(output.split('\n').slice(-12).map((l) => `    ${l}`).join('\n'));
    }
};
const passes = async (name, result) => { const r = await result; report(`passes: ${name}`, r.code === 0, r.output); };
const fails = async (name, result, message) => { const r = await result; report(`fails:  ${name}`, r.code === 1 && message.test(r.output), r.output); };

try {
    const good = await site('good');
    await Promise.all([
        () => passes('smoke check', e2e('smoke', good.origin)),
        () => passes('GA consent', e2e('ga-consent', good.origin)),
        () => passes('repeat view', e2e('repeat-view', good.origin)),
        () => passes('links', run(['tests/monitoring/links.mjs', good.origin])),
        () => passes('size budget', run(['scripts/public-artifact/size-budget.mjs'])),
        async () => {
            const s = await site('smoke', (d) => {
                edit(d, 'pages/kvkk.html', 'class="hamburger', 'class="hamburger-x');
                edit(d, 'pages/rpa.html', /<use href="[^"]*"/g, '<use href="#missing"');
                writeFileSync(path.join(d, hashedName(d, 'js', 'subscription')), 'throw new Error("selftest");');
            });
            const r = await e2e('smoke', s.origin);
            for (const [what, message] of [['a broken mobile menu', /mobile menu: /], ['missing icons', /page \/pages\/rpa: not true: all icons draw/], ['a script exception', /exception: Error: selftest/]]) await fails(`smoke check, ${what}`, r, message);
        },
        async () => {
            const s = await site('csp', (d) => {
                edit(d, 'pages/kvkk.html', '</body>', '<script>window.x = 1</script></body>');
                edit(d, 'pages/rpa.html', '</body>', '<img src="/images/none.png" alt=""></body>');
            });
            const r = await e2e('csp-crawl', s.origin, { PAGES: '/pages/kvkk,/pages/rpa' });
            await fails('CSP crawl, an inline script', r, /\/pages\/kvkk .*CSP enforce script-src-elem inline/);
            await fails('CSP crawl, a missing file', r, /\/pages\/rpa .*request: 404/);
        },
        // Retries: only the network is forgiven, and never silently. Each fault below happens once; the next load is clean.
        async () => {
            const kvkk = readFileSync(path.join(good.dir, 'pages/kvkk.html'), 'utf8');
            const csp = /content-security-policy: (.*)/i.exec(readFileSync(path.join(good.dir, '_headers'), 'utf8'))[1].replace(/;?\s*upgrade-insecure-requests/, '');
            const page = (extra) => (req, res, n) => {
                if (n > 1) return false;
                res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp });
                res.end(kvkk.replace('</body>', `${extra}</body>`));
            };
            const hang = () => {};
            const crawl = async (name, fault) => {
                const s = await faulty(good.origin, fault);
                const file = path.join(work, `summary-${name}.md`);
                const env = { PAGES: '/pages/kvkk', E2E_CONCURRENCY: '1', E2E_LOAD_TIMEOUT: '8000', E2E_RETRY_DELAY: '100', GITHUB_STEP_SUMMARY: file };
                const r = await e2e('csp-crawl', s.origin, env);
                return { ...r, retries: (r.output.match(/↻ retry/g) || []).length, summary: readFileSync(file, 'utf8') };
            };
            const once = (fault) => (req, res, n) => (n > 1 ? false : fault(req, res));
            const recovers = (r, reason) => r.code === 0 && r.retries === 1 && reason.test(r.output) && r.summary.includes('| 1 of 2 |') && reason.test(r.summary) && /passed; 1 retry\./.test(r.summary);
            const final = (r, message) => r.code === 1 && r.retries === 0 && message.test(r.output) && /failed, .*; no retries\./.test(r.summary);

            let r = await crawl('timeout', once(hang));
            report('retry:  a load that times out once passes and is in the job summary', recovers(r, /Timeout 8000ms exceeded/), r.output + r.summary);
            r = await crawl('empty', once((req, res) => res.destroy()));
            report('retry:  a dropped connection passes and is in the job summary', recovers(r, /net::ERR_(EMPTY_RESPONSE|CONNECTION_(RESET|CLOSED))/), r.output + r.summary);
            r = await crawl('down', (req, res) => res.destroy());
            report('fails:  a page that stays unreachable, after exactly 2 retries per load', r.code === 1 && r.retries === 16 && /8 problem\(s\)/.test(r.output) && /\(attempt 3\)/.test(r.output), r.output);
            r = await crawl('status', once((req, res) => res.writeHead(500, { 'content-type': 'text/html' }).end('no')));
            report('fails:  a status 500 that happens once, no retry', final(r, /HTTP 500/), r.output + r.summary);
            r = await crawl('csp-once', page('<script>window.x = 1</script>'));
            report('fails:  a CSP violation that happens once, no retry', final(r, /CSP enforce script-src-elem inline/), r.output + r.summary);
            // The image keeps the load event away: this load breaks the CSP and times out, and must not be retried.
            r = await crawl('csp-timeout', page('<script>window.x = 1</script><img src="/never-answers" alt="">'));
            report('fails:  a CSP violation on a load that also times out, no retry', final(r, /CSP enforce script-src-elem inline/) && /Timeout 8000ms exceeded\. \(attempt 1\)/.test(r.output), r.output + r.summary);
            r = await crawl('console-once', page('<img src="/none-once.png" alt="">'));
            report('fails:  a console error that happens once, no retry', final(r, /console: Failed to load resource: .*404/), r.output + r.summary);
        },
        async () => {
            const s = await site('consent', (d) => edit(d, hashedName(d, 'js', 'cookies'), 'analytics: analytics === true', 'analytics: true'));
            await fails('GA consent, "Reddet" stored as "Kabul et"', e2e('ga-consent', s.origin), /reject: stored consent/);
        },
        async () => {
            const s = await site('tag', (d) => edit(d, 'index.html', '</head>', '<script src="https://www.googletagmanager.com/gtag/js?id=G-1XSJMZ0J2J" async></script></head>'));
            await fails('GA consent, a tag before any choice', e2e('ga-consent', s.origin), /1 tag request\(s\) before any choice/);
        },
        async () => {
            const s = await site('repeat', (d) => edit(d, '_headers', 'max-age=31536000, immutable', 'no-store'));
            await fails('repeat view, assets not cacheable', e2e('repeat-view', s.origin), /fetched again/);
        },
        async () => {
            const s = await site('links', (d) => {
                rmSync(path.join(d, 'pages/rpa.html'));
                edit(d, 'index.html', '</body>', '<a href="/gone">x</a><a href="#nowhere">y</a></body>');
            });
            const r = await run(['tests/monitoring/links.mjs', s.origin]);
            await fails('links, a sitemap page that is gone', r, /\/pages\/rpa: HTTP 404 \(listed page\)/);
            await fails('links, a dead link', r, /\/gone: HTTP 404/);
            await fails('links, a dead fragment', r, /#nowhere: no element/);
        },
        async () => {
            const dir = path.join(work, 'budget');
            cpSync('dist', dir, { recursive: true });
            for (const [folder, stem] of [['js', 'script'], ['css', 'style']]) appendFileSync(path.join(dir, hashedName(dir, folder, stem)), `/*${'x'.repeat(200000)}*/`);
            writeFileSync(path.join(dir, 'fonts', 'extra.woff2'), Buffer.alloc(200000));
            const r = await run(['scripts/public-artifact/size-budget.mjs', `--dir=${dir}`]);
            for (const what of ['all js', 'all css', 'all fonts', 'pages/kvkk.html']) await fails(`size budget, ${what}`, r, new RegExp(`- ${what}: .* over its`));
        },
        async () => {
            const env = { PAGES: '/pages/kvkk', VIEWPORTS: '390x844' };
            const s = await site('pixels', (d) => edit(d, 'pages/kvkk.html', '<h1', '<h1 style="opacity:.6"'));
            const [a, b, c] = ['a', 'b', 'c'].map((n) => path.join(work, `shots-${n}`));
            for (const [o, dir] of [[good, a], [good, b], [s, c]]) {
                const shots = await inTurn(() => run(['tests/e2e/shots.mjs', o.origin, dir], env));
                if (shots.code !== 0) report('screenshots for the pixel diff', false, shots.output);
            }
            await passes('pixel diff, same page twice', run(['tests/e2e/pixel-diff.mjs', a, b]));
            await fails('pixel diff, a paler heading', run(['tests/e2e/pixel-diff.mjs', a, c]), /kvkk-390\.png: \d+ px differ/);
        },
        async () => {
            const stale = path.join(work, 'stale.json');
            writeFileSync(stale, JSON.stringify({ rates: [{ date: '2024-01-05', usdTry: 30 }] }));
            // .invalid never resolves (RFC 2606); www ends at the apex, so expecting www there is wrong on purpose.
            const r = await run(['tests/monitoring/health.mjs', '--retry=0', '--min-days=9999', '--host=teknoify.com=teknoify.com', '--host=www.teknoify.com=www.teknoify.com', '--host=down.invalid=down.invalid', `--rates=${stale}`]);
            for (const [what, message] of [['certificate too close to expiry', /teknoify\.com: the certificate expires in \d+ days/], ['an unreachable host', /down\.invalid\/: ENOTFOUND/], ['a wrong redirect target', /ends at teknoify\.com, expected www/], ['stale USD/TRY data', /USD\/TRY data is stale/]]) await fails(`health, ${what}`, r, message);
        }
    ].map((task) => task()));
} finally {
    for (const s of servers) s.kill();
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(failed ? `\n✗ ${failed} selftest(s) failed` : '\n✓ every check passes on the real build and fails when it should');
process.exitCode = failed ? 1 : 0;
