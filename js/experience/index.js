/* Homepage experience v2: wires the environmental field, the hero, the manifesto, the pinned product
   journey, the audience split, the capability catalog, the closing sections and the field pointer layer to one scheduler. Sections declare the field state they own with
   data-field; the manifesto blends chaos → order with its own progress. */
import { viewport, scheduler, clamp } from './scroll.js';
import { createField } from './field.js?v=polish8';
import { initHero } from './hero.js?v=winter1';
import { initManifesto } from './manifesto.js';
import { initJourney } from './journey.js?v=journey-audience';
import { initPointer } from './pointer.js';
import { initAudience } from './audience.js';
import { initCatalog } from './catalog.js';
import { initClosing } from './closing.js';
import { WINTER_CONFIG, isWinterEnabled } from './winter/config.js?v=winter2';

const canvas = document.querySelector('[data-field]');
const field = canvas ? createField(canvas) : { set() {}, blend() {}, pointer() {}, ripple() {} };
initHero(document.querySelector('[data-hero]'), field);
initManifesto(document.querySelector('[data-manifesto]'), field);
initJourney(document.querySelector('[data-journey]'));
initPointer(field);
initAudience(document.querySelector('[data-audience]'));
initCatalog(document.querySelector('[data-catalog]'));
initClosing(document);

const owners = Array.from(document.querySelectorAll('[data-field-mode]'));
const progress = document.querySelector('[data-scroll-progress]');
let lastOwner = null;
scheduler.add(({ scrollY, changed, H }) => {
    if (!changed) return;
    const docH = document.documentElement.scrollHeight - H;
    if (progress) progress.style.transform = `scaleX(${clamp(scrollY / docH, 0, 1).toFixed(4)})`;
    const probe = H * 0.55;
    let active = null;
    for (const s of owners) { const r = s.getBoundingClientRect(); if (r.top <= probe && r.bottom > probe) { active = s; break; } }
    if (!active) return;
    const mode = active.dataset.fieldMode;
    if (mode === 'chaos-order') field.blend('chaos', 'order', Number(active.dataset.blend || 0));
    else if (active !== lastOwner) field.set(mode);
    lastOwner = active;
});
scheduler.start();

/* Seasonal winter layer (homepage: snowfall down the page, caps and drifts in the hero). Off: nothing is imported, injected, observed or ticked.
   On: loaded after the hero entrance has begun and the main thread is idle, so it never delays the first
   paint or the entrance. Switch: js/experience/winter/config.js (review: ?winter=on / ?winter=off). */
const winterHero = document.querySelector('[data-hero]');
if (winterHero && document.documentElement.classList.contains('home-v2') && isWinterEnabled(WINTER_CONFIG)) {
    const boot = () => import('./winter/index.js?v=winter3')
        .then((m) => m.initWinter(winterHero, WINTER_CONFIG))
        .catch((err) => console.warn('winter theme failed to load', err));
    const idle = () => (window.requestIdleCallback ? window.requestIdleCallback(boot, { timeout: 1200 }) : setTimeout(boot, 200));
    if (document.body.classList.contains('is-ready')) idle();
    else {
        const mo = new window.MutationObserver(() => { if (document.body.classList.contains('is-ready')) { mo.disconnect(); idle(); } });
        mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
}
