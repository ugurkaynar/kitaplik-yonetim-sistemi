// IP başına sabit pencereli, bellekte tutulan basit istek sınırı
function istekSiniri({ limit, pencereMs }) {
    const kayitlar = new Map();

    setInterval(() => {
        const simdi = Date.now();
        for (const [ip, kayit] of kayitlar) {
            if (kayit.bitis <= simdi) kayitlar.delete(ip);
        }
    }, pencereMs).unref();

    return (req, res, next) => {
        const simdi = Date.now();
        let kayit = kayitlar.get(req.ip);
        if (!kayit || kayit.bitis <= simdi) {
            kayit = { adet: 0, bitis: simdi + pencereMs };
            kayitlar.set(req.ip, kayit);
        }

        if (kayit.adet >= limit) {
            res.setHeader('Retry-After', Math.ceil((kayit.bitis - simdi) / 1000));
            return res.status(429).render('404', {
                currentPage: '',
                title: '429 - Çok Fazla Deneme',
                statusCode: 429
            });
        }

        kayit.adet += 1;
        req.sinirGeriAl = () => { kayit.adet -= 1; };
        return next();
    };
}

module.exports = istekSiniri;
