/**
 * ANIME GACHA - ÖN YÜZ KODU
 * Üç sayfa da bu dosyayı kullanır. Hangi sayfada olduğumuzu
 * <body data-sayfa="giris|oyun|profil"> etiketinden anlarız.
 *
 * Güvenlik notu: doğru cevaplar, puan hesabı ve kasa çekilişi burada YOK,
 * hepsi sunucuda (netlify/functions). Burası sadece istek atar ve ekranı çizer.
 */
(function () {
  'use strict';

  const OTURUM_ANAHTARI = 'animeOyunOturum';
  const KASA_FIYATI = 100; // Sadece düğme yazısı için. Gerçek kontrol sunucuda.
  const NADIRLIKLER = ['common', 'rare', 'epic', 'legendary'];

  /* =========================================================
     1. YARDIMCILAR
     ========================================================= */

  /** Kullanıcıdan/sheet'ten gelen metni HTML'e güvenle basmak için */
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

  /** Sadece http(s) resim adreslerine izin ver */
  const guvenliUrl = (u) => {
    const s = String(u || '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
  };

  const $ = (id) => document.getElementById(id);

  const nadirlikSinifi = (n) => {
    const k = String(n || 'common').toLowerCase();
    return 'rarity-' + (NADIRLIKLER.includes(k) ? k : 'common');
  };

  /* =========================================================
     2. OTURUM (localStorage)
     ========================================================= */
  function oturumOku() {
    try { return JSON.parse(localStorage.getItem(OTURUM_ANAHTARI)) || null; }
    catch (e) { return null; }
  }
  function oturumYaz(o) {
    try { localStorage.setItem(OTURUM_ANAHTARI, JSON.stringify(o)); } catch (e) { /* özel pencere */ }
  }
  function cikis() {
    try { localStorage.removeItem(OTURUM_ANAHTARI); } catch (e) { /* yoksay */ }
    location.href = 'index.html';
  }

  /* =========================================================
     3. API İSTEĞİ
     ========================================================= */
  async function api(yol, govde, kimlikli) {
    const gövde = Object.assign({}, govde);
    const o = oturumOku();
    if (kimlikli !== false && o) {
      gövde.kullanici_id = o.kullanici_id;
      gövde.jeton = o.jeton;
    }
    let res;
    try {
      res = await fetch('/api/' + yol, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(gövde),
      });
    } catch (e) {
      throw new Error('Sunucuya ulaşılamadı. İnternetini kontrol et.');
    }
    let veri = {};
    try { veri = await res.json(); } catch (e) { /* boş cevap */ }

    if (res.status === 401 && kimlikli !== false) {
      cikis();
      throw new Error('Oturum süresi doldu.');
    }
    if (!res.ok) {
      const hata = new Error(veri.hata || 'Bir hata oluştu.');
      hata.durum = res.status;
      throw hata;
    }
    return veri;
  }

  /* =========================================================
     4. ORTAK ARAYÜZ PARÇALARI
     ========================================================= */
  function toast(mesaj) {
    let kutu = $('toast-container');
    if (!kutu) {
      kutu = document.createElement('div');
      kutu.id = 'toast-container';
      document.body.appendChild(kutu);
    }
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = mesaj;
    kutu.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }

  /** Üst çubuktaki XP / altın / seri kutularını günceller ve oturumu saklar */
  function ustBarGuncelle(k) {
    if (!k) return;
    const o = oturumOku();
    if (o) { o.kullanici = k; oturumYaz(o); }
    if ($('kullanici-adi')) $('kullanici-adi').textContent = k.kullanici_adi;
    if ($('stat-xp')) $('stat-xp').textContent = k.xp;
    if ($('stat-altin')) $('stat-altin').textContent = k.altin;
    if ($('stat-seri')) $('stat-seri').textContent = k.gunluk_seri;
  }

  /** Bir eşya/kart kutusunun HTML'i (envanter, profil, kasa sonucu hepsinde aynı) */
  function kartHtml(e, secenek) {
    const s = secenek || {};
    const url = guvenliUrl(e.gorsel_url);
    const resim = url
      ? `<img class="thumb" src="${esc(url)}" alt="${esc(e.esya_adi)}" loading="lazy">`
      : `<div class="thumb placeholder">?</div>`;
    const adet = s.adet > 1 ? `<span class="qty">x${esc(s.adet)}</span>` : '';
    const siniflar = ['item-card', nadirlikSinifi(e.nadirlik)];
    if (s.tikla) siniflar.push('clickable');
    if (s.secili) siniflar.push('selected');
    return `
      <div class="${siniflar.join(' ')}" data-id="${esc(e.esya_id)}">
        ${adet}
        ${resim}
        <div class="name">${esc(e.esya_adi)}</div>
        <div class="kind">${esc(e.tur)}</div>
        <span class="rarity-tag">${esc(e.nadirlik)}</span>
      </div>`;
  }

  function cikisDugmesi() {
    const b = $('cikis');
    if (b) b.addEventListener('click', cikis);
  }

  /** Oyun ve profil sayfaları için giriş şartı */
  function girisSart() {
    const o = oturumOku();
    if (!o || !o.kullanici_id || !o.jeton) {
      location.href = 'index.html';
      return null;
    }
    ustBarGuncelle(o.kullanici);
    cikisDugmesi();
    return o;
  }

  /* =========================================================
     5. SAYFA: GİRİŞ / KAYIT (index.html)
     ========================================================= */
  function girisSayfasi() {
    if (oturumOku()) { location.href = 'oyun.html'; return; }

    let mod = 'giris';
    const form = $('auth-form');
    const mesaj = $('auth-mesaj');
    const dugme = $('auth-gonder');
    const sekmeler = document.querySelectorAll('.tab');

    function modAyarla(yeni) {
      mod = yeni;
      sekmeler.forEach((t) => t.classList.toggle('active', t.dataset.mod === yeni));
      dugme.textContent = yeni === 'giris' ? 'Giriş yap' : 'Kayıt ol';
      mesaj.className = 'msg hidden';
    }
    sekmeler.forEach((t) => t.addEventListener('click', () => modAyarla(t.dataset.mod)));

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      dugme.disabled = true;
      mesaj.className = 'msg info';
      mesaj.textContent = 'Bekle...';
      try {
        const v = await api('auth', {
          action: mod === 'giris' ? 'giris' : 'kayit',
          kullanici_adi: $('kullanici_adi').value.trim(),
          sifre: $('sifre').value,
        }, false);
        oturumYaz({ kullanici_id: v.kullanici_id, jeton: v.jeton, kullanici: v.kullanici });
        location.href = 'oyun.html';
      } catch (e) {
        mesaj.className = 'msg error';
        mesaj.textContent = e.message;
        dugme.disabled = false;
      }
    });
    modAyarla('giris');
  }

  /* =========================================================
     6. SAYFA: OYUN (oyun.html)
     ========================================================= */
  function oyunSayfasi() {
    if (!girisSart()) return;

    const yanlisTahminler = []; // sadece bu sayfa açıkken görünür
    let oncekiAcik = 0;

    /* ---------- 6a. Günlük soru ---------- */
    function soruCiz(soru, sonuc) {
      $('soru-yok').classList.add('hidden');
      $('soru-alani').classList.remove('hidden');
      $('kategori').textContent = soru.kategori || 'Anime';

      // Görsel: yanlış yaptıkça bulanıklık azalır
      const url = guvenliUrl(soru.gorsel_url);
      const img = $('soru-gorsel');
      if (url) {
        img.src = url;
        img.classList.remove('hidden');
        const bulanik = soru.bitti || soru.yanlis >= 3 ? 'blur-3' : soru.yanlis >= 1 ? 'blur-2' : 'blur-1';
        img.className = 'guess-image ' + bulanik;
      } else {
        img.classList.add('hidden');
      }

      // İpuçları: açık olanlar yazı, kapalı olanlar kilitli
      const liste = $('ipucu-listesi');
      liste.innerHTML = '';
      for (let i = 0; i < soru.toplam_ipucu; i++) {
        const li = document.createElement('li');
        const acik = i < soru.ipuclari.length;
        li.className = 'hint' + (acik ? '' : ' locked') + (acik && i === soru.ipuclari.length - 1 && soru.ipuclari.length > oncekiAcik && oncekiAcik > 0 ? ' reveal' : '');
        li.innerHTML = `<span class="hint-no">${i + 1}</span><span>${acik ? esc(soru.ipuclari[i]) : 'Kilitli. Yanlış tahminde açılır.'}</span>`;
        liste.appendChild(li);
      }
      oncekiAcik = soru.ipuclari.length;

      // Yanlış tahmin çipleri ve kalan hak
      $('yanlislar').innerHTML = yanlisTahminler.map((t) => `<span class="wrong-chip">${esc(t)}</span>`).join('');
      $('kalan-hak').textContent = soru.bitti ? '' : `Kalan hak: ${soru.kalan_hak}`;

      // Oyun bittiyse formu gizle, sonucu göster
      $('tahmin-formu').classList.toggle('hidden', !!soru.bitti);
      const kutu = $('sonuc');
      if (soru.bitti) {
        kutu.classList.remove('hidden');
        if (sonuc) {
          const o = sonuc.odul;
          kutu.className = 'result-box ' + (sonuc.dogru ? 'win' : 'lose');
          kutu.innerHTML = `
            <h3>${sonuc.dogru ? 'Doğru bildin!' : 'Bilemedin...'}</h3>
            <p>Cevap: <strong>${esc(sonuc.dogru_cevap)}</strong></p>
            <div class="reward">
              <span class="xp">+${esc(o.xp)} XP</span>
              <span class="gold">+${esc(o.altin + o.seri_bonusu)} Altın</span>
            </div>
            ${o.seri_bonusu ? `<p class="muted">Seri bonusu dahil: +${esc(o.seri_bonusu)} altın</p>` : ''}
            <p class="muted">Yarın yeni soru gelecek.</p>`;
        } else {
          kutu.className = 'result-box';
          kutu.innerHTML = `
            <h3>Bugünü bitirdin</h3>
            <p>Cevap: <strong>${esc(soru.dogru_cevap)}</strong></p>
            <p class="muted">Yarın yeni soru gelecek.</p>`;
        }
      } else {
        kutu.classList.add('hidden');
      }
    }

    async function soruYukle() {
      try {
        const v = await api('tahmin', { action: 'soru' });
        soruCiz(v.soru);
        ustBarGuncelle(v.kullanici);
      } catch (e) {
        $('soru-alani').classList.add('hidden');
        $('soru-yok').classList.remove('hidden');
        $('soru-yok').textContent = e.durum === 404 ? 'Bugün için soru girilmemiş. Sonra tekrar bak!' : e.message;
      }
    }

    $('tahmin-formu').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const alan = $('tahmin');
      const metin = alan.value.trim();
      if (!metin) return;
      const dugme = $('tahmin-gonder');
      dugme.disabled = true;
      try {
        const v = await api('tahmin', { action: 'tahmin', tahmin: metin });
        alan.value = '';
        if (v.bitti) {
          soruCiz(v.soru, v);
          ustBarGuncelle(v.kullanici);
          liderlikYukle();
          toast(v.dogru ? 'Tebrikler!' : 'Haklar bitti.');
        } else {
          yanlisTahminler.push(metin);
          soruCiz(v.soru);
          const kutu = $('soru-kutusu');
          kutu.classList.remove('shake');
          void kutu.offsetWidth; // animasyonu yeniden başlat
          kutu.classList.add('shake');
          toast('Yanlış! Yeni ipucu açıldı.');
        }
      } catch (e) {
        toast(e.message);
      } finally {
        dugme.disabled = false;
        alan.focus();
      }
    });

    /* ---------- 6b. Kasa açma ---------- */
    $('kasa-fiyat').textContent = KASA_FIYATI;

    function kasaSonucuGoster(esya) {
      const sinif = nadirlikSinifi(esya.nadirlik);
      const katman = document.createElement('div');
      katman.className = 'reveal-overlay glow-' + sinif.replace('rarity-', '');
      katman.innerHTML = `
        <div class="reveal-card">
          ${kartHtml(esya)}
          <p style="margin:16px 0 12px">${esc(esya.nadirlik)} eşya kazandın!</p>
          <button class="btn btn-gold btn-sm" type="button">Harika!</button>
        </div>`;

      // Piksel kıvılcımlar
      const renk = getComputedStyle(document.documentElement)
        .getPropertyValue('--' + sinif.replace('rarity-', '')).trim() || '#ffd23f';
      for (let i = 0; i < 18; i++) {
        const s = document.createElement('span');
        s.className = 'sparkle';
        s.style.left = '50%';
        s.style.top = '45%';
        s.style.background = renk;
        s.style.setProperty('--dx', (Math.random() * 360 - 180) + 'px');
        s.style.setProperty('--dy', (Math.random() * 360 - 200) + 'px');
        katman.appendChild(s);
      }
      const kapat = () => katman.remove();
      katman.addEventListener('click', (ev) => { if (ev.target === katman || ev.target.tagName === 'BUTTON') kapat(); });
      document.body.appendChild(katman);
    }

    $('kasa-ac').addEventListener('click', async () => {
      const dugme = $('kasa-ac');
      const sandik = $('sandik');
      dugme.disabled = true;
      sandik.classList.remove('open');
      sandik.classList.add('shaking');
      try {
        // Sonuç hızlı gelse bile sandık en az 1,3 sn sallansın (heyecan için)
        const [v] = await Promise.all([
          api('kasa', {}),
          new Promise((r) => setTimeout(r, 1300)),
        ]);
        sandik.classList.remove('shaking');
        sandik.classList.add('open');
        ustBarGuncelle(v.kullanici);
        kasaSonucuGoster(v.esya);
        setTimeout(() => sandik.classList.remove('open'), 1500);
      } catch (e) {
        sandik.classList.remove('shaking');
        toast(e.message);
      } finally {
        dugme.disabled = false;
      }
    });

    /* ---------- 6c. Liderlik tablosu ---------- */
    async function liderlikYukle() {
      const govde = $('liderlik-govde');
      try {
        const v = await api('liderlik', { action: 'liste' });
        if (!v.liste.length) {
          govde.innerHTML = '<tr><td colspan="5" class="muted">Henüz kimse yok.</td></tr>';
          return;
        }
        govde.innerHTML = v.liste.map((s) => {
          const kart = s.vitrin_karti && guvenliUrl(s.vitrin_karti.gorsel_url)
            ? `<img class="mini-card" src="${esc(guvenliUrl(s.vitrin_karti.gorsel_url))}" alt="${esc(s.vitrin_karti.esya_adi)}" title="${esc(s.vitrin_karti.esya_adi)}">`
            : '<span class="mini-card empty"></span>';
          const unvan = s.unvan
            ? `<span class="title-badge ${nadirlikSinifi(s.unvan.nadirlik)}">${esc(s.unvan.esya_adi)}</span>`
            : '<span class="muted">-</span>';
          return `
            <tr class="${s.ben ? 'me' : ''}">
              <td class="rank ${s.sira <= 3 ? 'rank-' + s.sira : ''}">${s.sira}</td>
              <td><span class="row">${kart}<span>${esc(s.kullanici_adi)}</span></span></td>
              <td>${esc(s.xp)}</td>
              <td>${unvan}</td>
              <td>${esc(s.gunluk_seri)}</td>
            </tr>`;
        }).join('');
      } catch (e) {
        govde.innerHTML = `<tr><td colspan="5" class="muted">${esc(e.message)}</td></tr>`;
      }
    }

    soruYukle();
    liderlikYukle();
  }

  /* =========================================================
     7. SAYFA: PROFİL (profil.html)
     ========================================================= */
  function profilSayfasi() {
    if (!girisSart()) return;

    let envanter = [];
    let secKart = '';
    let secUnvan = '';

    function vitrinCiz() {
      const e = envanter.find((x) => String(x.esya_id) === String(secKart));
      $('vitrin').innerHTML = e
        ? kartHtml(e)
        : '<div class="showcase-empty">Vitrin boş.<br>Aşağıdan bir kart seç.</div>';
    }

    function kartlariCiz() {
      const kartlar = envanter.filter((e) => e.tur === 'Kart');
      const jokerler = envanter.filter((e) => e.tur === 'Joker');
      const unvanlar = envanter.filter((e) => e.tur === 'Unvan');

      $('bos-envanter').classList.toggle('hidden', envanter.length > 0);

      $('kart-listesi').innerHTML = kartlar.length
        ? kartlar.map((e) => kartHtml(e, { adet: e.adet, tikla: true, secili: String(e.esya_id) === String(secKart) })).join('')
        : '<p class="muted">Henüz kartın yok.</p>';

      $('joker-listesi').innerHTML = jokerler.length
        ? jokerler.map((e) => kartHtml(e, { adet: e.adet })).join('')
        : '<p class="muted">Joker yok.</p>';

      $('unvan-listesi').innerHTML =
        `<button type="button" class="title-option ${secUnvan === '' ? 'selected' : ''}" data-id="">Unvansız</button>` +
        unvanlar.map((e) =>
          `<button type="button" class="title-option ${nadirlikSinifi(e.nadirlik)} ${String(e.esya_id) === String(secUnvan) ? 'selected' : ''}" data-id="${esc(e.esya_id)}">${esc(e.esya_adi)}</button>`
        ).join('');

      vitrinCiz();
    }

    // Karta tıklayınca seç, tekrar tıklayınca vazgeç
    $('kart-listesi').addEventListener('click', (ev) => {
      const kutu = ev.target.closest('.item-card');
      if (!kutu) return;
      secKart = String(secKart) === kutu.dataset.id ? '' : kutu.dataset.id;
      kartlariCiz();
    });
    $('unvan-listesi').addEventListener('click', (ev) => {
      const b = ev.target.closest('.title-option');
      if (!b) return;
      secUnvan = b.dataset.id;
      kartlariCiz();
    });

    $('vitrin-kaydet').addEventListener('click', async () => {
      const d = $('vitrin-kaydet');
      d.disabled = true;
      try {
        const v = await api('liderlik', { action: 'vitrin', vitrin_karti: secKart, secili_unvan: secUnvan });
        ustBarGuncelle(v.kullanici);
        toast('Vitrin kaydedildi!');
      } catch (e) {
        toast(e.message);
      } finally {
        d.disabled = false;
      }
    });

    (async function yukle() {
      try {
        const v = await api('liderlik', { action: 'profil' });
        envanter = v.envanter;
        secKart = v.kullanici.vitrin_karti || '';
        secUnvan = v.kullanici.secili_unvan || '';
        ustBarGuncelle(v.kullanici);
        kartlariCiz();
      } catch (e) {
        toast(e.message);
      }
    })();
  }

  /* =========================================================
     8. BAŞLAT
     ========================================================= */
  document.addEventListener('DOMContentLoaded', () => {
    const sayfa = document.body.dataset.sayfa;
    if (sayfa === 'giris') girisSayfasi();
    else if (sayfa === 'oyun') oyunSayfasi();
    else if (sayfa === 'profil') profilSayfasi();
  });
})();
