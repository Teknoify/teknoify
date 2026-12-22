// js/cookies.js in a minimal fake browser: which clicks become a "cta_click", and that nothing is recorded without consent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../js/cookies.js', import.meta.url), 'utf8');
const KEY = 'teknoify_cookie_consent';
const consent = (analytics) => JSON.stringify({ v: 1, analytics, ts: Date.now() });

function browser(stored) {
    const store = new Map(stored ? [[KEY, stored]] : []);
    const listeners = {};
    const scripts = {};
    const window = {
        localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
        location: { hostname: 'teknoify.com' },
        setTimeout() {}
    };
    const document = {
        currentScript: null,
        cookie: '',
        head: { appendChild: (el) => (scripts[el.id] = el) },
        createElement: () => ({}),
        getElementById: (id) => scripts[id] ?? null,
        addEventListener: (type, fn) => (listeners[type] ??= []).push(fn)
    };
    vm.runInNewContext(source, { window, document });
    /** clicks a link that sits inside `area` (a selector the page uses for that area) */
    const click = ({ area, label = 'Hemen başla', type = 'click', button = 0, tracked = true }) => {
        const link = { textContent: `\n   ${label}\n `, closest: (s) => (s === area ? {} : null) };
        const event = {
            type, button,
            target: { closest: (s) => (tracked && s.startsWith('a.btn[href^="https://platform.teknoify.com"]') ? link : null) },
            preventDefault() { throw new Error('the click must never be cancelled'); }
        };
        for (const fn of listeners[type] ?? []) fn(event);
    };
    const events = () => (window.dataLayer ?? []).map((a) => Array.from(a)).filter((a) => a[0] === 'event');
    return { window, store, click, events };
}

test('with consent, each location is sent with the button text and nothing else', () => {
    const b = browser(consent(true));
    for (const [area, location, label] of [['#header', 'header', 'Giriş yap'], ['.hero-v2', 'hero', 'Hemen başla'], ['.cta', 'closing_section', 'Platforma git'], ['.tools-page', 'tool_page', 'Platforma git']]) {
        b.click({ area, label });
        const [, name, params] = b.events().at(-1);
        assert.equal(name, 'cta_click');
        assert.deepEqual({ ...params }, { cta_label: label, cta_location: location, transport_type: 'beacon' });
    }
    assert.equal(b.events().length, 4);
});

test('middle click counts, right click and other links do not', () => {
    const b = browser(consent(true));
    b.click({ area: '#header', type: 'auxclick', button: 1 });
    assert.equal(b.events().length, 1);
    b.click({ area: '#header', type: 'auxclick', button: 2 });
    b.click({ area: '.site-footer' });
    b.click({ area: '#header', tracked: false });
    assert.equal(b.events().length, 1);
});

for (const [name, stored] of [['rejected', consent(false)], ['not decided', null], ['expired', JSON.stringify({ v: 1, analytics: true, ts: 1 })]]) {
    test(`consent ${name}: nothing is sent or queued`, () => {
        const b = browser(stored);
        b.click({ area: '.hero-v2' });
        assert.equal(b.window.dataLayer, undefined);
        assert.equal(b.window.gtag, undefined);
    });
}

test('consent withdrawn after the page loaded: no further event', () => {
    const b = browser(consent(true));
    b.store.set(KEY, consent(false));
    const before = b.window.dataLayer.length;
    b.click({ area: '#header' });
    assert.equal(b.window.dataLayer.length, before);
});
