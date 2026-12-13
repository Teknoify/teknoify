/* Snow sprites, rendered ONCE into offscreen canvases. Every frame only draws these with drawImage and
   globalAlpha: no per-frame gradients, filters, blur or shadowBlur. */
import { mulberry32 } from './noise.js';

function canvas(size) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    return c;
}

/** a radial disc; stops are [offset, alpha] pairs on the snow-white colour */
function disc(size, stops) {
    const c = canvas(size), g = c.getContext('2d'), r = size / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    for (const [o, a] of stops) grad.addColorStop(o, `rgba(248, 250, 255, ${a})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
}

/** a procedural six-arm crystal with small side branches; drawn near its display size so it stays crisp */
function crystal(rand, size = 32) {
    const c = canvas(size), g = c.getContext('2d'), h = size / 2, R = size * 0.44;
    g.translate(h, h);
    // a faint core so the crystal reads as a flake, not as line art
    const core = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.55);
    core.addColorStop(0, 'rgba(248, 250, 255, 0.55)');
    core.addColorStop(1, 'rgba(248, 250, 255, 0)');
    g.fillStyle = core;
    g.fillRect(-h, -h, size, size);
    g.strokeStyle = 'rgba(248, 250, 255, 0.95)';
    g.lineCap = 'round';
    const lw = size * (0.05 + rand() * 0.018);
    const b1 = 0.34 + rand() * 0.14, b2 = 0.62 + rand() * 0.12;
    const l1 = R * (0.24 + rand() * 0.12), l2 = R * (0.15 + rand() * 0.08);
    const ang = ((48 + rand() * 16) * Math.PI) / 180, sa = Math.sin(ang), ca = Math.cos(ang);
    for (let k = 0; k < 6; k++) {
        g.save();
        g.rotate((k * Math.PI) / 3);
        g.lineWidth = lw;
        g.beginPath();
        g.moveTo(0, 0); g.lineTo(0, -R);
        g.moveTo(0, -R * b1); g.lineTo(sa * l1, -R * b1 - ca * l1);
        g.moveTo(0, -R * b1); g.lineTo(-sa * l1, -R * b1 - ca * l1);
        g.moveTo(0, -R * b2); g.lineTo(sa * l2, -R * b2 - ca * l2);
        g.moveTo(0, -R * b2); g.lineTo(-sa * l2, -R * b2 - ca * l2);
        g.stroke();
        g.restore();
    }
    return c;
}

export function buildSprites(variants = 4) {
    const rand = mulberry32(20261213);
    return {
        // back: small, fairly crisp discs
        back: disc(16, [[0, 1], [0.45, 0.85], [0.75, 0.25], [1, 0]]),
        // mid: soft discs
        mid: disc(32, [[0, 1], [0.35, 0.9], [0.7, 0.22], [1, 0]]),
        // front: pre-blurred discs (depth of field), the falloff carries the blur
        blur: disc(64, [[0, 0.6], [0.3, 0.45], [0.6, 0.16], [0.85, 0.04], [1, 0]]),
        crystals: Array.from({ length: variants }, () => crystal(rand)),
    };
}
