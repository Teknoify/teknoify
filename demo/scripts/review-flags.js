/* Review-only: ?motion=force previews the field motion under an OS reduced-motion setting (as on the marketing pages).
   Classic, render-blocking on purpose: the class must be set before first paint. Moved out of an inline <script> (S-07). */
if (new URLSearchParams(window.location.search).get('motion') === 'force') document.documentElement.classList.add('force-motion');
