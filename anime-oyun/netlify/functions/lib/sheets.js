/**
 * ORTAK YARDIMCI DOSYA
 * Google Sheets okuma/yazma, oturum doğrulama ve küçük yardımcılar burada.
 * Dört fonksiyon (auth, tahmin, kasa, liderlik) bu dosyayı kullanır.
 *
 * Gereken Netlify ortam değişkenleri:
 *   GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY, SHEET_ID
 */
const crypto = require('crypto');

// ---------- AYARLAR (istersen buradan değiştir) ----------
const AYARLAR = {
  KASA_FIYATI: 100,          // Bir kasa kaç altın
  BASLANGIC_ALTIN: 100,      // Yeni kayıt olana hediye altın (ilk kasa bedava)
  MAX_TAHMIN: 5,             // Günde en fazla kaç tahmin hakkı
  XP_TABLOSU: [100, 75, 50, 30, 15],   // 1., 2., 3., 4., 5. tahminde doğru bilince XP
  ALTIN_TABLOSU: [50, 40, 30, 20, 10], // 1., 2., 3., 4., 5. tahminde doğru bilince altın
  KAYBEDINCE_ALTIN: 5,       // Bilemezse teselli altını
  SERI_BONUS_CARPAN: 5,      // Seri bonusu = min(seri, SERI_BONUS_MAX) * bu sayı
  SERI_BONUS_MAX: 10,

  // --- Aşama 1: ödüller ---
  GUNLUK_ODUL_TABAN: 10,        // Günlük giriş ödülü (altın)
  GUNLUK_ODUL_SERI_CARPAN: 5,   // + seri başına bu kadar
  GUNLUK_ODUL_SERI_MAX: 6,      // en fazla bu kadar seri günü sayılır (10 + 6*5 = 40 altın)
  // Şans çarkı dilimleri: altın miktarı ve ağırlık (büyük ağırlık = sık çıkar)
  CARK: [
    { altin: 5, agirlik: 30 },
    { altin: 10, agirlik: 25 },
    { altin: 20, agirlik: 20 },
    { altin: 30, agirlik: 12 },
    { altin: 50, agirlik: 8 },
    { altin: 100, agirlik: 4 },
    { altin: 250, agirlik: 1 },
  ],
  // Kopya kart satış fiyatı (nadirliğe göre, tanesi)
  SATIS_FIYATI: { common: 10, rare: 30, epic: 80, legendary: 200 },
};

// ---------- GOOGLE SHEETS BAĞLANTISI ----------
let _sheets = null;

/**
 * Netlify'a yapıştırılan özel anahtarı temiz bir PEM metnine çevirir.
 * BEGIN/END satırları arasındaki base64 gövdeyi alır, 64'lük satırlara böler.
 * Böylece tırnak, virgül, "\n" yazısı, boşluk ya da gerçek satır sonu fark etmez.
 */
