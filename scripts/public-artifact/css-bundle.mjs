/**
 * css-bundle.mjs — build-time bundling of a layered stylesheet manifest (P-05).
 *
 * css/style.css is a list of `@import url("./x.css?v=…") layer(name);` lines behind one
 * `@layer a, b, c;` statement. Browsers can only start those imports after style.css itself has
 * arrived, so every page pays one extra round trip and ~20 requests. In the artifact the manifest is
 * replaced by one file in which each import becomes `@layer name { …file… }`, in the same order.
 * That is the cascade the browser builds from the imports (an imported sheet's rules sit in its
 * layer, in import order), so nothing changes visually.
 *
 *  - The `@layer …;` order statement stays first, as in the source.
 *  - Relative url()s in an imported file are rebased onto the bundle's folder; query strings
 *    (?v= cache stamps) and fragments are kept. Absolute, root-relative and data: urls are untouched.
 *  - Only `@import url("…") layer(name);` lines at the top level are inlined. Any other @import, or an
 *    imported file that itself imports or declares @charset, fails the build (it would change meaning).
 *  - minifyCss() removes comments and collapses whitespace outside strings and url(), and nothing else.
 *
 * Zero dependencies.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';

const IMPORT_RE = /^@import\s+url\(\s*(["']?)([^"')]+)\1\s*\)\s+layer\(\s*([\w-]+)\s*\)\s*;\s*$/;

/** Rebase relative url()s of a sheet at `fromRel` so they resolve from `toRel` (both repo-relative). */
export function rebaseUrls(css, fromRel, toRel) {
    const fromDir = path.posix.dirname(fromRel);
    const toDir = path.posix.dirname(toRel);
    return css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (whole, q, spec) => {
        if (/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(spec)) return whole; // data:, https:, /root, #fragment
        const m = spec.match(/^([^?#]*)(.*)$/);
        const target = path.posix.normalize(path.posix.join(fromDir, m[1]));
        let rel = path.posix.relative(toDir, target);
        if (!rel.startsWith('.')) rel = `./${rel}`;
        return `url(${q}${rel}${m[2]}${q})`;
    });
}

/**
 * Inline every layered @import of `rel` (repo-relative). Returns { css, layers, order } where `layers`
 * is the `@layer` order statement's list and `order` the layer name of each inlined block, in order.
 */
export async function bundleStylesheet(root, rel) {
    const src = (await fs.readFile(path.join(root, rel), 'utf8')).replace(/\r\n?/g, '\n');
    const out = [];
    const order = [];
    let layers = null;
    for (const line of src.split('\n')) {
        const statement = line.match(/^@layer\s+([\w\s,-]+);\s*$/);
        if (statement && !layers) layers = statement[1].split(',').map((s) => s.trim());
        if (!/^\s*@import\b/.test(line)) { out.push(line); continue; }
        const m = line.trim().match(IMPORT_RE);
        if (!m) throw new Error(`${rel}: unsupported @import (only url("…") layer(name) is bundled): ${line.trim()}`);
        const spec = m[2];
        if (/^(?:[a-z]+:|\/\/)/i.test(spec)) throw new Error(`${rel}: external @import cannot be bundled: ${spec}`);
        const file = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec.split(/[?#]/)[0]));
        const body = (await fs.readFile(path.join(root, file), 'utf8')).replace(/\r\n?/g, '\n');
        if (/@import\b|@charset\b/.test(stripComments(body))) throw new Error(`${file}: nested @import/@charset cannot be bundled`);
        out.push(`@layer ${m[3]} {\n/* ${file} */\n${rebaseUrls(body, file, rel).trim()}\n}`);
        order.push(m[3]);
    }
    if (!layers) throw new Error(`${rel}: no @layer order statement`);
    return { css: out.join('\n'), layers, order };
}

function stripComments(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Whitespace-and-comments minifier. Strings and url(...) are copied verbatim. Whitespace runs collapse
 * to one space, and are dropped next to `{ } ; ,` and at the start/end. `;}` becomes `}`. Nothing else
 * is touched (no `:` handling, so `a :hover` and `a:hover` stay different; calc() spacing is kept).
 */
export function minifyCss(css) {
    let out = '';
    let i = 0;
    let pendingSpace = false;
    const n = css.length;
    const push = (s) => {
        if (pendingSpace) {
            const prev = out[out.length - 1];
            if (out && !'{};,'.includes(prev) && !'{};,'.includes(s[0])) out += ' ';
            pendingSpace = false;
        }
        out += s;
    };
    while (i < n) {
        const c = css[i];
        if (c === '/' && css[i + 1] === '*') {
            const end = css.indexOf('*/', i + 2);
            i = end < 0 ? n : end + 2;
            pendingSpace = true;
            continue;
        }
        if (c === '"' || c === "'") {
            let j = i + 1;
            while (j < n && css[j] !== c) j += css[j] === '\\' ? 2 : 1;
            push(css.slice(i, j + 1));
            i = j + 1;
            continue;
        }
        if ((c === 'u' || c === 'U') && /^url\(/i.test(css.slice(i, i + 4))) {
            let j = i + 4;
            while (j < n && css[j] !== ')') {
                if (css[j] === '"' || css[j] === "'") { const q = css[j]; j++; while (j < n && css[j] !== q) j += css[j] === '\\' ? 2 : 1; }
                j++;
            }
            push(css.slice(i, j + 1));
            i = j + 1;
            continue;
        }
        if (/\s/.test(c)) { pendingSpace = true; i++; continue; }
        if (c === '}' && out.endsWith(';')) out = out.slice(0, -1);
        push(c);
        i++;
    }
    return `${out.trim()}\n`;
}

/** The `@layer` order statement and the top-level `@layer name {` blocks of a bundled sheet, in order. */
export function readLayerStructure(css) {
    const plain = stripComments(css).replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
    const first = plain.match(/^\s*@layer\s+([\w\s,-]+);/);
    const blocks = [];
    let depth = 0;
    const re = /@layer\s+([\w-]+)\s*\{|[{}]/g;
    let m;
    while ((m = re.exec(plain))) {
        if (m[1]) { if (depth === 0) blocks.push(m[1]); depth++; }
        else if (m[0] === '{') depth++;
        else depth--;
    }
    return { statement: first ? first[1].split(',').map((s) => s.trim()) : null, blocks, hasImport: /@import\b/.test(plain), balanced: depth === 0 };
}
