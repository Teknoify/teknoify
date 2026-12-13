/* Snow caps: procedural inline SVG sitting on the top edge of the logo cube, the primary CTA and the
   Ajan Kütüphanesi window. Paths are built from seeded noise and rebuilt on layout so they always match the
   element; nothing here changes layout (absolute positioning only) or runs per frame. Growth is one long CSS
   transform transition (scaleY from the element's top edge), never path regeneration. */
import { mulberry32, createNoise1D } from './noise.js';

const NS = 'http://www.w3.org/2000/svg';
let uid = 0;
const f2 = (v) => v.toFixed(2);

function svgNode(tag, attrs) {
    const el = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
}

/** one cap SVG with its gradients; `update(shape)` swaps the geometry */
function createCapSvg(extraClass) {
    const id = `winter-cap-${++uid}`;
    const svg = svgNode('svg', { class: `winter-cap ${extraClass}`, 'aria-hidden': 'true', focusable: 'false' });
    const defs = svgNode('defs');
    const fill = svgNode('linearGradient', { id: `${id}-fill`, x1: '0', y1: '0', x2: '0', y2: '1' });
    [['0', '#FFFFFF', '1'], ['0.35', '#F8FAFF', '1'], ['0.68', '#DCE8FF', '0.97'], ['0.88', '#B9D8FF', '0.95'], ['1', '#C4B5FD', '0.9']].forEach(([o, c, a]) =>
        fill.appendChild(svgNode('stop', { offset: o, 'stop-color': c, 'stop-opacity': a })));
    const hl = svgNode('linearGradient', { id: `${id}-hl`, x1: '0', y1: '0', x2: '1', y2: '0' });
    [['0', '0.15'], ['0.12', '0.9'], ['0.88', '0.9'], ['1', '0.15']].forEach(([o, a]) =>
        hl.appendChild(svgNode('stop', { offset: o, 'stop-color': '#FFFFFF', 'stop-opacity': a })));
    const sh = svgNode('linearGradient', { id: `${id}-sh`, x1: '0', y1: '0', x2: '0', y2: '1' });
    [['0', '0.5'], ['0.35', '0.22'], ['1', '0']].forEach(([o, a]) => sh.appendChild(svgNode('stop', { offset: o, 'stop-color': '#2A2F5C', 'stop-opacity': a })));
    defs.append(fill, hl, sh);
    const shadow = svgNode('path', { fill: `url(#${id}-sh)` });
    const body = svgNode('path', { fill: `url(#${id}-fill)` });
    // optional ice/lavender underside band (small caps whose bounding-box gradient cannot show one)
    const under = svgNode('path', { fill: '#BCC8FF', 'fill-opacity': '0.8' });
    const top = svgNode('path', { fill: 'none', stroke: `url(#${id}-hl)`, 'stroke-width': '0.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    const sparkles = svgNode('g', { fill: '#FFFFFF' });
    svg.append(defs, shadow, body, under, top, sparkles);
    return {
        svg,
        update(shape, left, top0) {
            const x0 = shape.minX - 1, y0 = shape.minY - 1, w = shape.maxX - shape.minX + 2, h = shape.maxY - shape.minY + 2;
            svg.setAttribute('viewBox', `${f2(x0)} ${f2(y0)} ${f2(w)} ${f2(h)}`);
            svg.setAttribute('width', f2(w)); svg.setAttribute('height', f2(h));
            svg.style.left = `${f2(left + x0)}px`; svg.style.top = `${f2(top0 + y0)}px`;
            svg.style.width = `${f2(w)}px`; svg.style.height = `${f2(h)}px`;
            // grow from the surface the snow rests on
            svg.style.transformOrigin = `50% ${f2(shape.baseY - y0)}px`;
            shadow.setAttribute('d', shape.shadowD);
            body.setAttribute('d', shape.d);
            under.setAttribute('d', shape.underD || '');
            top.setAttribute('d', shape.topD);
            sparkles.replaceChildren(...shape.sparkles.map(([x, y, r, a]) => svgNode('circle', { cx: f2(x), cy: f2(y), r: f2(r), opacity: f2(a) })));
        },
    };
}

/** a cap for a rounded rectangle's top edge; origin = the element's top-left (border box), y down */
function roundedTopCap({ w, r, t, o, seed, sparkleCount }) {
    const rand = mulberry32(seed), n1 = createNoise1D(rand), n2 = createNoise1D(rand), n3 = createNoise1D(rand);
    const D = Math.min(r * 0.7, t * 0.75);                             // how far the snow rolls over the corners
    const xs = r - Math.sqrt(Math.max(0, r * r - (r - D) * (r - D)));
    const xe = w - xs, span = xe - xs;
    const edgeY = (x) => {
        if (x < r) return r - Math.sqrt(Math.max(0, r * r - (r - x) * (r - x)));
        if (x > w - r) { const u = x - (w - r); return r - Math.sqrt(Math.max(0, r * r - u * u)); }   // u: 0 at the corner start, r at the edge
        return 0;
    };
    const steps = Math.max(14, Math.round(span / 2.5)), edgeLen = Math.max(6, w * 0.06);
    const lumpScale = Math.max(14, Math.min(60, w / 9));               // soft mounds, a few per element
    const top = [], bot = [];
    for (let k = 0; k <= steps; k++) {
        const x = xs + (span * k) / steps;
        const ew = Math.exp(-Math.min(x - xs, xe - x) / edgeLen);
        // broad drifting (deeper in places) x soft mounds x a little powder grain; thinner toward the ends,
        // where the snow rolls over the corner instead of piling up
        const drift = 0.8 + 0.4 * n3(x / Math.max(40, w / 3));
        let th = (t * 0.78 + t * 0.4 * (n1(x / lumpScale) - 0.5) * 2) * drift + t * 0.05 * (n2(x / 5) - 0.5) * 2;
        th *= 1 - 0.35 * ew;
        th = Math.max(t * 0.45, th);
        const ey = edgeY(x);
        top.push([x, ey - th]); bot.push([x, ey + 0.8]);
    }
    // rounded, pillowy surface: relax the top line a few times
    for (let pass = 0; pass < 3; pass++) for (let k = 1; k < top.length - 1; k++) top[k][1] = (top[k - 1][1] + top[k][1] * 2 + top[k + 1][1]) / 4;
    const [lx, ly] = top[0], [rx, ry] = top[top.length - 1];
    let d = `M${f2(lx)},${f2(ly)}`;
    for (let k = 1; k < top.length; k++) d += ` L${f2(top[k][0])},${f2(top[k][1])}`;
    // convex rolls over the rounded corners: they bulge slightly past the edge and meet the surface, never curl under
    d += ` C${f2(xe + o * 0.9)},${f2(ry)} ${f2(xe + o)},${f2(D * 0.55)} ${f2(xe + o * 0.35)},${f2(D + 0.6)}`;
    d += ` L${f2(xe)},${f2(D + 0.8)}`;
    for (let k = bot.length - 1; k >= 0; k--) d += ` L${f2(bot[k][0])},${f2(bot[k][1])}`;
    d += ` L${f2(xs - o * 0.35)},${f2(D + 0.6)}`;
    d += ` C${f2(xs - o)},${f2(D * 0.55)} ${f2(xs - o * 0.9)},${f2(ly)} ${f2(lx)},${f2(ly)} Z`;
    let topD = `M${f2(lx)},${f2(ly)}`;
    for (let k = 1; k < top.length; k++) topD += ` L${f2(top[k][0])},${f2(top[k][1])}`;
    // a soft ambient shadow the snow casts onto the surface just below its edge
    const shH = t * 0.7 + 1.5;
    let shadowD = '';
    const inner = bot.filter(([x]) => x > xs + 2 && x < xe - 2);
    if (inner.length > 1) {
        shadowD = `M${f2(inner[0][0])},${f2(inner[0][1] - 0.6)}`;
        for (const [x, y] of inner) shadowD += ` L${f2(x)},${f2(y - 0.6)}`;
        for (let k = inner.length - 1; k >= 0; k--) shadowD += ` L${f2(inner[k][0])},${f2(inner[k][1] + shH)}`;
        shadowD += ' Z';
    }
    const sparkles = [];
    for (let s = 0; s < sparkleCount; s++) {
        const p = top[1 + ((rand() * (top.length - 2)) | 0)];
        sparkles.push([p[0] + (rand() - 0.5) * 2, p[1] + 0.8 + rand() * t * 0.35, 0.35 + rand() * 0.3, 0.55 + rand() * 0.4]);
    }
    let minY = Infinity;
    for (const [, y] of top) if (y < minY) minY = y;
    return { d, topD, shadowD, sparkles, minX: xs - o * 1.2, maxX: xe + o * 1.2, minY, maxY: D + shH + 0.8, baseY: 0 };
}

/** a cap along the two upper edges of the isometric cube's top face (points in px, y down) */
function isoCap({ L, T, R, t, seed }) {
    const rand = mulberry32(seed), n1 = createNoise1D(rand);
    const seg = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    const lenA = Math.hypot(T[0] - L[0], T[1] - L[1]), lenB = Math.hypot(R[0] - T[0], R[1] - T[1]);
    const total = lenA + lenB, steps = Math.max(16, Math.round(total / 0.8));
    const top = [], bot = [];
    for (let k = 0; k <= steps; k++) {
        const s = (total * k) / steps;
        const p = s <= lenA ? seg(L, T, s / lenA) : seg(T, R, (s - lenA) / lenB);
        const ew = Math.exp(-Math.min(s, total - s) / (total * 0.12));
        const th = Math.max(t * 0.6, t * (0.82 + 0.28 * ew) + t * 0.3 * (n1(s / 2.6) - 0.5) * 2);
        top.push([p[0], p[1] - th]); bot.push([p[0], p[1] + 0.6]);   // overlaps the stroke so it reads as resting on it
    }
    // soften the apex and the lumps: snow rounds the ridge instead of keeping a sharp peak
    for (let pass = 0; pass < 2; pass++) for (let k = 1; k < top.length - 1; k++) top[k][1] = (top[k - 1][1] + top[k][1] * 2 + top[k + 1][1]) / 4;
    const o = t * 0.45, droop = t * 0.5;
    // underside band (ice/lavender) and a faint shadow just below the snow
    let underD = `M${f2(bot[0][0])},${f2(bot[0][1])}`;
    for (let k = 1; k < bot.length; k++) underD += ` L${f2(bot[k][0])},${f2(bot[k][1])}`;
    for (let k = bot.length - 1; k >= 0; k--) underD += ` L${f2(bot[k][0])},${f2(bot[k][1] - t * 0.38)}`;
    underD += ' Z';
    let shadowD = `M${f2(bot[0][0])},${f2(bot[0][1] - 0.2)}`;
    for (let k = 1; k < bot.length; k++) shadowD += ` L${f2(bot[k][0])},${f2(bot[k][1] - 0.2)}`;
    for (let k = bot.length - 1; k >= 0; k--) shadowD += ` L${f2(bot[k][0])},${f2(bot[k][1] + 1.3)}`;
    shadowD += ' Z';
    const [lx, ly] = top[0], [rx, ry] = top[top.length - 1];
    let d = `M${f2(lx)},${f2(ly)}`;
    for (let k = 1; k < top.length; k++) d += ` L${f2(top[k][0])},${f2(top[k][1])}`;
    d += ` Q${f2(R[0] + o * 1.2)},${f2(ry)} ${f2(R[0] + o)},${f2(R[1] + droop)}`;
    d += ` Q${f2(R[0] + o * 0.3)},${f2(R[1] + droop * 1.4)} ${f2(R[0])},${f2(R[1] + 0.35)}`;
    for (let k = bot.length - 1; k >= 0; k--) d += ` L${f2(bot[k][0])},${f2(bot[k][1])}`;
    d += ` Q${f2(L[0] - o * 0.3)},${f2(L[1] + droop * 1.4)} ${f2(L[0] - o)},${f2(L[1] + droop)}`;
    d += ` Q${f2(L[0] - o * 1.2)},${f2(ly)} ${f2(lx)},${f2(ly)} Z`;
    let topD = `M${f2(lx)},${f2(ly)}`;
    for (let k = 1; k < top.length; k++) topD += ` L${f2(top[k][0])},${f2(top[k][1])}`;
    let minY = Infinity;
    for (const [, y] of top) if (y < minY) minY = y;
    return {
        d, topD, underD, shadowD, sparkles: [],
        minX: L[0] - o * 1.4, maxX: R[0] + o * 1.4, minY, maxY: Math.max(L[1], R[1]) + droop * 1.5 + 1.5, baseY: T[1],
    };
}

/** offset of `el` within `root` through the offsetParent chain (unaffected by transforms) */
export function offsetIn(el, root) {
    let x = 0, y = 0, n = el;
    while (n && n !== root) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    return { x, y };
}

/* the logo lockup's source geometry (images/brand/teknoify-logo.svg): viewBox origin, height, cube top face */
const LOGO = { vx: 460, vy: 440, vh: 216, L: [468.58, 494.17], T: [547.97, 448.33], R: [627.36, 494.17], halfStroke: 6 };

/** light: mobile/touch mode, where the caps settle but do not grow (no long-running transform transition) */
export function createCaps({ hero, config, reduced, light = false }) {
    const items = [];
    const nodes = [];

    if (config.primaryButton) {
        const btn = hero.querySelector('.btn.btn-primary');
        if (btn) {
            const cap = createCapSvg('winter-cap--button');
            cap.svg.style.setProperty('--winter-grow', '1.35');
            btn.appendChild(cap.svg); nodes.push(cap.svg);
            items.push(() => {
                const w = btn.offsetWidth;
                if (!w) return;
                cap.update(roundedTopCap({ w, r: 6, t: 5, o: 3, seed: 101, sparkleCount: 3 }), -btn.clientLeft, -btn.clientTop);
            });
        }
    }

    if (config.agentPanel) {
        const win = hero.querySelector('[data-hero-window]');
        const visual = win && win.parentElement;
        if (win && visual) {
            // a box that mirrors the window and shares its tilt (--tx/--ty live on .hero-v2__visual), so the cap
            // follows the window's 3D motion without sitting inside its overflow:hidden surface
            const box = document.createElement('div');
            box.className = 'winter-panel-cap';
            box.setAttribute('aria-hidden', 'true');
            const cap = createCapSvg('winter-cap--panel');
            cap.svg.style.setProperty('--winter-grow', '1.18');
            box.appendChild(cap.svg);
            visual.appendChild(box); nodes.push(box);
            items.push(() => {
                const w = win.offsetWidth, h = win.offsetHeight;
                if (!w) return;
                box.style.left = `${win.offsetLeft}px`; box.style.top = `${win.offsetTop}px`;
                box.style.width = `${w}px`; box.style.height = `${h}px`;
                cap.update(roundedTopCap({ w, r: 14, t: 11, o: 6, seed: 202, sparkleCount: 14 }), 0, 0);
            });
        }
    }

    let logoSvg = null;
    if (config.logo) {
        const a = document.querySelector('#header .logo a');
        const img = a && a.querySelector('.logo-lockup');
        if (a && img) {
            const cap = createCapSvg('winter-cap--logo');
            cap.svg.style.setProperty('--winter-grow', '1.4');
            a.appendChild(cap.svg); nodes.push(cap.svg); logoSvg = cap.svg;
            items.push(() => {
                const h = img.offsetHeight;
                if (!h) return;
                const s = h / LOGO.vh, ox = img.offsetLeft, oy = img.offsetTop, lift = (LOGO.halfStroke / Math.cos(Math.PI / 6)) * s;
                const P = ([x, y]) => [ox + (x - LOGO.vx) * s, oy + (y - LOGO.vy) * s - lift];
                const L = P(LOGO.L), T = P(LOGO.T), R = P(LOGO.R);
                L[0] -= LOGO.halfStroke * 0.85 * s; R[0] += LOGO.halfStroke * 0.85 * s;     // cover the stroke's rounded ends
                cap.update(isoCap({ L, T, R, t: Math.max(2.4, Math.min(4, h * 0.11)), seed: 303 }), 0, 0);
            });
        }
    }

    let settleTimer = 0, growTimer = 0;
    return {
        layout() { for (const fn of items) fn(); },
        /** fade in once the hero entrance has settled, then start the slow bounded growth */
        settle() {
            settleTimer = setTimeout(() => {
                for (const n of nodes) (n.classList.contains('winter-cap') ? n : n.firstChild).classList.add('is-settled');
                if (config.growth && !reduced && !light) growTimer = setTimeout(() => {
                    for (const n of nodes) (n.classList.contains('winter-cap') ? n : n.firstChild).classList.add('is-growing');
                }, 1200);
            }, 650);
        },
        setHeroVisible(v) { if (logoSvg) logoSvg.classList.toggle('is-away', !v); },
        destroy() { clearTimeout(settleTimer); clearTimeout(growTimer); for (const n of nodes) n.remove(); nodes.length = 0; items.length = 0; },
    };
}
