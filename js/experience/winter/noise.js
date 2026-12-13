/* Tiny deterministic helpers for the winter layer: a seeded PRNG and 1D value noise. No dependencies. */

/** mulberry32: a fast seeded PRNG returning [0, 1) */
export function mulberry32(seed) {
    let a = seed >>> 0;
    return function rand() {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** smooth 1D value noise in [0, 1]; integer lattice of `size` random values, smoothstep interpolation */
export function createNoise1D(rand = Math.random, size = 256) {
    const v = new Float32Array(size);
    for (let i = 0; i < size; i++) v[i] = rand();
    return function noise(x) {
        const xi = Math.floor(x), f = x - xi;
        const a = v[((xi % size) + size) % size], b = v[(((xi + 1) % size) + size) % size];
        const u = f * f * (3 - 2 * f);
        return a + (b - a) * u;
    };
}

export const smoothstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