function anahtariDuzelt(ham) {
  const s = String(ham || '');
  const t = s.replace(/\\n/g, '\n'); // "\n" yazılarını gerçek satır sonuna çevir

  // BEGIN/END yazıları: tire sayısı ve boşluklar esnek, END'in sonundaki tireler isteğe bağlı
  const b = t.match(/BEGIN[A-Z ]*PRIVATE KEY-*/);
  const e = t.match(/-*END[A-Z ]*PRIVATE KEY/);

  let adaylar;
  if (b) {
    const bas = b.index + b[0].length;
    adaylar = e && e.index > b.index ? t.slice(bas, e.index) : t.slice(bas);
  } else {
    // BEGIN hiç yoksa: metindeki en uzun base64 bloğunu al (sadece gövde yapıştırılmışsa)
    const bloklar = t.match(/[A-Za-z0-9+/=\s]{1000,}/g) || [];
    adaylar = bloklar.sort((x, y) => y.length - x.length)[0] || '';
  }
  const govde = adaylar.replace(/[^A-Za-z0-9+/=]/g, ''); // boşluk, tırnak, virgül vs. atılır

  if (govde.length < 1000) {
    // Anahtarın kendisini değil, sadece biçim bilgisini yazar (günlüğe gizli bilgi sızmasın)
    throw new Error(
      `GOOGLE_PRIVATE_KEY okunamadı: toplam uzunluk=${s.length}, BEGIN var mı=${!!b}, END var mı=${!!e}, ` +
      `gövde uzunluğu=${govde.length} (olması gereken ~1600), ilk 5 karakter="${s.slice(0, 5)}".`
    );
  }
  return `-----BEGIN PRIVATE KEY-----\n${govde.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
}

function sheetsIstemcisi() {
  if (_sheets) return _sheets;
  // googleapis burada yüklenir (testlerde sahte istemci verebilmek için)
  const { google } = require('googleapis');

  const email = process.env.GOOGLE_CLIENT_EMAIL;
  let anahtar = process.env.GOOGLE_PRIVATE_KEY || '';
  if (!email || !anahtar || !process.env.SHEET_ID) {
    throw new Error('Ortam değişkenleri eksik (GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY, SHEET_ID).');
  }
  // Yapıştırma hatalarını (tırnak, virgül, "\n" yazısı, boşluk, gerçek satır sonu) düzeltir.
  anahtar = anahtariDuzelt(anahtar);

  const auth = new google.auth.JWT({
    email,
    key: anahtar,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  _sheets = google.sheets({ version: 'v4', auth });
  return _sheets;
}

// Testlerde sahte istemci vermek için
function sheetsIstemcisiAyarla(sahte) {
  _sheets = sahte;
}

function sutunHarfi(n) {
  // 1 -> A, 2 -> B ...
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Bir sekmeyi okur. Dönen: { basliklar: [...], satirlar: [{_satir: 2, kolon: deger, ...}] } */
async function oku(sekme) {
  const res = await sheetsIstemcisi().spreadsheets.values.get({
    spreadsheetId: process.env.SHEET_ID,
    range: `${sekme}!A:Z`,
  });
  const rows = res.data.values || [];
  const basliklar = (rows[0] || []).map((b) => String(b).trim());
  const satirlar = rows.slice(1).map((r, i) => {
    const obj = { _satir: i + 2 }; // Sheets'te 1. satır başlık, veri 2'den başlar
    basliklar.forEach((b, j) => {
      obj[b] = r[j] === undefined ? '' : r[j];
    });
    return obj;
  });
  return { basliklar, satirlar };
}

/** Var olan bir satırı tamamen yeniden yazar (obj._satir hangi satır olduğunu söyler). */
async function satirYaz(sekme, basliklar, obj) {
  const degerler = basliklar.map((b) => (obj[b] === undefined || obj[b] === null ? '' : obj[b]));
  const son = sutunHarfi(basliklar.length);
  await sheetsIstemcisi().spreadsheets.values.update({
    spreadsheetId: process.env.SHEET_ID,
    range: `${sekme}!A${obj._satir}:${son}${obj._satir}`,
    valueInputOption: 'RAW', // RAW: Sheets değerleri "akıllıca" dönüştürmesin (tarih, sayı vs.)
    requestBody: { values: [degerler] },
  });
}

/** Sekmenin sonuna yeni satır ekler. */
async function satirEkle(sekme, basliklar, obj) {
  const degerler = basliklar.map((b) => (obj[b] === undefined || obj[b] === null ? '' : obj[b]));
  await sheetsIstemcisi().spreadsheets.values.append({
    spreadsheetId: process.env.SHEET_ID,
    range: `${sekme}!A:A`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: [degerler] },
  });
}

// ---------- GÜVENLİK: HASH VE OTURUM ----------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Şifre hash'i. Kullanıcı adı "tuz" olarak katılır, aynı şifre iki kişide aynı hash'i vermesin. */
const sifreHash = (kullaniciAdi, sifre) => sha256(`${String(kullaniciAdi).toLowerCase()}:${sifre}`);

/** Oturum jetonu: kullanıcıya özel, sheet'teki hash'ten türetilir. Tarayıcı bunu saklar. */
const jetonUret = (k) => sha256(`${k.kullanici_id}:${k.sifre_hash}`);

/** Gelen kullanici_id + jeton doğruysa kullanıcıyı döner, değilse null. */
async function kullaniciDogrula(kullaniciId, jeton) {
  if (!kullaniciId || !jeton) return null;
  const { basliklar, satirlar } = await oku('Kullanicilar');
  const k = satirlar.find((s) => String(s.kullanici_id) === String(kullaniciId));
  if (!k) return null;
  const beklenen = Buffer.from(jetonUret(k));
  const gelen = Buffer.from(String(jeton));
  if (beklenen.length !== gelen.length || !crypto.timingSafeEqual(beklenen, gelen)) return null;
  return { kullanici: k, basliklar };
}

// ---------- KÜÇÜK YARDIMCILAR ----------
const sayi = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Türkiye saatine göre bugünün tarihi: YYYY-AA-GG */
function bugunTR() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
}

/** Bir tarihten 1 gün öncesi (YYYY-AA-GG) */
function dun(tarih) {
  const d = new Date(`${tarih}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Sheets tarihi başka biçime çevirse bile (14.12.2026, 14/12/2026) YYYY-AA-GG'ye çevirir. */
function tarihNormalle(t) {
  const s = String(t || '').trim();
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) {
    const [y, m, g] = s.split('-');
    return `${y}-${m.padStart(2, '0')}-${g.padStart(2, '0')}`;
  }
  const m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return s;
}

