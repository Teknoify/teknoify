/* The pinned product journey: four steps (Keşfet · Seç · Bağla · Çalıştır) driven by native scroll.
   Each step owns a quarter of the pinned range; the device window changes panel; a scripted cursor
   demonstrates the step (time-based inside a scroll-owned step) and every control also answers real
   clicks. Content is the Product Discover flow as it exists on the platform, labelled temsilî demo.
   Auto-progression: when a scene reaches its authored completion the page scrolls itself to the next
   step's checkpoint (native smooth scroll, the same target a tab click uses). It runs only for an
   uninterrupted viewing on fine-pointer devices with motion, never past Çalıştır, and any manual
   navigation inside the journey hands control back to the visitor for that visit.
   Hand-off to "Kimin için": when the Çalıştır scene has truly finished (every log row shown and the counters
   at their final values) during an untouched viewing, the page glides once to the audience section. */
import { viewport, scheduler, clamp, easeOut, nearView } from './scroll.js';

/** set to false to keep the visitor in the journey after Çalıştır (no glide to the audience section) */
const AUTO_ADVANCE_TO_AUDIENCE = true;

export function initJourney(section) {
    if (!section) return;
    const $ = (s, c = section) => c.querySelector(s), $$ = (s, c = section) => Array.from(c.querySelectorAll(s));
    const reduced = viewport.reduced;
    const tabs = $$('[role="tab"]'), bars = $$('.journey-tab__bar'), panels = $$('.journey-panel'), title = $('[data-device-title]');
    const TITLES = ['kütüphane', 'product-discover', 'kaynaklar', 'çalışıyor'];
    const body = $('.device__body'), fcur = $('[data-fcur]');
    const chips = $$('[data-chip]'), tiles = $$('[data-tile]'), tileMain = $('[data-tile-main]'), countEl = $('[data-count]');
    const btnSel = $('[data-btn-select]'), perm = $('[data-perm]'), toast = $('[data-toast]');
    const hub = $('[data-hub]'), hubSvg = $('[data-hub-lines]'), lines = $$('line', hubSvg), nodes = {};
    $$('[data-node]', hub).forEach((n) => { nodes[n.dataset.node] = n; });
    const btnRun = $('[data-btn-run]'), statusEl = $('[data-status]'), statusText = $('[data-status-text]'), logItems = $$('[data-log] li'), counters = $$('[data-counter]');
    let timers = [], countRaf = 0, lastStep = -1, lastIn = false;
    const at = (ms, fn) => timers.push(setTimeout(fn, ms));
    // ---- auto-progression state ----
    // SCENE_DONE[k]: ms after runDemo(k) at which the scene's meaningful state is complete (cursor parked
    // after the final scripted action). ADVANCE_PAUSE: breathing room before the page moves on.
    const SCENE_DONE = [4300, 3600, 5300, 4600], ADVANCE_PAUSE = 900, SETTLE = 900, AUTO_SAFETY = 2500;
    // forced-colors (Windows high contrast) visitors get no scripted scrolling at all (A-04)
    const forcedColors = window.matchMedia ? window.matchMedia('(forced-colors: active)') : null;
    const autoCapable = !reduced && !viewport.touch && !(forcedColors && forcedColors.matches);
    let autoEnabled = autoCapable;      // false once the visitor takes control; re-armed when the journey leaves view
    let autoTimer = 0, autoTarget = -1, isAutoAdvancing = false, autoSafety = 0, sceneStartedAt = 0, movedDuringScene = false;
    const clearAuto = () => { clearTimeout(autoTimer); autoTimer = 0; };
    // ---- hand-off to the audience section: at most once per page load, only for an untouched viewing ----
    // Any interaction while the journey is in view (wheel, touch, scroll keys, a press, a tab, a text
    // selection, a manual step change) cancels it for the rest of the page load.
    const audience = document.querySelector('[data-audience]'), pin = $('.journey__pin');
    const audienceHead = audience && (audience.querySelector('.audience__head') || audience);
    const AUDIENCE_PAUSE = 1300, AUDIENCE_SAFETY = 4000;
    let audienceOn = AUTO_ADVANCE_TO_AUDIENCE && Boolean(audience) && !reduced && !(forcedColors && forcedColors.matches);   // false once used or cancelled
    let audienceTimer = 0, audienceScrolling = false, audienceSafety = 0, audienceTarget = 0, enteredAt = 0;
    let runLogsDone = false, runCountsDone = false;
    const cancelAudience = () => { audienceOn = false; clearTimeout(audienceTimer); audienceTimer = 0; };
    const endAudienceScroll = () => { audienceScrolling = false; clearTimeout(audienceSafety); audienceSafety = 0; };
    /** the visitor took over during the glide: stop where we are and leave the page to them */
    function stopAudienceScroll() { if (!audienceScrolling) return; endAudienceScroll(); window.scrollTo({ top: window.scrollY, behavior: 'instant' }); }
    /** the journey is mostly on screen: its pinned viewport covers at least 75% of the window */
    function journeyMostlyVisible() {
        const r = (pin || section).getBoundingClientRect(), H = viewport.H || window.innerHeight;
        return (Math.min(H, r.bottom) - Math.max(0, r.top)) / Math.min(H, r.height || H) >= 0.75;
    }
    const audienceReady = () => audienceOn && !document.hidden && lastIn && lastStep === 3 && journeyMostlyVisible();
    /** the Çalıştır scene's real end: called once both the last log row and the counters have finished */
    function runFinished() {
        if (!audienceReady()) return;
        clearTimeout(audienceTimer);
        audienceTimer = setTimeout(() => {
            audienceTimer = 0;
            if (!audienceReady()) return;
            audienceOn = false;   // once per page load
            // the heading block sits just below the fixed header; offsets ignore reveal transforms
            let y = 0; for (let n = audienceHead; n; n = n.offsetParent) y += n.offsetTop;
            const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) * parseFloat(getComputedStyle(document.documentElement).fontSize) || 68;
            audienceTarget = Math.max(0, Math.round(y - header - 16));
            audienceScrolling = true;
            window.scrollTo({ top: audienceTarget, behavior: 'smooth' });
            audienceSafety = setTimeout(endAudienceScroll, AUDIENCE_SAFETY);
        }, AUDIENCE_PAUSE);
        timers.push(audienceTimer);
    }
    function markRun(part) { if (part === 'logs') runLogsDone = true; else runCountsDone = true; if (runLogsDone && runCountsDone) runFinished(); }
    /** genuine input: ends a glide in progress; while the journey is on screen (after the entry settles) it cancels the hand-off */
    function noteInteraction() {
        if (audienceScrolling) { stopAudienceScroll(); return; }
        if (audienceOn && lastIn && performance.now() - enteredAt > SETTLE) cancelAudience();
    }
    const endAutoScroll = () => { isAutoAdvancing = false; autoTarget = -1; clearTimeout(autoSafety); autoSafety = 0; };
    const clearDemo = () => { timers.forEach(clearTimeout); timers = []; clearAuto(); cancelAnimationFrame(countRaf); fcur.classList.remove('is-on'); };
    const stepTop = (i) => section.getBoundingClientRect().top + window.scrollY + (i / 4 + 0.04) * (section.offsetHeight - viewport.H);
    /** the visitor navigated on their own: drop any pending advance and stay manual for this visit */
    function takeControl() { cancelAudience(); autoEnabled = false; clearAuto(); if (isAutoAdvancing) endAutoScroll(); }
    /** wheel / touch / keys inside a running scene: the visitor is adjusting, so this scene will not auto-advance */
    function noteUserInput() {
        if (isAutoAdvancing) { takeControl(); return; }
        if (lastIn && performance.now() - sceneStartedAt > SETTLE) { movedDuringScene = true; clearAuto(); }
    }
    function scheduleAdvance(k) {
        clearAuto();
        if (!autoEnabled || k >= 3) return;
        autoTimer = setTimeout(() => {
            autoTimer = 0;
            if (!autoEnabled || document.hidden || !lastIn || lastStep !== k || movedDuringScene) return;
            autoTarget = Math.round(stepTop(k + 1));
            isAutoAdvancing = true;
            window.scrollTo({ top: autoTarget, behavior: 'smooth' });
            autoSafety = setTimeout(endAutoScroll, AUTO_SAFETY);
        }, SCENE_DONE[k] + ADVANCE_PAUSE);
        timers.push(autoTimer);
    }
    const curTo = (el, dx = 0, dy = 0) => { const s = body.getBoundingClientRect(), r = el.getBoundingClientRect(); fcur.style.transform = `translate(${(r.left - s.left + r.width / 2 + dx).toFixed(1)}px, ${(r.top - s.top + r.height / 2 + dy).toFixed(1)}px)`; };
    const curPark = () => { const s = body.getBoundingClientRect(); fcur.style.transform = `translate(${(s.width * 0.3).toFixed(1)}px, ${(s.height * 0.9).toFixed(1)}px)`; };
    const curClick = (el) => { fcur.classList.add('is-click'); setTimeout(() => fcur.classList.remove('is-click'), 320); if (el) { el.classList.add('is-press'); setTimeout(() => el.classList.remove('is-press'), 180); } };
    function setFilter(cat) { chips.forEach((c) => c.classList.toggle('is-on', c.dataset.chip === cat)); let n = 0; tiles.forEach((t) => { const hide = cat !== 'all' && t.dataset.tile !== cat; t.classList.toggle('is-hidden', hide); if (!hide) n++; }); countEl.textContent = `${n} sonuç`; chips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.chip === cat))); }
    function selectAgent() { btnSel.classList.remove('is-hover'); btnSel.classList.add('is-done'); btnSel.textContent = 'Eklendi'; }
    function connect(name) { const n = nodes[name]; if (!n) return; n.classList.add('is-on'); n.querySelector('.node__btn').textContent = 'Bağlı'; const l = lines.find((x) => x.dataset.to === name); if (l) l.classList.add('is-on'); }
    function startRun() { statusEl.classList.add('is-on'); statusText.textContent = 'Çalışıyor'; btnRun.classList.add('is-done'); btnRun.textContent = 'Çalışıyor'; }
    function runCounters(dur, done) { cancelAnimationFrame(countRaf); const t0 = performance.now(); (function f(now) { const e = easeOut(clamp((now - t0) / dur, 0, 1)); counters.forEach((c) => { c.textContent = Math.round(+c.dataset.counter * e); }); if (e < 1) countRaf = requestAnimationFrame(f); else if (done) done(); })(t0); }
    function layoutHub() {
        const r = hub.getBoundingClientRect(); if (!r.width) return;
        hubSvg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
        const core = nodes.core.firstElementChild.getBoundingClientRect(), cx = core.left - r.left + core.width / 2, cy = core.top - r.top + core.height / 2;
        lines.forEach((l) => { const n = nodes[l.dataset.to]; const c = n && n.firstElementChild.getBoundingClientRect(); if (!c || !c.width) { l.style.display = 'none'; return; } l.style.display = ''; l.setAttribute('x1', cx); l.setAttribute('y1', cy); l.setAttribute('x2', c.left - r.left + c.width / 2); l.setAttribute('y2', c.top - r.top + c.height / 2); });
    }
    function resetPanels() {
        setFilter('all'); tiles.forEach((t) => t.classList.remove('is-sel', 'is-hover'));
        btnSel.classList.remove('is-done', 'is-hover'); btnSel.textContent = 'Ekle'; toast.classList.remove('is-on');
        Object.values(nodes).forEach((n) => n.classList.remove('is-on')); $$('.node__btn', hub).forEach((b) => { b.textContent = 'Bağlan'; }); lines.forEach((l) => l.classList.remove('is-on'));
        statusEl.classList.remove('is-on'); statusText.textContent = 'Hazır'; btnRun.classList.remove('is-done'); btnRun.textContent = 'Çalıştır';
        logItems.forEach((l) => l.classList.remove('is-on')); counters.forEach((c) => { c.textContent = '0'; });
    }
    function finalState(k) {
        if (k === 0) { setFilter('urun'); tileMain.classList.add('is-sel'); }
        if (k === 1) selectAgent();
        if (k === 2) { layoutHub(); ['store', 'market', 'workspace'].forEach(connect); }
        if (k === 3) { startRun(); logItems.forEach((l) => l.classList.add('is-on')); counters.forEach((c) => { c.textContent = c.dataset.counter; }); }
    }
    function runDemo(k) {
        clearDemo(); resetPanels();
        sceneStartedAt = performance.now(); movedDuringScene = false; runLogsDone = false; runCountsDone = false;
        if (reduced) { finalState(k); return; }
        scheduleAdvance(k);
        fcur.style.transition = 'none'; curPark(); void fcur.offsetWidth; fcur.style.transition = '';
        at(350, () => fcur.classList.add('is-on'));
        if (k === 0) { const chip = chips.find((c) => c.dataset.chip === 'urun'); at(500, () => curTo(chip)); at(1350, () => { curClick(chip); setFilter('urun'); }); at(2300, () => curTo(tileMain)); at(2700, () => tileMain.classList.add('is-hover')); at(3200, () => { curClick(tileMain); tileMain.classList.add('is-sel'); }); at(4300, curPark); }
        if (k === 1) { at(500, () => curTo(perm, 0, 14)); at(1700, () => curTo(btnSel)); at(2000, () => btnSel.classList.add('is-hover')); at(2500, () => { curClick(btnSel); selectAgent(); }); at(2900, () => toast.classList.add('is-on')); at(3600, curPark); at(5400, () => toast.classList.remove('is-on')); }
        if (k === 2) { layoutHub(); ['store', 'market', 'workspace'].forEach((name, i) => { const b = nodes[name].querySelector('.node__btn'), t = 600 + i * 1500; at(t, () => curTo(b)); at(t + 850, () => { curClick(b); connect(name); }); }); at(5300, curPark); }
        if (k === 3) { at(500, () => curTo(btnRun)); at(1300, () => { curClick(btnRun); startRun(); }); logItems.forEach((l, i) => at(1700 + i * 520, () => { l.classList.add('is-on'); if (i === logItems.length - 1) markRun('logs'); })); at(1800, () => runCounters(2800, () => markRun('counts'))); at(2100, curPark); }
    }
    // the demo also answers real input
    chips.forEach((c) => c.addEventListener('click', () => setFilter(c.dataset.chip)));
    tiles.forEach((t) => t.addEventListener('click', () => { tiles.forEach((o) => o.classList.remove('is-sel')); t.classList.add('is-sel'); }));
    btnSel.addEventListener('click', () => { selectAgent(); toast.classList.add('is-on'); setTimeout(() => toast.classList.remove('is-on'), 2500); });
    $$('.node__btn', hub).forEach((b) => b.addEventListener('click', () => connect(b.parentElement.dataset.node)));
    btnRun.addEventListener('click', () => { if (btnRun.classList.contains('is-done')) return; startRun(); logItems.forEach((l, i) => setTimeout(() => l.classList.add('is-on'), 300 + i * 500)); runCounters(2800); });
    // tabs scroll to their step inside the pinned range (native scroll, smooth unless reduced)
    tabs.forEach((t, i) => t.addEventListener('click', () => { takeControl(); window.scrollTo({ top: stepTop(i), behavior: reduced ? 'auto' : 'smooth' }); }));
    // the audience hand-off listens on every device (the step auto-progression below is fine-pointer only)
    if (audienceOn) {
        const KEYS = new Set(['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' ', 'Spacebar']);
        window.addEventListener('wheel', noteInteraction, { passive: true });
        window.addEventListener('touchstart', noteInteraction, { passive: true });
        window.addEventListener('pointerdown', noteInteraction, { passive: true });
        window.addEventListener('keydown', (e) => { if (KEYS.has(e.key)) noteInteraction(); }, { passive: true });
        document.addEventListener('selectionchange', () => { const sel = window.getSelection(); if (sel && !sel.isCollapsed && String(sel).trim()) noteInteraction(); });
        if ('onscrollend' in window) window.addEventListener('scrollend', () => { if (audienceScrolling) endAudienceScroll(); });
    }
    // genuine input: wheel, touch, scrolling keys, any pointer press inside the journey (tabs, demo controls)
    if (autoCapable) {
        const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' ', 'Spacebar']);
        window.addEventListener('wheel', noteUserInput, { passive: true });
        window.addEventListener('touchstart', noteUserInput, { passive: true });
        window.addEventListener('keydown', (e) => { if (SCROLL_KEYS.has(e.key)) noteUserInput(); }, { passive: true });
        section.addEventListener('pointerdown', () => { if (lastIn) takeControl(); }, { passive: true });
    }
    // keyboard or assistive focus moving into the journey hands control to the visitor, like a press (A-04)
    section.addEventListener('focusin', takeControl);
    if (forcedColors && forcedColors.addEventListener) forcedColors.addEventListener('change', (e) => { if (e.matches) takeControl(); });
    tabs.forEach((t, i) => t.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); n.click(); }));

    const near = nearView(section);
    scheduler.add(({ changed, H }) => {
        if (!changed) return;
        if (!near() && !isAutoAdvancing && !audienceScrolling) return;   // far off screen: nothing to sync (an auto scroll still finishes)
        const r = section.getBoundingClientRect();
        const p = clamp(-r.top / (r.height - H), 0, 0.9999);
        const step = Math.floor(p * 4), within = p * 4 - step;
        const inView = r.top < H * 0.5 && r.bottom > H * 0.5;
        // the auto scroll may reach its target in the same frame that crosses the step boundary: judge the
        // step change with the state as it was, then release the guard
        const autoNow = isAutoAdvancing;
        if (autoNow && Math.abs(window.scrollY - autoTarget) < 2) endAutoScroll();
        if (audienceScrolling && Math.abs(window.scrollY - audienceTarget) < 2) endAudienceScroll();
        if (step !== lastStep || inView !== lastIn) {
            // a step change while the journey was already being watched, not caused by the auto scroll, is manual navigation
            if (step !== lastStep && lastIn && inView && lastStep !== -1 && !autoNow) takeControl();
            // leaving the journey ends the visit; a later fresh entry may auto-progress again
            if (!inView && lastIn) { autoEnabled = autoCapable && !(forcedColors && forcedColors.matches); if (isAutoAdvancing) endAutoScroll(); }
            if (step !== lastStep) { tabs.forEach((t, i) => { t.classList.toggle('is-active', i === step); t.setAttribute('aria-selected', String(i === step)); t.tabIndex = i === step ? 0 : -1; }); panels.forEach((pn, i) => { pn.classList.toggle('is-active', i === step); pn.hidden = i !== step; }); title.textContent = TITLES[step]; }
            if (inView && !lastIn) enteredAt = performance.now();
            lastStep = step; lastIn = inView;
            if (inView) runDemo(step); else clearDemo();
        }
        bars.forEach((b, i) => { b.style.transform = `scaleX(${i < step ? 1 : i === step ? within.toFixed(3) : 0})`; });
    });
    scheduler.onResize(layoutHub);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearDemo(); else if (lastIn) runDemo(lastStep); });
}
