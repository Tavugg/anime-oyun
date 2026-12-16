/**
 * ÖDÜLLER: günlük giriş ödülü, şans çarkı ve kopya kart satma
 * İstek (POST /api/oduller), hepsinde kullanici_id ve jeton gerekir:
 *   { action: "durum" }                      -> bugünün durumu (ödül, çark, kopyalar)
 *   { action: "gunluk" }                     -> günlük giriş ödülünü al
 *   { action: "cark" }                       -> çarkı çevir (günde 1)
 *   { action: "sat", esya_id, adet }         -> bir eşyanın kopyalarını sat
 *   { action: "sat", hepsi: true }           -> tüm kopyaları sat
 *
 * Gerekli sekme: Gunluk_Durum  (kullanici_id, tarih, oyun, deger, kayit)
 */
const {
  AYARLAR, oku, satirYaz, kullaniciDogrula, sayi, bugunTR, tarihNormalle,
  gunlukKayit, gunlukHakAl, agirlikliSec, yanit, sarmala, kullaniciOzeti,
} = require('./lib/sheets');

const fiyat = (nadirlik) => AYARLAR.SATIS_FIYATI[String(nadirlik || '').toLowerCase()] || 0;

const gunlukMiktar = (k) =>
  AYARLAR.GUNLUK_ODUL_TABAN +
  AYARLAR.GUNLUK_ODUL_SERI_CARPAN * Math.min(sayi(k.gunluk_seri), AYARLAR.GUNLUK_ODUL_SERI_MAX);

/** Kullanıcının 1'den fazla sahip olduğu eşyalar (en az 1 tanesi hep kalır). */
async function kopyalariBul(kid) {
  const [env, havuz] = await Promise.all([oku('Envanter'), oku('Kasa_Havuzu')]);
  const liste = [];
  const satirlar = [];
  for (const s of env.satirlar) {
    if (String(s.kullanici_id) !== String(kid) || sayi(s.adet) < 2) continue;
    const e = havuz.satirlar.find((x) => String(x.esya_id) === String(s.esya_id));
    if (!e) continue;
    const kopya = sayi(s.adet) - 1;
    liste.push({
      esya_id: e.esya_id, esya_adi: e.esya_adi, tur: e.tur, nadirlik: e.nadirlik,
      gorsel_url: e.gorsel_url || '', adet: sayi(s.adet), kopya, fiyat: fiyat(e.nadirlik),
    });
    satirlar.push(s);
  }
  return { liste, satirlar, envBasliklar: env.basliklar };
}

exports.handler = sarmala(async (g) => {
  const oturum = await kullaniciDogrula(g.kullanici_id, g.jeton);
  if (!oturum) return yanit(401, { hata: 'Oturum geçersiz. Tekrar giriş yap.' });
  const { kullanici: k, basliklar } = oturum;
  const bugun = bugunTR();

  // ----- DURUM -----
  if (g.action === 'durum') {
    const [odul, cark, kopyalar] = await Promise.all([
      gunlukKayit(k.kullanici_id, bugun, 'gunluk_odul'),
      gunlukKayit(k.kullanici_id, bugun, 'cark'),
      kopyalariBul(k.kullanici_id),
    ]);
    return yanit(200, {
      tarih: bugun,
      kasa_fiyat: AYARLAR.KASA_FIYATI,
      soru_bitti: tarihNormalle(k.son_oynama_tarihi) === bugun,
      gunluk_odul: { alindi: !!odul, miktar: odul ? sayi(odul.deger) : gunlukMiktar(k) },
      cark: { cevrildi: !!cark, sonuc: cark ? sayi(cark.deger) : null },
      cark_tablo: AYARLAR.CARK.map((d) => d.altin),
      kopyalar: kopyalar.liste,
      kullanici: kullaniciOzeti(k),
    });
  }

  // ----- GÜNLÜK GİRİŞ ÖDÜLÜ -----
  if (g.action === 'gunluk') {
    const miktar = gunlukMiktar(k);
    if (!(await gunlukHakAl(k.kullanici_id, bugun, 'gunluk_odul', miktar))) {
      return yanit(400, { hata: 'Bugünkü ödülü zaten aldın.' });
    }
    k.altin = sayi(k.altin) + miktar;
    await satirYaz('Kullanicilar', basliklar, k);
    return yanit(200, { miktar, kullanici: kullaniciOzeti(k) });
  }

  // ----- ŞANS ÇARKI -----
  if (g.action === 'cark') {
    const indeks = agirlikliSec(AYARLAR.CARK, (d) => d.agirlik);
    const kazanc = AYARLAR.CARK[indeks].altin;
    if (!(await gunlukHakAl(k.kullanici_id, bugun, 'cark', kazanc))) {
      return yanit(400, { hata: 'Çarkı bugün zaten çevirdin.' });
    }
    k.altin = sayi(k.altin) + kazanc;
    await satirYaz('Kullanicilar', basliklar, k);
    return yanit(200, { indeks, altin: kazanc, kullanici: kullaniciOzeti(k) });
  }

  // ----- KOPYA SATMA -----
  if (g.action === 'sat') {
    const { liste, satirlar, envBasliklar } = await kopyalariBul(k.kullanici_id);
    if (!liste.length) return yanit(400, { hata: 'Satılacak kopya kartın yok.' });

    // Hangi eşyadan kaç tane satılacak?
    const plan = []; // { satir, satilacak, fiyat }
    if (g.hepsi) {
      liste.forEach((e, i) => plan.push({ satir: satirlar[i], satilacak: e.kopya, fiyat: e.fiyat }));
    } else {
      const i = liste.findIndex((e) => String(e.esya_id) === String(g.esya_id));
      if (i < 0) return yanit(400, { hata: 'Bu eşyadan kopyan yok.' });
      const adet = Math.floor(Number(g.adet));
      if (!Number.isFinite(adet) || adet < 1 || adet > liste[i].kopya) {
        return yanit(400, { hata: `En fazla ${liste[i].kopya} kopya satabilirsin (1 tane hep kalır).` });
      }
      plan.push({ satir: satirlar[i], satilacak: adet, fiyat: liste[i].fiyat });
    }

    // Önce envanteri düş, sonra altını ekle (hata olursa bedava altın verme)
    let kazanc = 0;
    let satilan = 0;
    for (const p of plan) {
      p.satir.adet = sayi(p.satir.adet) - p.satilacak;
      await satirYaz('Envanter', envBasliklar, p.satir);
      kazanc += p.satilacak * p.fiyat;
      satilan += p.satilacak;
    }
    k.altin = sayi(k.altin) + kazanc;
    await satirYaz('Kullanicilar', basliklar, k);

    const yeni = await kopyalariBul(k.kullanici_id);
    return yanit(200, { satilan, altin_kazanc: kazanc, kopyalar: yeni.liste, kullanici: kullaniciOzeti(k) });
  }

  return yanit(400, { hata: 'Bilinmeyen işlem.' });
});