/** Tahmin karşılaştırması için: küçük harf, aksan ve noktalama yok. "Attack on Titan!" == "attack on titan" */
function metniSadelestir(t) {
  return String(t || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/** HTTP cevabı */
function yanit(kod, govde) {
  return {
    statusCode: kod,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(govde),
  };
}

/** Tüm fonksiyonların ortak iskeleti: POST kontrolü, JSON okuma, hata yakalama. */
function sarmala(isleyici) {
  return async (event) => {
    if (event.httpMethod !== 'POST') return yanit(405, { hata: 'Sadece POST desteklenir.' });
    let govde;
    try {
      govde = JSON.parse(event.body || '{}');
    } catch (e) {
      return yanit(400, { hata: 'Geçersiz istek.' });
    }
    try {
      return await isleyici(govde);
    } catch (e) {
      console.error(e);
      // Tabloda sekme yoksa kullanıcıya anlaşılır bir mesaj ver
      const eksik = String((e && e.message) || '').match(/Unable to parse range: ([^!]+)!/);
      if (eksik) {
        return yanit(500, { hata: `Tabloda "${eksik[1]}" sekmesi bulunamadı. Google Sheet'e bu adla bir sekme ekle.` });
      }
      return yanit(500, { hata: 'Sunucu hatası. Biraz sonra tekrar dene.' });
    }
  };
}

/** Kullanıcının herkese açık/kendi görebileceği özeti */
function kullaniciOzeti(k) {
  return {
    kullanici_id: k.kullanici_id,
    kullanici_adi: k.kullanici_adi,
    xp: sayi(k.xp),
    altin: sayi(k.altin),
    gunluk_seri: sayi(k.gunluk_seri),
    vitrin_karti: k.vitrin_karti || '',
    secili_unvan: k.secili_unvan || '',
  };
}

// ---------- GÜNLÜK HAK KAYDI (Gunluk_Durum sekmesi) ----------
// Sekme sütunları: kullanici_id, tarih, oyun, deger, kayit
const ayniKayit = (s, kid, tarih, oyun) =>
  String(s.kullanici_id) === String(kid) && tarihNormalle(s.tarih) === tarih && String(s.oyun) === oyun;

/** Bugünkü kayıt satırını döndürür (yoksa undefined). */
async function gunlukKayit(kid, tarih, oyun) {
  const { satirlar } = await oku('Gunluk_Durum');
  return satirlar.find((s) => ayniKayit(s, kid, tarih, oyun));
}

/**
 * Günlük hakkı "alır". true dönerse hak bu isteğe aittir, false ise zaten kullanılmıştır.
 * Aynı anda iki istek gelirse (çift tıklama) sadece ilk yazılan satır kazanır.
 */
async function gunlukHakAl(kid, tarih, oyun, deger) {
  const ilk = await oku('Gunluk_Durum');
  if (ilk.satirlar.some((s) => ayniKayit(s, kid, tarih, oyun))) return false;

  const nonce = crypto.randomUUID();
  await satirEkle('Gunluk_Durum', ilk.basliklar, {
    kullanici_id: kid, tarih, oyun, deger: deger === undefined ? '' : String(deger), kayit: nonce,
  });
  const son = await oku('Gunluk_Durum');
  const kazanan = son.satirlar.find((s) => ayniKayit(s, kid, tarih, oyun));
  return !!kazanan && String(kazanan.kayit) === nonce;
}

/** Ağırlıklı rastgele seçim: liste elemanlarının agirlik(x) değerine göre. */
function agirlikliSec(liste, agirlik) {
  const toplam = liste.reduce((t, e) => t + agirlik(e), 0);
  const r = (crypto.randomInt(0, 1_000_000_000) / 1_000_000_000) * toplam;
  let birikim = 0;
  for (let i = 0; i < liste.length; i++) {
    birikim += agirlik(liste[i]);
    if (r < birikim) return i;
  }
  return liste.length - 1;
}

module.exports = {
  AYARLAR, oku, satirYaz, satirEkle, sheetsIstemcisiAyarla,
  sifreHash, jetonUret, kullaniciDogrula, sha256,
  sayi, bugunTR, dun, tarihNormalle, metniSadelestir,
  yanit, sarmala, kullaniciOzeti,
  gunlukKayit, gunlukHakAl, agirlikliSec,
};
