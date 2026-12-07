// Demo hesabını ve bu hesabın örnek kitaplarını oluşturur (idempotent: mevcut veriyi asla bozmaz).
// - Doğrudan çalıştırma: npm run seed
// - app.js başlangıcında otomatik çağrılır (deploy platformları için)
// Örnek kitaplar yalnızca demo hesabına aittir; diğer kullanıcılar boş bir kitaplıkla başlar.
const bcrypt = require('bcryptjs');
const db = require('./db');

const KITAPLAR = [
    ['Suç ve Ceza', 'Fyodor Dostoyevski', 'Roman', 1866],
    ['Küçük Prens', 'Antoine de Saint-Exupéry', 'Çocuk Kitabı', 1943],
    ['Dune', 'Frank Herbert', 'Bilim Kurgu', 1965],
    ['Nutuk', 'Mustafa Kemal Atatürk', 'Tarih', 1927],
    ['Simyacı', 'Paulo Coelho', 'Roman', 1988],
    ['Yabancı', 'Albert Camus', 'Felsefe', 1942]
];

function demoVerisiYukle() {
    let demo = db.prepare('SELECT id FROM users WHERE kullanici_adi = ?').get('demo');

    if (!demo) {
        const sifreHash = bcrypt.hashSync('demo1234', 10);
        const sonuc = db.prepare('INSERT INTO users (kullanici_adi, sifre_hash) VALUES (?, ?)').run('demo', sifreHash);
        demo = { id: Number(sonuc.lastInsertRowid) };
        console.log('Demo kullanıcı eklendi → kullanıcı adı: demo / şifre: demo1234');
    }

    const mevcutKitap = db.prepare('SELECT COUNT(*) AS adet FROM books WHERE user_id = ?').get(demo.id).adet;

    if (mevcutKitap === 0) {
        const ekle = db.prepare('INSERT INTO books (user_id, ad, yazar, tur, yayin_yili) VALUES (?, ?, ?, ?, ?)');
        const islem = db.transaction(() => {
            KITAPLAR.forEach((k) => ekle.run(demo.id, ...k));
        });
        islem();
        console.log(`${KITAPLAR.length} örnek kitap demo hesabına eklendi.`);
    }
}

if (require.main === module) {
    demoVerisiYukle();
    console.log('İşlem tamam.');
}

module.exports = demoVerisiYukle;
