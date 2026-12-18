// Kitap önerileri: önce yerleşik katalog, bulunamazsa Open Library (openlibrary.org)
const { KITAPLAR } = require('./katalog');

const SONUC_SINIRI = 6;
const ONBELLEK_SINIRI = 200;
const ZAMAN_ASIMI_MS = 3500;

// "Küçük", "KUCUK" ve "küçük" aynı sayılır; noktalama boşluğa döner
function sadelestir(metin) {
    return String(metin)
        .toLocaleLowerCase('tr')
        .replace(/ı/g, 'i')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

const DIZIN = KITAPLAR.map(([ad, yazar, tur, yil]) => ({
    kitap: { ad, yazar, tur, yil, kaynak: 'katalog' },
    ad: sadelestir(ad),
    hepsi: sadelestir(`${ad} ${yazar}`).split(' ')
}));

// Yazılan her kelime, ad ya da yazardaki bir kelimenin başıyla eşleşmeli
function eslesir(kelimeler, kitapKelimeleri) {
    return kelimeler.every((kelime) => kitapKelimeleri.some((h) => h.startsWith(kelime)));
}

function katalogdaAra(sorgu) {
    const aranan = sadelestir(sorgu);
    if (aranan.length < 2) return [];
    const kelimeler = aranan.split(' ');

    return DIZIN
        .filter((k) => eslesir(kelimeler, k.hepsi))
        .map((k) => ({ k, puan: k.ad.startsWith(aranan) ? 0 : ` ${k.ad}`.includes(` ${aranan}`) ? 1 : 2 }))
        .sort((a, b) => a.puan - b.puan || a.k.ad.localeCompare(b.k.ad, 'tr'))
        .slice(0, SONUC_SINIRI)
        .map(({ k }) => k.kitap);
}

const KONU_TURLERI = [
    [/science fiction/, 'Bilim Kurgu'],
    [/fantasy/, 'Fantastik'],
    [/juvenile|children/, 'Çocuk Kitabı'],
    [/self[- ]help|self-actualization/, 'Kişisel Gelişim'],
    [/fiction|roman/, 'Roman'],
    [/biograph/, 'Biyografi'],
    [/philosoph|felsefe/, 'Felsefe'],
    [/history|tarih/, 'Tarih']
];

// Emin olunamazsa boş döner; tür seçimi kullanıcıya kalır
function turTahmini(konular) {
    const metin = (konular || []).join(' | ').toLowerCase();
    const eslesen = KONU_TURLERI.find(([desen]) => desen.test(metin));
    return eslesen ? eslesen[1] : '';
}

// Open Library eş anlamlı ve kök eşleşmeleriyle alakasız kitaplar da döndürebilir;
// yalnızca yazılan kelimelerle gerçekten başlayan ad ya da yazarlar alınır
function acikKutuphaneSonuclari(veri, aranan) {
    const kelimeler = sadelestir(aranan).split(' ');
    const ustYil = new Date().getFullYear() + 1;
    const gorulen = new Set();
    const sonuc = [];

    for (const belge of veri?.docs ?? []) {
        const ad = String(belge.title ?? '').trim().slice(0, 200);
        const yazar = String(belge.author_name?.[0] ?? '').trim().slice(0, 100);
        if (ad.length < 2 || yazar.length < 2) continue;
        if (!eslesir(kelimeler, sadelestir(`${ad} ${yazar}`).split(' '))) continue;

        // Aynı eserin farklı baskıları tek satır olsun
        const anahtar = sadelestir(ad);
        if (gorulen.has(anahtar)) continue;
        gorulen.add(anahtar);

        const yil = belge.first_publish_year;
        sonuc.push({
            ad,
            yazar,
            tur: turTahmini(belge.subject),
            yil: Number.isInteger(yil) && yil >= 1000 && yil <= ustYil ? yil : null,
            kaynak: 'acik'
        });
        if (sonuc.length === SONUC_SINIRI) break;
    }
    return sonuc;
}

const onbellek = new Map();

// Hatalı yanıtta null döner (önbelleğe alınmaz)
async function openLibraryIstegi(q, aranan, getir) {
    const adres = new URL('https://openlibrary.org/search.json');
    adres.searchParams.set('q', q);
    adres.searchParams.set('limit', '20');
    adres.searchParams.set('fields', 'title,author_name,first_publish_year,subject');

    const yanit = await getir(adres, {
        headers: { 'User-Agent': 'Kitaplik/1.0' },
        signal: AbortSignal.timeout(ZAMAN_ASIMI_MS)
    });
    return yanit.ok ? acikKutuphaneSonuclari(await yanit.json(), aranan) : null;
}

// Hata ya da zaman aşımında boş liste döner: öneri gelmemesi formu engellememeli
async function acikKutuphanedeAra(sorgu, getir = fetch) {
    const kelimeler = String(sorgu).toLocaleLowerCase('tr').match(/[\p{L}\p{N}]+/gu) ?? [];
    const aranan = kelimeler.join(' ');
    if (aranan.length < 3) return [];
    if (onbellek.has(aranan)) return onbellek.get(aranan);

    try {
        // Yarım kelime için önek araması; tam yazılmış kelimede önek boş dönebildiği için ikinci deneme
        let sonuc = await openLibraryIstegi(`title:(${aranan}*)`, aranan, getir);
        if (sonuc && sonuc.length === 0) sonuc = await openLibraryIstegi(`title:(${aranan})`, aranan, getir);
        if (!sonuc) return [];

        if (onbellek.size >= ONBELLEK_SINIRI) onbellek.delete(onbellek.keys().next().value);
        onbellek.set(aranan, sonuc);
        return sonuc;
    } catch (err) {
        console.error('Open Library araması başarısız:', err.message);
        return [];
    }
}

module.exports = { sadelestir, katalogdaAra, acikKutuphanedeAra };
