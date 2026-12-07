const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');

const dbPath = path.join(os.tmpdir(), `kitaplik-duzeltme-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = dbPath;
process.env.SESSION_SECRET = 'test-oturum-anahtari';

const app = require('../app');
const db = require('../db');

let server;
let base;

test.before(async () => {
    await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    db.close();
    for (const ek of ['', '-wal', '-shm']) {
        fs.rmSync(dbPath + ek, { force: true });
    }
});

// Her ziyaretçi kendi çerezini taşır
function ziyaretci() {
    let cookie = '';
    async function istek(url, { form, raw, type } = {}) {
        const headers = cookie ? { cookie } : {};
        let body = form ? new URLSearchParams(form) : raw;
        if (raw !== undefined) headers['content-type'] = type;
        const res = await fetch(base + url, {
            method: body === undefined ? 'GET' : 'POST',
            headers,
            body,
            redirect: 'manual'
        });
        const set = res.headers.getSetCookie();
        if (set.length) cookie = set[0].split(';')[0];
        return {
            status: res.status,
            location: res.headers.get('location'),
            retryAfter: res.headers.get('retry-after'),
            body: await res.text()
        };
    }
    istek.token = async () => (await istek('/login')).body.match(/name="_csrf" value="([a-f0-9]+)"/)[1];
    return istek;
}

const oturumSayisi = () => db.prepare('SELECT COUNT(*) AS adet FROM sessions').get().adet;

// Kayıt olup giriş yapmış bir ziyaretçi ve kullanıcı kimliğini döndürür
async function uye(ad) {
    const istek = ziyaretci();
    const token = await istek.token();
    await istek('/register', { form: { _csrf: token, kullaniciAdi: ad, sifre: 'gizli123' } });
    const giris = await istek('/login', { form: { _csrf: token, kullaniciAdi: ad, sifre: 'gizli123' } });
    assert.equal(giris.location, '/');
    const { id } = db.prepare('SELECT id FROM users WHERE kullanici_adi = ?').get(ad);
    return { istek, id };
}

function kitapEkle(kullaniciId, ad, yazar) {
    db.prepare('INSERT INTO books (user_id, ad, yazar, tur, yayin_yili) VALUES (?, ?, ?, ?, ?)')
        .run(kullaniciId, ad, yazar, 'Roman', 1950);
}

test('formsuz sayfaları gezen misafir için oturum satırı açılmaz', async () => {
    const once = oturumSayisi();
    for (const url of ['/', '/books', '/olmayan-sayfa']) {
        await ziyaretci()(url);
    }
    assert.equal(oturumSayisi(), once);
});

test('arama I, ı, İ ve i harflerini ayırmaz', async () => {
    const { istek, id } = await uye('okur');
    kitapEkle(id, 'I, Robot', 'Isaac Asimov');
    kitapEkle(id, 'İnce Memed', 'Yaşar Kemal');
    for (const terim of ['isaac', 'ISAAC', 'ısaac']) {
        const sonuc = await istek('/books?search=' + encodeURIComponent(terim));
        assert.match(sonuc.body, /Isaac Asimov/, terim);
    }
    const ince = await istek('/books?search=ince');
    assert.match(ince.body, /İnce Memed/);
});

test('büyük I ile kayıt olan küçük i ile giriş yapabilir, benzer ad alınamaz', async () => {
    const istek = ziyaretci();
    const token = await istek.token();
    await istek('/register', { form: { _csrf: token, kullaniciAdi: 'IRMAK', sifre: 'gizli123' } });

    const benzer = await istek('/register', { form: { _csrf: token, kullaniciAdi: 'irmak', sifre: 'baska123' } });
    assert.match(benzer.location, /error=exists/);

    const giris = await istek('/login', { form: { _csrf: token, kullaniciAdi: 'irmak', sifre: 'gizli123' } });
    assert.equal(giris.location, '/');
});

test('hatalı istek gövdesi 500 değil 400 / 413 döner', async () => {
    const istek = ziyaretci();
    const bozuk = await istek('/contact', { raw: '{bozuk', type: 'application/json' });
    assert.equal(bozuk.status, 400);

    const buyuk = await istek('/contact', {
        raw: 'mesaj=' + 'a'.repeat(110000),
        type: 'application/x-www-form-urlencoded'
    });
    assert.equal(buyuk.status, 413);
});

test('art arda hatalı girişler 429 ile durdurulur, başarılı girişler sayılmaz', async () => {
    const kayit = ziyaretci();
    await kayit('/register', { form: { _csrf: await kayit.token(), kullaniciAdi: 'sinir', sifre: 'gizli123' } });

    for (let i = 0; i < 12; i++) {
        const istek = ziyaretci();
        const sonuc = await istek('/login', { form: { _csrf: await istek.token(), kullaniciAdi: 'sinir', sifre: 'gizli123' } });
        assert.equal(sonuc.status, 302);
    }

    const istek = ziyaretci();
    const token = await istek.token();
    const dene = () => istek('/login', { form: { _csrf: token, kullaniciAdi: 'sinir', sifre: 'yanlis' } });
    for (let i = 0; i < 10; i++) {
        assert.equal((await dene()).status, 302);
    }
    const engel = await dene();
    assert.equal(engel.status, 429);
    assert.ok(Number(engel.retryAfter) > 0);
});

test('iletişim formu art arda gönderimi sınırlar', async () => {
    const istek = ziyaretci();
    const token = await istek.token();
    const gonder = () => istek('/contact', {
        form: { _csrf: token, ad: 'Ayşe', soyad: 'Yılmaz', mesaj: 'Deneme mesajı gönderiyorum.' }
    });
    for (let i = 0; i < 5; i++) {
        assert.equal((await gonder()).status, 302);
    }
    assert.equal((await gonder()).status, 429);
});
