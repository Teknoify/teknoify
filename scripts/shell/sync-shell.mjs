#!/usr/bin/env node
/**
 * Shell sync: stamps the canonical header into the homepage and every secondary marketing page, stamps the
 * environmental-field layers into the secondary pages and the retired demo page (field only, no header), and
 * generates the demo's copies of the shared stylesheet and field renderer. The header's design is the
 * homepage's; its markup lives once, in scripts/shell/header.template.html, so the public navigation
 * (Araçlar taxonomy, destinations, active states) cannot drift between pages.
 *
 *   node scripts/shell/sync-shell.mjs          write the stamped pages and generated files
 *   node scripts/shell/sync-shell.mjs --check  exit 1 if any page or generated file differs (CI guard)
 *
 * Pages carry marker pairs:
 *   <!-- shell:header --> ... <!-- /shell:header -->   the canonical header markup (every page)
 *   <!-- shell:field -->  ... <!-- /shell:field -->    the fixed field canvas and its veil (not the homepage,
 *                                                       whose field is owned by js/experience/index.js)
 *   <!-- shell:footer --> ... <!-- /shell:footer -->   the canonical footer (scripts/shell/footer.template.html:
 *                                                       the homepage footer with destination placeholders);
 *                                                       opt-in, only pages carrying the markers receive it
 *   <!-- shell:consent --> ... <!-- /shell:consent --> the cookie-consent script (every marketing page; the demo
 *                                                       has no analytics and carries none)
 *   <!-- shell:cookie-link --> ... <!-- /shell:cookie-link -->  the footer's "Çerez tercihleri" entry, for pages
 *                                                       that keep their own footer (the canonical footer has it)
 *   <!-- shell:skip -->   ... <!-- /shell:skip -->     the "İçeriğe geç" skip link to <main id="main"> (every marketing page)
 *   <!-- shell:social --> ... <!-- /shell:social -->   Open Graph / Twitter tags, built from the page's own <title>,
 *                                                       meta description and canonical link (every marketing page)
 *
 * The demo deploys from demo/ alone (demo/netlify.toml, Package directory "demo"), so it cannot reach
 * css/ or js/ of the marketing root. Its copies are GENERATED here from the canonical sources:
 *   demo/styles/shell.css        = css/style.css with every @import inlined into its cascade layer
 *   demo/scripts/shell/*.js      = js/experience/{scroll,field,shell}.js verbatim
 *   demo/styles/fonts.css        = css/fonts.css
 *   demo/fonts/*                 = the font files css/fonts.css names, plus their licences (on teknoify.com/demo/ the
 *                                  same /fonts/... URLs are answered by the marketing site's own fonts/ folder)
 * Never edit those copies by hand; edit the canonical files and re-run this script.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHECK = process.argv.includes('--check');

/** origin → how the template's destinations resolve there */
const ORIGINS = {
    // the homepage: in-page anchors, relative page paths (as the rest of index.html)
    home: { home: '#home', katalog: '#katalog', contact: '#contact', pages: 'pages/' },
    // secondary marketing pages: root-relative (same origin, works on the local preview too)
    marketing: { home: '/', katalog: '/#katalog', contact: '/#contact', pages: '/pages/' },
    // the demo lives on demo.teknoify.com and must point at the canonical marketing origin
    demo: { home: 'https://teknoify.com/', katalog: 'https://teknoify.com/#katalog', contact: 'https://teknoify.com/#contact', pages: 'https://teknoify.com/pages/' },
};

