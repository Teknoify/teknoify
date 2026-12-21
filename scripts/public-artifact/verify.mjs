#!/usr/bin/env node
/**
 * verify.mjs — asserts that a built public artifact contains only permitted content and
 * everything the marketing site requires. Independent of build.mjs so it can run against any
 * directory (including a future framework's output).
 *
 * Usage: node scripts/public-artifact/verify.mjs [--dir=dist]
 */
import { promises as fs } from 'node:fs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
    ROOT,
    readManifest,
    parseArgs,
    walk,
    forbiddenReason,
    isUnderAllowedRoot,
    isTextFile,
    isExternal,
    externalHost,
    resolveLocal,
    extractRefs,
    parseRedirects,
    parseHeaders,
    urlPathToFiles
} from './lib.mjs';
import { readLayerStructure } from './css-bundle.mjs';
import { isHashable, HASHED_NAME_RE, scanAssetTokens } from './hash-assets.mjs';

const args = parseArgs(process.argv.slice(2));
const manifest = await readManifest();
const DIR_REL = String(args.dir || manifest.outputDir || 'dist');
const DIR = path.resolve(ROOT, DIR_REL);
const failures = [];
const warnings = [];
const fail = (m) => failures.push(m);
const warn = (m) => warnings.push(m);

if (!existsSync(DIR)) {
    console.error(`Artifact directory not found: ${DIR_REL}`);
    process.exit(1);
}

const files = await walk(DIR);
const fileSet = new Set(files);
const overlayDir = path.join(ROOT, manifest.overlayDir || 'public');
const overlaySet = new Set(existsSync(overlayDir) ? await walk(overlayDir) : []);
const transitional = new Set([
    ...Object.keys(manifest.transitionalPages || {}),
    ...Object.keys(manifest.transitionalFiles || {})
].filter((k) => !k.startsWith('$')));

