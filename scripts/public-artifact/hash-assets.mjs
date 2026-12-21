/**
 * hash-assets.mjs — P-07: content-hashed file names for the public artifact.
 *
 * CSS, JS, web fonts and the icon sprite are emitted as name.<hash8>.ext and every reference to them in the
 * artifact (HTML attributes, CSS @import/url(), JS static and dynamic import specifiers, sprite URLs inside JS
 * strings and templates, preload links, the demo's generated copies) is rewritten to the hashed name, without the
 * ?v= stamp. The source tree keeps its ?v= stamps; only dist/ changes.
 *
 * hash8 = first 8 hex chars of sha256 over the file's own (pre-rewrite) content, plus, for a file that references
 * other hashed files, the path and content hash of every hashed file reachable from it (transitive closure, so
 * import cycles are handled). A change anywhere below a file therefore renames the file itself, which is what
 * makes `Cache-Control: immutable` safe. A file without hashed dependencies gets sha256(content)[0:8], the
 * scheme the self-hosted fonts already use, so their names do not change.
 */
import path from 'node:path';
import crypto from 'node:crypto';

const posix = path.posix;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Files that get a content-hashed name. Other images (logos, favicons) keep their names and caching. */
export function isHashable(rel) {
    return /\.(css|js|mjs|woff2?|ttf|otf)$/i.test(rel) || rel === 'images/icons.svg';
}

/** True for a file name that already carries a hash8 segment before its extension. */
export const HASHED_NAME_RE = /\.[0-9a-f]{8}\.[a-z0-9]+$/i;

/** Web paths reachable through a page that is served at a "pretty" URL resolve exactly like the file's directory. */
function resolveFrom(fromRel, spec) {
    const p = spec.startsWith('/') ? posix.normalize(spec.slice(1)) : posix.normalize(posix.join(posix.dirname(fromRel), spec));
    return p.startsWith('../') ? null : p;
}

// A local asset path inside quotes, url(), an attribute value, a srcset/list or after whitespace:
// optional ./ ../ or /, path segments, a file name with an asset extension, an optional ?v= stamp; then a
// delimiter (fragment, quote, bracket, whitespace, comma, semicolon or another query).
const TOKEN_RE =
    /(^|[\s"'`(=,])((?:\.{1,2}\/|\/)?(?:[\w@~.-]+\/)*[\w@~-][\w@~.-]*\.(?:css|js|mjs|svg|woff2?|ttf|otf))(\?v=[\w.-]*)?(?=[#"'`)\s,;?<>]|$)/gm;

/**
 * Every local asset token in a text file: { index, length, prefix, spec, query, target }.
 * target is the artifact path the token resolves to (null if it escapes the root).
 */
export function scanAssetTokens(rel, text) {
    const out = [];
    for (const m of text.matchAll(TOKEN_RE)) {
        const [, prefix, spec, query = ''] = m;
        if (spec.startsWith('//')) continue; // protocol-relative URL: external
        out.push({ index: m.index + prefix.length, length: spec.length + query.length, prefix, spec, query, target: resolveFrom(rel, spec) });
    }
    return out;
}

const SCANNED = /\.(html?|css|js|mjs|svg)$/i;

/**
 * @param {Map<string, Buffer>} files  every artifact file (path -> final pre-hash content), overlay included
 * @returns {{ files: Map<string, Buffer>, renamed: Map<string, string> }}
 */
export function hashAssets(files) {
    const hashable = [...files.keys()].filter(isHashable);
    const hashSet = new Set(hashable);
    const contentHash = new Map(hashable.map((rel) => [rel, sha(files.get(rel))]));

    // direct dependencies between hashed files (from the original content)
    const deps = new Map();
    for (const rel of hashable) {
        const set = new Set();
        if (SCANNED.test(rel)) {
            for (const t of scanAssetTokens(rel, files.get(rel).toString('utf8'))) if (t.target && t.target !== rel && hashSet.has(t.target)) set.add(t.target);
        }
        deps.set(rel, set);
    }
    const reach = (rel) => {
        const seen = new Set();
        const stack = [...deps.get(rel)];
        while (stack.length) {
            const r = stack.pop();
            if (seen.has(r) || r === rel) continue;
            seen.add(r);
            stack.push(...deps.get(r));
        }
        return [...seen].sort();
    };

    const renamed = new Map();
    for (const rel of hashable) {
        const closure = reach(rel);
        const h = closure.length ? sha(`${contentHash.get(rel)}\n${closure.map((r) => `${r} ${contentHash.get(r)}`).join('\n')}`) : contentHash.get(rel);
        const ext = posix.extname(rel);
        const base = rel.slice(0, -ext.length).replace(/\.[0-9a-f]{8}$/i, '');
        renamed.set(rel, `${base}.${h.slice(0, 8)}${ext}`);
    }

    // rewrite references in every scanned text file and move hashed files to their new names
    const out = new Map();
    for (const [rel, buf] of files) {
        let content = buf;
        if (SCANNED.test(rel)) {
            const text = buf.toString('utf8');
            let res = '';
            let last = 0;
            for (const t of scanAssetTokens(rel, text)) {
                if (!t.target || !renamed.has(t.target)) continue;
                const newBase = posix.basename(renamed.get(t.target));
                const dir = t.spec.slice(0, t.spec.length - posix.basename(t.spec).length);
                res += text.slice(last, t.index) + dir + newBase;
                last = t.index + t.length;
            }
            if (last) content = Buffer.from(res + text.slice(last), 'utf8');
        }
        out.set(renamed.get(rel) || rel, content);
    }
    return { files: out, renamed };
}

/** _headers block that marks every hashed file immutable (appended to the overlay's _headers in dist/). */
export function immutableHeaderBlock(renamed) {
    const lines = ['', '# P-07 (generated by scripts/public-artifact/build.mjs): content-hashed assets never change; cache for a year.'];
    for (const rel of [...renamed.values()].sort()) lines.push(`/${rel}`, '  Cache-Control: public, max-age=31536000, immutable');
    return `${lines.join('\n')}\n`;
}
