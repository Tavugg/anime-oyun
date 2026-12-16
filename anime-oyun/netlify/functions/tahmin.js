/**
 * GÜNLÜK TAHMİN
 * İstek (POST /api/tahmin), hepsinde kullanici_id ve jeton gerekir:
 *   { action: "soru" }                  -> bugünün sorusunu (cevapsız) getirir
 *   { action: "tahmin", tahmin: "..." } -> cevabı kontrol eder, XP/altın/seri günceller
 *
 * Günlük ilerleme (kaç yanlış yapıldı) ekstra sekme açmadan,
 * Kullanicilar.son_oynama_tarihi hücresinde tutulur:
 *   "2026-12-14"            -> o gün oyun BİTTİ
 *   "2026-12-14|2|2026-12-13" -> bugün 2 yanlış yapıldı, oyun sürüyor (sondaki: önceki bitiş tarihi)
 */
const {
  AYARLAR, oku, satirYaz, kullaniciDogrula, sayi, bugunTR, dun, tarihNormalle,
  metniSadelestir, yanit, sarmala, kullaniciOzeti,
} = require('./lib/sheets');

/** Hücredeki metni çözer: { bitti, yanlis, onceki } */
function durumOku(hucre, bugun) {
  const s = String(hucre || '').trim();
  if (s.includes('|')) {
    const [t, n, onceki] = s.split('|');
    if (tarihNormalle(t) === bugun) return { bitti: false, yanlis: sayi(n), onceki: onceki || '' };
    return { bitti: false, yanlis: 0, onceki: onceki || '' }; // eski günden kalan yarım oyun
  }
  const t = tarihNormalle(s);
  if (t === bugun) return { bitti: true, yanlis: 0, onceki: '' };
  return { bitti: false, yanlis: 0, onceki: t };
}

/**
 * Bugünün sorusunu seçer:
 *  1) tarihi bugün olan satır varsa o,
 *  2) yoksa tarih sütunu BOŞ olan "havuz" satırlarından günün sırasına göre biri
 *     (her gün farklı soru çıkar, sheet'e her gün soru girmek gerekmez).
 */
function gununSorusu(sorular, bugun) {
  const dolu = (s) => String(s.dogru_cevap || '').trim() !== '';
  const tam = sorular.find((s) => tarihNormalle(s.tarih) === bugun && dolu(s));
  if (tam) return tam;
  const havuz = sorular.filter((s) => String(s.tarih || '').trim() === '' && dolu(s));
  if (!havuz.length) return null;
  const gunNo = Math.floor(Date.parse(`${bugun}T00:00:00Z`) / 86400000);
  return havuz[gunNo % havuz.length];
}

/** Sorunun oyuncuya gösterilecek hali. Doğru cevap sadece oyun bitmişse eklenir. */
function soruGorunumu(soru, durum) {
  const acik = durum.bitti ? 3 : Math.min(durum.yanlis + 1, 3);
  const gorunum = {
    kategori: soru.kategori,
    gorsel_url: soru.gorsel_url || '',
    ipuclari: [soru.ipucu_1, soru.ipucu_2, soru.ipucu_3].slice(0, acik),
    toplam_ipucu: 3,
    yanlis: durum.yanlis,
    kalan_hak: Math.max(AYARLAR.MAX_TAHMIN - durum.yanlis, 0),
    bitti: durum.bitti,
  };
  if (durum.bitti) gorunum.dogru_cevap = String(soru.dogru_cevap).split('|')[0].trim();
  return gorunum;
}

exports.handler = sarmala(async (g) => {
  const oturum = await kullaniciDogrula(g.kullanici_id, g.jeton);
  if (!oturum) return yanit(401, { hata: 'Oturum geçersiz. Tekrar giriş yap.' });
  const { kullanici, basliklar } = oturum;

  const bugun = bugunTR();
  const { satirlar: sorular } = await oku('Gunluk_Sorular');
  const soru = gununSorusu(sorular, bugun);
  if (!soru) return yanit(404, { hata: 'Bugün için soru girilmemiş.', tarih: bugun });

  const durum = durumOku(kullanici.son_oynama_tarihi, bugun);

  // ----- SORUYU GETİR -----
  if (g.action === 'soru') {
    return yanit(200, { soru: soruGorunumu(soru, durum), kullanici: kullaniciOzeti(kullanici) });
  }

  // ----- TAHMİN KONTROLÜ -----
  if (g.action === 'tahmin') {
    if (durum.bitti) return yanit(400, { hata: 'Bugünkü oyunu zaten bitirdin. Yarın tekrar gel!' });

    const tahmin = metniSadelestir(g.tahmin);
    if (!tahmin) return yanit(400, { hata: 'Bir tahmin yaz.' });

    // dogru_cevap birden fazla olabilir: "Shingeki no Kyojin|Attack on Titan"
    const kabulEdilenler = String(soru.dogru_cevap).split('|').map(metniSadelestir).filter(Boolean);
    const dogruMu = kabulEdilenler.includes(tahmin);
    const denemeNo = durum.yanlis + 1; // bu kaçıncı tahmin

    // --- YANLIŞ ama hak var: sadece sayacı artır ---
    if (!dogruMu && denemeNo < AYARLAR.MAX_TAHMIN) {
      kullanici.son_oynama_tarihi = `${bugun}|${denemeNo}|${durum.onceki}`;
      await satirYaz('Kullanicilar', basliklar, kullanici);
      return yanit(200, {
        dogru: false,
        bitti: false,
        soru: soruGorunumu(soru, { bitti: false, yanlis: denemeNo }),
      });
    }

    // --- OYUN BİTİYOR (doğru bildi ya da haklar bitti) ---
    // Seri: dün oynadıysa +1, aksi halde 1
    const yeniSeri = durum.onceki === dun(bugun) ? sayi(kullanici.gunluk_seri) + 1 : 1;

    let xpKazanc = 0;
    let altinKazanc = AYARLAR.KAYBEDINCE_ALTIN;
    let seriBonusu = 0;
    if (dogruMu) {
      xpKazanc = AYARLAR.XP_TABLOSU[denemeNo - 1] || 0;
      altinKazanc = AYARLAR.ALTIN_TABLOSU[denemeNo - 1] || 0;
      seriBonusu = Math.min(yeniSeri, AYARLAR.SERI_BONUS_MAX) * AYARLAR.SERI_BONUS_CARPAN;
      if (yeniSeri < 2) seriBonusu = 0; // bonus 2. günden itibaren
    }

    kullanici.xp = sayi(kullanici.xp) + xpKazanc;
    kullanici.altin = sayi(kullanici.altin) + altinKazanc + seriBonusu;
    kullanici.gunluk_seri = yeniSeri;
    kullanici.son_oynama_tarihi = bugun;
    await satirYaz('Kullanicilar', basliklar, kullanici);

    return yanit(200, {
      dogru: dogruMu,
      bitti: true,
      deneme_no: denemeNo,
      odul: { xp: xpKazanc, altin: altinKazanc, seri_bonusu: seriBonusu },
      dogru_cevap: String(soru.dogru_cevap).split('|')[0].trim(),
      soru: soruGorunumu(soru, { bitti: true, yanlis: dogruMu ? denemeNo - 1 : denemeNo }),
      kullanici: kullaniciOzeti(kullanici),
    });
  }

  return yanit(400, { hata: 'Bilinmeyen işlem.' });
});
