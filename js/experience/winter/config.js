/* Winter theme for the homepage: the single source of truth. Snow caps and corner drifts live in the hero
   only; the snowfall covers the whole home page (scope 'page') or only the hero (scope 'hero').
   Turn the whole theme off with `enabled: false` (nothing else is loaded, injected or ticked; the page renders
   exactly as without the theme). Review overrides, in the style of js/script.js: ?winter=off forces it off,
   ?winter=on forces it on. Everything visual is scoped under html.winter-on in css/01-foundation/winter.css.
   Season end: `activeUntil` ('YYYY-MM-DD', the last day the theme shows, as a calendar day in Europe/Istanbul). From the next
   day on the theme behaves exactly like `enabled: false`; ?winter=on still forces it on for previews. */
export const WINTER_CONFIG = {
    enabled: true,
    activeUntil: '2027-03-01',     // last day of the season (Europe/Istanbul); off from 2027-03-02 00:00 TRT
    snowfall: {
        enabled: true,
        scope: 'page',              // 'page': snow down the whole home page, behind the content · 'hero': the hero only
        density: 1,                 // multiplies the particle count
        pageDensity: 0.6,           // below the hero, as a share of the hero's density (scope 'page')
        speed: 1,                   // multiplies fall speed and wind
        windStrength: 0.35,         // 0 = still air
        gustIntervalSec: [8, 15],   // a soft gust every 8-15 s
        mouseInteraction: true,     // fine pointers only, never touch
        mouseRadius: 100,
        maxParticles: 350,
        baseParticles1080p: 300,    // count for a 1920x1080 hero, scaled by hero area
        mobileMultiplier: 0.35,     // desktop windows narrower than 768px
        dprMax: 1.5,                // canvas resolution cap, same as field.js; the flakes are soft sprites, so no visible loss
        // light mode (touch devices and viewports narrower than 768px): a fixed small count, no crystals,
        // no blurred front layer, canvas at 1x, no cap growth, static drift glints
        mobileParticles: 50,
        mobileDprMax: 1,
        layers: { back: 0.55, mid: 0.35, front: 0.1 },
    },
    accumulation: { enabled: true, logo: true, primaryButton: true, agentPanel: true, growth: true },
    landscape: { enabled: true, height: 140, mobileHeight: 70 },
    atmosphere: { enabled: true, intensity: 0.3 },
};

/** today's calendar date in Europe/Istanbul as 'YYYY-MM-DD' (fixed UTC+3 if the runtime lacks time-zone data; Türkiye has no DST) */
export function istanbulDate(now = new Date()) {
    try {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
        const get = (t) => parts.find((p) => p.type === t).value;
        return `${get('year')}-${get('month')}-${get('day')}`;
    } catch (_e) {
        return new Date(now.getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);
    }
}

/** the season is over once the Istanbul calendar date is past activeUntil (no activeUntil: no end) */
export function isWinterExpired(config = WINTER_CONFIG, now = new Date()) {
    return Boolean(config && config.activeUntil) && istanbulDate(now) > config.activeUntil;
}

/** the effective switch: the review query flag wins over the config (enabled, then the season end) */
export function isWinterEnabled(config = WINTER_CONFIG, now = new Date(), search = null) {
    let flag = null;
    try { flag = new URLSearchParams(search ?? window.location.search).get('winter'); } catch (_e) { flag = null; }
    if (flag === 'off') return false;
    if (flag === 'on') return true;
    return Boolean(config && config.enabled) && !isWinterExpired(config, now);
}
