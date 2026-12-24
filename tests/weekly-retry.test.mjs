// The weekly production check may retry a load only after a timeout or network error, and must report every retry.
// The same rules in a real browser: npm run e2e:selftest.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.E2E_RETRY_DELAY = '0';
delete process.env.GITHUB_STEP_SUMMARY; // simulated retries do not belong in the summary of the CI run
const { openPage, isNetworkError } = await import('./e2e/lib/retry.mjs');

const timeout = () => Object.assign(new Error('page.goto: Timeout 60000ms exceeded.\nCall log:'), { name: 'TimeoutError' });
const net = (code) => new Error(`page.goto: net::${code} at https://example.test/`);

test('only timeouts and network errors count as such', () => {
    for (const e of [timeout(), net('ERR_CONNECTION_RESET'), net('ERR_NAME_NOT_RESOLVED'), net('ERR_HTTP2_PROTOCOL_ERROR'), new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })]) assert.equal(isNetworkError(e), true, e.message);
    for (const e of [net('ERR_CERT_DATE_INVALID'), net('ERR_TOO_MANY_REDIRECTS'), net('ERR_BLOCKED_BY_CLIENT'), net('ERR_ABORTED'), net('ERR_UNSAFE_PORT'), new Error('page.goto: Target page has been closed'), new TypeError('fetch failed', { cause: { code: 'CERT_HAS_EXPIRED' } }), new TypeError('fetch failed')]) assert.equal(isNetworkError(e), false, e.message);
});

/** A browser context whose n-th page load follows the n-th step: an Error to throw, or console errors, or CSP reports. */
function context(steps) {
    const ctx = { loads: 0 };
    ctx.newPage = async () => {
        const step = steps[Math.min(ctx.loads++, steps.length - 1)];
        const on = {};
        return {
            on: (name, fn) => (on[name] = fn),
            goto: async () => {
                for (const text of step.console ?? []) on.console({ type: () => 'error', text: () => text, location: () => ({}) });
                if (step.error) throw step.error;
                return { status: () => 200 };
            },
            evaluate: async () => step.csp ?? [],
            close: async () => {}
        };
    };
    return ctx;
}
const open = async (...steps) => {
    const ctx = context(steps);
    return { ...(await openPage(ctx, 'https://example.test/', 'a page')), loads: ctx.loads };
};

test('a load is retried after a network fault, at most twice, and every retry is reported', async (t) => {
    const log = t.mock.method(console, 'log', () => {});
    const reported = () => {
        const lines = log.mock.calls.map((c) => c.arguments[0].trim());
        log.mock.resetCalls();
        return lines;
    };
    const noise = ['Failed to load resource: net::ERR_CONNECTION_RESET'];
    const once = await open({ error: timeout(), console: noise }, {});
    assert.ok(once.res);
    assert.deepEqual([once.loads, once.errors], [2, []]);
    assert.deepEqual(reported(), ['↻ retry 1 of 2: a page: page.goto: Timeout 60000ms exceeded.']);
    assert.equal((await open({ error: timeout() }, { error: net('ERR_CONNECTION_RESET') }, {})).loads, 3);

    const down = await open({ error: timeout() });
    assert.equal(down.res, undefined);
    assert.deepEqual([down.loads, down.errors], [3, ['page.goto: Timeout 60000ms exceeded. (attempt 3)']]);
    assert.equal(reported().length, 4); // two for each of the last two cases
});

test('a real fault is final, even on a load that also timed out', async () => {
    for (const [step, message] of [
        [{ error: timeout(), csp: ['enforce script-src-elem inline @/:1'] }, /^CSP enforce/],
        [{ error: timeout(), console: ['Uncaught Error: x'] }, /Uncaught Error: x/],
        [{ error: timeout(), console: ['Failed to load resource: the server responded with a status of 404 ()'] }, /status of 404/],
        [{ error: net('ERR_CERT_DATE_INVALID') }, /ERR_CERT_DATE_INVALID/]
    ]) {
        const r = await open(step, {});
        assert.equal(r.loads, 1);
        assert.ok(r.errors.some((e) => message.test(e)), r.errors.join());
    }
    const loaded = await open({ console: ['Uncaught Error: y'] }, {});
    assert.deepEqual([loaded.loads, loaded.errors], [1, ['console: Uncaught Error: y']]);
});

/** Runs the link check against a two-page site; `fault(res)` answers the first request for /page. */
async function links(fault, always = false) {
    let requests = 0;
    const server = http.createServer((req, res) => {
        if (req.url === '/page' && (requests++ === 0 || always)) return fault(res);
        if (req.url === '/sitemap.xml') return res.writeHead(200, { 'content-type': 'application/xml' }).end(`<loc>http://${req.headers.host}/</loc>`);
        return res.writeHead(200, { 'content-type': 'text/html' }).end('<a href="/page">x</a>');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const dir = mkdtempSync(path.join(tmpdir(), 'teknoify-retry-'));
    const file = path.join(dir, 'summary.md');
    const child = spawn(process.execPath, ['tests/monitoring/links.mjs', `http://127.0.0.1:${server.address().port}`], { env: { ...process.env, GITHUB_STEP_SUMMARY: file } });
    let output = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (output += d));
    const code = await new Promise((resolve) => child.on('close', resolve));
    server.close();
    const summary = readFileSync(file, 'utf8');
    rmSync(dir, { recursive: true });
    return { code, output, summary, requests };
}

test('link check: a dropped connection is retried and listed in the job summary', async () => {
    const r = await links((res) => res.destroy());
    assert.deepEqual([r.code, r.requests], [0, 2], r.output);
    assert.match(r.output, /↻ retry 1 of 2: .*\/page: (UND_ERR_SOCKET|ECONNRESET)/);
    assert.match(r.summary, /\| http:.*\/page \| 1 of 2 \| (UND_ERR_SOCKET|ECONNRESET) \|\n\n\*\*Broken links:\*\* passed; 1 retry\./);
    const down = await links((res) => res.destroy(), true);
    assert.deepEqual([down.code, down.requests], [1, 3], down.output);
    assert.match(down.summary, /failed, 1 problem\(s\), see the log; 2 retries\./);
});

test('link check: an error status is final, although the next request would succeed', async () => {
    for (const fault of [(res) => res.writeHead(500).end(), (res) => res.writeHead(404).end(), (res) => { res.writeHead(503, { 'content-type': 'text/html', 'content-length': 99 }).write('x'); setTimeout(() => res.destroy(), 50); }]) {
        const r = await links(fault);
        assert.deepEqual([r.code, r.requests], [1, 1], r.output);
        assert.match(r.output, /\/page: HTTP (500|404|503)/);
        assert.match(r.summary, /failed, 1 problem\(s\), see the log; no retries\./);
    }
});
