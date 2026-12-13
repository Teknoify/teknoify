/* Winter theme for the homepage hero: the single source of truth.
   Turn the whole theme off with `enabled: false` (nothing else is loaded, injected or ticked; the page renders
   exactly as without the theme). Review overrides, in the style of js/script.js: ?winter=off forces it off,
   ?winter=on forces it on. Everything visual is scoped under html.winter-on in css/01-foundation/winter.css. */
export const WINTER_CONFIG = {
    enabled: true,
    snowfall: {
        enabled: true,
        density: 1,                 // multiplies the particle count
        speed: 1,                   // multiplies fall speed and wind
        windStrength: 0.35,         // 0 = still air
        gustIntervalSec: [8, 15],   // a soft gust every 8-15 s
        mouseInteraction: true,     // fine pointers only, never touch
        mouseRadius: 100,
        maxParticles: 350,
        baseParticles1080p: 300,    // count for a 1920x1080 hero, scaled by hero area
        mobileMultiplier: 0.35,     // touch devices and heroes narrower than 768px
        dprMax: 1.5,                // canvas resolution cap, same as field.js; the flakes are soft sprites, so no visible loss
        layers: { back: 0.55, mid: 0.35, front: 0.1 },
    },
    accumulation: { enabled: true, logo: true, primaryButton: true, agentPanel: true, growth: true },
    landscape: { enabled: true, height: 140, mobileHeight: 70 },
    atmosphere: { enabled: true, intensity: 0.3 },
};

/** the effective switch: the review query flag wins over the config */
export function isWinterEnabled(config = WINTER_CONFIG) {
    let flag = null;
    try { flag = new URLSearchParams(window.location.search).get('winter'); } catch (_e) { flag = null; }
    if (flag === 'off') return false;
    if (flag === 'on') return true;
    return Boolean(config && config.enabled);
}
