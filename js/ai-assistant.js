/* pages/ai-assistant.html — satisfaction counter (%0 → %98 when the card is half in view).
   Moved out of an inline <script> so the CSP can drop 'unsafe-inline' from script-src (S-07). */
let counterStarted = false;

// Sayaç Fonksiyonu
function animateCounter(id, start, end, duration) {
    const obj = document.getElementById(id);
    if(!obj) return;
    let startTime = null;
    
    function step(timestamp) {
        if (!startTime) startTime = timestamp;
        const progress = Math.min((timestamp - startTime) / duration, 1);
        const currentVal = Math.floor(progress * (end - start) + start);
        obj.textContent = currentVal;
        if (progress < 1) window.requestAnimationFrame(step);
    }
    window.requestAnimationFrame(step);
}

// Scroll Observer
const observerOptions = {
    root: null,
    rootMargin: '0px',
    threshold: 0.5 
};

const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            const id = entry.target.id;

            // Memnuniyet Sayacı (%0 -> %98)
            if (id === 'card-satisfaction' && !counterStarted) {
                animateCounter('counter-sat', 0, 98, 2000);
                counterStarted = true;
            }
        }
    });
}, observerOptions);

const cardSat = document.getElementById('card-satisfaction');
if (cardSat) observer.observe(cardSat);
