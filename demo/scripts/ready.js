/* Marks the page ready two frames after the shell module has run (reveals .wp). Moved out of an inline module script (S-07). */
requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector('.wp').classList.add('is-ready')));
