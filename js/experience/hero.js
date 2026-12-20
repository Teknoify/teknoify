/* Hero: staged entrance, the library-search window that fills with real entries, pointer tilt
   (fine pointers only), and parallax + fade as the visitor leaves. No artificial loader: the
   entrance starts as soon as the document is ready. */
import { viewport, scheduler, clamp, nearView } from './scroll.js';

const QUERY = 'Perakende sektöründe rakip analizi yapmak istiyorum';
export function initHero(root, field) {
    if (!root) return;
    const inner = root.querySelector('[data-hero-inner]');
    const win = root.querySelector('[data-hero-window]');
    const input = root.querySelector('[data-hero-query]');
    const rows = Array.from(root.querySelectorAll('[data-hero-row]'));
    const count = root.querySelector('[data-hero-count]');
    // the headline line that ends in the canonical purple: the field yields to the page ink behind it
    const purpleEm = root.querySelector('.hero-v2__line em');
    const purpleLine = purpleEm ? purpleEm.closest('.hero-v2__line') : null;
    const PARALLAX = 0.22;                                   // the inner block's translateY factor, also used below
    const TAIL_FROM = 0.38;                                  // the gradient is light until here; only the darker tail needs the field to yield
    let shadeOn = false, base = null;                        // base: the tail's glyph box in document space, measured only on ready / resize
    function measureHeadline() {
        if (!purpleLine) return;
        // the em is the glyph run; its vertical extent comes from the line box (stable during the entrance)
        const g = purpleEm.getBoundingClientRect(), r = purpleLine.getBoundingClientRect(), s = window.scrollY;
        const x = g.left + g.width * TAIL_FROM;
        // undo the parallax that was applied at this scroll position so the box is stored in untransformed document space
        base = { x, top: r.top + s - (reduced ? 0 : s * PARALLAX), w: g.right - x, h: r.height };
    }
    /** derive the current viewport box from the cached geometry and the parallax already driving the headline: no layout read */
    function protectHeadline(visible, scrollY = window.scrollY) {
        if (!field || !purpleLine) return;
        if (!visible) { if (shadeOn) { field.shade(null); shadeOn = false; } return; }
        if (!base) measureHeadline();
        field.shade({ x: base.x, y: base.top - scrollY + (reduced ? 0 : scrollY * PARALLAX), w: base.w, h: base.h }); shadeOn = true;
    }
    const reduced = viewport.reduced;
    let timers = [];
    const at = (ms, fn) => timers.push(setTimeout(fn, ms));

    function ready() {
        document.body.classList.add('is-ready');
        measureHeadline(); protectHeadline(true);
        if (reduced) { if (input) input.textContent = QUERY; rows.forEach((r) => r.classList.add('is-on')); if (count) count.textContent = `${rows.length} sonuç`; return; }
        let i = 0;
        const type = () => { i++; if (input) input.textContent = QUERY.slice(0, i); if (i < QUERY.length) at(24 + Math.random() * 30, type); else { at(260, () => rows.forEach((r, k) => at(k * 160, () => { r.classList.add('is-on'); if (count) count.textContent = `${k + 1} sonuç`; }))); } };
        at(900, type);
    }
    // P-01: phones and touch screens (the same query as the CSS fast path in hero.css) start the entrance once the first
    // frame is on screen, without waiting for the web fonts (font-display: swap covers them). Desktop keeps the original
    // choreography: wait for the fonts, at most 900 ms, so the headline never rises in the fallback face and swaps mid-way.
    // ready() runs once (before, a font load after the 900 ms fallback started a second typing loop in the window).
    let started = false;
    const start = () => { if (started) return; started = true; ready(); };
    if (window.matchMedia('(max-width: 47.99rem), (pointer: coarse)').matches) requestAnimationFrame(() => requestAnimationFrame(start));
    else {
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(start, start); else start();
        setTimeout(start, 900);   // never wait on fonts for long
    }
    // when the fonts arrive after the entrance started, the headline's glyph box is measured again for the field's shade
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (shadeOn) { measureHeadline(); protectHeadline(true); } });

    // tilt toward the pointer (fine pointers, motion allowed). The values are also published on the window's
    // parent (.hero-v2__visual) so decorations stacked over the window can share the tilt; the window itself is
    // driven exactly as before.
    if (viewport.fine && !reduced && win) {
        const tilted = [win, win.parentElement].filter(Boolean);
        const setTilt = (tx, ty) => tilted.forEach((el) => { el.style.setProperty('--tx', tx); el.style.setProperty('--ty', ty); });
        root.addEventListener('pointermove', (e) => setTilt(-((e.clientY / viewport.H) - 0.5) * 6 + 'deg', ((e.clientX / viewport.W) - 0.5) * 6 + 'deg'), { passive: true });
        root.addEventListener('pointerleave', () => setTilt('0deg', '0deg'));
    }
    // parallax + fade while leaving (skipped once the hero is far off screen: its last values are already final)
    const near = nearView(root);
    scheduler.add(({ scrollY, changed, H }) => {
        if (!changed || !inner || !near()) return;
        const hp = clamp(scrollY / H, 0, 1);
        if (!reduced) inner.style.transform = `translate3d(0, ${(scrollY * PARALLAX).toFixed(1)}px, 0)`;
        const op = clamp(1 - hp * 1.25, 0, 1);
        inner.style.opacity = op.toFixed(3);
        protectHeadline(op > 0.05, scrollY);
    });
    scheduler.onResize(() => { measureHeadline(); protectHeadline(true); });
    measureHeadline(); protectHeadline(true);
    window.addEventListener('pagehide', () => timers.forEach(clearTimeout));
}
