// Kitapların kullanıcıya bağlanmadığı eski şemadan geçiş
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const Database = require('better-sqlite3');

const dbPath = path.join(os.tmpdir(), `kitaplik-gecis-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = dbPath;

test.after(() => {
    for (const ek of ['', '-wal', '-shm']) fs.rmSync(dbPath + ek, { force: true });
});

test('eski kitaplar silinmez, yedek tabloda kalır; yeni tablo kullanıcıya bağlıdır', () => {
    const eski = new Database(dbPath);
    eski.exec(`
        CREATE TABLE books (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ad TEXT NOT NULL, yazar TEXT NOT NULL, tur TEXT NOT NULL, yayin_yili INTEGER NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX idx_books_ad ON books(ad);
        INSERT INTO books (ad, yazar, tur, yayin_yili) VALUES ('Eski Kitap', 'Eski Yazar', 'Roman', 1950);
    `);
    eski.close();

    const db = require('../db');
    try {
        const tablolar = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'books%'")
            .all().map((t) => t.name);
        const yedek = tablolar.find((ad) => ad.startsWith('books_eski_'));
        assert.ok(yedek, 'yedek tablo yok');
        assert.equal(db.prepare(`SELECT ad FROM ${yedek}`).get().ad, 'Eski Kitap');

        const sutunlar = db.prepare("SELECT name FROM pragma_table_info('books')").all().map((s) => s.name);
        assert.ok(sutunlar.includes('user_id'));
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM books').get().n, 0);

        const dizinler = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'books'")
            .all().map((d) => d.name);
        assert.ok(dizinler.includes('idx_books_ad') && dizinler.includes('idx_books_user'));
    } finally {
        db.close();
    }
});
