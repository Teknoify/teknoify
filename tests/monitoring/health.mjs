// Daily health check: each public host answers over HTTPS and ends up where it should, its certificate is valid for at
// least 21 more days (Netlify renews about 30 days ahead, so less means renewal is failing), and the USD/TRY data is
// fresh. One GET and one TLS handshake per host, three tries. No dependencies.
// Usage: npm run monitor:health [-- --min-days=21 --host=example.com=example.com --rates=<url or file>]
import tls from 'node:tls';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { checkRates } from './fx-freshness.mjs';

const { values } = parseArgs({
    options: {
        'min-days': { type: 'string', default: '21' },
        host: { type: 'string', multiple: true, default: ['teknoify.com=teknoify.com', 'www.teknoify.com=teknoify.com', 'demo.teknoify.com=demo.teknoify.com', 'platform.teknoify.com=platform.teknoify.com'] },
        rates: { type: 'string', default: 'https://teknoify.com/data/currency/usd_try_rates.json' },
        retry: { type: 'string', default: '10' }
    }
});
const minDays = Number(values['min-days']);
if (!Number.isFinite(minDays)) throw new Error('--min-days must be a number');
const problems = [];

async function retry(what, fn) {
    for (let attempt = 1; ; attempt++) {
        try {
            return await fn();
        } catch (e) {
            if (attempt === 3) {
                problems.push(`${what}: ${e.cause?.code || e.code || e.message}`);
                return null;
            }
            await new Promise((r) => setTimeout(r, Number(values.retry) * 1000));
        }
    }
}

const daysLeft = (host) => new Promise((resolve, reject) => {
    // rejectUnauthorized (the default) also fails on an expired, untrusted or wrong-host certificate.
    const socket = tls.connect({ host, port: 443, servername: host, timeout: 15000 }, () => {
        resolve((Date.parse(socket.getPeerCertificate().valid_to) - Date.now()) / 86400000);
        socket.end();
    });
    socket.on('timeout', () => socket.destroy(Object.assign(new Error('TLS timeout'), { code: 'TIMEOUT' })));
    socket.on('error', reject);
});

await Promise.all(values.host.map(async (pair) => {
    const [host, expected] = pair.split('=');
    const res = await retry(`https://${host}/`, async () => {
        const r = await fetch(`https://${host}/`, { headers: { 'user-agent': 'teknoify-health-check' }, signal: AbortSignal.timeout(20000) });
        await r.body?.cancel();
        if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
        return r;
    });
    if (res && new URL(res.url).host !== expected) problems.push(`https://${host}/ ends at ${new URL(res.url).host}, expected ${expected}`);
    const days = await retry(`${host} certificate`, () => daysLeft(host));
    if (days !== null && days < minDays) problems.push(`${host}: the certificate expires in ${Math.floor(days)} days (limit ${minDays})`);
    if (res && days !== null) console.log(`  ${host}: HTTP ${res.status}, certificate valid for ${Math.floor(days)} days`);
}));

const rates = await retry('USD/TRY data', async () => {
    if (!/^https?:/.test(values.rates)) return JSON.parse(await readFile(values.rates, 'utf8'));
    const r = await fetch(values.rates, { signal: AbortSignal.timeout(20000) });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    return r.json();
});
if (rates) problems.push(...checkRates(rates));

if (problems.length) {
    console.error(`✗ Health check: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
} else {
    console.log('✓ Health check: hosts reachable, certificates valid, USD/TRY data fresh');
}
