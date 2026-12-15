/**
 * KAYIT VE GİRİŞ
 * İstek (POST /api/auth):
 *   { action: "kayit", kullanici_adi, sifre }
 *   { action: "giris", kullanici_adi, sifre }
 * Cevap: { kullanici_id, jeton, kullanici: {...} }
 */
const crypto = require('crypto');
const {
  AYARLAR, oku, satirEkle, sifreHash, jetonUret, yanit, sarmala, kullaniciOzeti,
} = require('./lib/sheets');

const AD_KURALI = /^[a-zA-Z0-9_çğıöşüÇĞİÖŞÜ]{3,16}$/;

exports.handler = sarmala(async (g) => {
  const ad = String(g.kullanici_adi || '').trim();
  const sifre = String(g.sifre || '');

  if (!AD_KURALI.test(ad)) {
    return yanit(400, { hata: 'Kullanıcı adı 3-16 karakter olmalı (harf, rakam, alt çizgi).' });
  }
  if (sifre.length < 4 || sifre.length > 64) {
    return yanit(400, { hata: 'Şifre en az 4 karakter olmalı.' });
  }

  const { basliklar, satirlar } = await oku('Kullanicilar');
  const mevcut = satirlar.find(
    (s) => String(s.kullanici_adi).toLowerCase() === ad.toLowerCase()
  );

  // ----- KAYIT -----
  if (g.action === 'kayit') {
    if (mevcut) return yanit(409, { hata: 'Bu kullanıcı adı alınmış.' });

    const yeni = {
      kullanici_id: crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      kullanici_adi: ad,
      sifre_hash: sifreHash(ad, sifre),
      xp: 0,
      altin: AYARLAR.BASLANGIC_ALTIN,
      gunluk_seri: 0,
      son_oynama_tarihi: '',
      vitrin_karti: '',
      secili_unvan: '',
    };
    await satirEkle('Kullanicilar', basliklar, yeni);
    return yanit(200, {
      kullanici_id: yeni.kullanici_id,
      jeton: jetonUret(yeni),
      kullanici: kullaniciOzeti(yeni),
    });
  }

  // ----- GİRİŞ -----
  if (g.action === 'giris') {
    // Kullanıcı yoksa da yanlış şifre ile aynı mesajı veriyoruz
    if (!mevcut || mevcut.sifre_hash !== sifreHash(mevcut.kullanici_adi, sifre)) {
      return yanit(401, { hata: 'Kullanıcı adı veya şifre yanlış.' });
    }
    return yanit(200, {
      kullanici_id: mevcut.kullanici_id,
      jeton: jetonUret(mevcut),
      kullanici: kullaniciOzeti(mevcut),
    });
  }

  return yanit(400, { hata: 'Bilinmeyen işlem.' });
});
