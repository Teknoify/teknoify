/* Cookie consent (KVKK / GDPR), loaded on every marketing page through the shell (scripts/shell/sync-shell.mjs).
   Google Analytics (gtag.js) is loaded ONLY after "Kabul et". Nothing is requested from Google before that.
   Decision: localStorage "teknoify_cookie_consent" = {"v":1,"analytics":true|false,"ts":<ms>}, re-asked after 12 months.
   The legacy value written by the old banner ("true", or "accepted") migrates to analytics:true; anything else
   counts as no decision. Consent Mode v2: ad_storage, ad_user_data and ad_personalization are always denied;
   analytics_storage is granted only with consent. Withdrawal ("Çerez tercihleri" in the footer, then "Reddet")
   stops every further hit (ga-disable flag), sets analytics_storage to denied and deletes the _ga* cookies.
   With consent, clicks on the platform buttons ("Hemen başla", "Başla", "Giriş yap", …) are sent as "cta_click". */
(function () {
    'use strict';

    const GA_MEASUREMENT_ID = 'G-1XSJMZ0J2J';
    const STORAGE_KEY = 'teknoify_cookie_consent';
    const MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
    const SHOW_DELAY_MS = 1500;
    const PRIVACY_URL = '/pages/gizlilik.html';
    // the privacy page's title, stamped onto this script tag by scripts/shell/sync-shell.mjs from the page's <h1>
    const PRIVACY_TITLE = (document.currentScript && document.currentScript.getAttribute('data-privacy-title')) || 'Gizlilik Sözleşmesi';

    let memoryDecision = null;   // used when localStorage is unavailable (private mode, blocked storage)
    let banner = null;
    let returnFocusTo = null;

    // ---- stored decision ----
    function readDecision() {
        let raw = null;
        try { raw = window.localStorage.getItem(STORAGE_KEY); } catch (_e) { return memoryDecision; }
        if (raw === null) return null;
        if (raw === 'true' || raw === 'accepted') return saveDecision(true);   // legacy "accepted" → analytics on
        let parsed = null;
        try { parsed = JSON.parse(raw); } catch (_e) { parsed = null; }
        const valid = parsed && parsed.v === 1 && typeof parsed.analytics === 'boolean' && typeof parsed.ts === 'number';
        if (!valid || Date.now() - parsed.ts > MAX_AGE_MS || parsed.ts > Date.now() + 60000) {
            try { window.localStorage.removeItem(STORAGE_KEY); } catch (_e) { /* storage unavailable */ }
            return null;   // no decision (unknown value, or older than 12 months): ask again
        }
        return parsed;
    }

    function saveDecision(analytics) {
        const decision = { v: 1, analytics: analytics === true, ts: Date.now() };
        memoryDecision = decision;
        try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(decision)); } catch (_e) { /* memory only */ }
        return decision;
    }

    // ---- Google Analytics, consent-gated ----
    function gtagShim() {
        window.dataLayer = window.dataLayer || [];
        if (typeof window.gtag !== 'function') {
            window.gtag = function gtag() { window.dataLayer.push(arguments); };
        }
        return window.gtag;
    }

    function enableAnalytics() {
        const wasDisabled = window['ga-disable-' + GA_MEASUREMENT_ID] === true;
        window['ga-disable-' + GA_MEASUREMENT_ID] = false;
        const gtag = gtagShim();
        if (!document.getElementById('google-analytics-script')) {
            gtag('consent', 'default', {
                ad_storage: 'denied',
                ad_user_data: 'denied',
                ad_personalization: 'denied',
                analytics_storage: 'denied'
            });
            gtag('consent', 'update', { analytics_storage: 'granted' });
            gtag('js', new Date());
            gtag('config', GA_MEASUREMENT_ID);
            const script = document.createElement('script');
            script.id = 'google-analytics-script';
            script.async = true;
            script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_MEASUREMENT_ID;
            document.head.appendChild(script);
        } else if (wasDisabled) {
            // consent given again on the same page after a withdrawal
            gtag('consent', 'update', { analytics_storage: 'granted' });
            gtag('config', GA_MEASUREMENT_ID);
        }
    }

    function disableAnalytics() {
        window['ga-disable-' + GA_MEASUREMENT_ID] = true;   // gtag.js sends no further hits for this property
        if (typeof window.gtag === 'function') {
            window.gtag('consent', 'update', { analytics_storage: 'denied' });
        }
        deleteAnalyticsCookies();
    }

    /** removes _ga, _ga_<container>, _gid and _gat* on this host and every parent domain (.teknoify.com and teknoify.com in production) */
    function deleteAnalyticsCookies() {
        const names = document.cookie.split(';')
            .map((c) => c.split('=')[0].trim())
            .filter((n) => n === '_gid' || n.indexOf('_ga') === 0);
        if (!names.length) return;
        const parts = window.location.hostname.split('.');
        const domains = [''];
        for (let i = 0; i < parts.length - 1; i++) {
            const d = parts.slice(i).join('.');
            domains.push(d, '.' + d);
        }
        const expired = '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/';
        names.forEach((name) => {
            domains.forEach((domain) => {
                document.cookie = name + expired + (domain ? '; domain=' + domain : '');
            });
        });
    }

    function applyDecision(decision) {
        if (decision && decision.analytics) enableAnalytics();
        else if (decision) disableAnalytics();
    }

    // ---- banner ----
    function buildBanner() {
        const el = document.createElement('div');
        el.className = 'cookie-banner';
        el.setAttribute('role', 'region');
        el.setAttribute('aria-label', 'Çerez tercihleri');
        el.innerHTML =
            '<div class="cookie-content">' +
                '<svg class="icon cookie-icon" viewBox="0 0 512 512" aria-hidden="true" focusable="false"><use href="/images/icons.svg?v=icons-1#cookie-bite"></use></svg>' +
                '<div class="cookie-text">' +
                    '<h4>Çerez Tercihleri</h4>' +
                    '<p>Sitemizi geliştirmek için analitik çerezler kullanıyoruz. Yalnızca onay verirseniz Google Analytics çalışır. ' +
                    '<a href="' + PRIVACY_URL + '"></a></p>' +
                '</div>' +
            '</div>' +
            '<div class="cookie-actions">' +
                '<button type="button" class="btn-cookie" data-consent-choice="reject">Reddet</button>' +
                '<button type="button" class="btn-cookie" data-consent-choice="accept">Kabul et</button>' +
            '</div>';
        el.querySelector('.cookie-text a').textContent = PRIVACY_TITLE;
        el.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-consent-choice]');
            if (!btn) return;
            const decision = saveDecision(btn.getAttribute('data-consent-choice') === 'accept');
            applyDecision(decision);
            hideBanner();
        });
        document.body.appendChild(el);
        return el;
    }

    function showBanner(focusFirst) {
        if (!banner) banner = buildBanner();
        void banner.offsetWidth;   // let a freshly added banner start from its hidden position
        banner.classList.add('show');
        if (focusFirst) {
            const first = banner.querySelector('[data-consent-choice]');
            if (first) first.focus({ preventScroll: true });
        }
    }

    function hideBanner() {
        if (!banner) return;
        const hadFocus = banner.contains(document.activeElement);
        banner.classList.remove('show');
        if (hadFocus && returnFocusTo && document.contains(returnFocusTo)) returnFocusTo.focus();
        returnFocusTo = null;
    }

    // "Çerez tercihleri" in the footer reopens the banner (a link with role="button": Enter and Space both work)
    function openPreferences(e, trigger) {
        e.preventDefault();
        returnFocusTo = trigger;
        showBanner(true);
    }
    document.addEventListener('click', (e) => {
        const trigger = e.target.closest && e.target.closest('[data-cookie-preferences]');
        if (trigger) openPreferences(e, trigger);
    });
    document.addEventListener('keydown', (e) => {
        if (e.key !== ' ' && e.key !== 'Spacebar') return;
        const trigger = e.target.closest && e.target.closest('[data-cookie-preferences]');
        if (trigger) openPreferences(e, trigger);
    });

    // ---- conversion: clicks on the platform buttons ----
    /** where the button sits; null for links that are not tracked (footer, catalogue, text links) */
    function ctaLocation(link) {
        if (link.closest('#header')) return 'header';
        if (link.closest('.hero-v2')) return 'hero';
        if (link.closest('.tools-page')) return 'tool_page';
        if (link.closest('.cta')) return 'closing_section';
        return null;
    }

    // Listens only: it never cancels or delays the click. gtag sends with a beacon, which outlives the page. Nothing is
    // measured, queued or remembered unless consent is on record at the moment of the click.
    function trackCta(e) {
        if (e.type === 'auxclick' && e.button !== 1) return;   // auxclick: only the middle button opens the link
        const link = e.target.closest && e.target.closest('a.btn[href^="https://platform.teknoify.com"]');
        const location = link && ctaLocation(link);
        if (!location) return;
        const decision = readDecision();
        if (!decision || !decision.analytics || typeof window.gtag !== 'function') return;
        window.gtag('event', 'cta_click', {
            cta_label: link.textContent.trim().replace(/\s+/g, ' '),
            cta_location: location,
            transport_type: 'beacon'
        });
    }
    document.addEventListener('click', trackCta);
    document.addEventListener('auxclick', trackCta);

    // ---- start ----
    const decision = readDecision();
    if (decision) {
        applyDecision(decision);
    } else {
        window.setTimeout(() => { if (!readDecision()) showBanner(false); }, SHOW_DELAY_MS);
    }
})();
