/* Snowfall: a pooled particle system drawn on one or two canvases covering a box (W x H).
   scope 'page': the box is the viewport; the back canvas is fixed behind all of main's content and the
                 front canvas (sparse, blurred) only shows over the hero (frame.heroVis).
   scope 'hero': the box is the hero, as before.
   back canvas  = BACK + MID layers (behind the content)
   front canvas = sparse FRONT layer (above the hero content, faded over the headline and sub-copy); absent in light mode
   All state lives in typed arrays allocated once; the per-frame step allocates nothing and reads no layout.
   Wind is a slow sine mix plus low-frequency noise with soft gusts; each layer responds by depth. */
import { mulberry32, createNoise1D } from './noise.js';

const TAU = Math.PI * 2;
const RESP = [0.45, 0.75, 1];          // wind response by depth: back, mid, front
const DEPTH = [0.06, 0.12, 0.3];       // share of the scroll delta each layer moves with (nearer moves more)
const REF_AREA = 1920 * 1080;

/** an evenly interleaved layer pattern, so any prefix of the pool keeps the configured proportions */
function layerPattern(layers, len = 40) {
    const w = [layers.back, layers.mid, layers.front], sum = w[0] + w[1] + w[2], cnt = [0, 0, 0];
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        let best = 0, bd = -Infinity;
        for (let l = 0; l < 3; l++) { const d = (w[l] / sum) * (i + 1) - cnt[l]; if (d > bd) { bd = d; best = l; } }
        out[i] = best; cnt[best]++;
    }
    return out;
}

/**
 * light: the mobile/touch mode (a fixed small flake count, no crystals, no front layer, DPR 1).
 * desktop: a fine-pointer device; its governor never freezes the snow.
 */
