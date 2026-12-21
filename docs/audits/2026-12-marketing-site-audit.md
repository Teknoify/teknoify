# Teknoify marketing site: optimization and security audit (December 2026)

> **Note (2026-12-22):** the contact form, its script (`ContactSystem`) and every use of `api.teknoify.com` have since been removed from the site (#325, #355, #362, #363). Mentions of them below describe the state when this document was written.

- **Scope:** teknoify.com (Netlify site `fancy-klepon-8eac4e`, built from `scripts/public-artifact`), demo.teknoify.com (separate Netlify site, publish dir `demo/`), and the repository `Teknoify/teknoify` at `origin/main` `6cba230`.
- **Method:**
  - Phase 1 was read-only: a code review, a full-history secret scan, and passive live requests only (normal page loads, header reads, a short list of path probes). There was no fuzzing, no load testing and no third-party scanning.
  - Lighthouse 12.8.2 ran in headless Edge, 3 runs per page and form factor; medians are reported. Mobile numbers are noisy (perf scores ranged 23–51 on the home page), and they are given as measured.
- **Phase 2 branch:** `chore/site-audit-fixes`. Low-risk fixes have one commit each, listed in section 4.

---

## 1. Executive summary

### Top 10 findings

| # | ID | Severity | Finding | Status |
|---|----|----------|---------|--------|
| 1 | P-01 | **High** | Mobile LCP is 4.2–5.1 s. The LCP element is plain text, and 85–90 % of LCP is *render delay* from main-thread work: the always-on rAF loop and canvas field start at once. TBT is 1.6 s on home and 2.2 s on ai-agent. | Needs decision |
| 2 | S-12 | Medium | Cookie consent (KVKK/GDPR): the banner, and so GA, exist only on the home page. There is no "reject" choice ("Kapat" just hides it until the next page view) and no way to withdraw consent. | Needs decision |
| 3 | S-07 | Medium | The CSP is report-only and allows `'unsafe-inline'` scripts. A tested, enforceable policy is proposed below. | Needs decision |
| 4 | P-03 | Medium | Font Awesome: the full 102 KB CSS (render-blocking, ~1.0 s on simulated mobile) plus 267 KB of webfonts, for about 43 icons. | Needs decision |
| 5 | P-02 / P-04 | Medium | Google Fonts adds 2 render-blocking third-party stylesheets (~0.8 s on simulated mobile) and 133–248 KB of woff2. | Needs decision |
| 6 | P-05 | Medium | The `css/style.css` @import fan-out costs 28–38 stylesheet requests per page and one extra round trip. | Needs decision |
| 7 | H-04 | Medium | The build runs on Node 20, which reached end of life on 2026-04-30 (netlify.toml and CI). | Needs decision |
| 8 | A-01 / A-02 | Medium / Low | 52–60 contrast failures on home (mostly the manifesto's 12 %-opacity words). The investment page has 83 `aria-prohibited-attr` nodes and 3 links without names. | Needs decision |
| 9 | S-06 / E-01 | Low | `fancy-klepon-8eac4e.netlify.app` served an indexable duplicate of production, and 6 pages had no canonical link. | **Fixed** (57d1c84, 9f9d3a7) |
| 10 | S-02 | Low | Two Firebase Web API keys remain in git history. They are public identifiers by design, but should carry referrer and API restrictions. | Owner action |

### Expected gains if the "Needs decision" items are done

These are estimates. The Lighthouse simulated-mobile savings come from the median runs.

| Change | Transfer saved | Render path | Main thread |
|---|---|---|---|
| Defer field/winter start until after LCP, idle-stop the rAF loop (P-01) | — | LCP render delay is 4.4 s (home, mobile); target ≤ 2.5 s | TBT 1.6 s → target < 300 ms |
| Font Awesome → inline SVG sprite (P-03) | **~280 KB** per first visit (19 KB CSS + 153 KB solid + 114 KB brands woff2) | removes 1 render-blocking third-party CSS (~1.0 s simulated mobile, ~0.27 s desktop) | — |
| Self-host 2–3 subsetted font files (P-04) | ~60–100 KB | removes 2 render-blocking third-party CSS and 2 origins (~0.8 s simulated mobile) | — |
| Build-time CSS concatenation (P-05) | ~5–10 KB of headers and overhead | 28–38 → 2–4 stylesheet requests, and one less round trip (~150 ms simulated mobile) | — |

---

## 2. Measurements

### 2.1 Lighthouse, production (https://teknoify.com, before any fix)

Medians of 3 runs, Lighthouse 12.8.2, headless Edge on this machine. "Mobile" is Lighthouse's default simulated Moto G Power profile (4× CPU, slow 4G). The perf column shows the median followed by the 3 individual scores.

| Page | Form | Perf (runs) | A11y | BP | SEO | FCP | LCP | TBT | CLS | SI | Bytes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| / | mobile | 45 (51/45/23) | 97 | 100 | 100 | 4.9 s | 5.1 s | 1,619 ms | 0.075 | 6.0 s | 527 KB |
| / | desktop | 83 (91/79/83) | 94 | 100 | 100 | 1.1 s | 1.3 s | 142 ms | 0.017 | 2.6 s | 527 KB |
| /pages/ai-agent | mobile | 48 (51/46/48) | 96 | 100 | 100 | 2.6 s | 4.2 s | 2,163 ms | 0 | 6.3 s | 345 KB |
| /pages/ai-agent | desktop | 81 (97/68/81) | 96 | 100 | 100 | 0.9 s | 1.3 s | 0 ms | 0 | 2.7 s | 499 KB |
| /pages/investment-analytics | mobile | 54 (54/49/76) | 86 | 100 | 92 | 4.6 s | 4.7 s | 515 ms | 0.001 | 6.0 s | 547 KB |
| /pages/investment-analytics | desktop | 92 (75/92/95) | 86 | 100 | 92 | 1.1 s | 1.1 s | 0 ms | 0.006 | 2.3 s | 547 KB |

**LCP breakdown (mobile, median run):**

| Page | LCP element | TTFB | Load delay | Load time | Render delay |
|---|---|---|---|---|---|
| / | `p.hero-v2__sub` (text) | 658 ms | 0 | 0 | **4,462 ms** |
| /pages/ai-agent | `p.tp-hero__sub` (text) | 661 ms | 0 | 0 | **3,558 ms** |
| /pages/investment-analytics | `p.hero-subtitle` (text) | 701 ms | 0 | 0 | **4,175 ms** |

**Where the bytes go (home, mobile):**
- Total: 57 requests, 527 KB.
- Fonts: 7 requests, 400 KB, of which 267 KB is Font Awesome.
- Stylesheets: 28 requests, 68 KB.
- Scripts: 19 requests, 47 KB.
- Third-party: 10 requests, 421 KB (80 % of all bytes).

**Main-thread time (home, mobile, 4× throttled):**
- `scroll.js`: 8.2 s. This is the shared rAF loop, and every per-frame tick (field canvas, winter, hero) is attributed to it.
- Unattributed: 3.5 s.
- `experience/index.js`: 0.7 s.

**Main-thread time (other pages, mobile):** on ai-agent, 5.9 s is attributed to the document itself (style, layout and paint) and 2.0 s to `scroll.js`. On investment-analytics, 6.0 s is attributed to the document and 2.0 s to `scroll.js`.

**Control run on the PR #346 deploy preview** (same tree as `main` `6cba230`, medians of 3). Preview responses inject Netlify's review drawer: about 2.2 MB of extra bytes, an iframe to app.netlify.com, and `X-Robots-Tag: noindex`, which costs ~30 SEO points. Preview numbers are therefore only comparable to other preview numbers, not to production.

| Page | Form | Perf (runs) | LCP | TBT | CLS |
|---|---|---|---|---|---|
| / | mobile | 38 (24/38/40) | 7.9 s | 1,709 ms | 0.092 |
| / | desktop | 74 (82/53/74) | 1.6 s | 307 ms | 0.015 |
| /pages/ai-agent | mobile | 60 (32/60/63) | 7.3 s | 391 ms | 0 |
| /pages/ai-agent | desktop | 72 (75/72/69) | 1.6 s | 332 ms | 0 |
| /pages/investment-analytics | mobile | 36 (30/41/36) | 6.7 s | 1,854 ms | 0.001 |
| /pages/investment-analytics | desktop | 90 (96/65/90) | 1.2 s | 47 ms | 0.003 |

**After run on this branch's deploy preview** (`deploy-preview-347`, medians of 3, same machine and settings as the control run above):

| Page | Form | Perf before → after (after runs) | LCP before → after | TBT before → after | CLS before → after |
|---|---|---|---|---|---|
| / | mobile | 38 → 48 (55/48/45) | 7.9 → 7.6 s | 1,709 → 841 ms | 0.092 → 0.063 |
| / | desktop | 74 → 93 (93/93/84) | 1.6 → 1.5 s | 307 → 57 ms | 0.015 → 0.012 |
| /pages/ai-agent | mobile | 60 → 52 (50/55/52) | 7.3 → 7.3 s | 391 → 529 ms | 0 → 0 |
| /pages/ai-agent | desktop | 72 → 94 (94/94/94) | 1.6 → 1.5 s | 332 → 0 ms | 0 → 0 |
| /pages/investment-analytics | mobile | 36 → 72 (65/72/72) | 6.7 → 4.7 s | 1,854 → 0 ms | 0.001 → 0 |
| /pages/investment-analytics | desktop | 90 → 93 (93/93/96) | 1.2 → 1.4 s | 47 → 0 ms | 0.003 → 0.003 |

None of the Phase 2 fixes touches the critical path: the SRI attribute, headers, canonical links and redirects don't change what loads or runs, and the image cache only helps repeat views. The swings above, mostly in TBT, are therefore run-to-run noise on a loaded laptop, not an effect of this branch. They are reported as measured. SEO on investment-analytics went from 58 to 61 because of its new canonical link. Every other SEO score stays at 69, because previews send `X-Robots-Tag: noindex`.

### 2.2 Live surface probes (teknoify.com, plain GET, 2026-12-20)

**404 (good):**
- `/.git/HEAD`, `/.git/config`
- `/package.json`, `/package-lock.json`, `/netlify.toml`, `/render.yaml`, `/eslint.config.js`
- `/docs/`, `/docs/audits/`, `/scripts/`, `/scripts/public-artifact/manifest.json`, `/scripts/shell/sync-shell.mjs`, `/scripts/update-usd-try-rates.py`
- `/data/`, `/data/stock/`, `/services/`, `/images/`, `/js/` (no directory listings)
- `/README.md`, `/ARCHITECTURE.md`, `/CHANGELOG.md`, `/.env`, `/.env.example`
- `/.artifact-report.json`, `/_headers`, `/_redirects`
- `/js/lib/firebase.js`, `/domains/x`, `/demo/netlify.toml`
- `/api/chat`, `/api/chat-log`, `/pages/0`, `/pages/1`

**302 to platform.teknoify.com:** `/dashboard/`, `/dashboard/admin.html`, `/reset-password.html`.

**200, by design:**
- `/`, `/index.html`
- `/demo/`, `/demo/index.html` (noindex), `/demo/scripts/shell/field.js`
- `/product-discovery-bot/`
- `/sitemap.xml`, `/robots.txt`
- `/404`. This is a soft 404: the page carries noindex.

**200, not intended:** `/reset-password`, the extensionless form of the static compatibility page (S-05, fixed).

**Other hosts:**
- `https://fancy-klepon-8eac4e.netlify.app/` returned 200 with no noindex header (S-06, fixed).
- `https://deploy-preview-346--fancy-klepon-8eac4e.netlify.app/` returns `X-Robots-Tag: noindex`; Netlify adds this to every preview.
- `https://demo.teknoify.com/README.md` returns 200 (`text/markdown`, harmless content, S-16). `/netlify.toml` there returns 404.

`dist/` was cross-checked against `manifest.json` and `_redirects`: 118 files, every file under an allowed root, and no forbidden paths or markers (`verify.mjs` ✓).

### 2.3 Response headers (live, before fixes)

The same set is sent for HTML, CSS, JS, SVG, ICO, JSON and 404 responses:

| Header | Value | Assessment |
|---|---|---|
| Strict-Transport-Security | `max-age=31536000` | OK, but no `includeSubDomains` and no `preload` (S-10) |
| X-Content-Type-Options | `nosniff` | OK |
| X-Frame-Options | `DENY` (+ CSP `frame-ancestors 'none'`, report-only) | OK |
| Referrer-Policy | `strict-origin-when-cross-origin` | OK |
| Permissions-Policy | accelerometer, camera, geolocation, gyroscope, magnetometer, microphone, payment, usb all `()` | OK |
| Cross-Origin-Opener-Policy | — | missing (S-09, **fixed**) |
| Cross-Origin-Resource-Policy | — | missing (S-09, **fixed**) |
| Content-Security-Policy | **report-only** | S-07 |
| Cache-Control | `public,max-age=0,must-revalidate` on everything except `/data/*` (`max-age=300`) | P-07 |
| Content-Encoding | `br` | OK |

Other behaviour:
- http→https and www→apex both redirect with 301.
- demo.teknoify.com sent **no** security headers apart from Netlify's default HSTS (S-08, **fixed**).

---

## 3. Findings

Every finding below lists its severity, category, evidence, impact, fix, effort (S/M/L), the risk of the fix, and its Phase 2 status.

### Security

#### S-01

**S-01 (Info, resolved):** historical plaintext credentials in git history; confirmed invalid by the owner, no action required.

#### S-02: Firebase Web API keys in history

- **Severity:** Low. **Category:** secrets.
- **Evidence:** two distinct `AIza…` keys (`AIzaSyC1…`, `AIzaSyC5…`, 39 characters each) in `js/lib/firebase.js`, `js/script.js`, `js/session-manager.js`, `reset-password.html`, `dashboard/shared/auth.js` and `dashboard/web-scraping/shared/auth.js`. None is in the current tree.
- **Impact:** Firebase Web API keys are public identifiers by design. The risk is abuse of *unrestricted* Google APIs billed to the project.
- **Fix:** in Google Cloud Console, set HTTP-referrer restrictions (teknoify.com, platform.teknoify.com) and API restrictions on both keys. Delete a key if its project is retired. Rotation is not needed if the keys are restricted.
- **Effort:** S. **Risk of fix:** low. **Phase 2:** owner action.

Scan coverage: every blob reachable from any ref (5,976 loose objects plus the pack, all 1,730 commits) was checked for:
- AWS, GCP, GitHub, Slack, OpenAI, Anthropic, Stripe, SendGrid and Telegram tokens;
- private keys, service-account JSON, JWTs and connection strings with passwords;
- password fields of any length.

Apart from S-01 (resolved) and S-02, nothing real was found. The other hits are in vendored `node_modules` (in history only) or in placeholder `.env.example` files (values like `your_key_here`). The `TCMB_EVDS_API_KEY` used by `.github/workflows/update-usd-try-rates.yml` comes from GitHub Secrets and is redacted in logs (`scripts/update-usd-try-rates.mjs:318`).

#### S-03: Server-side code, "Initial Secure Commit", and `/api/chat`

- **Severity:** Low. **Category:** architecture.
- **Evidence:**
  - The deployed site has no Netlify Functions or Edge Functions (no `netlify/` directory, no `functions` setting), and no `/api/*` rewrite in `_redirects`.
  - Server-side code that does exist is outside the artifact, and `manifest.json` forbids it:
    - `services/equity-data-service` (FastAPI, deployed on Render via `render.yaml`, `ALLOWED_ORIGINS` pinned to teknoify.com);
    - `services/market-data-proxy` (Express plus firebase-admin, deploy target unknown);
    - legacy `dashboard/*/backend/main.py`.
  - `js/investment-analytics.js:2898` POSTs to `/api/chat`, and `:3045`/`:3050` beacon to `/api/chat-log`. Live, both return **404**. The chatbot falls back to its local canned answers, so the user notices nothing, but every chat message and log event is sent to a path that does not exist.
  - `f49d2cf` "Initial Secure Commit" is a new **root** commit. It imports 6,297 files, including `node_modules`. Compared with the last commit of the previous lineage (`03743fb`, 2026-02-26), it changes 33 tracked files outside `node_modules`:
    - it rewrites `js/lib/auth.js`, `js/lib/storage.js`, `js/session-manager.js`, `js/impersonate.js`, `js/pages/*` and `dashboard/bim-istekleri/backend/main.py`, the last with 468 changed lines (SSRF allow-list, CORS, timeouts).
  - The previous lineage is still reachable through a merge, so the old code is still in public history.
- **Impact:** nothing exploitable on the live site today. If a function is later added at `/api/chat`, it will receive free-text user input with no rate limit or authentication.
- **Fix:** either remove the two fetches until a backend exists, or implement them as a Netlify Function with rate limiting, input-size limits and no PII logging, and add its host to `connect-src`.
- **Effort:** S / M. **Risk of fix:** low.
- **Phase 2:** needs decision, because it touches the chatbot's network behaviour.

#### S-04: Deployed surface

- **Severity:** Info. **Category:** exposure.
- **Evidence:** section 2.2. Nothing that should be private is reachable on teknoify.com. The allow-list build plus `verify.mjs` works as designed.
- **Fix:** none.

#### S-05: `/reset-password` (extensionless) still served the static page

- **Severity:** Low. **Category:** Netlify config.
- **Evidence:** `GET /reset-password` returned 200 with the 2.7 KB static page. Only `/reset-password.html` was force-redirected (`public/_redirects:32`).
- **Impact:** an inconsistency. The old Firebase reset link would land on a dead-end page instead of the platform handler.
- **Fix:** add the same forced 302 for `/reset-password`. Query strings are forwarded as before.
- **Effort:** S. **Risk:** very low.
- **Phase 2:** **fixed in `48bff9a`**.

#### S-06: The default Netlify subdomain served an indexable copy of production

- **Severity:** Low. **Category:** Netlify / SEO.
- **Evidence:** `https://fancy-klepon-8eac4e.netlify.app/` returned 200 with no `X-Robots-Tag` and no redirect.
- **Impact:** duplicate content, and a second origin for the same site, which affects cookies, localStorage consent and analytics.
- **Fix:** a forced host rule, `https://fancy-klepon-8eac4e.netlify.app/* https://teknoify.com/:splat 301!`. Deploy previews (`deploy-preview-N--…`) don't match it and already carry noindex.
- **Effort:** S. **Risk:** very low. It can only be verified after the production deploy.
- **Phase 2:** **fixed in `57d1c84`**.

#### S-07: CSP is report-only and allows inline script

- **Severity:** Medium. **Category:** headers.
- **Evidence:** `public/_headers` sends `Content-Security-Policy-Report-Only` with:

  ```
  default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self';
  script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://cdnjs.cloudflare.com;
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com;
  font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com;
  img-src 'self' data: https://www.google-analytics.com https://*.google-analytics.com https://www.googletagmanager.com;
  connect-src 'self' https://api.teknoify.com https://*.google-analytics.com https://analytics.google.com https://www.googletagmanager.com;
  frame-src 'none'; worker-src 'self' blob:; manifest-src 'self'
  ```

  No `report-to` / `report-uri` is set, so violations are only visible in the browser console.
- **Violations the current site would trigger.** The current policy produced **0 report-only violations and 0 console errors** in a headless Edge pass on production (`/`, `/pages/ai-agent`, `/pages/kvkk`; 1440×900 and 390×844; winter on and `?winter=off`; full scroll; cookies not accepted, so GA was not loaded). On deploy previews, Netlify's drawer iframe (`frame-src https://app.netlify.com`) is reported twice per page. That is preview-only. Further gaps found by reading the code:
  - **GA4 collection.** After consent, gtag sends hits to `https://region1.google-analytics.com` (covered by `*.google-analytics.com`). Some EU and TR configurations send them to `https://region1.analytics.google.com`, which was *not* covered. This is fixed in report-only (`7db1132`, adds `https://*.analytics.google.com`).
  - **`platform.teknoify.com` and `mail.google.com`.** These are only **navigation** targets: links, a sector-detail button, and Gmail compose links. CSP does not govern top-level navigation (`navigate-to` was never shipped), so they trigger **no** violation. `verify.mjs` warns about them, but they don't belong in any fetch directive. This is a false positive, and the proposal below leaves them out on purpose.
  - **Inline scripts** that an enforced policy without `'unsafe-inline'` would block:
    - `pages/ai-assistant.html`: 1 block (counter animation);
    - `pages/subscription.html`: 1 block (plan interest → sessionStorage);
    - `demo/index.html`: 2 blocks (also served at teknoify.com/demo/).
  - **Inline `style=""` attributes:** 23 on home, 43 on webscraping, 1–2 on the others. These are allowed only while `style-src` keeps `'unsafe-inline'`. Styles written through the CSSOM (`el.style.x = …`, which the motion code uses) are not affected by CSP.
- **Impact:** report-only gives no XSS protection. With 0 inline scripts on 11 of 14 pages, the site is close to a strict policy.
- **Proposed enforced policy** (needs decision; steps in the PR):

  ```
  Content-Security-Policy: default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none';
    form-action 'self'; upgrade-insecure-requests;
    script-src 'self' https://www.googletagmanager.com;
    style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com;
    font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com;
    img-src 'self' data: https://*.google-analytics.com https://*.googletagmanager.com;
    connect-src 'self' https://api.teknoify.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com;
    frame-src 'none'; worker-src 'self' blob:; manifest-src 'self'
  ```

  Prerequisites:
  - Move the 4 inline scripts into files. Alternatively, add their hashes: `sha256-+25bSpVlTo+4HA0Cw+8xygmrmxTJZ6jI/TXYzdXQrvI=` (ai-assistant), `sha256-/QsTiREJJawP8AYI9p0ai2gdkaqJnqdfEyUMyPJNCNE=` (subscription), `sha256-ayp/GW2pvSna1FgoPu3mMZ87B+GawX3bnjqEHrrmAOU=` and `sha256-ryDk54AmBrtt29PEwTI8Alv/pD6uBo2FpSaS/xZ+MxQ=` (demo). Hashes break on any whitespace edit, so moving to files is preferable.
  - Drop `cdnjs` from `script-src`, since no script is loaded from it.
  - Run it as report-only for one week with a `report-to` endpoint, then switch to enforcing.
- **Effort:** M. **Risk:** medium, because a missed inline script breaks a page. **Phase 2:** needs decision.

#### S-08: demo.teknoify.com had no security headers

- **Severity:** Low. **Category:** headers.
- **Evidence:** a live `curl -I` showed only HSTS, Cache-Control and ETag.
- **Fix:** add a `[[headers]]` block to `demo/netlify.toml` with nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy and COOP. No CSP, because the page has 2 inline scripts.
- **Effort:** S. **Risk:** very low.
- **Phase 2:** **fixed in `2bdea55`**. It only takes effect when the demo site redeploys from `main`.

#### S-09: COOP and CORP were missing

- **Severity:** Low. **Category:** headers.
- **Fix:** `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-site`. No page uses `window.open` or `window.opener`, and every `target=_blank` link has `rel="noopener noreferrer"` (S-13).
- **Effort:** S. **Risk:** low.
- **Phase 2:** **fixed in `7db1132`**.

#### S-10: HSTS without includeSubDomains or preload

- **Severity:** Low. **Category:** headers.
- **Evidence:** `Strict-Transport-Security: max-age=31536000`.
- **Impact:** a first visit to a subdomain, or a typed `http://` URL, can be downgraded by a network attacker. The site isn't preload-ready.
- **Fix:** first confirm that every `*.teknoify.com` host (platform, api, demo, mail/MX web UIs, any internal ones) serves HTTPS. Then use `max-age=63072000; includeSubDomains; preload` and submit to hstspreload.org.
- **Effort:** S. **Risk:** **high if any subdomain is HTTP-only**, and preloading is hard to undo. **Phase 2:** needs decision.

#### S-11: Font Awesome stylesheet loaded without SRI

- **Severity:** Low. **Category:** third parties.
- **Evidence:** 14 pages load `cdnjs …/font-awesome/6.5.0/css/all.min.css` with no `integrity` or `crossorigin`.
- **Fix:** add `integrity="sha512-Avb2Qiu…Bw=="`, `crossorigin="anonymous"` and `referrerpolicy="no-referrer"`. The hash was computed locally and matches the cdnjs API.
- **Effort:** S. **Risk:** very low.
- **Phase 2:** **fixed in `2c1a77d`**. Replacing Font Awesome entirely is P-03.

#### S-12: Cookie consent and analytics (KVKK/GDPR)

- **Severity:** Medium. **Category:** privacy / compliance.
- **Evidence:**
  - `js/cookies.js` is included only by `index.html`; 0 of the 13 other pages include it. GA (`G-1XSJMZ0J2J`) loads only after "Kabul Et", which is correct. But:
    1. the banner never appears on secondary pages, so visitors arriving there are not informed;
    2. there is no reject option: "Kapat" only hides the banner, which comes back on the next home visit;
    3. there is no way to withdraw consent (`localStorage.teknoify_cookie_consent` never expires and has no version);
    4. `console.log` prints the measurement ID on every page view;
    5. GA is not loaded on secondary pages even after consent, so the analytics only cover the home page.
  - There are no other trackers.
- **Impact:** KVKK and GDPR expect refusing to be as easy as accepting, and a way to withdraw consent. Analytics data is incomplete.
- **Fix:**
  - Include `cookies.js` on every page through the shell.
  - Add an equal-weight "Reddet" button that stores `denied`.
  - Store `{v:1, analytics:true|false, ts}`.
  - Add a "Çerez tercihleri" link in the footer that reopens the banner.
  - Optionally, use Google Consent Mode v2 defaults of `denied`.
  - Remove the `console.log`.
- **Effort:** M. **Risk:** medium (it changes tracking). **Phase 2:** needs decision, per your rule.

#### S-13: Client-side XSS sinks and links

- **Severity:** Low. **Category:** client code.
- **Evidence:**
  - Sinks reviewed:
    - `innerHTML` in `js/cookies.js:50` (static template);
    - `js/script.js:236,264,373` (static strings and the button's own markup);
    - `js/experience/tools/market.js:51` and `winter/landscape.js:97–109` (generated SVG built from numbers);
    - `js/investment-analytics.js` (14 sites, all built from same-origin JSON and passed through `escapeHtml`).
  - There is no `eval`, `new Function`, string `setTimeout`, `document.write` or `postMessage` handler.
  - Query parameters are used only as fixed flags (`?motion=force`, `?stage=pre`, `?type=b`, `?winter=off|on`) and never reach the DOM.
  - `location.hash` is used only in `getElementById` (`investment-analytics.js:161`).
  - All 12 static `target="_blank"` links and both JS-created ones carry `rel="noopener noreferrer"`.
  - The Gmail compose links are fixed constants, so there is no open redirect. `_redirects` has no user-controlled targets.
- **Residual risks:**
  1. `investment-analytics.js:3251` assigns `source.url` from the (future) `/api/chat` response to `href` with no protocol check, so a `javascript:` URL would be accepted.
  2. `investment-analytics.js:512` escapes `sourceUrl` but does not check its protocol.
- **Fix:** allow only `https:` URLs (`new URL(u).protocol === 'https:'`) before assigning.
- **Effort:** S. **Risk:** very low. **Phase 2:** needs decision (it changes investment page code; trivial to apply).

#### S-14: CI and supply chain

- **Severity:** Low. **Category:** supply chain.
- **Evidence:**
  - Actions are pinned to tags, not SHAs: `actions/checkout@v4`, `actions/setup-node@v4`, `actions/setup-python@v5`.
  - `update-usd-try-rates.yml` and `extract-stock-document-text.yml` have `contents: write`, and the first also has a repository secret.
  - `public-artifact.yml` is `contents: read`, triggered on `pull_request` (not `pull_request_target`), and runs with no npm install. That is good.
  - There is no Dependabot or Renovate.
- **Fix:**
  - Pin actions to full commit SHAs with a version comment.
  - Add `.github/dependabot.yml` for `github-actions`, and for `npm` / `pip` in `services/*` if those are deployed.
  - Keep write permissions per job.
- **Effort:** S. **Risk:** low. **Phase 2:** needs decision (CI change).

#### S-15: Dependencies

- **Severity:** Info. **Category:** supply chain.
- **Evidence:**
  - `npm audit --package-lock-only` reports 0 vulnerabilities, both at the root and in `services/market-data-proxy`.
  - The root has no runtime dependencies.
  - `tools/stylelint` and `tools/stylelint-config-standard` are local stub packages that *borrow the real package names* (`stylelint@16.12.0-local`). `npm run lint:css` only checks brace balance. It isn't an attack vector (they're `file:` links), but it's misleading.
- **Fix:** rename them (for example `@teknoify/css-brace-check`), or adopt real stylelint as a devDependency. The latter needs your approval.

#### S-16: Minor exposure items

- **Severity:** Info.
- **Items:**
  - `https://demo.teknoify.com/README.md` is public. It describes repository layout and contains no secrets. It could be excluded with a 404 rule in `demo/netlify.toml`.
  - The contact form (`js/script.js:184`) relies on a client-side 60 s throttle and a honeypot. Rate limiting must be enforced server-side at `api.teknoify.com/submitContactForm`.

### Repository hygiene

#### H-01: ESLint parsed the ES modules as classic scripts

- **Severity:** Low. **Category:** tooling.
- **Evidence:** `eslint.config.js` listed `js/**/*.js` (except `js/pages`, `js/lib`, `js/utils`) as `sourceType: 'script'`, and duplicated that block. ESLint 9 reported 34 errors: 27 parse errors (every file in `js/experience/**`) and 7 `no-undef` (`Path2D`, `dataLayer`).
- **Fix:** add a module block for `js/experience/**` and the domain scripts, and list the browser globals in use. After the fix, 5 genuine findings remain, all unused bindings and all harmless:
  - `js/experience/index.js:4` (`viewport`);
  - `js/experience/journey.js:11` (`pinProgress`);
  - `js/experience/manifesto.js:5` (`field`);
  - `js/experience/winter/accumulation.js:85,142` (`rx`).

  ESLint is still not a devDependency and not part of CI. Adding it needs your approval.
- **Phase 2:** **config fixed in `a0544a3`**. The 5 unused bindings were left untouched so no runtime module changes.

#### H-02: History weight and tracked binaries

- **Severity:** Info.
- **Evidence:**
  - The pack is 18.35 MB. Most of it is `node_modules`, committed in `f49d2cf` and removed in `e3a8ea3`.
  - Tracked PDFs: `data/stock/turkey/*/reports/*.pdf` (1.28 MB). They are forbidden in the artifact.
  - `design-reference/teknoify-interaction-north-star.html` is 87 KB.
  - No logs, dumps or personal files are tracked in HEAD.
- **Fix:** none needed now. A history purge would shrink clones, but rewrites every SHA and needs approval.

#### H-03: .gitignore coverage

- **Severity:** Info.
- **Evidence:** `.env*`, `node_modules/`, `dist/`, `*.log` and `.artifact-report.json` are covered. Python artifacts (`__pycache__/`, `*.pyc`, `.venv/`) are not, though `services/*` and `scripts/*.py` exist.
- **Fix:** add them. This is a trivial change, and it can go in with the next PR to `.gitignore` (your local untracked `.gitignore` was not touched).

#### H-04: Build runtime is Node 20, which is end of life

- **Severity:** Medium. **Category:** build.
- **Evidence:**
  - `netlify.toml`: `NODE_VERSION = "20"`.
  - `.github/workflows/public-artifact.yml`: `node-version: "20"`.
  - Node 20 reached end of life on 2026-04-30.
  - The build is zero-dependency and passes on Node 24.13 locally.
- **Fix:** set both to `"22"` (maintenance LTS) or `"24"` (active LTS) in one PR.
- **Effort:** S. **Risk:** low. **Phase 2:** needs decision (build pipeline).

### Performance

#### P-01: Main-thread work delays LCP on mobile

- **Severity:** **High**. **Category:** runtime.
- **Evidence (section 2.1):**
  - The LCP element is a text paragraph on every page tested. There is 0 ms load delay and 0 ms load time, but 3.6–4.5 s of **render delay** on simulated mobile.
  - On home, TBT is 1.6 s, with `scroll.js` accounting for 8.2 s of scripting under 4× throttling. Its rAF loop runs every frame from boot and drives the field canvas, hero, winter and journey ticks.
  - Other long tasks: an unattributed 1.1 s task (style and layout of the 47 KB document plus 28 stylesheets), 568 ms in `scroll.js`, 565 ms unattributed, and 206 ms of style.
  - On ai-agent and investment-analytics, 5.9–6.0 s is attributed to the document itself (style, layout and paint of the shell and canvas), plus 2.0 s in `scroll.js`.
- **Impact:** the real-world mobile LCP of a mid-range Android is probably around 3–5 s, which is "needs improvement" or "poor". Desktop is fine (LCP 1.1–1.3 s).
- **Fix** (needs decision, because it touches `field.js` and `scroll.js`, which were previously on your no-edit list):
  1. Start the field, winter and journey ticks after LCP. For example, run `scheduler.start()` from `requestIdleCallback` after the `load` event, with the first field frame drawn statically.
  2. Make the loop idle-stop: a tick returns whether it needs another frame, and the loop sleeps until the next scroll, pointer or resize event.
  3. Cap the field at 30 fps and lower its DPR on `(hover: none)` devices, as was already done for winter.
  4. Measure with a trace before and after.

  Target: TBT under 300 ms and mobile LCP at or below 2.5 s (simulated).
- **Effort:** M. **Risk:** medium (motion feel). Verify visually.

#### P-02: Render-blocking third-party CSS

- **Severity:** Medium. **Category:** critical path.
- **Evidence:** Lighthouse lists these render-blocking resources on mobile:
  - `font-awesome/6.5.0/css/all.min.css` (19 KB br): 943–1,034 ms;
  - Google Fonts css2 (Schibsted+Inter Tight): 821–834 ms;
  - Google Fonts (Fira Code): 150 ms;
  - each local stylesheet: ~150 ms.

  `preconnect` is already present for fonts.googleapis.com and fonts.gstatic.com. Adding one for cdnjs would gain little: the FA `<link>` sits early in `<head>` and the preload scanner finds it at once, so that hint was not added.
- **Fix:** remove the third-party render-blocking CSS through P-03 and P-04. That is the real lever.
- **Phase 2:** needs decision.

#### P-03: Font Awesome loaded for about 43 icons

- **Severity:** Medium. **Category:** assets.
- **Evidence:**
  - Icon names used across pages and JS: about 43 (`fa-chevron-down` ×17, `fa-chart-line` ×17, `fa-check` ×15, `fa-spider`, `fa-robot`, `fa-plug`, `fa-chalkboard-teacher`, `fa-diagram-project`, 5 brand icons, …).
  - The CSS is 102 KB raw / 19 KB br, and Lighthouse reports 100 % of it unused at load.
  - Webfonts: `fa-solid-900.woff2` 153 KB, `fa-brands-400.woff2` 114 KB.
- **Fix:**
  - Use an inline SVG sprite (`images/icons.svg` with `<symbol>`s, ~6–8 KB), stamped by `sync-shell.mjs` for header and footer.
  - Replace `<i class="fas fa-x">` with `<svg class="icon"><use href="/images/icons.svg#x"/></svg>`.
  - Add a small `.icon` CSS rule that matches FA's 1em sizing and vertical alignment.
  - The JS-inserted icons (`fa-circle-notch fa-spin` in the form button, `fa-cookie-bite` in the banner) need the same.
- **Saves:** ~280 KB per first visit, one third-party origin, and ~1 s of simulated-mobile render blocking.
- **Effort:** M. **Risk:** medium, because icon alignment must match pixel for pixel (verify with screenshots).

#### P-04: Fonts

- **Severity:** Medium. **Category:** assets.
- **Evidence:**
  - Two css2 requests on new-shell pages: Schibsted Grotesk 500/600 + Inter Tight 400/500/600/700, and Fira Code 400/500. Legacy-shell pages request Inter Tight 400–800.
  - `display=swap` is used everywhere.
  - Google serves `unicode-range` subsets, so only latin + latin-ext are fetched. Turkish ğ, ş, ı and İ are in latin-ext.
  - Measured transfer: 133 KB on investment-analytics (4 files) and up to 248 KB on home and ai-agent, where Lighthouse attributes 248 KB to Google Fonts.
  - Foundation CSS uses weights 400, 500 and 600 only. 700 and 800 appear only in legacy styles.
- **Fix:**
  - Self-host variable WOFF2 files, subset to Latin + Latin Extended-A (Turkish): Inter Tight (wght 400–600) and Schibsted Grotesk (500–600). Load Fira Code only where code blocks are visible, or swap it for the system mono stack.
  - `preload` the 1–2 hero fonts.
  - Serve them with `Cache-Control: public, max-age=31536000, immutable` under hashed names.
  - Cost/benefit: removes 2 origins, 2 render-blocking requests (~0.8 s simulated mobile) and roughly 60–100 KB. The cost is one build step (pyftsubset or glyphhanger), plus the licence files (all are SIL OFL).
- **Effort:** M. **Risk:** low-medium (font metrics must match). **Phase 2:** needs decision.

#### P-05: CSS @import waterfall

- **Severity:** Medium. **Category:** critical path.
- **Evidence:**
  - `css/style.css` holds 23 `@import`s (one level deep, in @layer order).
  - Pages then add 2–8 page stylesheets.
  - Lighthouse counts 28 stylesheet requests (home), 30 (ai-agent) and 38 (investment-analytics), at 68–85 KB, and the critical request chain is 36–45 chains deep.
  - The imports can't start until `style.css` has downloaded and parsed: one extra round trip, ~150 ms per file on simulated mobile, all in parallel after the first.
- **Fix:** in `scripts/public-artifact/build.mjs`, add a step that rewrites `css/style.css` in `dist/` by inlining each import as `@layer <name> { …file… }`. This keeps `@layer tokens, base, legacy, foundation;` first, rebases relative `url()`s, and keeps the `?v=` cache-buster. Optionally, also minify (whitespace and comments only) with a zero-dependency regex pass, or esbuild via npx (a devDependency, which needs approval).

  The source layout stays unchanged. `verify.mjs` should gain a check that the bundled layer order equals the manifest.
- **Effort:** M. **Risk:** medium (cascade order). Verify with screenshots on all 14 pages. **Phase 2:** needs decision.

#### P-06: JavaScript

- **Severity:** Low. **Category:** runtime / size.
- **Evidence:**
  - Home loads 19 script requests (47 KB transfer). `experience/index.js` imports 9 modules; winter is a further dynamic import of 7 modules, after idle (good).
  - `investment-analytics.js` is 146 KB raw as a single classic script; Lighthouse attributes 0.4 s of scripting to it on mobile.
  - `js/script.js` (29 KB) contains legacy `TerminalEffect` and `BackgroundFX` code that only runs if `#heroTerminal` or `#stars-container` exists. Neither exists on any current page, so it is about 10 KB of dead code.
  - Visibility handling is good: `scroll.js:40`, `catalog.js:39`, `journey.js:195` and `tools.js:55` pause on `visibilitychange`.
  - Lighthouse reports no "unused JavaScript" above its threshold.
- **Fix:**
  - Add `<link rel="modulepreload">` for the first-level imports of `experience/index.js`. It must use the exact same `?v=` URLs, or the browser downloads twice.
  - Split `investment-analytics.js` per section, loaded on IntersectionObserver.
  - Remove the dead `TerminalEffect` and `BackgroundFX` code.
- **Effort:** S–M. **Risk:** low-medium. **Phase 2:** needs decision (runtime code).

#### P-07: Caching

- **Severity:** Low. **Category:** caching.
- **Evidence:**
  - Every asset is served with `public,max-age=0,must-revalidate` plus an ETag, so each page view revalidates 50+ URLs (304s).
  - `?v=` stamps are manual and inconsistent: `js/script.js` has none on legal pages, and module imports use a mix of stamps.
  - cdnjs sends `max-age=30672000, immutable` for Font Awesome.
- **Fix:**
  - Done: a one-day cache with a week of `stale-while-revalidate` for `/images/*` and `/favicon.ico` (**`17d3857`**).
  - Proposal (needs decision):
    - in `build.mjs`, copy CSS, JS and fonts to `name.<hash8>.ext` and rewrite references in HTML, CSS `@import`/`url()` and JS `import` specifiers;
    - drop the `?v=` stamps;
    - serve hashed files with `Cache-Control: public, max-age=31536000, immutable` and keep HTML at `max-age=0, must-revalidate`.

    This removes about 50 conditional requests per repeat view and stops stale-module mismatches. It conflicts with the manual `?v=` workflow and with `sync-shell.mjs`'s generated demo copies, which would need the same treatment.
- **Effort:** M–L. **Risk:** medium.

#### P-08: Legacy CSS layer

- **Severity:** Low. **Category:** dead code.
- **Evidence:** Chromium CSS coverage on production, after a full scroll, with the share of each stylesheet unused:

  | Stylesheet (layer) | Raw size | / (1440 / 390) | /pages/ai-agent | /pages/kvkk |
  |---|---|---|---|---|
  | Font Awesome `all.min.css` (3rd party) | 100 KB | 99 % | 99 % | 99 % |
  | `05-components/hero-services.css` (legacy) | 28 KB | 96 % | 100 % | 100 % |
  | `06-pages/home.css` (legacy) | 17 KB | **100 %** | 100 % | 100 % |
  | `05-components/contact-modal.css` (legacy) | 9 KB | 95–97 % | 95–97 % | 93–95 % |
  | `05-components/footer.css` (legacy) | 5 KB | **100 %** | — | — |
  | `01-foundation/catalog.css` | 16 KB | 29–31 % | 100 % | 100 % |
  | `01-foundation/journey.css` | 14 KB | (used) | 100 % | 100 % |
  | `01-foundation/closing.css` | 12 KB | (used) | 67–71 % | 100 % |
  | **All CSS on the page** | 281–313 KB | **78 %** | **87–88 %** | **93 %** |

  Notes:
  - `home.css` and `footer.css` are fully unused even on the home page.
  - `hero-services.css` is 96–100 % unused. Its `.teknoify-orbit*` (36 selectors) and `.services-*` (47) rules match nothing on any page.
  - Only `.hero-title` and `.hero-subtitle` are still used, by `pages/investment-analytics.html`.
  - Home-only foundation sheets (`catalog`, `journey`, `closing`, `hero`) are shipped to every secondary page through `style.css`.
- **Fix:**
  1. Move `.hero-title` and `.hero-subtitle` into `css/06-pages/investment-analytics/hero.css`.
  2. Drop `hero-services.css`, `home.css` and `footer.css` from `style.css`.
  3. Trim `contact-modal.css` to the custom-select rules still used by the contact form.
  4. Optionally split home-only foundation sheets into a `home.css` bundle loaded only by `index.html` (fits P-05).
  5. Verify with screenshots of all 14 pages.

  This saves about 50 KB raw (~10 KB br) per page, and about 105 KB raw on secondary pages with step 4.
- **Effort:** M. **Risk:** medium. **Phase 2:** needs decision, per your rule.

#### P-09: Images and assets

- **Severity:** Info.
- **Evidence:**
  - The only content image is the SVG logo (`teknoify-logo.svg`, 4 KB), with `width`/`height` and `decoding="async"` everywhere.
  - Favicons are an SVG, a 32 px PNG, a 180 px apple-touch icon and `favicon.ico`. `404.html` and `product-discovery-bot/` link none.
  - There are no raster images to convert or lazy-load.
  - `dist/` is built by reference crawling, so it contains no unreferenced files. `demo/` (168 KB generated `shell.css`) and `product-discovery-bot/` are deliberate entry pages.
- **Fix:** none needed. Optionally, add favicon links to the two pages without them.

### SEO

#### E-01: Canonical links missing on 6 pages

- **Severity:** Low.
- **Evidence:** `ai-assistant`, `gizlilik`, `hizmet-sozlesmesi`, `investment-analytics`, `kullanim-sartlari` and `kvkk` had no `<link rel="canonical">`.
- **Fix:** add self-referencing extensionless canonicals that match `sitemap.xml`.
- **Phase 2:** **fixed in `9f9d3a7`**.

#### E-02: Missing meta descriptions

- **Severity:** Low.
- **Evidence:** 8 pages have none: ai-assistant, gizlilik, hizmet-sozlesmesi, investment-analytics, kullanim-sartlari, kvkk, subscription and 404. Lighthouse SEO is 92 on investment-analytics for this reason alone. The `ai-agent` title is only 19 characters ("AI Ajan | Teknoify"-style).
- **Fix:** write a 120–160 character Turkish description per page. This is copy work, so it needs your text or approval of drafts.
- **Effort:** S.

#### E-03: No Open Graph, Twitter or structured data

- **Severity:** Low.
- **Evidence:** no page has `og:*`, `twitter:*` or JSON-LD.
- **Impact:** shared links (LinkedIn, WhatsApp, X) render without an image or description.
- **Fix:**
  - Create a 1200×630 share image.
  - Add `og:title`, `og:description`, `og:url`, `og:image`, `og:locale=tr_TR` and `twitter:card=summary_large_image` to the shell head.
  - Add `Organization` + `WebSite` JSON-LD on home.
- **Effort:** S–M. **Phase 2:** needs decision (asset and copy).

#### E-04: The "broken links" pages/0 and pages/1 were false positives

- **Severity:** Info.
- **Evidence:** the builder's reference regex treats `data-src` as a URL attribute (`scripts/public-artifact/lib.mjs:116`). `pages/webscraping.html` used `data-src="0"`/`"1"` as card indexes for `js/experience/tools/compare.js`. No real link was broken, and live `/pages/0` and `/pages/1` return 404.
- **Fix:** rename the attribute to `data-cmp-card`.
- **Phase 2:** **fixed in `cbac346`**. Build warnings dropped from 8 to 6.

#### E-05: Sitemap, robots, lang and 404

- **Severity:** Info.
- **Evidence:**
  - `sitemap.xml` lists the 14 public URLs in extensionless form. `robots.txt` points to it and disallows only retired paths.
  - Every page has `lang="tr"`. No `hreflang` is needed for a single language.
  - `subscription.html` is neither in the sitemap nor marked noindex. Decide whether it should be indexed.
  - `/404` returns 200 (soft 404) but carries `noindex`. Unknown URLs correctly return 404.
- **Fix:** none required.

### Accessibility (light pass)

#### A-01: Colour contrast

- **Severity:** Medium. **Category:** a11y.
- **Evidence:**
  - Lighthouse `color-contrast` fails on 52 nodes (home, mobile) and 60 (home, desktop). Most are `.manifesto__w` words at `opacity: 0.12` before they are revealed on scroll: a deliberate effect, but the text is real text.
  - On ai-agent, 3 real failures: list items and `.tp-run__k` labels.
  - Text over the animated field canvas passed in the cases Lighthouse could measure. It can't evaluate canvas backgrounds, so that should be spot-checked manually.
- **Fix:**
  - Raise the un-revealed opacity to about 0.35, or mark the manifesto block as one accessible phrase (`aria-label` on the paragraph, `aria-hidden` on the per-word spans).
  - Raise `.tp-run__k` and the ai-agent list text to at least 4.5:1.
- **Effort:** S. **Phase 2:** needs decision (visual change).

#### A-02: Investment-analytics ARIA issues

- **Severity:** Low.
- **Evidence:** `aria-prohibited-attr` (83 nodes, `aria-label` on elements whose role forbids it), `link-name` (3 links without text), `heading-order` (1), and `aria-hidden-focus` (1). Lighthouse a11y is 86.
- **Fix:** move the labels to `role="img"` wrappers or visible text, add names to the 3 icon links, and remove focusable children from the `aria-hidden` subtree.
- **Effort:** S. **Phase 2:** needs decision (investment page code).

#### A-03: Skip link missing on legacy-shell pages

- **Severity:** Low.
- **Evidence:** `index.html:38` and the tool pages have `.skip-link`. These 8 pages don't: gizlilik, hizmet-sozlesmesi, kullanim-sartlari, kvkk, ai-assistant, investment-analytics, subscription and product-discovery-bot.
- **Fix:** let `sync-shell.mjs` stamp the skip link with the header on every page. It is invisible until focused.
- **Effort:** S. **Phase 2:** needs decision (generated shell).

#### A-04: Journey auto-scroll

- **Severity:** Low.
- **Evidence:** `js/experience/journey.js` moves the viewport once to "Kimin için" after the journey's last scene completes. It is guarded: not under reduced motion, fine pointer only, cancelled by wheel, touch, keys, pointer or selection, never repeated, and skipped when the tab is hidden.
- **Impact:** an unrequested viewport move can disorient screen-magnifier and keyboard users who are reading without scrolling (WCAG 3.2.5 is AAA, and this is guarded, so the risk is low).
- **Fix:** also cancel when focus is inside the journey (`focusin`), and when `matchMedia('(forced-colors: active)')` matches.
- **Effort:** S. **Phase 2:** needs decision (behaviour).

#### A-05: Right-click suppression

- **Severity:** Low.
- **Evidence:** `js/script.js:14–17` prevents `contextmenu` on every page except form fields.
- **Impact:** it blocks "open link in new tab", translation and dictionary extensions, and some assistive tools. It doesn't protect anything (the code comment says so).
- **Fix:** remove it.
- **Effort:** S. **Phase 2:** needs decision (behaviour).

#### A-06: What works

- **Severity:** Info.
- **Evidence:**
  - `:focus-visible` rings are defined (`css/01-foundation/actions.css:98`).
  - `prefers-reduced-motion` is honoured in 20 stylesheets and in `scroll.js` (`viewport.reduced`).
  - There is one `<main>` and one `<h1>` per page.
  - On home desktop, 6 targets fail `target-size` (small footer social icons).

---

## 4. Phase 2: fixes applied on `chore/site-audit-fixes`

| Commit | Finding | Change |
|---|---|---|
| `a0544a3` | H-01 | ESLint: parse `js/experience/**` as ES modules, list the browser globals in use, remove the duplicated block |
| `cbac346` | E-04 | `data-src` → `data-cmp-card` on the webscraping comparison cards, plus the selector in `compare.js` |
| `2c1a77d` | S-11 | SRI `integrity`, `crossorigin` and `referrerpolicy` on the Font Awesome stylesheet (14 pages) |
| `9f9d3a7` | E-01 | Self-referencing canonical links on 6 pages |
| `7db1132` | S-09, S-07 | COOP `same-origin` and CORP `same-site`; GA4 `*.analytics.google.com` in the report-only `connect-src` |
| `17d3857` | P-07 | `/images/*` and `/favicon.ico`: `max-age=86400, stale-while-revalidate=604800` |
| `57d1c84` | S-06 | 301 from `fancy-klepon-8eac4e.netlify.app` to teknoify.com |
| `48bff9a` | S-05 | Forced 302 for extensionless `/reset-password` |
| `2bdea55` | S-08 | Baseline security headers for demo.teknoify.com |

Not done, and why:
- A **preconnect to cdnjs** was not added: no measurable gain, since the preload scanner already finds the link.
- **`width`/`height` and lazy loading:** all images already have them, and there are no raster images.
- **noindex on deploy previews:** Netlify already sends `X-Robots-Tag: noindex` there.
- **Unused dist files:** none exist.

## 5. Verification

The repo checks, the pixel comparison and the widget check ran locally. The header, redirect and browser checks ran on the deploy preview of PR #347.

**Repo checks:**
- `node --check` on every changed JS file: OK.
- `npm run check:shell`: OK.
- `npm run build:public` + `verify:public`: both pass. Warnings dropped from **8 → 6**, because the false `pages/0` and `pages/1` references are gone. The remaining 6 are the 3 `/api/chat*` references (S-03), the gtag template note, and the 2 navigation-host CSP notes (S-07).

**ESLint 9:** 34 errors → 5. These are genuine unused bindings, listed in H-01.

**Pixel comparison:**
- Setup:
  - "before" was built from `6cba230`; "after" from this branch.
  - Both were served locally with Netlify-style pretty URLs.
  - Headless Edge, `prefers-reduced-motion: reduce`, `?winter=off`, full-page screenshots.
- Pages: `/`, `/pages/ai-agent`, `/pages/kvkk` (legal) and `/pages/webscraping` (changed markup), at 1440×900 and 390×844.
- Result: **0 differing pixels on all 8 screenshots.** The first after-run of ai-agent at 390 showed 160 scattered anti-aliasing pixels (0.006 %). A re-run gave 0, and a before-vs-before rerun also gave 0.

**Functional:**
- The webscraping comparison widget switches products identically before and after (2.499 ₺ / 2.349 ₺ → 8.990 ₺ / 9.190 ₺).
- The Font Awesome sheet loads with the SRI hash and its rules are active (`Font Awesome 6 Free`).
- 0 console errors and 0 CSP reports with winter on and off, after a full scroll.

**Deploy preview response headers** (`deploy-preview-347--fancy-klepon-8eac4e.netlify.app` and `deploy-preview-347--teknoify-demo.netlify.app`):
- `/`: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-site`. The report-only CSP's `connect-src` includes `https://*.analytics.google.com`. The other security headers are unchanged.
- `/images/brand/teknoify-logo.svg` and `/favicon.ico`: `Cache-Control: public,max-age=86400,stale-while-revalidate=604800`.
- `/reset-password`: `302` to `https://platform.teknoify.com/reset-password`.
- `/pages/kvkk` has its canonical link. The Font Awesome link carries the SRI hash.
- Demo preview: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` and COOP are all present.
- **netlify.app → teknoify.com 301:** this can't be tested on a preview. The rule matches only the host `fancy-klepon-8eac4e.netlify.app`, and that host keeps serving `main`'s rules until this branch is merged and deployed (today it returns 200). Netlify's "Redirect rules" check passed on the preview. Verify with one request after the production deploy.

**Browser checks on the preview** (built-in browser, 1440×900 and 390×844):
- Header dropdown: "Araçlar" opens its 6-item menu on hover.
- Hamburger at 390 px: opens and closes; `aria-expanded` and `aria-label` toggle.
- Cookie banner: it shows on first visit, and "Kapat" hides it without loading GA.
- Winter theme: it's on by default (`winter-on`, plus `winter-light` with the page and footer snow canvases at 390 px). With `?winter=off`, there's no winter class and only the field canvas.
- Journey auto-scroll: the steps advance on their own on the preview, but they stall before "Çalıştır" ends, so the handoff to "Kimin için" never fires there. The PR #346 preview (production's exact code) stalls the same way, at step 2. On production, the same test runs through to "Kimin için". The journey code isn't changed by this branch. The stall comes from the preview environment (Netlify's review drawer and the browser pane's frame throttling), not from this PR.
- Console: no errors except the report-only `frame-src` notice for Netlify's preview drawer iframe, which exists only on previews.

## 6. Needs decision

Each item has a ready plan in its finding above.

| ID | Decision | Recommendation |
|---|---|---|
| P-01 | Defer the field/winter loop until after LCP; idle-stop the loop | **Yes.** This is the largest performance gain. |
| S-12 | Consent on all pages, a Reddet button, withdrawal, Consent Mode | **Yes.** It's a compliance gap. |
| S-07 | Enforce the CSP (after moving 4 inline scripts) | **Yes**, after a one-week report-only period with a report endpoint. |
| P-03 | Replace Font Awesome with an inline SVG sprite | **Yes.** Saves ~280 KB and ~1 s of blocking. |
| P-04 | Self-host subsetted fonts | **Yes**, together with P-03. |
| P-05 | CSS concatenation in build.mjs | **Yes.** It's a build-only change. |
| P-07 | Content-hashed filenames plus immutable caching | **Later**, after P-05 (same build step). |
| P-08 | Retire the `hero-services.css` and `home.css` legacy layer | **Yes**, after moving the investment-page selectors. |
| H-04 | Node 20 → 22/24 in Netlify and CI | **Yes**, now. |
| S-10 | HSTS includeSubDomains plus preload | **Only after** checking every subdomain serves HTTPS. |
| S-14 | Pin actions to SHAs; add Dependabot | **Yes.** |
| S-03, S-13 | Remove `/api/chat` calls or build the function; https-only source URLs | **Yes**, a small change. |
| A-01 … A-05, E-02, E-03 | Contrast, ARIA, skip link, auto-scroll focus guard, context menu, descriptions, OG | **Yes.** These need copy, design or asset input. |
