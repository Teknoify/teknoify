// Teknoify public marketing site: shared page behaviour (navigation, contact form, custom select,
// the homepage experience lives in js/experience/). Authentication lives on https://platform.teknoify.com;
// this file intentionally initializes no Firebase, App Check, reCAPTCHA or session state.

// Review-only: ?motion=force previews the motion system under an OS reduced-motion setting. Never set for visitors.
(function () {
    const q = new URLSearchParams(window.location.search);
    if (q.get('motion') === 'force') document.documentElement.classList.add('force-motion');
    if (q.get('stage') === 'pre') document.documentElement.classList.add('review-pre');
    if (q.get('type') === 'b') { document.documentElement.classList.add('type-b'); const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Host+Grotesk:wght@500;600&display=swap'; document.head.appendChild(l); }
})();
document.addEventListener('DOMContentLoaded', () => {
    new UISystem();
    if (document.querySelector('[data-custom-select]')) {
        new CustomSelectSystem();
    }
    if (document.querySelector('.contact-form')) {
        new ContactSystem();
    }
});


class CustomSelectSystem {
    constructor() {
        this.selects = document.querySelectorAll('[data-custom-select]');
        this.selects.forEach((select) => this.initSelect(select));
    }

    initSelect(select) {
        const wrapper = select.closest('.input-wrapper');
        const nativeSelect = wrapper ? wrapper.querySelector('select') : null;
        const trigger = select.querySelector('.custom-select-trigger');
        const valueLabel = select.querySelector('.custom-select-value');
        const menu = select.querySelector('.custom-select-menu');
        const options = Array.from(select.querySelectorAll('[role="option"]'));

        if (!nativeSelect || !trigger || !valueLabel || !menu || !options.length) return;

        const state = {
            focusedIndex: Math.max(options.findIndex((option) => option.dataset.value === nativeSelect.value), 0),
            menu,
            nativeSelect,
            options,
            select,
            trigger,
            valueLabel,
            placeholder: valueLabel.textContent.trim()
        };

        this.syncFromNative(state);

        trigger.addEventListener('click', () => this.toggleSelect(state));
        trigger.addEventListener('keydown', (event) => this.handleTriggerKeydown(event, state));

        options.forEach((option, index) => {
            option.id = option.id || `${nativeSelect.id}-option-${index}`;
            option.addEventListener('click', () => this.selectOption(state, option));
            option.addEventListener('mouseenter', () => this.setFocusedOption(state, index));
        });

        nativeSelect.addEventListener('change', () => {
            this.syncFromNative(state);
            select.classList.remove('has-error');
        });

        if (nativeSelect.form) {
            nativeSelect.form.addEventListener('reset', () => {
                window.setTimeout(() => this.syncFromNative(state), 0);
            });
        }

        document.addEventListener('click', (event) => {
            if (!select.contains(event.target)) this.closeSelect(state);
        });
    }

    toggleSelect(state) {
        if (state.select.classList.contains('is-open')) {
            this.closeSelect(state);
        } else {
            this.openSelect(state);
        }
    }

    openSelect(state) {
        state.select.classList.add('is-open');
        state.trigger.setAttribute('aria-expanded', 'true');
        const selectedIndex = state.options.findIndex((option) => option.getAttribute('aria-selected') === 'true');
        this.setFocusedOption(state, selectedIndex >= 0 ? selectedIndex : state.focusedIndex);
    }

    closeSelect(state) {
        state.select.classList.remove('is-open');
        state.trigger.setAttribute('aria-expanded', 'false');
        state.trigger.removeAttribute('aria-activedescendant');
    }

    handleTriggerKeydown(event, state) {
        const isOpen = state.select.classList.contains('is-open');

        if (event.key === 'Escape') {
            this.closeSelect(state);
            return;
        }

        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!isOpen) this.openSelect(state);
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            this.moveFocus(state, direction);
            return;
        }

        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!isOpen) {
                this.openSelect(state);
                return;
            }
            this.selectOption(state, state.options[state.focusedIndex]);
        }
    }

    moveFocus(state, direction) {
        const nextIndex = (state.focusedIndex + direction + state.options.length) % state.options.length;
        this.setFocusedOption(state, nextIndex);
    }

    setFocusedOption(state, index) {
        state.options.forEach((option) => option.classList.remove('is-focused'));
        state.focusedIndex = Math.max(0, Math.min(index, state.options.length - 1));
        const focusedOption = state.options[state.focusedIndex];
        focusedOption.classList.add('is-focused');
        state.trigger.setAttribute('aria-activedescendant', focusedOption.id);
        if (state.select.classList.contains('is-open')) {
            focusedOption.scrollIntoView({ block: 'nearest' });
        }
    }

    selectOption(state, option) {
        if (!option) return;

        state.nativeSelect.value = option.dataset.value;
        state.nativeSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
        this.closeSelect(state);
        state.trigger.focus();
    }

    syncFromNative(state) {
        const selectedOption = state.options.find((option) => option.dataset.value === state.nativeSelect.value);

        state.options.forEach((option) => {
            option.setAttribute('aria-selected', selectedOption === option ? 'true' : 'false');
        });

        if (selectedOption) {
            state.valueLabel.textContent = selectedOption.textContent.trim();
            state.select.classList.add('has-value');
            this.setFocusedOption(state, state.options.indexOf(selectedOption));
        } else {
            state.valueLabel.textContent = state.placeholder;
            state.select.classList.remove('has-value');
            this.setFocusedOption(state, 0);
        }
    }
}

