import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decide } from '../scripts/netlify/should-build.mjs';

const [A, B] = ['a'.repeat(40), 'b'.repeat(40)];
/** decides for a set of changed files; `git` answers as if B were A's child on the same branch */
const run = (site, files, env = {}, git = {}) => decide(site, { CACHED_COMMIT_REF: A, COMMIT_REF: B, CONTEXT: 'production', ...env }, (cmd) => {
    if (git.missing) throw new Error('fatal: not a valid object');
    return { 'cat-file': '', 'rev-list': git.history ?? `${B}\n${A}\n`, diff: files.map((f) => `${f}\0`).join('') }[cmd];
}).build;

test('docs, tests and workflows build neither site', () => {
    const files = ['docs/README.md', 'CHANGELOG.md', 'tests/x.test.mjs', '.github/workflows/x.yml', 'data/stock/turkey/a.json', 'demo/README.md'];
    assert.equal(run('marketing', files), false);
    assert.equal(run('demo', files), false);
});

test('a demo change builds both sites, because teknoify.com/demo/ serves it too', () => {
    for (const site of ['marketing', 'demo']) assert.equal(run(site, ['docs/a.md', 'demo/index.html']), true, site);
});

test('marketing inputs build only the marketing site', () => {
    for (const file of ['index.html', 'pages/kvkk.html', 'css/fonts.css', 'js/script.js', 'public/_headers', 'data/currency/usd_try_rates.json', 'scripts/public-artifact/build.mjs', 'netlify.toml', 'package.json', 'some-new-folder/file.txt']) {
        assert.equal(run('marketing', [file]), true, file);
        assert.equal(run('demo', [file]), false, file);
    }
});

test('any doubt builds', () => {
    const docs = ['docs/a.md'];
    assert.equal(run('marketing', docs), false); // the baseline that each doubt below overrides
    assert.equal(run('marketing', docs, { CACHED_COMMIT_REF: '' }), true);
    assert.equal(run('marketing', docs, { CACHED_COMMIT_REF: undefined }), true);
    assert.equal(run('marketing', docs, { CACHED_COMMIT_REF: B }), true, 'manual rebuild');
    assert.equal(run('marketing', docs, { INCOMING_HOOK_URL: 'x' }), true);
    assert.equal(run('marketing', docs, {}, { missing: true }), true);
    assert.equal(run('marketing', []), true);
    assert.equal(run('typo', docs), true);
});

test('production never compares with a commit from another branch', () => {
    const elsewhere = { history: `${B}\n${'c'.repeat(40)}\n` };
    assert.equal(run('marketing', ['docs/a.md'], {}, elsewhere), true);
    assert.equal(run('marketing', ['docs/a.md'], { CONTEXT: 'deploy-preview' }, elsewhere), false);
});

test('everything skipped for the marketing site is also kept out of its artifact', () => {
    const { forbidden } = JSON.parse(readFileSync(new URL('../scripts/public-artifact/manifest.json', import.meta.url), 'utf8'));
    for (const dir of ['docs/', '.github/', '_archive/', 'apps/', 'dashboard/', 'services/', 'data/stock/', 'data/investment/', 'data/mock/', 'data/public-datasets/']) assert.ok(forbidden.prefixes.includes(dir), dir);
    assert.ok(forbidden.extensions.includes('.md'));
});