const HOME_PAGE = { file: 'index.html', origin: 'home', active: 'home', field: false };
const MARKETING_PAGES = [
    // product / capability pages: the Araçlar dropdown (six items, in this order) …
    { file: 'pages/ai-agent.html', active: 'araclar' },
    { file: 'pages/api.html', active: 'araclar' },
    { file: 'pages/rpa.html', active: 'araclar' },
    { file: 'pages/financial-indicators.html', active: 'araclar' },
    { file: 'pages/webscraping.html', active: 'araclar' },
    { file: 'pages/training-consulting.html', active: 'araclar' },
    // … and the legacy routes that left the dropdown but keep the shell (still reachable by URL)
    { file: 'pages/ai-assistant.html', active: 'araclar' },
    { file: 'pages/investment-analytics.html', active: 'araclar' },
    // legal pages linked from the homepage footer
    { file: 'pages/kvkk.html', active: null },
    { file: 'pages/gizlilik.html', active: null },
    { file: 'pages/kullanim-sartlari.html', active: null },
    { file: 'pages/hizmet-sozlesmesi.html', active: null },
].map((p) => ({ ...p, origin: 'marketing', field: true }));
// the subscription page keeps its own header and footer; it only receives the consent script and the footer entry
const SUBSCRIPTION_PAGE = { file: 'pages/subscription.html', origin: 'marketing', active: null, field: false, header: false };
// demo.teknoify.com is a retired destination: one branded "wrong place" page that keeps the field but carries no header
const DEMO_PAGE = { file: 'demo/index.html', origin: 'demo', active: null, field: true, header: false, consent: false };

/** consent banner + consent-gated Google Analytics (js/cookies.js); root-relative so every page resolves it.
 *  data-privacy-title carries the privacy page's title to the banner's privacy link (no inline script, CSP-safe). */
const consentMarkup = (privacyTitle) => `<script src="/js/cookies.js?v=icons-1" data-privacy-title="${escapeAttr(privacyTitle)}" defer></script>`;
const escapeAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** reopens the consent banner (js/cookies.js listens for [data-cookie-preferences]); a list item in every footer's legal list */
const COOKIE_LINK = '<li><a href="#cerez-tercihleri" role="button" data-cookie-preferences>Çerez tercihleri</a></li>';

/** first focusable element of every marketing page; .skip-link (css/01-foundation/header.css) is off-screen until focused */
const SKIP_LINK = '<a class="skip-link" href="#main">İçeriğe geç</a>';

/** the share image of every marketing page: images/og-default.png, 1200x630, served by its own _headers rule */
const OG_IMAGE = { url: 'https://teknoify.com/images/og-default.png', width: 1200, height: 630, alt: 'Teknoify: Geleceğin iş gücünü bugün inşa edin.' };

/** Open Graph / Twitter tags from the page's own head, so they cannot drift from <title>, description and canonical */
function renderSocial(html, file) {
    const title = html.match(/<title>([^<]+)<\/title>/);
    const desc = html.match(/<meta name="description" content="([^"]+)"/);
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/);
    if (!title || !desc) throw new Error(`${file}: shell:social needs a <title> and a meta description`);
    const t = title[1].trim(), d = desc[1].trim();
    return [
        '<meta property="og:type" content="website">',
        '<meta property="og:site_name" content="Teknoify">',
        '<meta property="og:locale" content="tr_TR">',
        `<meta property="og:title" content="${t}">`,
        `<meta property="og:description" content="${d}">`,
        ...(canonical ? [`<meta property="og:url" content="${canonical[1]}">`] : []),
        `<meta property="og:image" content="${OG_IMAGE.url}">`,
        '<meta property="og:image:type" content="image/png">',
        `<meta property="og:image:width" content="${OG_IMAGE.width}">`,
        `<meta property="og:image:height" content="${OG_IMAGE.height}">`,
        `<meta property="og:image:alt" content="${OG_IMAGE.alt}">`,
        '<meta name="twitter:card" content="summary_large_image">',
        `<meta name="twitter:title" content="${t}">`,
        `<meta name="twitter:description" content="${d}">`,
        `<meta name="twitter:image" content="${OG_IMAGE.url}">`,
        `<meta name="twitter:image:alt" content="${OG_IMAGE.alt}">`,
    ].join('\n');
}

const FIELD_MARKUP = `<canvas class="field" data-field data-field-mode="hero" aria-hidden="true"></canvas>
<div class="field-veil" aria-hidden="true"></div>`;

