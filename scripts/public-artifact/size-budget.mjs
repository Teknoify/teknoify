#!/usr/bin/env node
/**
 * size-budget.mjs — fails when the built site outgrows size-budget.json.
 *
 * Budgets (bytes, uncompressed, so the numbers do not depend on a compression level):
 *   totals.js / css / fonts   all files of that type in dist/
 *   pages["x.html"]           the page plus every local file it can load (scripts and their imports, CSS, fonts, images)
 * `--update` rewrites the budgets to today's sizes + 10% (at least + 5 kB, so a few words on a tiny page
 * do not trip it). Use it for growth you chose, and commit it in the same PR.
 *
 * Zero dependencies. Usage: node scripts/public-artifact/size-budget.mjs [--dir=dist] [--budget=<file>] [--update]
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractRefs, isExternal, isTextFile, parseArgs, resolveLocal, walk } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const DIST = path.resolve(String(args.dir || 'dist'));
const BUDGET_FILE = args.budget ? path.resolve(String(args.budget)) : fileURLToPath(new URL('./size-budget.json', import.meta.url));
const HEADROOM = 1.1;
const MIN_HEADROOM = 5000;
if (!existsSync(path.join(DIST, 'index.html'))) {
    console.error(`Size budget: no build in ${DIST}. Run npm run build:public first.`);
    process.exit(2);
}

const files = await walk(DIST);
const size = new Map(files.map((f) => [f, statSync(path.join(DIST, f)).size]));
const refs = new Map();
const refsOf = (file) => {
    if (!refs.has(file)) {
        const found = isTextFile(file) ? extractRefs(file, readFileSync(path.join(DIST, file), 'utf8')) : { refs: [] };
        // Links to other pages are navigation, not weight.
        refs.set(file, found.refs.map((r) => r.spec ?? r).filter((s) => !isExternal(s)).map((s) => resolveLocal(file, s).rel).filter((r) => size.has(r) && !r.endsWith('.html')));
    }
    return refs.get(file);
};
const pageSize = (page) => {
    const seen = new Set([page]);
    for (const f of seen) for (const r of refsOf(f)) seen.add(r);
    return [...seen].reduce((sum, f) => sum + size.get(f), 0);
};
const sum = (test) => files.filter((f) => test.test(f)).reduce((total, f) => total + size.get(f), 0);

const actual = {
    totals: { js: sum(/\.m?js$/), css: sum(/\.css$/), fonts: sum(/\.(woff2?|ttf|otf)$/) },
    pages: Object.fromEntries(files.filter((f) => f.endsWith('.html')).map((f) => [f, pageSize(f)]))
};

if (args.update) {
    const grow = (group) => Object.fromEntries(Object.entries(group).map(([k, v]) => [k, Math.ceil(Math.max(v * HEADROOM, v + MIN_HEADROOM) / 1000) * 1000]));
    writeFileSync(BUDGET_FILE, `${JSON.stringify({ $comment: 'Upper limits in bytes, checked by size-budget.mjs. Regenerate with: npm run size:update', totals: grow(actual.totals), pages: grow(actual.pages) }, null, 4)}\n`);
    console.log(`Size budget written to ${path.relative(process.cwd(), BUDGET_FILE)}`);
    process.exit(0);
}

const budget = JSON.parse(readFileSync(BUDGET_FILE, 'utf8'));
const kb = (n) => `${(n / 1000).toFixed(1)} kB`;
const problems = [];
for (const group of ['totals', 'pages']) {
    for (const [name, bytes] of Object.entries(actual[group])) {
        const limit = budget[group][name];
        const label = group === 'totals' ? `all ${name}` : name;
        if (limit === undefined) problems.push(`${label}: ${kb(bytes)}, but it has no budget`);
        else if (bytes > limit) problems.push(`${label}: ${kb(bytes)} is ${kb(bytes - limit)} over its ${kb(limit)} budget`);
        else console.log(`  ✓ ${label.padEnd(36)} ${kb(bytes).padStart(10)} of ${kb(limit)}`);
    }
    for (const name of Object.keys(budget[group])) if (!(name in actual[group])) problems.push(`${name}: has a budget but is not in the build`);
}
if (problems.length) {
    console.error(`\n✗ Size budget: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  - ${p}`);
    console.error('\nMake the change smaller, or, if the growth is intended, run "npm run build:public && npm run size:update"\nand commit scripts/public-artifact/size-budget.json in the same pull request.');
    process.exit(1);
}
console.log('✓ Size budget: everything within limits');
