// Her kullanıcının kitaplığı yalnızca kendisine görünür ve yalnızca kendisi değiştirebilir.
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');

const dbPath = path.join(os.tmpdir(), `kitaplik-sahiplik-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = dbPath;
process.env.SESSION_SECRET = 'test-oturum-anahtari';

const app = require('../app');
const db = require('../db');
const demoVerisiYukle = require('../seed');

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

function ziyaretci() {
    let cookie = '';
    async function istek(url, form) {
        const res = await fetch(base + url, {
            method: form ? 'POST' : 'GET',
            headers: cookie ? { cookie } : {},
            body: form ? new URLSearchParams(form) : undefined,
            redirect: 'manual'
        });
        const set = res.headers.getSetCookie();
        if (set.length) cookie = set[0].split(';')[0];
        return { status: res.status, location: res.headers.get('location'), body: await res.text() };
    }
    istek.token = async () => (await istek('/contact')).body.match(/name="_csrf" value="([a-f0-9]+)"/)[1];
    return istek;
}

async function uye(ad, sifre = 'gizli123') {
    const istek = ziyaretci();
    const token = await istek.token();
    await istek('/register', { _csrf: token, kullaniciAdi: ad, sifre });
    const giris = await istek('/login', { _csrf: token, kullaniciAdi: ad, sifre });
    assert.equal(giris.location, '/', `${ad} giriş yapamadı`);
    istek.csrf = await istek.token();
    return istek;
}

const kitapBul = (ad) => db.prepare('SELECT * FROM books WHERE ad = ?').get(ad);

test('kitaplar kullanıcıya özeldir', async (t) => {
    const ayse = await uye('ayse');
    const mehmet = await uye('mehmet');

    const ekle = await ayse('/add-book', {
        _csrf: ayse.csrf, ad: 'Tutunamayanlar', yazar: 'Oğuz Atay', tur: 'Roman', yayinYili: '1972'
    });
    assert.match(ekle.location, /success=added/);
    const kitap = kitapBul('Tutunamayanlar');
    assert.equal(kitap.user_id, db.prepare('SELECT id FROM users WHERE kullanici_adi = ?').get('ayse').id);

    await t.test('sahibi kitabı listesinde ve rafında görür', async () => {
        assert.match((await ayse('/books')).body, /Tutunamayanlar/);
        const ana = await ayse('/');
        assert.match(ana.body, /<strong>1<\/strong> kitap/);
        assert.match(ana.body, /aria-label="Tutunamayanlar, Oğuz Atay/);
    });

    await t.test('başka kullanıcı listede, aramada ve rafta görmez', async () => {
        const liste = await mehmet('/books');
        assert.doesNotMatch(liste.body, /Tutunamayanlar/);
        assert.match(liste.body, /Rafınız henüz boş/);
        assert.doesNotMatch((await mehmet('/books?search=Tutunamayanlar')).body, /Oğuz Atay/);
        const ana = await mehmet('/');
        assert.match(ana.body, /<strong>0<\/strong> kitap/);
        assert.doesNotMatch(ana.body, /Tutunamayanlar/);
    });

    await t.test('başka kullanıcı düzenleme sayfasını açamaz', async () => {
        const sonuc = await mehmet(`/edit/${kitap.id}`);
        assert.equal(sonuc.status, 302);
        assert.equal(sonuc.location, '/books');
    });

    await t.test('başka kullanıcı kitabı değiştiremez', async () => {
        await mehmet(`/edit/${kitap.id}`, {
            _csrf: mehmet.csrf, ad: 'Ele Geçirildi', yazar: 'Kötü Niyet', tur: 'Diğer', yayinYili: '2000'
        });
        assert.equal(kitapBul('Tutunamayanlar').yazar, 'Oğuz Atay');
        assert.equal(kitapBul('Ele Geçirildi'), undefined);
    });

    await t.test('başka kullanıcı kitabı silemez', async () => {
        await mehmet(`/delete/${kitap.id}`, { _csrf: mehmet.csrf });
        assert.ok(kitapBul('Tutunamayanlar'));
    });

    await t.test('sahibi kendi kitabını silebilir', async () => {
        await ayse(`/delete/${kitap.id}`, { _csrf: ayse.csrf });
        assert.equal(kitapBul('Tutunamayanlar'), undefined);
    });
});

test('misafir kitaplık sayfası yerine girişe yönlenir, ana sayfada kitap görmez', async () => {
    demoVerisiYukle();
    const misafir = ziyaretci();

    const liste = await misafir('/books');
    assert.equal(liste.status, 302);
    assert.match(liste.location, /^\/login\?.*error=auth/);

    const ana = await misafir('/');
    assert.match(ana.body, /Kendi rafınızı kurun/);
    assert.doesNotMatch(ana.body, /Dune|Nutuk/);
    assert.doesNotMatch(ana.body, /<\/strong> kitap/);
});

test('demo kitapları yalnızca demo hesabına aittir, yeni üye boş başlar', async () => {
    demoVerisiYukle();
    const demoId = db.prepare('SELECT id FROM users WHERE kullanici_adi = ?').get('demo').id;
    const sahipler = db.prepare('SELECT DISTINCT user_id FROM books').all().map((r) => r.user_id);
    assert.deepEqual(sahipler, [demoId]);

    const yeni = await uye('yeniokur');
    assert.match((await yeni('/')).body, /<strong>0<\/strong> kitap/);

    const demo = await uye('demo', 'demo1234');
    const demoListe = await demo('/books');
    assert.match(demoListe.body, /Dune/);
    assert.match(demoListe.body, /Rafınızda 6 kitap var/);
});