export function createSnowfall({ backCanvas, frontCanvas, config, sprites, light, desktop, lowPower, onQuality }) {
    const C = config, CAP = C.maxParticles;
    const X = new Float32Array(CAP), Y = new Float32Array(CAP), A = new Float32Array(CAP), V = new Float32Array(CAP);
    const AMP = new Float32Array(CAP), FRQ = new Float32Array(CAP), PH = new Float32Array(CAP);
    const ROT = new Float32Array(CAP), RS = new Float32Array(CAP), DS = new Float32Array(CAP);
    const NVX = new Float32Array(CAP), NVY = new Float32Array(CAP);
    const L = new Uint8Array(CAP), K = new Uint8Array(CAP);   // layer; sprite kind (0 back, 1 mid, 2 blur, 10+n crystal n)
    const hasFront = Boolean(frontCanvas) && !light;
    const pattern = layerPattern(hasFront ? C.layers : { back: C.layers.back, mid: C.layers.mid + C.layers.front, front: 0 });
    const bctx = backCanvas.getContext('2d'), fctx = hasFront ? frontCanvas.getContext('2d') : null;
    const rand = Math.random, windNoise = createNoise1D(mulberry32(7));
    const [gLo, gHi] = C.gustIntervalSec;
    const pageDensity = C.scope === 'page' ? Math.max(0, Math.min(1, C.pageDensity)) : 1;

    let W = 0, H = 0, dpr = 1, n = 0, nPage = 0, frontDrawn = false;
    let quality = lowPower ? 0.6 : 1, crystalsOn = !lowPower && !light;
    let t = 0, nextGust = gLo + rand() * (gHi - gLo), gustT0 = -1, gustDur = 1, gustAmp = 0, gustNow = 0;
    let costAvg = 0, frames = 0;
    // frame-rate governor: real frame intervals (GPU and compositing included), not just this script's cost.
    // tier 0 full · 1 lighter (fewer flakes, no crystals) · 2 snow redrawn at half rate · 3 frozen (touch only)
    // It steps down only after the frame interval has stayed slow for GOV_SUSTAIN seconds in a row, so a
    // normal desktop (or one busy moment) never loses its snow. Timed on the wall clock (frame dt is clamped).
    const GOV_DT = desktop ? 1 / 30 : 1 / 40, GOV_WARM = desktop ? 4 : 2.5, GOV_SUSTAIN = desktop ? 5 : 3, GOV_MAX = desktop ? 2 : 3;
    let tier = 0, emaDt = 1 / 60, warm = 0, slowFor = 0, half = false, acc = 0, lastNow = 0;
    // text protection for the front layer: up to 4 rects in hero space {x, y, w, h}; frame.textY maps them into the box
    const TR = new Float32Array(16); let nRects = 0;

    function desired() {
        if (light) return Math.max(0, Math.min(CAP, Math.round(C.mobileParticles * C.density * quality)));
        const small = W < 768;
        const raw = C.baseParticles1080p * ((W * H) / REF_AREA) * C.density * (small ? C.mobileMultiplier : 1) * quality;
        return Math.max(0, Math.min(CAP, Math.round(raw)));
    }
    function recount() { n = desired(); nPage = Math.round(n * pageDensity); }

    function seed(i, fill) {
        const l = pattern[i % pattern.length], sp = C.speed;
        L[i] = l;
        if (l === 0) {
            const s = 0.5 + rand() * 1.0;
            A[i] = 0.15 + rand() * 0.25; V[i] = (12 + rand() * 16) * sp; AMP[i] = 1.2 + rand() * 2.8; FRQ[i] = 0.06 + rand() * 0.1;
            K[i] = 0; DS[i] = s * 2.8;
        } else if (l === 1) {
            const s = 1.5 + rand() * 1.5;
            A[i] = 0.35 + rand() * 0.35; V[i] = (25 + rand() * 30) * sp; AMP[i] = 5 + rand() * 9; FRQ[i] = 0.08 + rand() * 0.16;
            if (crystalsOn && rand() < 0.3) { K[i] = 10 + ((rand() * sprites.crystals.length) | 0); DS[i] = 7 + rand() * 6; A[i] = 0.45 + rand() * 0.3; }
            else { K[i] = 1; DS[i] = s * 2.6; }
        } else {
            const big = rand() < 0.05;
            const s = big ? 10 + rand() * 6 : 3 + rand() * 4;
            A[i] = big ? 0.1 + rand() * 0.12 : 0.2 + rand() * 0.4; V[i] = (45 + rand() * 45) * sp * (big ? 1.15 : 1);
            AMP[i] = 8 + rand() * 14; FRQ[i] = 0.07 + rand() * 0.13; K[i] = 2; DS[i] = s * 2.8;
        }
        PH[i] = rand() * TAU; ROT[i] = rand() * TAU; RS[i] = K[i] >= 10 ? (rand() - 0.5) * 1.4 : 0;
        NVX[i] = 0; NVY[i] = 0;
        X[i] = rand() * W;
        Y[i] = fill ? -DS[i] + rand() * (H + DS[i] * 2) : -DS[i] - rand() * Math.max(40, H * 0.06);
    }

    function resize(nW, nH) {
        dpr = Math.min(window.devicePixelRatio || 1, light ? C.mobileDprMax : C.dprMax);
        backCanvas.width = Math.max(1, Math.round(nW * dpr)); backCanvas.height = Math.max(1, Math.round(nH * dpr));
        if (hasFront) { frontCanvas.width = backCanvas.width; frontCanvas.height = backCanvas.height; frontDrawn = true; }
        // keep the current snow: scale positions to the new box, top up or trim the pool proportionally
        const sx = W ? nW / W : 1, sy = H ? nH / H : 1;
        for (let i = 0; i < n; i++) { X[i] *= sx; Y[i] *= sy; }
        W = nW; H = nH;
        const before = n;
        recount();
        for (let i = before; i < n; i++) seed(i, true);
    }

    function setTextRects(rects) {
        nRects = Math.min(4, rects.length);
        for (let r = 0; r < nRects; r++) { const o = r * 4; TR[o] = rects[r].x; TR[o + 1] = rects[r].y; TR[o + 2] = rects[r].w; TR[o + 3] = rects[r].h; }
    }

    function wind(dt) {
        t += dt;
        const base = Math.sin(t * 0.11) * 0.5 + Math.sin(t * 0.047 + 1.7) * 0.3 + (windNoise(t * 0.07) - 0.5) * 0.8 + 0.2;
        if (dt > 0 && t >= nextGust) {
            gustT0 = t; gustDur = 3 + rand() * 3;
            gustAmp = (0.7 + rand() * 0.9) * (base >= 0 ? 1 : -1) * (rand() < 0.8 ? 1 : -1);
            nextGust = t + gustDur + gLo + rand() * (gHi - gLo);
        }
        gustNow = 0;
        if (gustT0 >= 0) { const p = (t - gustT0) / gustDur; if (p >= 0 && p <= 1) { const s = Math.sin(Math.PI * p); gustNow = gustAmp * s * s; } }
        return (base * 0.55 + gustNow) * 55 * C.windStrength * C.speed;
    }

    function govern(dt) {
        const now = performance.now(), el = lastNow ? Math.min(0.25, (now - lastNow) / 1000) : dt;   // ignore tab-switch gaps
        lastNow = now;
        warm += el; emaDt = emaDt * 0.94 + el * 0.06;
        if (warm < GOV_WARM) return;
        slowFor = emaDt > GOV_DT ? slowFor + el : 0;
        if (tier >= GOV_MAX || slowFor < GOV_SUSTAIN) return;
        tier++; slowFor = 0; emaDt = 1 / 60;
        if (tier === 1) { quality *= 0.65; crystalsOn = false; for (let i = 0; i < n; i++) if (K[i] >= 10) { K[i] = 1; DS[i] = 4 + rand() * 4; } recount(); }
        if (onQuality) onQuality(quality, n, tier);
    }

    /**
     * advance by dt seconds and draw; dt = 0 renders a still frame (reduced motion, layout).
     * frame: { ptr: {x, y, vx, vy, on} in box space, textY: offset mapping the text rects into the box,
     *          scrollDelta: px scrolled since the last frame (page scope), heroVis: 0..1 (page scope) }
     */
    function step(dt, frame) {
        if (dt > 0) {
            govern(dt);
            if (tier >= 3) return;                                 // frozen: the last frame stays on the canvas
            if (tier === 2) { acc += dt; half = !half; if (half) return; dt = acc; acc = 0; }   // redraw every other frame
        }
        const t0 = performance.now();
        const w = wind(dt), gustAbs = gustNow < 0 ? -gustNow : gustNow;
        const heroVis = frame.heroVis, textY = frame.textY;
        let sd = frame.scrollDelta;
        if (sd > H || sd < -H) sd = 0;                             // a jump (anchor link): do not smear the snow
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0); bctx.clearRect(0, 0, W, H);
        const drawFront = hasFront && heroVis > 0.001;
        if (fctx && (drawFront || frontDrawn)) { fctx.setTransform(dpr, 0, 0, dpr, 0, 0); fctx.clearRect(0, 0, W, H); }
        frontDrawn = drawFront;
        const ptr = frame.ptr, R = C.mouseRadius, R2 = R * R, pOn = ptr.on && dt > 0;
        const px = ptr.x, py = ptr.y, pvx = ptr.vx, pvy = ptr.vy;
        const spd = Math.min(1200, Math.sqrt(pvx * pvx + pvy * pvy));
        const decay = Math.exp(-dt * 2.2);
        const sprB = sprites.back, sprM = sprites.mid, sprF = sprites.blur, crys = sprites.crystals;
        for (let i = 0; i < n; i++) {
            const l = L[i];
            // the hero's extra flakes and its front layer fade out as the hero leaves; hidden ones are not simulated
            let vis = i < nPage ? 1 : heroVis;
            if (l === 2) vis = drawFront ? heroVis : 0;
            if (vis <= 0.001) continue;
            if (dt > 0) {
                if (pOn && l > 0) {
                    const dx = X[i] - px, dy = Y[i] - py;
                    if (dx > -R && dx < R && dy > -R && dy < R) {
                        const d2 = dx * dx + dy * dy;
                        if (d2 < R2 && d2 > 1) {
                            const d = Math.sqrt(d2); let f = 1 - d / R; f = f * f * (l === 2 ? 1 : 0.7) * dt;
                            NVX[i] += ((dx / d) * spd * 0.35 + pvx * 0.3) * f;
                            NVY[i] += ((dy / d) * spd * 0.25 + pvy * 0.2) * f;
                        }
                    }
                }
                let nvx = NVX[i] * decay, nvy = NVY[i] * decay;
                if (nvx > 160) nvx = 160; else if (nvx < -160) nvx = -160;
                if (nvy > 120) nvy = 120; else if (nvy < -120) nvy = -120;
                NVX[i] = nvx; NVY[i] = nvy;
                const vx = w * RESP[l] + Math.cos(t * FRQ[i] * TAU + PH[i]) * AMP[i] + nvx;
                const vy = V[i] * (1 + gustAbs * 0.12 * RESP[l]) + nvy;
                X[i] += vx * dt; Y[i] += vy * dt - sd * DEPTH[l]; ROT[i] += RS[i] * dt;
                const m = DS[i] * 0.6 + 4;
                if (Y[i] > H + m) { if (sd < 0) Y[i] -= H + 2 * m; else seed(i, false); }   // scrolling up carries flakes back over the top
                else if (sd > 0 && Y[i] < -m - Math.max(40, H * 0.06)) Y[i] += H + 2 * m;     // scrolling down: they re-enter below
                if (X[i] < -m) X[i] += W + 2 * m;
                else if (X[i] > W + m) X[i] -= W + 2 * m;
            }
            let a = A[i] * vis;
            const x = X[i], y = Y[i], ds = DS[i], k = K[i];
            const ctx = l === 2 ? fctx : bctx;
            if (l === 2) {
                for (let r = 0; r < nRects; r++) {
                    const o = r * 4, ry = TR[o + 1] + textY;
                    if (x > TR[o] && x < TR[o] + TR[o + 2] && y > ry && y < ry + TR[o + 3]) { a *= 0.3; break; }
                }
            }
            ctx.globalAlpha = a;
            if (k >= 10) {
                const c = Math.cos(ROT[i]), s = Math.sin(ROT[i]);
                ctx.setTransform(dpr * c, dpr * s, -dpr * s, dpr * c, dpr * x, dpr * y);
                ctx.drawImage(crys[k - 10], -ds / 2, -ds / 2, ds, ds);
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            } else {
                ctx.drawImage(k === 0 ? sprB : k === 1 ? sprM : sprF, x - ds / 2, y - ds / 2, ds, ds);
            }
        }
        bctx.globalAlpha = 1; if (fctx) fctx.globalAlpha = 1;
        // self-throttle: a lighter snowfall instead of dropped frames (ignore the JIT warm-up)
        if (dt > 0 && ++frames > 90) {
            costAvg = costAvg * 0.92 + (performance.now() - t0) * 0.08;
            if (costAvg > 8 && n > 40) { quality *= 0.85; crystalsOn = false; recount(); costAvg = 0; frames = 0; if (onQuality) onQuality(quality, n, tier); }
        }
    }

    return {
        resize,
        setTextRects,
        step,
        get count() { return n; },
        get cost() { return costAvg; },
        get quality() { return quality; },
        get tier() { return tier; },
        get frozen() { return tier >= 3; },
        get width() { return W; },
        get height() { return H; },
        get dpr() { return dpr; },
    };
}
