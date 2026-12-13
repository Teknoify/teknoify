/* Bottom-corner snow landscape: three layered organic drifts, tall in the left and right corners and falling
   to nothing toward the open centre. Built from layered value noise (not sine waves) as one static SVG,
   rebuilt only on layout. The wrapper clips itself, so nothing spills into the next section. */
import { mulberry32, createNoise1D, smoothstep } from './noise.js';

const f1 = (v) => v.toFixed(1);
const LAYERS = [
    { peak: 1.0, reach: 0.4, seed: 11, fill: 'back' },
    { peak: 0.78, reach: 0.34, seed: 23, fill: 'mid' },
    { peak: 0.6, reach: 0.28, seed: 37, fill: 'front' },
];
const FILLS = {
    back: [[0, '#C4B5FD', 0.22], [0.55, '#8B5CF6', 0.12], [1, '#080B16', 0.5]],
    mid: [[0, '#DDE5FF', 0.55], [0.35, '#B6A8F4', 0.32], [0.8, '#241D52', 0.5], [1, '#080B16', 0.9]],
    front: [[0, '#F8FAFF', 0.96], [0.3, '#E4E9FF', 0.82], [0.62, '#A99BEF', 0.38], [1, '#080B16', 0.9]],
};

/** light: mobile/touch mode, without the turbulence grain (costly to rasterise on phones) and with still glints */
export function createLandscape({ hero, before = null, light = false }) {
    const wrap = document.createElement('div');
    wrap.className = light ? 'winter-landscape is-light' : 'winter-landscape';
    wrap.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('focusable', 'false');
    wrap.appendChild(svg);
    // glints live outside the SVG: opacity-animated HTML spans run on the compositor and never repaint the
    // (filtered) drift artwork, which therefore stays a static layer
    const sparkle = document.createElement('div');
    sparkle.className = 'winter-glints';
    wrap.appendChild(sparkle);
    hero.insertBefore(wrap, before);

    /* keep = {x0, x1, y} in drift coordinates: a box (the scroll hint) the snow must stay below; the drift dips
       under it and rises again past its edges with a smooth feather, so the hint reads exactly as without snow */
    function build(W, h, keep) {
        const mobile = W < 768;
        const feather = mobile ? 70 : 150;
        const floorAt = (x) => {
            if (!keep) return -Infinity;
            // a box hugging the left gutter leaves no room for a peak beside it: keep the snow low out to the edge
            const x0 = keep.x0 < feather ? -1 : keep.x0;
            const d = x < x0 ? x0 - x : x > keep.x1 ? x - keep.x1 : 0;
            return keep.y - keep.y * smoothstep(0, 1, d / feather);
        };
        const step = Math.max(4, Math.round(W / 320));
        const defs = [], body = [];
        const crest = [];                         // [x, y, envelope] samples of the front + mid crests, for glints
        LAYERS.forEach((ly, li) => {
            const rand = mulberry32(ly.seed), n1 = createNoise1D(rand), n2 = createNoise1D(rand);
            const reachL = ly.reach * (mobile ? 0.9 : 1) * W * (0.9 + rand() * 0.2);
            const reachR = ly.reach * (mobile ? 0.9 : 1) * W * (0.9 + rand() * 0.2);
            const peakL = ly.peak * h * (0.88 + rand() * 0.12), peakR = ly.peak * h * (0.88 + rand() * 0.12);
            const pts = [];
            for (let x = 0; x <= W + step; x += step) {
                const xx = Math.min(x, W);
                const eL = 1 - smoothstep(0, 1, xx / reachL), eR = 1 - smoothstep(0, 1, (W - xx) / reachR);
                const e = Math.max(eL * peakL, eR * peakR) / h;
                const bump = 1 + 0.24 * (n1(xx / 150) - 0.5) * 2 + 0.07 * (n2(xx / 46) - 0.5) * 2;
                let y = e > 0.003 ? h - e * h * bump : h + 3;
                y = Math.max(y, Math.min(h + 3, floorAt(xx)));
                pts.push([xx, y]);
                if (li > 0 && e > 0.32) crest.push([xx, y, e]);
            }
            const id = `wl-${ly.fill}`;
            const top = Math.max(0, h - ly.peak * h * 1.15);
            defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${f1(top)}" x2="0" y2="${f1(h)}">${FILLS[ly.fill].map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`);
            const line = pts.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' L');
            body.push(`<path d="M0,${f1(h + 4)} L${line} L${f1(W)},${f1(h + 4)} Z" fill="url(#${id})"/>`);
            if (li > 0) {
                const op = li === 2 ? 1 : 0.4;
                body.push(`<path d="M${line}" fill="none" stroke="url(#wl-rim)" stroke-width="4" stroke-opacity="${0.08 * op}" stroke-linejoin="round"/>`);
                body.push(`<path d="M${line}" fill="none" stroke="url(#wl-rim)" stroke-width="1" stroke-opacity="${0.6 * op}" stroke-linejoin="round"/>`);
            }
            if (li === 2) body.push(`<clipPath id="wl-clip"><path d="M0,${f1(h + 4)} L${line} L${f1(W)},${f1(h + 4)} Z"/></clipPath>`);
        });
        // the rim light fades out toward the open centre
        defs.push('<linearGradient id="wl-rim" gradientUnits="objectBoundingBox" x1="0" y1="0" x2="1" y2="0">'
            + '<stop offset="0" stop-color="#FFFFFF" stop-opacity="0.95"/><stop offset="0.3" stop-color="#FFFFFF" stop-opacity="0.6"/>'
            + '<stop offset="0.46" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="0.54" stop-color="#FFFFFF" stop-opacity="0"/>'
            + '<stop offset="0.7" stop-color="#FFFFFF" stop-opacity="0.6"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0.95"/></linearGradient>');
        // static crystal grain on the front drift (rendered once; never animated); skipped in light mode
        if (!light) defs.push('<filter id="wl-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.95" numOctaves="2" seed="7" stitchTiles="stitch"/>'
            + '<feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1.7 -1"/></filter>');
        if (!light) body.push(`<rect x="0" y="0" width="${f1(W)}" height="${f1(h)}" filter="url(#wl-grain)" clip-path="url(#wl-clip)" opacity="0.28"/>`);
        // a few sparse glints on the crests
        const rand = mulberry32(99), glints = [];
        const want = Math.min(crest.length, mobile ? 4 : 9);
        for (let g = 0; g < want; g++) {
            const [x, y] = crest[(rand() * crest.length) | 0];
            const dur = 4 + rand() * 4, delay = -rand() * dur;
            const r = 0.8 + rand() * 0.6, gx = x + (rand() - 0.5) * 6, gy = y + 1 + rand() * 5;
            glints.push(`<span class="winter-glint" style="left:${f1(gx - r)}px;top:${f1(gy - r)}px;width:${(r * 2).toFixed(2)}px;height:${(r * 2).toFixed(2)}px;animation-duration:${dur.toFixed(2)}s;animation-delay:${delay.toFixed(2)}s"></span>`);
        }
        svg.setAttribute('viewBox', `0 0 ${f1(W)} ${f1(h)}`);
        svg.setAttribute('width', f1(W)); svg.setAttribute('height', f1(h));
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.innerHTML = `<defs>${defs.join('')}</defs>${body.join('')}`;
        sparkle.innerHTML = glints.join('');
    }

    let lastKey = '';
    return {
        layout(W, h, keep = null) {
            const k = keep && keep.y < h ? { x0: Math.round(keep.x0), x1: Math.round(keep.x1), y: Math.max(0, Math.round(keep.y)) } : null;
            const key = `${Math.round(W)}x${Math.round(h)}:${k ? `${k.x0},${k.x1},${k.y}` : '-'}`;
            wrap.style.height = `${Math.round(h)}px`;
            if (key === lastKey) return;
            lastKey = key;
            if (h < 8 || W < 8) { svg.innerHTML = ''; sparkle.innerHTML = ''; return; }
            build(Math.round(W), Math.round(h), k);
        },
        destroy() { wrap.remove(); },
    };
}
