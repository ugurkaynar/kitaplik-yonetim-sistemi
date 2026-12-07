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
    // Kitap adı için öneri listesi: seçilen kitap yazar, yıl ve türü doldurur
    document.querySelectorAll('[data-oneri]').forEach(function (alan) {
        const form = alan.closest('form');
        const girdi = alan.querySelector('[role="combobox"]');
        const liste = alan.querySelector('[role="listbox"]');
        const ipucu = alan.querySelector('.field__hint');
        const ilkIpucu = ipucu.textContent;
        let sonuclar = [];
        let secili = -1;
        let zamanlayici;
        let istek;

        function kapat() {
            liste.hidden = true;
            secili = -1;
            girdi.setAttribute('aria-expanded', 'false');
            girdi.removeAttribute('aria-activedescendant');
        }

        function isaretle(sira) {
            secili = sira;
            Array.from(liste.children).forEach(function (li, i) {
                li.setAttribute('aria-selected', String(i === sira));
            });
            const li = liste.children[sira];
            if (!li) return;
            girdi.setAttribute('aria-activedescendant', li.id);
            li.scrollIntoView({ block: 'nearest' });
        }

        function sec(kitap) {
            girdi.value = kitap.ad;
            form.elements.yazar.value = kitap.yazar;
            form.elements.yayinYili.value = kitap.yil || '';
            form.querySelectorAll('input[name="tur"]').forEach(function (radyo) {
                radyo.checked = radyo.value === kitap.tur;
            });

            const eksik = [];
            if (!kitap.yil) eksik.push('yayın yılını');
            if (!kitap.tur) eksik.push('türü');
            if (eksik.length) {
                ipucu.textContent = 'Bilgiler dolduruldu. Lütfen ' + eksik.join(' ve ') + ' siz girin.';
            } else if (kitap.kaynak === 'acik') {
                ipucu.textContent = 'Bilgiler Open Library’den geldi; kaydetmeden önce yılı ve türü kontrol edin.';
            } else {
                ipucu.textContent = 'Bilgiler dolduruldu; kontrol edip kaydedebilirsiniz.';
            }
            kapat();
        }

        function ciz() {
            liste.textContent = '';
            sonuclar.forEach(function (kitap, i) {
                const li = document.createElement('li');
                li.id = 'oneri-' + i;
                li.className = 'oneri__satir';
                li.setAttribute('role', 'option');
                li.setAttribute('aria-selected', 'false');

                const ad = document.createElement('span');
                ad.className = 'oneri__ad';
                ad.textContent = kitap.ad;

                const bilgi = document.createElement('span');
                bilgi.className = 'oneri__bilgi';
                bilgi.textContent = [kitap.yazar, kitap.yil, kitap.tur].filter(Boolean).join(' · ');

                li.append(ad, bilgi);
                // mousedown: girdi odağını kaybetmeden seçim yapılsın
                li.addEventListener('mousedown', function (event) { event.preventDefault(); });
                li.addEventListener('click', function () { sec(kitap); });
                liste.append(li);
            });
            liste.hidden = sonuclar.length === 0;
            girdi.setAttribute('aria-expanded', String(!liste.hidden));
            secili = -1;
            girdi.removeAttribute('aria-activedescendant');
        }

        async function getir(sorgu, kaynak, sinyal) {
            const adres = '/api/kitap-ara?' + new URLSearchParams({ q: sorgu, kaynak: kaynak });
            const yanit = await fetch(adres, { signal: sinyal });
            return yanit.ok ? (await yanit.json()).sonuclar : [];
        }

        async function ara(sorgu) {
            istek = new AbortController();
            const sinyal = istek.signal;
            try {
                sonuclar = await getir(sorgu, 'katalog', sinyal);
                ciz();
                if (sonuclar.length >= 3 || sorgu.length < 4) {
                    ipucu.textContent = sonuclar.length ? sonuclar.length + ' öneri bulundu.' : ilkIpucu;
                    return;
                }

                // Katalogda az sonuç varsa internetten tamamla
                ipucu.textContent = 'İnternette aranıyor…';
                const ekler = await getir(sorgu, 'acik', sinyal);
                const adlar = new Set(sonuclar.map(function (k) { return k.ad.toLocaleLowerCase('tr'); }));
                sonuclar = sonuclar.concat(ekler.filter(function (k) {
                    return !adlar.has(k.ad.toLocaleLowerCase('tr'));
                })).slice(0, 6);
                ciz();
                ipucu.textContent = sonuclar.length
                    ? sonuclar.length + ' öneri bulundu.'
                    : 'Öneri bulunamadı; bilgileri elle girebilirsiniz.';
            } catch (hata) {
                if (hata.name !== 'AbortError') ipucu.textContent = ilkIpucu;
            }
        }

        function vazgec() {
            clearTimeout(zamanlayici);
            if (istek) istek.abort();
        }

        girdi.addEventListener('input', function () {
            vazgec();
            const sorgu = girdi.value.trim();
            if (sorgu.length < 2) {
                sonuclar = [];
                ciz();
                ipucu.textContent = ilkIpucu;
                return;
            }
            zamanlayici = setTimeout(function () { ara(sorgu); }, 250);
        });

        girdi.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                vazgec();
                kapat();
                return;
            }
            if (liste.hidden) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const adim = event.key === 'ArrowDown' ? 1 : -1;
                const baslangic = secili === -1 && adim === -1 ? 0 : secili;
                isaretle((baslangic + adim + sonuclar.length) % sonuclar.length);
            } else if (event.key === 'Enter' && secili >= 0) {
                event.preventDefault();
                sec(sonuclar[secili]);
            }
        });

        girdi.addEventListener('blur', function () {
            vazgec();
            kapat();
        });
    });
})();
