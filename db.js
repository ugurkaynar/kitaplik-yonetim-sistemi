// SQLite veritabanı bağlantısı ve şema yönetimi
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

// Vercel'de proje klasörü salt okunurdur; yalnızca geçici dizine yazılabilir.
// Bu dosya sunucu örneği yeniden başlayınca sıfırlanır.
const varsayilanYol = process.env.VERCEL
    ? path.join(os.tmpdir(), 'kitaplik.db')
    : path.join(__dirname, 'data', 'kitaplik.db');

const DB_PATH = process.env.DB_PATH
    ? path.resolve(process.env.DB_PATH)
    : varsayilanYol;

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

// Eski şemada kitaplar kimseye bağlı değildi. Sahipsiz kitapları bir kullanıcıya
// atamanın doğru yolu olmadığından eski tablo silinmez, yedek olarak adı değiştirilir
// ve yeni tablo kurulur (demo verisi açılışta yeniden yüklenir).
const kitapSutunlari = db.prepare("SELECT name FROM pragma_table_info('books')").all().map((s) => s.name);
if (kitapSutunlari.length > 0 && !kitapSutunlari.includes('user_id')) {
    // Dizinler tabloyla birlikte taşınır; yeni tabloda aynı adlarla kurulabilsin diye kaldırılır
    db.exec('DROP INDEX IF EXISTS idx_books_ad; DROP INDEX IF EXISTS idx_books_yazar;');
    db.exec(`ALTER TABLE books RENAME TO books_eski_${Date.now()}`);
}

db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        kullanici_adi TEXT NOT NULL UNIQUE,
        sifre_hash    TEXT NOT NULL,
        created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS books (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ad         TEXT    NOT NULL,
        yazar      TEXT    NOT NULL,
        tur        TEXT    NOT NULL,
        yayin_yili INTEGER NOT NULL,
        created_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        ad         TEXT NOT NULL,
        soyad      TEXT NOT NULL,
        mesaj      TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_books_user  ON books(user_id, id);
    CREATE INDEX IF NOT EXISTS idx_books_ad    ON books(ad);
    CREATE INDEX IF NOT EXISTS idx_books_yazar ON books(yazar);
`);

module.exports = db;
