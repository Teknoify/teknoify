/* Winter theme for the homepage hero. initWinter(hero) enables the (initially disabled) winter stylesheet,
   then adds html.winter-on and injects every winter node: atmosphere, snowfall canvases, corner drifts and
   snow caps. Per-frame work runs on the shared scheduler from ../scroll.js and only while the hero is in view.
   Returns destroy(), which removes every node, listener, observer, tick and the html class. */
import { viewport, scheduler } from '../scroll.js';
import { WINTER_CONFIG } from './config.js?v=winter1';
import { buildSprites } from './sprites.js';
import { createSnowfall } from './snowfall.js';
import { createCaps, offsetIn } from './accumulation.js';
import { createLandscape } from './landscape.js';

const PARALLAX = 0.22;   // the hero content's parallax factor (js/experience/hero.js)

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
    const cleanups = [];
    let alive = true;

    function mount() {
        if (!alive || !hero.isConnected) return;
        root.classList.add('winter-on');
        cleanups.push(() => root.classList.remove('winter-on'));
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

        let snow = null, back = null, front = null;
        if (config.snowfall.enabled) {
            back = layer('canvas', 'winter-snow winter-snow--back');
            front = layer('canvas', 'winter-snow winter-snow--front');
            hero.insertBefore(back, first);
            hero.appendChild(front);
            cleanups.push(() => { back.remove(); front.remove(); });
            // the automatic quality level is published as html[data-winter-quality] (1 = full) for diagnostics
            const setQuality = (q, _n, tier = 0) => { root.dataset.winterQuality = `${q.toFixed(2)}/t${tier}`; };
            snow = createSnowfall({ backCanvas: back, frontCanvas: front, config: config.snowfall, sprites: buildSprites(lowPower ? 2 : 4), viewport, lowPower, onQuality: setQuality });
            setQuality(snow.quality);
            cleanups.push(() => { delete root.dataset.winterQuality; });
        }

        // drifts paint above the back snow and under the content: same z-index, later in the DOM
        const land = config.landscape.enabled ? createLandscape({ hero, before: first }) : null;
        if (land) cleanups.push(() => land.destroy());

        const caps = config.accumulation.enabled ? createCaps({ hero, config: config.accumulation, reduced }) : null;
        if (caps) cleanups.push(() => caps.destroy());

        // ---- layout: every measurement happens here, never in the tick ----
        let heroDocTop = 0, heroLeft = 0, W = 0, H = 0;
        function layout() {
            if (!alive) return;
            W = hero.clientWidth; H = hero.clientHeight;
            const r = hero.getBoundingClientRect();
            heroDocTop = r.top + window.scrollY; heroLeft = r.left;
            if (snow) {
                snow.resize(W, H);
                snow.setTextRects([title, sub].filter(Boolean).map((el) => { const o = offsetIn(el, hero); return { x: o.x, y: o.y, w: el.offsetWidth, h: el.offsetHeight }; }));
            }
            if (land) {
                // never let a drift reach the CTA or the window: clamp to the free space under the content
                let contentBottom = 0;
                for (const el of [cta, win]) if (el) { const o = offsetIn(el, hero); contentBottom = Math.max(contentBottom, o.y + el.offsetHeight); }
                const hMax = W < 768 ? config.landscape.mobileHeight : config.landscape.height;
                const hDrift = Math.max(0, Math.min(hMax, H - contentBottom - 14));
                // the scroll hint keeps its original contrast: the drift stays 3px below its box
                let keep = null;
                if (hint && hint.offsetWidth) {
                    const o = offsetIn(hint, hero);
                    keep = { x0: o.x, x1: o.x + hint.offsetWidth, y: o.y + hint.offsetHeight + 3 - (H - hDrift) };
                }
                land.layout(W, hDrift, keep);
            }
            if (caps) caps.layout();
            if (snow && (reduced || !ticking)) snow.step(0, still, reduced ? 0 : window.scrollY * PARALLAX);
        }
        let layoutQueued = false;
        const queueLayout = () => { if (layoutQueued || !alive) return; layoutQueued = true; setTimeout(() => { layoutQueued = false; layout(); }, 0); };
        scheduler.onResize(() => { if (alive) queueLayout(); });   // the scheduler offers no unsubscribe: guarded by `alive`
        if (window.ResizeObserver) {
            const ro = new window.ResizeObserver(queueLayout);
            ro.observe(hero);
            if (win) ro.observe(win);
            cleanups.push(() => ro.disconnect());
        }
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueLayout, () => {});

        // ---- pointer (fine pointers only): eased velocity nudges, never on touch ----
        const still = { x: -1e4, y: -1e4, vx: 0, vy: 0, on: false };
        const ptr = { x: -1e4, y: -1e4, vx: 0, vy: 0, on: false };
        let cx = -1e4, cy = -1e4, pvx = 0, pvy = 0, lastT = 0, hasPtr = false;
        if (snow && config.snowfall.mouseInteraction && viewport.fine && !viewport.touch && !reduced) {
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

        // ---- the tick: registered only while the hero is visible ----
        function tick({ dt, scrollY }) {
            const k = Math.exp(-dt * 5);
            pvx *= k; pvy *= k;
            ptr.on = hasPtr; ptr.x = cx - heroLeft; ptr.y = cy - (heroDocTop - scrollY); ptr.vx = pvx; ptr.vy = pvy;
            snow.step(dt, ptr, scrollY * PARALLAX);
            if (snow.frozen) setTicking(false);   // the governor froze the snow: stop ticking for good
        }
        let unsub = null, ticking = false;
        const setTicking = (on) => {
            if (!snow || reduced) return;
            if (on && !unsub && !snow.frozen) { unsub = scheduler.add(tick); ticking = true; }
            else if (!on && unsub) { unsub(); unsub = null; ticking = false; }
        };
        cleanups.push(() => setTicking(false));

        if (window.IntersectionObserver) {
            const io = new window.IntersectionObserver((entries) => {
                for (const e of entries) {
                    setTicking(e.isIntersecting);
                    if (caps) caps.setHeroVisible(e.isIntersecting && e.intersectionRatio > 0.15);
                }
            }, { threshold: [0, 0.15] });
            io.observe(hero);
            cleanups.push(() => io.disconnect());
        } else setTicking(true);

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
