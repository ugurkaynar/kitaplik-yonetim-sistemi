// Kitap ekleme formundaki öneriler
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');

const dbPath = path.join(os.tmpdir(), `kitaplik-oneri-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = dbPath;
process.env.SESSION_SECRET = 'test-oturum-anahtari';
process.env.DIS_ARAMA = 'kapali';

const app = require('../app');
const db = require('../db');
const { TURLER, KITAPLAR } = require('../katalog');
const { sadelestir, katalogdaAra, acikKutuphanedeAra } = require('../kitap-arama');

test.after(() => {
    db.close();
    for (const ek of ['', '-wal', '-shm']) fs.rmSync(dbPath + ek, { force: true });
});

test('katalogdaki her kitap formun kurallarına uyar ve tekildir', () => {
    const adlar = new Set();
    for (const [ad, yazar, tur, yil] of KITAPLAR) {
        assert.ok(ad.length >= 2 && ad.length <= 200, ad);
        assert.ok(yazar.length >= 2 && yazar.length <= 100, ad);
        assert.ok(TURLER.includes(tur), ad);
        assert.ok(Number.isInteger(yil) && yil >= 1000 && yil <= new Date().getFullYear(), ad);
        assert.ok(!adlar.has(sadelestir(ad)), `${ad} iki kez yazılmış`);
        adlar.add(sadelestir(ad));
    }
});

test('adın bir kısmı, Türkçe karakter olmadan da kitabı bulur', () => {
    for (const sorgu of ['küç', 'kuc', 'KÜÇÜK PR', 'prens küç']) {
        const kitap = katalogdaAra(sorgu).find((k) => k.ad === 'Küçük Prens');
        assert.deepEqual(kitap && [kitap.yazar, kitap.tur, kitap.yil],
            ['Antoine de Saint-Exupéry', 'Çocuk Kitabı', 1943], sorgu);
    }
    assert.ok(katalogdaAra('dostoyev').some((k) => k.ad === 'Suç ve Ceza'));
    assert.deepEqual(katalogdaAra('k'), []);
    assert.deepEqual(katalogdaAra('zzzzqq'), []);
});

test('Open Library yanıtı forma uygun hale getirilir, hata boş liste olur', async () => {
    const istenenler = [];
    const sahte = async (url) => {
        istenenler.push(url.searchParams.get('q'));
        return {
            ok: true,
            json: async () => ({
                docs: [
                    { title: 'Deneme Kitabı', author_name: ['Bir Yazar'], first_publish_year: 1990, subject: ['Science fiction'] },
                    { title: 'DENEME KİTABI', author_name: ['Bir Yazar'] },
                    { title: 'Yazarsız' },
                    { title: 'Belirsiz', author_name: ['Başka Yazar'], first_publish_year: 12 },
                    { title: 'Alakasız Sonuç', author_name: ['Bir Yazar'], first_publish_year: 2001 }
                ]
            })
        };
    };

    // Yazılan kelimelerle başlamayan sonuçlar elenir, aynı eserin baskıları birleşir
    assert.deepEqual(await acikKutuphanedeAra('deneme kit', sahte), [
        { ad: 'Deneme Kitabı', yazar: 'Bir Yazar', tur: 'Bilim Kurgu', yil: 1990, kaynak: 'acik' }
    ]);
    assert.equal(istenenler.at(-1), 'title:(deneme kit*)');
    // Belirsiz yıl boş bırakılır
    assert.deepEqual(await acikKutuphanedeAra('belirsiz', sahte), [
        { ad: 'Belirsiz', yazar: 'Başka Yazar', tur: '', yil: null, kaynak: 'acik' }
    ]);
    // Kullanıcının yazdığı işaretler sorgu sözdizimine karışmaz
    istenenler.length = 0;
    await acikKutuphanedeAra('deneme) OR *', sahte);
    assert.equal(istenenler[0], 'title:(deneme or*)');

    // Önek araması boş dönerse tam kelimeyle bir kez daha denenir
    const sorgular = [];
    const bos = async (url) => {
        sorgular.push(url.searchParams.get('q'));
        return { ok: true, json: async () => ({ docs: [] }) };
    };
    await acikKutuphanedeAra('tam kelime', bos);
    assert.deepEqual(sorgular, ['title:(tam kelime*)', 'title:(tam kelime)']);

    const kopuk = async () => { throw new Error('ag yok'); };
    assert.deepEqual(await acikKutuphanedeAra('baska sorgu', kopuk), []);
});

test('öneri adresi yalnızca giriş yapana yanıt verir', async (t) => {
    const server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    t.after(() => {
        server.closeAllConnections();
        server.close();
    });
    const base = `http://127.0.0.1:${server.address().port}`;

    const misafir = await fetch(`${base}/api/kitap-ara?q=kuc`);
    assert.equal(misafir.status, 401);

    const sayfa = await fetch(`${base}/login`);
    let cookie = sayfa.headers.getSetCookie()[0].split(';')[0];
    const token = (await sayfa.text()).match(/name="_csrf" value="([a-f0-9]+)"/)[1];
    const gonder = (url) => fetch(base + url, {
        method: 'POST',
        headers: { cookie },
        body: new URLSearchParams({ _csrf: token, kullaniciAdi: 'oneri', sifre: 'gizli123' }),
        redirect: 'manual'
    });
    await gonder('/register');
    cookie = (await gonder('/login')).headers.getSetCookie()[0].split(';')[0];

    const yanit = await fetch(`${base}/api/kitap-ara?q=${encodeURIComponent('küç')}`, { headers: { cookie } });
    assert.equal(yanit.status, 200);
    assert.ok((await yanit.json()).sonuclar.some((k) => k.ad === 'Küçük Prens'));

    const form = await fetch(`${base}/add-book`, { headers: { cookie } });
    assert.match(await form.text(), /role="combobox"/);
});
