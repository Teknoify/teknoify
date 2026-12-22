#!/usr/bin/env node
/**
 * should-build.mjs — Netlify "ignore" command: is this commit worth a build?
 * Netlify's contract: exit code 0 = skip the build, anything else = build. A crash therefore builds too.
 *
 * Usage: node scripts/netlify/should-build.mjs <marketing|demo>
 *
 * Every site compares the commit it built last (CACHED_COMMIT_REF) with the one it is asked to build (COMMIT_REF).
 *   demo       publishes demo/ as it is, so only files in demo/ matter.
 *   marketing  runs the build in scripts/public-artifact/, which also publishes demo/ at teknoify.com/demo/. Every
 *              path counts as an input unless it is listed below, so a new folder builds until someone decides otherwise.
 * Any doubt builds: a missing or unrelated comparison commit, a rebuild of the same commit, a build hook, a git error.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** Paths that cannot change the marketing artifact (manifest.json keeps all of them out of it). */
const NOT_MARKETING = [
    /^(docs|tests|\.github|_archive|design-reference|apps|dashboard|services)\//,
    /^data\/(stock|investment|mock|projects|entitlements|public-datasets)\//,
    /\.md$/,
    /^(render\.yaml|requirements-rag\.txt|\.editorconfig|\.gitignore|\.prettierignore|\.prettierrc\.json|\.stylelintrc\.json|eslint\.config\.js)$/
];

export const isInput = {
    marketing: (file) => !NOT_MARKETING.some((re) => re.test(file)),
    // demo/README.md is answered with a 404 there (demo/netlify.toml)
    demo: (file) => file.startsWith('demo/') && file !== 'demo/README.md'
};

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 });

/** Returns { build: boolean, reason: string }. */
export function decide(site, env, run = git) {
    const build = (reason) => ({ build: true, reason });
    if (!Object.hasOwn(isInput, site)) return build(`unknown site "${site}"`);
    const { CACHED_COMMIT_REF: from, COMMIT_REF: to, CONTEXT, INCOMING_HOOK_URL } = env;
    if (INCOMING_HOOK_URL) return build('started by a build hook');
    if (![from, to].every((ref) => /^[0-9a-f]{40}$/.test(ref || ''))) return build('no commit to compare with');
    if (from === to) return build('the same commit again: a manual rebuild, or no earlier build');
    let files;
    try {
        run('cat-file', '-e', `${from}^{commit}`);
        // Production must have been built from main itself. A preview's commit can hold the same files as its squash
        // merge; comparing with it would find no difference and leave the live site on the old version.
        if (CONTEXT === 'production' && !run('rev-list', '--first-parent', to).split('\n').includes(from)) return build('the last built commit is not on this branch');
        files = run('diff', '--name-only', '--no-renames', '-z', from, to).split('\0').filter(Boolean);
    } catch {
        return build('the comparison commit is not available');
    }
    if (!files.length) return build('no file differs, although the commits do');
    const inputs = files.filter(isInput[site]);
    if (inputs.length) return build(`${inputs.length} of ${files.length} changed file(s) matter, for example ${inputs[0]}`);
    return { build: false, reason: `none of the ${files.length} changed file(s) reach this site` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const site = process.argv[2];
    const { build, reason } = decide(site, process.env);
    console.log(`${site}: ${build ? 'BUILD' : 'SKIP'} (${reason})`);
    process.exit(build ? 1 : 0);
}
