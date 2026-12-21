/* pages/subscription.html — monthly/yearly price toggle and the plan-interest hand-off (sessionStorage).
   Moved out of an inline <script> so the CSP can drop 'unsafe-inline' from script-src (S-07). */
document.addEventListener("DOMContentLoaded", () => {
    const billingButtons = document.querySelectorAll("[data-billing-option]");
    const starterPrice = document.querySelector("[data-starter-price]");
    const starterPeriod = document.querySelector("[data-starter-period]");
    const starterSavings = document.querySelector("[data-starter-savings]");
    const premiumPrice = document.querySelector("[data-premium-price]");
    const premiumPeriod = document.querySelector("[data-premium-period]");
    const premiumSavings = document.querySelector("[data-premium-savings]");

    billingButtons.forEach((button) => {
        button.addEventListener("click", () => {
            const isYearly = button.dataset.billingOption === "yearly";

            billingButtons.forEach((option) => {
                const isActive = option === button;
                option.classList.toggle("is-active", isActive);
                option.setAttribute("aria-pressed", String(isActive));
            });

            if (starterPrice) starterPrice.textContent = isYearly ? "₺299,90" : "₺29,99";
            if (starterPeriod) starterPeriod.textContent = isYearly ? "/ yıl" : "/ ay";
            if (starterSavings) starterSavings.hidden = !isYearly;
            if (premiumPrice) premiumPrice.textContent = isYearly ? "₺1.990" : "₺199";
            if (premiumPeriod) premiumPeriod.textContent = isYearly ? "/ yıl" : "/ ay";
            if (premiumSavings) premiumSavings.hidden = !isYearly;
        });
    });

    document.querySelectorAll("[data-plan-interest]").forEach((link) => {
        link.addEventListener("click", () => {
            try {
                sessionStorage.setItem("tk_subscription_interest", link.dataset.planInterest);
            } catch {
                // sessionStorage may be unavailable in strict privacy contexts; navigation should still continue.
            }
        });
    });
});
