/**
 * KASA AÇMA (GACHA)
 * İstek (POST /api/kasa): { kullanici_id, jeton }
 * Cevap: { esya: {...}, kullanici: {...} }
 *
 * Çekiliş tamamen burada yapılır; tarayıcı sadece sonucu gösterir.
 * Kasa_Havuzu.oran bir ağırlıktır: oran 60 olan eşya, oran 3 olandan 20 kat sık çıkar.
 */
const crypto = require('crypto');
const {
  AYARLAR, oku, satirYaz, satirEkle, kullaniciDogrula, sayi, yanit, sarmala, kullaniciOzeti,
} = require('./lib/sheets');

/** Ağırlıklı rastgele seçim (güvenli rastgelelik) */
function agirlikliSec(esyalar) {
  const toplam = esyalar.reduce((t, e) => t + e._agirlik, 0);
  const r = (crypto.randomInt(0, 1_000_000_000) / 1_000_000_000) * toplam;
  let birikim = 0;
  for (const e of esyalar) {
    birikim += e._agirlik;
    if (r < birikim) return e;
  }
  return esyalar[esyalar.length - 1];
}

exports.handler = sarmala(async (g) => {
  const oturum = await kullaniciDogrula(g.kullanici_id, g.jeton);
  if (!oturum) return yanit(401, { hata: 'Oturum geçersiz. Tekrar giriş yap.' });
  const { kullanici, basliklar } = oturum;

  if (sayi(kullanici.altin) < AYARLAR.KASA_FIYATI) {
    return yanit(400, { hata: `Yetersiz altın. Kasa ${AYARLAR.KASA_FIYATI} altın.` });
  }

  const { satirlar: havuz } = await oku('Kasa_Havuzu');
  const esyalar = havuz
    .map((e) => ({ ...e, _agirlik: sayi(e.oran) }))
    .filter((e) => e.esya_id !== '' && e._agirlik > 0);
  if (esyalar.length === 0) return yanit(500, { hata: 'Kasa havuzu boş.' });

  const secilen = agirlikliSec(esyalar);

  // Önce parayı düş
  kullanici.altin = sayi(kullanici.altin) - AYARLAR.KASA_FIYATI;
  await satirYaz('Kullanicilar', basliklar, kullanici);

  // Envantere ekle (varsa adet +1, yoksa yeni satır)
  const env = await oku('Envanter');
  const var_ = env.satirlar.find(
    (s) => String(s.kullanici_id) === String(kullanici.kullanici_id) &&
           String(s.esya_id) === String(secilen.esya_id)
  );
  if (var_) {
    var_.adet = sayi(var_.adet) + 1;
    await satirYaz('Envanter', env.basliklar, var_);
  } else {
    await satirEkle('Envanter', env.basliklar, {
      kullanici_id: kullanici.kullanici_id,
      esya_id: secilen.esya_id,
      adet: 1,
    });
  }

  return yanit(200, {
    esya: {
      esya_id: secilen.esya_id,
      esya_adi: secilen.esya_adi,
      tur: secilen.tur,
      nadirlik: secilen.nadirlik,
      gorsel_url: secilen.gorsel_url || '',
    },
    kullanici: kullaniciOzeti(kullanici),
  });
});
