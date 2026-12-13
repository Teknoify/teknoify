/* Winter theme for the homepage. initWinter(hero) enables the (initially disabled) winter stylesheet, then adds
   html.winter-on and injects every winter node: atmosphere, corner drifts and snow caps (hero only) and the
   snowfall (the whole page with scope 'page', the hero alone with scope 'hero').
   scope 'page': one viewport-fixed canvas at the bottom of main's stacking context (behind every section's
   content, above the field and its veil), a sparse front canvas over the hero only, and a copy of the visible
   slice inside the footer (which stacks above main), under its content.
   Per-frame work runs on the shared scheduler from ../scroll.js (paused while the document is hidden). Frozen by
   the governor or under reduced motion, the tick is unregistered and nothing is drawn again except on resize.
   Returns destroy(), which removes every node, listener, observer, tick and the html class. */
import { viewport, scheduler } from '../scroll.js';
import { WINTER_CONFIG } from './config.js?v=winter2';
import { buildSprites } from './sprites.js?v=winter2';
import { createSnowfall } from './snowfall.js?v=winter2';
import { createCaps, offsetIn } from './accumulation.js?v=winter2';
import { createLandscape } from './landscape.js?v=winter2';

const PARALLAX = 0.22;   // the hero content's parallax factor (js/experience/hero.js)
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function layer(tag, className) {
    const el = document.createElement(tag);
    el.className = className;
    el.setAttribute('aria-hidden', 'true');
    return el;
}

/** enable the stylesheet linked (disabled) from index.html and resolve once it has loaded */
function loadStylesheet() {
    const link = document.querySelector('link[data-winter-css]');
    if (!link) return Promise.resolve(null);
    if (!link.disabled && link.sheet) return Promise.resolve(link);
    return new Promise((resolve) => {
        const done = () => { clearTimeout(timer); resolve(link); };
        const timer = setTimeout(done, 3000);
        link.addEventListener('load', done, { once: true });
        link.addEventListener('error', done, { once: true });
        link.disabled = false;
        link.removeAttribute('disabled');
    });
}

