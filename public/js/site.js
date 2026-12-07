// Küçük etkileşimler: mobil menü, form doğrulama, silme onayı, bildirim kapatma
(function () {
    'use strict';

    const header = document.querySelector('[data-header]');
    const toggle = document.querySelector('[data-menu-toggle]');

    if (header && toggle) {
        const kapat = function () {
            header.removeAttribute('data-open');
            toggle.setAttribute('aria-expanded', 'false');
        };

        toggle.addEventListener('click', function () {
            const acik = header.toggleAttribute('data-open');
            toggle.setAttribute('aria-expanded', String(acik));
        });

        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape' && header.hasAttribute('data-open')) {
                kapat();
                toggle.focus();
            }
        });

        window.matchMedia('(min-width: 901px)').addEventListener('change', kapat);
    }

    document.querySelectorAll('form[data-validate]').forEach(function (form) {
        form.addEventListener('submit', function (event) {
            if (form.checkValidity()) return;
            event.preventDefault();
            form.classList.add('is-validated');
            const ilkHata = form.querySelector('input:invalid, textarea:invalid, select:invalid');
            if (ilkHata) ilkHata.focus();
        });

        form.addEventListener('reset', function () {
            form.classList.remove('is-validated');
        });
    });

    document.querySelectorAll('form[data-confirm]').forEach(function (form) {
        form.addEventListener('submit', function (event) {
            if (!window.confirm(form.dataset.confirm)) event.preventDefault();
        });
    });

    document.querySelectorAll('[data-dismiss]').forEach(function (button) {
        button.addEventListener('click', function () {
            const notice = button.closest('.notice');
            if (notice) notice.remove();
        });
    });
})();