class ContactSystem {
    constructor() {
        this.form = document.querySelector('.contact-form');
        this.submitBtn = this.form ? this.form.querySelector('button[type="submit"]') : null;
        this.honeypot = document.getElementById('tk_hp_field');
        this.apiUrl = "https://api.teknoify.com/submitContactForm";
        if (this.form) this.bindEvents();
    }

    bindEvents() {
        this.form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (this.honeypot && this.honeypot.value) {
                this.banAndLogBot();
                return;
            }
            const lastSuccess = localStorage.getItem('tk_last_success');
            if (lastSuccess && (Date.now() - lastSuccess < 60000)) {
                if (typeof showToast === "function") showToast("Uyarı", "Lütfen bir dakika bekleyip tekrar deneyin.", "error");
                return;
            }
            if (this.validateInput()) {
                this.sendToIP();
            }
        });
    }

    validateInput() {
        const contactVal = document.getElementById('contact_info').value.trim();
        const serviceSelect = document.getElementById('service_type');
        const customSelect = document.querySelector('[data-custom-select]');
        const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactVal);
        const isPhone = contactVal.replace(/\D/g, '').length >= 10;

        if (!isEmail && !isPhone) {
            if (typeof showToast === "function") showToast("Hata", "Geçerli bir E-posta veya Telefon giriniz.", "error");
            return false;
        }

        if (!serviceSelect || !serviceSelect.value) {
            if (customSelect) customSelect.classList.add('has-error');
            if (typeof showToast === "function") showToast("Eksik Bilgi", "Lütfen ilgilendiğiniz hizmeti seçin.", "error");
            return false;
        }

        if (customSelect) customSelect.classList.remove('has-error');
        return true;
    }

    async banAndLogBot() {
        // Honeypot filled: silently drop the submission (no persistent client-side lockout).
        this.form.reset();
    }

    async sendToIP() {
        if (!this.submitBtn) return;
        const origHtml = this.submitBtn.innerHTML;
        this.submitBtn.innerHTML = '<svg class="icon icon-spin" viewBox="0 0 512 512" aria-hidden="true" focusable="false"><use href="/images/icons.svg?v=icons-1#circle-notch"></use></svg> Gönderiliyor...';
        this.submitBtn.disabled = true;
        try {
            const payload = {
                fullname: document.getElementById('fullname').value.trim(),
                contact_info: document.getElementById('contact_info').value.trim(),
                service_type: document.getElementById('service_type').value,
                message: document.getElementById('message').value.trim(),
                visitor_id: "Web_Client"
            };
            const response = await fetch(this.apiUrl, {
                method: 'POST',
                mode: 'cors',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: JSON.stringify(payload)
            });
            const result = await response.json().catch(() => ({ error: "Sunucudan geçersiz yanıt alındı." }));
            if (response.ok && result.success) {
                localStorage.setItem('tk_last_success', Date.now());
                if (typeof showToast === "function") showToast("Başarılı", "Mesajınız güvenli katmanlardan geçerek iletildi.", "success");
                this.form.reset();
            } else {
                throw new Error(result.error || "İşlem reddedildi.");
            }
        } catch (err) {
            if (typeof showToast === "function") showToast("Sistem Mesajı", err.message || "Bağlantı hatası oluştu.", "error");
        } finally {
            setTimeout(() => {
                this.submitBtn.innerHTML = origHtml;
                this.submitBtn.disabled = false;
            }, 1500);
        }
    }
}

class UISystem {
    constructor() {
        this.header = document.getElementById('header');
        this.hamburger = document.querySelector('.hamburger');
        this.navMenu = document.querySelector('.nav-menu');
        this.navLinks = document.querySelectorAll('.nav-link');
        this.bindEvents();
    }

    bindEvents() {
        window.addEventListener('scroll', () => {
            if (!this.header) return;
            window.scrollY > 50 ? this.header.classList.add('scrolled') : this.header.classList.remove('scrolled');
        }, { passive: true });
        if (this.hamburger) {
            this.hamburger.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleMenu();
            });
        }
        this.navLinks.forEach(link => {
            link.addEventListener('click', () => {
                if (this.navMenu && this.navMenu.classList.contains('active')) this.toggleMenu();
            });
        });
        document.addEventListener('click', (e) => {
            if (this.navMenu && this.navMenu.classList.contains('active')) {
                if (!this.navMenu.contains(e.target) && !this.hamburger.contains(e.target)) this.toggleMenu();
            }
        });
    }

    toggleMenu() {
        if (this.hamburger && this.navMenu) {
            const open = this.hamburger.classList.toggle('active');
            this.navMenu.classList.toggle('active', open);
            this.hamburger.setAttribute('aria-expanded', String(open));
            this.hamburger.setAttribute('aria-label', open ? 'Menüyü kapat' : 'Menüyü aç');
        }
    }
}