export function initWinter(hero, config = WINTER_CONFIG) {
    const root = document.documentElement;
    const reduced = viewport.reduced;
    const lowPower = Boolean((navigator.deviceMemory && navigator.deviceMemory < 4) || (navigator.connection && navigator.connection.saveData));
    // light mode: touch devices and narrow viewports (far fewer flakes, no crystals, no front layer, 1x canvas)
    const light = Boolean(viewport.touch) || window.innerWidth < 768;
    const desktop = Boolean(viewport.fine) && !viewport.touch;
    const main = hero.closest('main');
    const page = config.snowfall.scope !== 'hero' && Boolean(main);
    const cleanups = [];
    let alive = true;

    function mount() {
        if (!alive || !hero.isConnected) return;
        root.classList.add('winter-on');
        root.dataset.winterScope = page ? 'page' : 'hero';
        if (light) root.classList.add('winter-light');
        cleanups.push(() => { root.classList.remove('winter-on', 'winter-light'); delete root.dataset.winterScope; });
        const title = hero.querySelector('.hero-v2__title'), sub = hero.querySelector('.hero-v2__sub');
        const cta = hero.querySelector('.btn.btn-primary'), win = hero.querySelector('[data-hero-window]');
        const hint = hero.querySelector('.hero-v2__hint');
        const first = hero.firstElementChild;   // injected layers go before the content so they paint under it

        if (config.atmosphere.enabled) {
            const atmo = layer('div', 'winter-atmosphere');
            atmo.style.setProperty('--winter-atmo', String(config.atmosphere.intensity));
            hero.insertBefore(atmo, first);
            cleanups.push(() => atmo.remove());
        }

        // ---- snowfall canvases ----
        let snow = null, back = null, front = null, foot = null, footCtx = null;
        const footer = page ? document.querySelector('.site-footer') : null;
        if (config.snowfall.enabled) {
            if (page) {
                back = layer('canvas', 'winter-snow winter-snow--page');
                main.insertBefore(back, main.firstChild);
                if (!light) { front = layer('canvas', 'winter-snow winter-snow--front winter-snow--fixed'); hero.appendChild(front); }
                if (footer) { foot = layer('canvas', 'winter-snow winter-snow--footer'); footer.insertBefore(foot, footer.firstChild); footCtx = foot.getContext('2d'); }
            } else {
                back = layer('canvas', 'winter-snow winter-snow--back');
                hero.insertBefore(back, first);
                if (!light) { front = layer('canvas', 'winter-snow winter-snow--front'); hero.appendChild(front); }
            }
            cleanups.push(() => { for (const c of [back, front, foot]) if (c) c.remove(); });
            // the automatic quality level is published as html[data-winter-quality] (1 = full) for diagnostics
            const setQuality = (q, _n, tier = 0) => { root.dataset.winterQuality = `${q.toFixed(2)}/t${tier}`; };
            snow = createSnowfall({ backCanvas: back, frontCanvas: front, config: config.snowfall, sprites: buildSprites(lowPower || light ? 2 : 4), light, desktop, lowPower, onQuality: setQuality });
            setQuality(snow.quality);
            cleanups.push(() => { delete root.dataset.winterQuality; });
        }

        // drifts paint above the hero's atmosphere and under the content: same z-index, later in the DOM
        const land = config.landscape.enabled ? createLandscape({ hero, before: first, light }) : null;
        if (land) cleanups.push(() => land.destroy());

        const caps = config.accumulation.enabled ? createCaps({ hero, config: config.accumulation, reduced, light }) : null;
        if (caps) cleanups.push(() => caps.destroy());

        // ---- layout: every measurement happens here, never in the tick ----
        let heroDocTop = 0, heroLeft = 0, heroW = 0, heroH = 0, vh = 0, footTop = 0, footH = 0, footDrawn = false;
        function layout() {
            if (!alive) return;
            heroW = hero.clientWidth; heroH = hero.clientHeight;
            const r = hero.getBoundingClientRect();
            heroDocTop = r.top + window.scrollY; heroLeft = r.left;
            vh = root.clientHeight;
            if (snow) {
                if (page) snow.resize(root.clientWidth, vh); else snow.resize(heroW, heroH);
                const dx = page ? heroLeft : 0;
                snow.setTextRects([title, sub].filter(Boolean).map((el) => { const o = offsetIn(el, hero); return { x: o.x + dx, y: o.y, w: el.offsetWidth, h: el.offsetHeight }; }));
            }
            if (foot) {
                const fr = footer.getBoundingClientRect();
                footTop = fr.top + window.scrollY + footer.clientTop; footH = footer.clientHeight;
                foot.width = Math.max(1, Math.round(footer.clientWidth * snow.dpr)); foot.height = Math.max(1, Math.round(footH * snow.dpr));
                footDrawn = false;
            }
            if (land) {
                // never let a drift reach the CTA or the window: clamp to the free space under the content
                let contentBottom = 0;
                for (const el of [cta, win]) if (el) { const o = offsetIn(el, hero); contentBottom = Math.max(contentBottom, o.y + el.offsetHeight); }
                const hMax = heroW < 768 ? config.landscape.mobileHeight : config.landscape.height;
                const hDrift = Math.max(0, Math.min(hMax, heroH - contentBottom - 14));
                // the scroll hint keeps its original contrast: the drift stays 3px below its box
                let keep = null;
                if (hint && hint.offsetWidth) {
                    const o = offsetIn(hint, hero);
                    keep = { x0: o.x, x1: o.x + hint.offsetWidth, y: o.y + hint.offsetHeight + 3 - (heroH - hDrift) };
                }
                land.layout(heroW, hDrift, keep);
            }
            if (caps) caps.layout();
            if (snow && !ticking) still();
        }
        let layoutQueued = false;
        const queueLayout = () => { if (layoutQueued || !alive) return; layoutQueued = true; setTimeout(() => { layoutQueued = false; layout(); }, 0); };
        scheduler.onResize(() => { if (alive) queueLayout(); });   // the scheduler offers no unsubscribe: guarded by `alive`
        if (window.ResizeObserver) {
            const ro = new window.ResizeObserver(queueLayout);
            ro.observe(hero);
            if (win) ro.observe(win);
            if (page) { ro.observe(main); if (footer) ro.observe(footer); }   // the footer's page offset moves with main's height
            cleanups.push(() => ro.disconnect());
        }
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueLayout, () => {});

        // ---- pointer (fine pointers only): eased velocity nudges, never on touch ----
        const ptr = { x: -1e4, y: -1e4, vx: 0, vy: 0, on: false };
        const frame = { ptr, textY: 0, scrollDelta: 0, heroVis: 1 };
        let cx = -1e4, cy = -1e4, pvx = 0, pvy = 0, lastT = 0, hasPtr = false, lastScroll = -1;
        if (snow && config.snowfall.mouseInteraction && desktop && !reduced) {
            const onMove = (e) => {
                const dtm = Math.max(8, e.timeStamp - lastT);
                if (hasPtr && dtm < 120) { pvx = pvx * 0.6 + (((e.clientX - cx) / dtm) * 1000) * 0.4; pvy = pvy * 0.6 + (((e.clientY - cy) / dtm) * 1000) * 0.4; }
                cx = e.clientX; cy = e.clientY; lastT = e.timeStamp; hasPtr = true;
            };
            const onLeave = () => { hasPtr = false; };
            window.addEventListener('pointermove', onMove, { passive: true });
            document.addEventListener('mouseleave', onLeave);
            cleanups.push(() => { window.removeEventListener('pointermove', onMove); document.removeEventListener('mouseleave', onLeave); });
        }

        /** the per-frame inputs, from cached geometry and the scheduler's scrollY only */
        function prepare(scrollY, moving) {
            const parallax = reduced ? 0 : scrollY * PARALLAX;
            if (page) {
                frame.scrollDelta = moving && lastScroll >= 0 ? scrollY - lastScroll : 0;
                // 1 while the hero's bottom is in the lower 40% of the viewport or below, 0 once it is nearly gone
                frame.heroVis = clamp01((heroDocTop + heroH - scrollY - vh * 0.15) / (vh * 0.45));
                frame.textY = heroDocTop - scrollY + parallax;
                ptr.x = cx; ptr.y = cy;
            } else {
                frame.scrollDelta = 0; frame.heroVis = 1; frame.textY = parallax;
                ptr.x = cx - heroLeft; ptr.y = cy - (heroDocTop - scrollY);
            }
            lastScroll = scrollY;
            ptr.on = hasPtr; ptr.vx = pvx; ptr.vy = pvy;
        }

        /** copy the slice of the page snow that lies over the footer into the footer's own canvas (under its content) */
        function blitFooter(scrollY) {
            if (!footCtx || !footH) return;
            const top = footTop - scrollY, a = Math.max(0, top), b = Math.min(vh, top + footH);
            if (b <= a) { if (footDrawn) { footCtx.clearRect(0, 0, foot.width, foot.height); footDrawn = false; } return; }
            const d = snow.dpr, sy = Math.round(a * d), h = Math.round((b - a) * d);
            footCtx.clearRect(0, 0, foot.width, foot.height);
            if (h > 0) footCtx.drawImage(back, 0, sy, back.width, Math.min(h, back.height - sy), 0, Math.round((a - top) * d), foot.width, Math.min(h, back.height - sy));
            footDrawn = true;
        }

        /** a still frame (reduced motion, frozen, layout while not ticking); the footer gets a static copy of the top rows */
        function still() {
            const y = window.scrollY;
            prepare(y, false);
            if (page && (reduced || snow.frozen)) frame.heroVis = 1;   // a still snowfall keeps the hero's density everywhere
            snow.step(0, frame);   // dt = 0 draws without simulating (a resize clears the canvas, frozen or not)
            if (footCtx && footH) {
                footCtx.clearRect(0, 0, foot.width, foot.height);
                footCtx.drawImage(back, 0, 0, back.width, Math.min(back.height, foot.height), 0, 0, foot.width, Math.min(back.height, foot.height));
                footDrawn = true;
            }
        }

        // ---- the tick: page scope runs while the document is visible; hero scope only while the hero is in view ----
        function tick({ dt, scrollY }) {
            const k = Math.exp(-dt * 5);
            pvx *= k; pvy *= k;
            prepare(scrollY, true);
            snow.step(dt, frame);
            if (snow.frozen) { setTicking(false); still(); return; }   // the governor froze the snow: stop ticking for good
            if (page) blitFooter(scrollY);
        }
        let unsub = null, ticking = false;
        const setTicking = (on) => {
            if (!snow || reduced) return;
            if (on && !unsub && !snow.frozen) { unsub = scheduler.add(tick); ticking = true; lastScroll = -1; }
            else if (!on && unsub) { unsub(); unsub = null; ticking = false; }
        };
        cleanups.push(() => setTicking(false));

        if (window.IntersectionObserver) {
            const io = new window.IntersectionObserver((entries) => {
                for (const e of entries) {
                    const inView = e.isIntersecting && e.intersectionRatio > 0.15;
                    if (!page) setTicking(e.isIntersecting);
                    if (caps) caps.setHeroVisible(inView);
                    if (front) front.classList.toggle('is-away', page && !inView);   // the fixed front layer belongs to the hero
                }
            }, { threshold: [0, 0.15] });
            io.observe(hero);
            cleanups.push(() => io.disconnect());
        } else if (!page) setTicking(true);
        if (page) setTicking(true);

        layout();
        if (caps) caps.settle();
    }

    loadStylesheet().then(mount);

    return function destroy() {
        alive = false;
        while (cleanups.length) { try { cleanups.pop()(); } catch (_e) { /* keep tearing down */ } }
        const link = document.querySelector('link[data-winter-css]');
        if (link) link.disabled = true;
    };
}