/* 1. Structural guards on every file */
for (const rel of files) {
    const reason = forbiddenReason(rel, manifest.forbidden || {});
    if (reason) fail(`forbidden content in artifact: ${rel} (${reason})`);
    if (!overlaySet.has(rel) && !isUnderAllowedRoot(rel, manifest.allowedRoots)) {
        fail(`file outside allowed roots and not an overlay file: ${rel}`);
    }
    if (/^(dashboard|api|services|scripts|docs|\.github)\//.test(rel)) fail(`legacy/internal directory present: ${rel}`);
    if (/^domains\//.test(rel) && /\.html?$/i.test(rel)) fail(`domain mirror page present: ${rel}`);
}

/* 2. Required files */
for (const req of manifest.requiredFiles || []) {
    if (!fileSet.has(req) && !hashedPathOf(req)) fail(`required file missing: ${req}`);
}

/* 3. Content markers and internal reference integrity */
const externalByCtx = new Map(); // host -> Set(ctx)
for (const rel of files) {
    const abs = path.join(DIR, rel);
    const buf = await fs.readFile(abs);
    for (const marker of manifest.contentMarkers?.forbidden || []) {
        if (buf.includes(marker)) fail(`forbidden content marker "${marker}" found in ${rel}`);
    }
    if (!isTextFile(rel)) continue;
    const text = buf.toString('utf8');
    const { refs } = extractRefs(rel, text);
    for (const { spec, ctx } of refs) {
        if (!spec || spec.startsWith('#') || spec.includes('${')) continue;
        if (isExternal(spec)) {
            const host = externalHost(spec);
            if (host) {
                if (!externalByCtx.has(host)) externalByCtx.set(host, new Set());
                externalByCtx.get(host).add(ctx);
            }
            continue;
        }
        if (ctx === 'link' || ctx === 'form' || ctx === 'connect') continue; // navigation / runtime, checked separately
        const { rel: target } = resolveLocal(rel, spec);
        // resolveLocal consults the repo tree for directories; re-check against the artifact.
        const candidates = target.endsWith('index.html') ? [target] : [target];
        if (!candidates.some((c) => fileSet.has(c))) {
            // Missing asset references are a warning unless they are in the overlay or the 404 page.
            if (rel === '404.html' || overlaySet.has(rel)) fail(`${rel} references a file missing from the artifact: ${spec}`);
            else warn(`${rel} references a file missing from the artifact: ${spec}`);
        }
    }
}

/* 4. robots.txt */
const origin = manifest.siteOrigin || 'https://teknoify.com';
if (fileSet.has('robots.txt')) {
    const robots = await fs.readFile(path.join(DIR, 'robots.txt'), 'utf8');
    if (!robots.includes(`Sitemap: ${origin}/sitemap.xml`)) fail('robots.txt does not reference the sitemap');
    for (const line of robots.split(/\r?\n/)) {
        const m = line.match(/^Disallow:\s*(\S+)/i);
        if (!m) continue;
        const p = m[1];
        if (/^\/(docs|services|scripts|api|data|tools|apps|packages|domains|\.github)\b/.test(p)) {
            warn(`robots.txt reveals an internal path that should simply not exist: ${p}`);
        }
    }
}

/* 5. sitemap.xml */
if (fileSet.has('sitemap.xml')) {
    const xml = await fs.readFile(path.join(DIR, 'sitemap.xml'), 'utf8');
    const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
    if (!locs.length) fail('sitemap.xml contains no <loc> entries');
    for (const loc of locs) {
        if (!loc.startsWith(`${origin}/`) && loc !== `${origin}/`) fail(`sitemap loc not on ${origin}: ${loc}`);
        const urlPath = loc.slice(origin.length) || '/';
        const candidates = urlPathToFiles(urlPath);
        const found = candidates.find((c) => fileSet.has(c));
        if (!found) fail(`sitemap loc has no file in the artifact: ${loc}`);
        else if (transitional.has(found)) fail(`sitemap lists a transitional page: ${loc}`);
        else if (found === '404.html') fail('sitemap lists 404.html');
    }
    const entryPages = new Set(manifest.entryPages || []);
    for (const loc of locs) {
        const found = urlPathToFiles(loc.slice(origin.length) || '/').find((c) => fileSet.has(c));
        if (found && !entryPages.has(found)) warn(`sitemap lists a page that is not an entry page: ${loc}`);
    }
}

/* 6. _redirects */
if (fileSet.has('_redirects')) {
    const rules = parseRedirects(await fs.readFile(path.join(DIR, '_redirects'), 'utf8'));
    if (!rules.length) fail('_redirects has no rules');
    for (const r of rules) {
        if (!r.from || !r.to) {
            fail(`_redirects malformed line: ${r.line}`);
            continue;
        }
        if (/^http:\/\//i.test(r.to)) fail(`_redirects target is not https: ${r.line}`);
        if (!/^(200|301|302|303|307|308|404|410)!?$/.test(r.status)) fail(`_redirects unsupported status: ${r.line}`);
        if (!r.from.startsWith('http') && !r.force && !r.from.includes('*')) {
            const shadowed = urlPathToFiles(r.from).find((c) => fileSet.has(c));
            if (shadowed) fail(`_redirects rule for ${r.from} is shadowed by artifact file ${shadowed} (Netlify serves files before non-forced redirects)`);
        }
        if (r.status.startsWith('404') && r.to !== '/404.html') warn(`_redirects 404 rule does not point at /404.html: ${r.line}`);
    }
}

/* 7. _headers */
let cspNote = '';
if (fileSet.has('_headers')) {
    const blocks = parseHeaders(await fs.readFile(path.join(DIR, '_headers'), 'utf8'));
    const global = blocks.find((b) => b.path === '/*');
    if (!global) fail('_headers has no /* block');
    else {
        const h = Object.fromEntries(Object.entries(global.headers).map(([k, v]) => [k.toLowerCase(), v]));
        for (const name of ['x-content-type-options', 'referrer-policy', 'permissions-policy', 'strict-transport-security']) {
            if (!h[name]) fail(`_headers /* lacks ${name}`);
        }
        const csp = h['content-security-policy-report-only'] || h['content-security-policy'];
        if (!csp) fail('_headers /* lacks a Content-Security-Policy(-Report-Only)');
        else {
            if (!/frame-ancestors/.test(csp) && !h['x-frame-options']) fail('no frame-ancestors / X-Frame-Options protection');
            const cspHosts = csp.match(/https?:\/\/[^\s;]+/g) || [];
            const covered = (host) =>
                cspHosts.some((c) => {
                    const ch = c.replace(/^https?:\/\//, '');
                    if (ch === host) return true;
                    if (ch.startsWith('*.')) return host.endsWith(ch.slice(1)) || host === ch.slice(2);
                    return false;
                });
            const selfHost = new URL(origin).host;
            for (const [host, ctxs] of externalByCtx) {
                if (host === selfHost) continue; // 'self'
                const loaded = [...ctxs].some((c) => ['script', 'style', 'font', 'img', 'frame', 'module', 'media', 'worker', 'manifest'].includes(c));
                if (!covered(host)) {
                    if (loaded) fail(`CSP does not cover a host that pages load resources from: ${host} (${[...ctxs].join(', ')})`);
                    else warn(`CSP does not mention host referenced only as a link/connect target: ${host} (${[...ctxs].join(', ')})`);
                }
            }
            // S-07: an ENFORCED policy blocks inline script, inline event handlers and javascript: URLs, so none may ship.
            if (h['content-security-policy']) {
                const scriptSrc = (h['content-security-policy'].match(/(?:^|;)\s*script-src\s+([^;]*)/) || [])[1] || '';
                if (/'unsafe-inline'|'unsafe-eval'/.test(scriptSrc)) fail(`enforced CSP script-src allows ${scriptSrc.match(/'unsafe-(inline|eval)'/)[0]}`);
                let inline = 0;
                for (const rel of files.filter((f) => /\.html?$/i.test(f))) {
                    const html = await fs.readFile(path.join(DIR, rel), 'utf8');
                    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
                        if (!/\bsrc\s*=/i.test(m[1]) && !/type\s*=\s*["']?application\/(ld\+)?json/i.test(m[1]) && m[2].trim()) { fail(`${rel}: inline <script> would be blocked by the enforced CSP`); inline++; }
                    }
                    const handler = html.match(/<[a-z][^>]*\son[a-z]+\s*=\s*["']/i);
                    if (handler) { fail(`${rel}: inline event handler would be blocked by the enforced CSP: ${handler[0].slice(0, 80)}`); inline++; }
                    if (/\bhref\s*=\s*["']\s*javascript:/i.test(html)) { fail(`${rel}: javascript: URL would be blocked by the enforced CSP`); inline++; }
                }
                if (!inline) cspNote = 'enforced CSP: no inline scripts, inline event handlers or javascript: URLs in any page';
            }
        }
    }
}

/* 7c. P-07 hashed assets: every reference to a CSS/JS/font/sprite file points at a content-hashed name that exists,
       without a ?v= stamp; every hashed file is served immutable by exactly one _headers rule. */
function unhash(rel) {
    return rel.replace(/\.[0-9a-f]{8}(\.[a-z0-9]+)$/i, '$1');
}
function hashedPathOf(srcRel) {
    if (fileSet.has(srcRel) && HASHED_NAME_RE.test(srcRel)) return srcRel;
    return files.find((f) => HASHED_NAME_RE.test(f) && unhash(f) === unhash(srcRel)) || (fileSet.has(srcRel) ? srcRel : null);
}
const hashedFiles = files.filter((f) => HASHED_NAME_RE.test(f) && isHashable(unhash(f)));
for (const f of files.filter((x) => isHashable(x) && !HASHED_NAME_RE.test(x))) fail(`asset without a content hash in its name: ${f}`);
let hashedRefs = 0;
for (const rel of files.filter((f) => /\.(html?|css|js|mjs|svg)$/i.test(f))) {
    const text = await fs.readFile(path.join(DIR, rel), 'utf8');
    for (const t of scanAssetTokens(rel, text)) {
        if (!t.target || !isHashable(unhash(t.target))) continue;
        if (!HASHED_NAME_RE.test(t.target)) {
            // the source name of an asset that the artifact ships hashed: the reference was not rewritten
            if (hashedFiles.some((h) => unhash(h) === t.target)) fail(`${rel}: unhashed reference to a hashed asset: ${t.spec}${t.query}`);
            continue;
        }
        hashedRefs++;
        if (t.query) fail(`${rel}: hashed asset reference still carries a query: ${t.spec}${t.query}`);
        if (!fileSet.has(t.target)) fail(`${rel}: reference to a missing hashed asset: ${t.spec}`);
    }
}
if (fileSet.has('_headers')) {
    const blocks = parseHeaders(await fs.readFile(path.join(DIR, '_headers'), 'utf8'));
    const matches = (pattern, urlPath) => (pattern.endsWith('*') ? urlPath.startsWith(pattern.slice(0, -1)) : urlPath === pattern);
    const cc = (b) => Object.entries(b.headers).find(([k]) => k.toLowerCase() === 'cache-control');
    for (const f of hashedFiles) {
        const rules = blocks.filter((b) => matches(b.path, `/${f}`) && cc(b));
        if (!rules.length) fail(`_headers: hashed asset /${f} has no Cache-Control rule`);
        else if (rules.length > 1) fail(`_headers: /${f} matches ${rules.length} Cache-Control rules (${rules.map((b) => b.path).join(', ')}); Netlify would combine them`);
        else if (!/max-age=31536000/.test(cc(rules[0])[1]) || !/immutable/.test(cc(rules[0])[1])) fail(`_headers: hashed asset /${f} is not immutable: ${cc(rules[0])[1]}`);
    }
}
const hashNote = `hashed assets: ${hashedFiles.length} files, ${hashedRefs} references, all hashed without ?v=, each immutable by exactly one _headers rule`;
/* 7a. modulepreload hints: each must resolve to exactly the URL (path + query) that a module script of the same page imports,
       directly or one level down; otherwise the browser downloads the module twice. */
let preloadCount = 0;
for (const rel of files.filter((f) => /\.html?$/i.test(f))) {
    const html = await fs.readFile(path.join(DIR, rel), 'utf8');
    const preloads = [...html.matchAll(/<link\b[^>]*\brel=["']modulepreload["'][^>]*>/gi)].map((m) => (m[0].match(/\bhref=["']([^"']+)["']/i) || [])[1]).filter(Boolean);
    if (!preloads.length) continue;
    const urlOf = (fromUrl, spec) => new URL(spec, fromUrl).href;
    const pageUrl = 'https://x/' + rel;
    const wanted = new Set();
    for (const m of html.matchAll(/<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
        const entryUrl = urlOf(pageUrl, m[1]);
        wanted.add(entryUrl);
        const entryRel = new URL(entryUrl).pathname.slice(1);
        if (!fileSet.has(entryRel)) continue;
        const js = await fs.readFile(path.join(DIR, entryRel), 'utf8');
        for (const im of js.matchAll(/\bfrom\s*["']([^"']+)["']|\bimport\s*["']([^"']+)["']/g)) wanted.add(urlOf(entryUrl, im[1] || im[2]));
    }
    for (const p of preloads) {
        preloadCount++;
        if (!wanted.has(urlOf(pageUrl, p))) fail(`${rel}: modulepreload ${p} is not the exact URL any module on the page imports (it would be downloaded twice)`);
    }
}

/* 7d. share images: an og:image / twitter:image on this site's origin must be a file in the artifact (absolute URLs are not
       followed by the crawler, so a missing staticFiles entry would ship pages that point at a 404). */
let shareImageRefs = 0;
for (const rel of files.filter((f) => /\.html?$/i.test(f))) {
    const html = await fs.readFile(path.join(DIR, rel), 'utf8');
    for (const m of html.matchAll(/<meta\s+(?:property|name)=["'](?:og:image|twitter:image)["']\s+content=["']([^"']+)["']/gi)) {
        if (!m[1].startsWith(manifest.siteOrigin + '/')) continue;
        shareImageRefs++;
        const target = decodeURIComponent(new URL(m[1]).pathname.slice(1));
        if (!fileSet.has(target)) fail(`${rel}: share image ${m[1]} is not in the artifact (add it to manifest staticFiles)`);
    }
}

/* 7b. CSS bundles (P-05): one file, no @import left, @layer order statement first and equal to the manifest,
       every top-level block in a declared layer, in non-decreasing layer order. */
const bundleNotes = [];
for (const [srcRel, layers] of Object.entries(manifest.cssBundles || {})) {
    if (srcRel.startsWith('$')) continue;
    const rel = hashedPathOf(srcRel); // the bundle is emitted under its hashed name (P-07)
    if (!rel) continue;
    const s = readLayerStructure(await fs.readFile(path.join(DIR, rel), 'utf8'));
    if (s.hasImport) fail(`${rel}: bundled stylesheet still contains @import`);
    if (!s.balanced) fail(`${rel}: bundled stylesheet has unbalanced braces`);
    if (!s.statement || s.statement.join(',') !== layers.join(',')) fail(`${rel}: first statement must be @layer ${layers.join(', ')}; found ${s.statement ? s.statement.join(', ') : 'none'}`);
    let last = 0;
    for (const b of s.blocks) {
        const i = layers.indexOf(b);
        if (i < 0) fail(`${rel}: block in undeclared layer "${b}"`);
        else if (i < last) fail(`${rel}: layer "${b}" block appears after a later layer (${layers[last]})`);
        else last = i;
    }
    bundleNotes.push(`${rel} (${s.blocks.length} layer blocks: ${layers.join(' < ')})`);
}

/* 8. Transitional inventory (informational, always shown) */
const presentTransitional = files.filter((f) => transitional.has(f));

/* Report */
console.log(`Public artifact verification: ${DIR_REL} (${files.length} files)`);
if (presentTransitional.length) console.log(`  transitional files present: ${presentTransitional.join(', ')}`);
for (const w of warnings) console.log(`  ! ${w}`);
if (failures.length) {
    console.error('\nVERIFICATION FAILED');
    for (const f of failures) console.error(`  ✗ ${f}`);
    process.exit(1);
}
if (bundleNotes.length) console.log(`  ✓ css bundle layer order: ${bundleNotes.join('; ')}`);
if (cspNote) console.log(`  ✓ ${cspNote}`);
console.log(`  ✓ ${hashNote}`);
if (preloadCount) console.log(`  ✓ modulepreload: ${preloadCount} hints, each the exact URL a module on its page imports`);
if (shareImageRefs) console.log(`  ✓ share images: ${shareImageRefs} og:image/twitter:image references, all in the artifact`);
console.log('  ✓ no forbidden paths, extensions, basenames or content markers');
console.log('  ✓ every file is under an allowed root or comes from the overlay');
console.log('  ✓ required files present; robots/sitemap/_redirects/_headers consistent with the artifact');
