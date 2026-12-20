/* GENERATED copy of js/experience/scroll.js (scripts/shell/sync-shell.mjs). Do not edit here. */
/* Shared viewport state and one requestAnimationFrame scheduler for every scroll-linked write.
   Modules register a tick(frame) callback; frame = { now, dt, scrollY, changed, W, H }.
   The loop pauses while the document is hidden and never touches layout except one scrollY read. */
export const viewport = {
    W: 0, H: 0,
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches && !document.documentElement.classList.contains('force-motion'),
    fine: matchMedia('(pointer: fine)').matches && matchMedia('(hover: hover)').matches,
    touch: matchMedia('(hover: none)').matches,
    measure() { this.W = document.documentElement.clientWidth || innerWidth; this.H = document.documentElement.clientHeight || innerHeight; },
};
viewport.measure();

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);
/** 0..1 progress of a tall pinned section: 0 when its top reaches the viewport top, 1 when its bottom reaches the viewport bottom */
export const pinProgress = (el, H) => { const r = el.getBoundingClientRect(); return clamp(-r.top / (r.height - H), 0, 1); };

const ticks = new Set();
const resizes = new Set();
let running = false, last = 0, lastY = -1;
// P-01: the loop is gated until the page has loaded and the main thread is idle (or the visitor interacts first),
// so the first paint, the LCP text and the load never compete with per-frame work. Before that, start() only
// records the wish; the field has already drawn one static frame, so nothing is blank and nothing shifts.
let gateOpen = false, wanted = false;
const INTERACTIONS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];
function openGate() {
    if (gateOpen) return;
    gateOpen = true;
    INTERACTIONS.forEach((t) => window.removeEventListener(t, openGate, true));
    if (wanted && !document.hidden) scheduler.start();
}
INTERACTIONS.forEach((t) => window.addEventListener(t, openGate, { passive: true, capture: true }));
const whenIdle = () => (window.requestIdleCallback ? window.requestIdleCallback(openGate, { timeout: 1500 }) : setTimeout(openGate, 300));
if (document.readyState === 'complete') whenIdle(); else window.addEventListener('load', whenIdle, { once: true });

function loop(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const scrollY = window.scrollY;
    const frame = { now, dt, scrollY, changed: scrollY !== lastY, W: viewport.W, H: viewport.H };
    lastY = scrollY;
    ticks.forEach((fn) => fn(frame));
    requestAnimationFrame(loop);
}
export const scheduler = {
    add(fn) { ticks.add(fn); return () => ticks.delete(fn); },
    onResize(fn) { resizes.add(fn); },
    start() { wanted = true; if (!gateOpen || running) return; running = true; last = performance.now(); lastY = -1; requestAnimationFrame(loop); },
    stop() { running = false; },
    /** force the next frame to treat scroll as changed */
    invalidate() { lastY = -1; },
};
/** P-01: a live flag that is true while el is within `margin` of the viewport, so sections far off screen skip their
    per-frame layout reads. Entering or leaving the range forces one more synced frame, so a jump (e.g. back to the
    top) still leaves the section in its correct resting state. */
export function nearView(el, margin = '100% 0px') {
    if (!el || !window.IntersectionObserver) return () => true;
    let on = true, settle = false;
    new window.IntersectionObserver((entries) => { const now = entries[entries.length - 1].isIntersecting; if (now !== on) { settle = !now; scheduler.invalidate(); } on = now; }, { rootMargin: margin }).observe(el);
    return () => { if (on) return true; if (settle) { settle = false; return true; } return false; };
}
document.addEventListener('visibilitychange', () => { if (document.hidden) scheduler.stop(); else scheduler.start(); });
let rt = 0;
window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { viewport.measure(); resizes.forEach((fn) => fn()); scheduler.invalidate(); }, 80); }, { passive: true });