const read = (rel) => fs.readFile(path.join(ROOT, rel), 'utf8');
const normalize = (s) => s.replace(/\r\n/g, '\n');

function renderHeader(template, page) {
    const o = ORIGINS[page.origin];
    // the dropdown entry of the page being rendered is the current page (aria-current on that link)
    const self = path.posix.basename(page.file);
    const withCurrent = template.replace(`href="{{pages}}${self}"`, `href="{{pages}}${self}" aria-current="page"`);
    return withCurrent
        .replace(/\{\{home\}\}/g, o.home)
        .replace(/\{\{katalog\}\}/g, o.katalog)
        .replace(/\{\{contact\}\}/g, o.contact)
        .replace(/\{\{pages\}\}/g, o.pages)
        .replace(/\{\{active_home\}\}/g, page.active === 'home' ? ' aria-current="page"' : '')
        .replace(/\{\{active_araclar\}\}/g, page.active === 'araclar' ? ' is-active' : '')
        .replace(/\{\{active_demo\}\}/g, page.active === 'demo' ? ' aria-current="page"' : '');
}

function stamp(html, name, content, optional = false) {
    const open = `<!-- shell:${name} -->`, close = `<!-- /shell:${name} -->`;
    const a = html.indexOf(open), b = html.indexOf(close);
    if (a < 0 && b < 0 && optional) return html;
    if (a < 0 || b < 0 || b < a) throw new Error(`missing ${open} … ${close} markers`);
    return html.slice(0, a + open.length) + '\n' + content.trim() + '\n' + html.slice(b);
}

/** the canonical footer (the homepage footer with destination placeholders); the page's own Araçlar entry is current */
function renderFooter(template, page, privacyTitle) {
    const o = ORIGINS[page.origin];
    const self = path.posix.basename(page.file);
    return template
        .replace(`href="{{pages}}${self}"`, `href="{{pages}}${self}" aria-current="page"`)
        .replace(/\{\{home\}\}/g, o.home)
        .replace(/\{\{katalog\}\}/g, o.katalog)
        .replace(/\{\{contact\}\}/g, o.contact)
        .replace(/\{\{pages\}\}/g, o.pages)
        .replace(/\{\{cookie_link\}\}/g, COOKIE_LINK)
        .replace(/\{\{privacy_title\}\}/g, () => escapeAttr(privacyTitle));
}

/** the privacy page's own title (its <h1>), the one name every privacy link uses; the <title> must agree */
async function readPrivacyTitle() {
    const html = normalize(await read('pages/gizlilik.html'));
    const h1 = html.match(/<h1[^>]*>([^<]+)<\/h1>/);
    const title = html.match(/<title>([^<]+)<\/title>/);
    if (!h1) throw new Error('pages/gizlilik.html has no plain-text <h1>');
    const name = h1[1].trim();
    if (!title || title[1].split('|')[0].trim() !== name) throw new Error('pages/gizlilik.html: <title> and <h1> disagree');
    return name;
}

/** css/style.css with every layered @import inlined into an @layer block, so one file carries the system */
async function flattenStylesheet() {
    const src = normalize(await read('css/style.css'));
    const lines = src.split('\n');
    const out = ['/* GENERATED by scripts/shell/sync-shell.mjs from css/style.css and its imports. Do not edit; edit the canonical files. */'];
    for (const line of lines) {
        const m = line.match(/^@import url\("\.\/([^"?]+)(?:\?[^"]*)?"\) layer\((\w+)\);/);
        if (!m) { out.push(line); continue; }
        const body = normalize(await read(path.posix.join('css', m[1]))).trim();
        out.push(`@layer ${m[2]} {\n/* ---- ${m[1]} ---- */\n${body}\n}`);
    }
    return out.join('\n') + '\n';
}

