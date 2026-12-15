/**
 * LİDERLİK TABLOSU VE PROFİL
 * İstek (POST /api/liderlik):
 *   { action: "liste" }                                   -> XP sıralaması (giriş şart)
 *   { action: "profil" }                                  -> kendi profilin + envanter
 *   { action: "vitrin", vitrin_karti, secili_unvan }      -> vitrin ve unvan seç ("" = boşalt)
 * Hepsinde kullanici_id ve jeton gerekir.
 */
const {
  oku, satirYaz, kullaniciDogrula, sayi, yanit, sarmala, kullaniciOzeti,
} = require('./lib/sheets');

exports.handler = sarmala(async (g) => {
  const oturum = await kullaniciDogrula(g.kullanici_id, g.jeton);
  if (!oturum) return yanit(401, { hata: 'Oturum geçersiz. Tekrar giriş yap.' });
  const { kullanici, basliklar } = oturum;

  const { satirlar: havuz } = await oku('Kasa_Havuzu');
  const esyaBul = (id) => havuz.find((e) => String(e.esya_id) === String(id));

  // ----- LİDERLİK TABLOSU -----
  if (g.action === 'liste') {
    const { satirlar: herkes } = await oku('Kullanicilar');
    const liste = herkes
      .filter((k) => k.kullanici_id !== '')
      .sort((a, b) => sayi(b.xp) - sayi(a.xp))
      .slice(0, 50)
      .map((k, i) => {
        const kart = k.vitrin_karti ? esyaBul(k.vitrin_karti) : null;
        const unvan = k.secili_unvan ? esyaBul(k.secili_unvan) : null;
        return {
          sira: i + 1,
          kullanici_adi: k.kullanici_adi,
          xp: sayi(k.xp),
          gunluk_seri: sayi(k.gunluk_seri),
          ben: String(k.kullanici_id) === String(kullanici.kullanici_id),
          vitrin_karti: kart
            ? { esya_adi: kart.esya_adi, nadirlik: kart.nadirlik, gorsel_url: kart.gorsel_url || '' }
            : null,
          unvan: unvan ? { esya_adi: unvan.esya_adi, nadirlik: unvan.nadirlik } : null,
        };
      });
    return yanit(200, { liste });
  }

  // ----- PROFİL + ENVANTER -----
  if (g.action === 'profil') {
    const { satirlar: env } = await oku('Envanter');
    const envanter = env
      .filter((s) => String(s.kullanici_id) === String(kullanici.kullanici_id) && sayi(s.adet) > 0)
      .map((s) => {
        const e = esyaBul(s.esya_id);
        return e && {
          esya_id: e.esya_id,
          esya_adi: e.esya_adi,
          tur: e.tur,
          nadirlik: e.nadirlik,
          gorsel_url: e.gorsel_url || '',
          adet: sayi(s.adet),
        };
      })
      .filter(Boolean);
    return yanit(200, { kullanici: kullaniciOzeti(kullanici), envanter });
  }

  // ----- VİTRİN / UNVAN SEÇİMİ -----
  if (g.action === 'vitrin') {
    const { satirlar: env } = await oku('Envanter');
    const sahip = (id) =>
      env.some(
        (s) => String(s.kullanici_id) === String(kullanici.kullanici_id) &&
               String(s.esya_id) === String(id) && sayi(s.adet) > 0
      );

    const kartId = String(g.vitrin_karti || '');
    const unvanId = String(g.secili_unvan || '');

    if (kartId) {
      const e = esyaBul(kartId);
      if (!e || e.tur !== 'Kart' || !sahip(kartId)) {
        return yanit(400, { hata: 'Bu kart envanterinde yok.' });
      }
    }
    if (unvanId) {
      const e = esyaBul(unvanId);
      if (!e || e.tur !== 'Unvan' || !sahip(unvanId)) {
        return yanit(400, { hata: 'Bu unvan envanterinde yok.' });
      }
    }

    kullanici.vitrin_karti = kartId;
    kullanici.secili_unvan = unvanId;
    await satirYaz('Kullanicilar', basliklar, kullanici);
    return yanit(200, { kullanici: kullaniciOzeti(kullanici) });
  }

  return yanit(400, { hata: 'Bilinmeyen işlem.' });
});