async function generatedDemoFiles() {
    const files = new Map();
    files.set('demo/styles/shell.css', await flattenStylesheet());
    for (const name of ['scroll.js', 'field.js', 'shell.js']) {
        const body = normalize(await read(`js/experience/${name}`));
        files.set(`demo/scripts/shell/${name}`, `/* GENERATED copy of js/experience/${name} (scripts/shell/sync-shell.mjs). Do not edit here. */\n${body}`);
    }
    const fonts = normalize(await read('css/fonts.css'));
    files.set('demo/styles/fonts.css', `/* GENERATED copy of css/fonts.css (scripts/shell/sync-shell.mjs). Do not edit here. */\n${fonts}`);
    const named = [...fonts.matchAll(/url\('\/fonts\/([^']+)'\)/g)].map((m) => m[1]);
    const licences = (await fs.readdir(path.join(ROOT, 'fonts'))).filter((f) => f.endsWith('-OFL.txt'));
    if (!named.length || !licences.length) throw new Error('css/fonts.css names no /fonts/ file, or fonts/ has no licence');
    for (const name of new Set([...named, ...licences])) files.set(`demo/fonts/${name}`, await fs.readFile(path.join(ROOT, 'fonts', name)));
    return files;
}

async function main() {
    const template = normalize(await read('scripts/shell/header.template.html'));
    const footer = normalize(await read('scripts/shell/footer.template.html'));
    if (/\{\{(?!home|katalog|contact|pages|active_home|active_araclar|active_demo|cookie_link|privacy_title)\w+\}\}/.test(template + footer)) throw new Error('a shell template uses an unknown placeholder');
    const privacyTitle = await readPrivacyTitle();
    const drift = [];
    const writes = [];
    const leftovers = [];
    const pages = [HOME_PAGE, ...MARKETING_PAGES, SUBSCRIPTION_PAGE, DEMO_PAGE];
    for (const page of pages) {
        const current = await read(page.file);
        let next = normalize(current);
        if (page.consent !== false) {
            next = stamp(next, 'skip', SKIP_LINK);
            next = stamp(next, 'social', renderSocial(next, page.file));
        }
        if (page.header !== false) next = stamp(next, 'header', renderHeader(template, page));
        if (page.field) next = stamp(next, 'field', FIELD_MARKUP);
        next = stamp(next, 'footer', renderFooter(footer, page, privacyTitle), true);   // opt-in: canonical Araçlar pages carry the markers
        next = stamp(next, 'cookie-link', COOKIE_LINK, true);             // opt-in: pages that keep their own footer
        if (page.consent !== false) next = stamp(next, 'consent', consentMarkup(privacyTitle));
        if (next !== normalize(current)) { drift.push(page.file); writes.push([page.file, next]); }
    }
    const demoFiles = await generatedDemoFiles();
    for (const [rel, content] of demoFiles) {
        let same = false;
        try {
            same = Buffer.isBuffer(content) ? content.equals(await fs.readFile(path.join(ROOT, rel))) : normalize(await read(rel)) === content;
        } catch { /* missing */ }
        if (!same) { drift.push(rel); writes.push([rel, content]); }
    }
    // a renamed font would otherwise leave its old copy behind
    for (const name of await fs.readdir(path.join(ROOT, 'demo/fonts')).catch(() => [])) {
        if (!demoFiles.has(`demo/fonts/${name}`)) { drift.push(`demo/fonts/${name} (left over)`); leftovers.push(`demo/fonts/${name}`); }
    }
    if (CHECK) {
        if (drift.length) { console.error('shell out of sync:\n  ' + drift.join('\n  ') + '\nrun: node scripts/shell/sync-shell.mjs'); process.exit(1); }
        console.log(`shell in sync (${pages.length} pages, demo copies current)`);
        return;
    }
    for (const [rel, content] of writes) {
        await fs.mkdir(path.dirname(path.join(ROOT, rel)), { recursive: true });
        await fs.writeFile(path.join(ROOT, rel), content, 'utf8');
    }
    for (const rel of leftovers) await fs.rm(path.join(ROOT, rel));
    console.log(drift.length ? `shell written:\n  ${drift.join('\n  ')}` : 'shell already in sync');
}

main().catch((e) => { console.error(e.message); process.exit(1); });
