/**
 * ANIME GACHA - ÖN YÜZ KODU (Aşama 1)
 * Tüm sayfalar bu dosyayı kullanır. Hangi sayfada olduğumuzu
 * <body data-sayfa="..."> etiketinden anlarız.
 *
 * Güvenlik notu: doğru cevaplar, puan hesabı, kasa çekilişi ve çark sunucuda
 * (netlify/functions). Burası sadece istek atar ve ekranı çizer.
 */
(function () {
  'use strict';

  const OTURUM_ANAHTARI = 'animeOyunOturum';
  const REHBER_ANAHTARI = 'animeOyunRehberGoruldu';
  const NADIRLIKLER = ['common', 'rare', 'epic', 'legendary'];

  /* Menüdeki sayfalar: [dosya, uzun ad, kısa ad, data-sayfa] */
  const MENU = [
    ['anasayfa.html', 'Ana sayfa', 'Ana', 'anasayfa'],
    ['tahmin.html', 'Tahmin', 'Tahmin', 'tahmin'],
    ['kasa.html', 'Kasa', 'Kasa', 'kasa'],
    ['oduller.html', 'Ödüller', 'Ödül', 'oduller'],
    ['siralama.html', 'Sıralama', 'Sıra', 'siralama'],
    ['profil.html', 'Profil', 'Profil', 'profil'],
  ];

  /* İlk giriş rehberi adımları */
  const REHBER = [
    { baslik: 'Hoş geldin!', metin: 'Burası arkadaşlarla oynanan günlük bir anime tahmin oyunu. Tahmin et, altın kazan, kasa aç, kartlarını sergile.' },
    { baslik: 'Günün sorusu', metin: 'Her gün yeni bir anime sorusu var. İlk ipucu açık, yanlış tahmin ettikçe yeni ipuçları açılır. Ne kadar az tahminde bilirsen o kadar çok XP ve altın kazanırsın.' },
    { baslik: 'Altın nasıl kazanılır?', metin: 'Günün sorusunu bilerek, her gün giriş ödülünü alarak, şans çarkını çevirerek ve kopya kartlarını satarak. Üst üste her gün oynarsan seri bonusu da gelir.' },
    { baslik: 'Kasa ve koleksiyon', metin: 'Altınla kasa aç: kart, joker ya da unvan çıkar. Nadir eşyalar parlar. Kasa sayfasında hangi eşyanın ne kadar sık çıktığını görebilirsin.' },
    { baslik: 'Sıralama ve vitrin', metin: 'XP\'ne göre sıralamaya girersin. Profil sayfasından bir kartını vitrine, bir unvanı adının yanına koyabilirsin. Herkes görür!' },
  ];

  /* =========================================================
     1. YARDIMCILAR
     ========================================================= */
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

  const guvenliUrl = (u) => {
    const s = String(u || '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
  };

  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');

  const nadirlikSinifi = (n) => {
    const k = String(n || 'common').toLowerCase();
    return 'rarity-' + (NADIRLIKLER.includes(k) ? k : 'common');
  };

  function depoOku(anahtar) {
    try { return localStorage.getItem(anahtar); } catch (e) { return null; }
  }
  function depoYaz(anahtar, deger) {
    try { localStorage.setItem(anahtar, deger); } catch (e) { /* özel pencere */ }
  }

  /** Türkiye saatine göre gece yarısına kalan süre (SS:DD:SS) */
  function yeniSoruyaKalan() {
    const p = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Istanbul', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date());
    const al = (t) => Number(p.find((x) => x.type === t).value);
    const gecen = (al('hour') % 24) * 3600 + al('minute') * 60 + al('second');
    const k = 86400 - gecen;
    return `${pad(Math.floor(k / 3600))}:${pad(Math.floor((k % 3600) / 60))}:${pad(k % 60)}`;
  }

  function sayacBaslat(el) {
    if (!el) return;
    const yaz = () => { el.textContent = yeniSoruyaKalan(); };
    yaz();
    setInterval(yaz, 1000);
  }

  /* =========================================================
     2. OTURUM VE API
     ========================================================= */
  function oturumOku() {
    try { return JSON.parse(localStorage.getItem(OTURUM_ANAHTARI)) || null; }
    catch (e) { return null; }
  }
  function oturumYaz(o) { depoYaz(OTURUM_ANAHTARI, JSON.stringify(o)); }
  function cikis() {
    try { localStorage.removeItem(OTURUM_ANAHTARI); } catch (e) { /* yoksay */ }
    location.href = 'index.html';
  }

  async function api(yol, govde, kimlikli) {
    const istek = Object.assign({}, govde);
    const o = oturumOku();
    if (kimlikli !== false && o) {
      istek.kullanici_id = o.kullanici_id;
      istek.jeton = o.jeton;
    }
    let res;
    try {
      res = await fetch('/api/' + yol, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(istek),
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
     3. ORTAK ARAYÜZ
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

  function ustBarGuncelle(k) {
    if (!k) return;
    const o = oturumOku();
    if (o) { o.kullanici = k; oturumYaz(o); }
    if ($('kullanici-adi')) $('kullanici-adi').textContent = k.kullanici_adi;
    if ($('stat-xp')) $('stat-xp').textContent = k.xp;
    if ($('stat-altin')) $('stat-altin').textContent = k.altin;
    if ($('stat-seri')) $('stat-seri').textContent = k.gunluk_seri;
  }

  function kartHtml(e, secenek) {
    const s = secenek || {};
    const url = guvenliUrl(e.gorsel_url);
    const resim = url
      ? `<img class="thumb" src="${esc(url)}" alt="${esc(e.esya_adi)}" loading="lazy">`
      : '<div class="thumb placeholder">?</div>';
    const adet = s.adet > 1 ? `<span class="qty">x${esc(s.adet)}</span>` : '';
    const siniflar = ['item-card', nadirlikSinifi(e.nadirlik)];
    if (s.tikla) siniflar.push('clickable');
    if (s.secili) siniflar.push('selected');
    if (s.soluk) siniflar.push('dim');
    return `
      <div class="${siniflar.join(' ')}" data-id="${esc(e.esya_id)}">
        ${adet}
        ${resim}
        <div class="name">${esc(e.esya_adi)}</div>
        <div class="kind">${esc(e.tur)}</div>
        <span class="rarity-tag">${esc(e.nadirlik)}</span>
        ${s.alt ? `<div class="alt-bilgi">${s.alt}</div>` : ''}
      </div>`;
  }

  /** Üst çubuk + mobil alt menü. Her sayfada <div id="kabuk"></div> yer tutucusunu doldurur. */
  function kabukCiz(sayfa) {
    const yer = $('kabuk');
    if (!yer) return;
    const nav = MENU.map(([dosya, ad, , kod]) =>
      `<a href="${dosya}" class="${kod === sayfa ? 'active' : ''}">${ad}</a>`).join('');
    const alt = MENU.map(([dosya, , kisa, kod]) =>
      `<a href="${dosya}" class="${kod === sayfa ? 'active' : ''}">${kisa}</a>`).join('');
    yer.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <a class="logo" href="anasayfa.html">Anime Gacha</a>
          <nav class="nav">${nav}</nav>
          <div class="stats">
            <div class="stat"><span class="label">Oyuncu</span><span class="value" id="kullanici-adi">-</span></div>
            <div class="stat xp"><span class="label">XP</span><span class="value" id="stat-xp">0</span></div>
            <div class="stat gold"><span class="label">Altın</span><span class="value" id="stat-altin">0</span></div>
            <div class="stat streak"><span class="label">Seri</span><span class="value" id="stat-seri">0</span></div>
          </div>
          <div class="row" style="gap:6px">
            <button id="rehber-ac" class="btn btn-ghost btn-sm" type="button" title="Nasıl oynanır?">?</button>
            <button id="cikis" class="btn btn-ghost btn-sm" type="button">Çıkış</button>
          </div>
        </div>
      </header>
      <nav class="tabbar">${alt}</nav>`;
    $('cikis').addEventListener('click', cikis);
    $('rehber-ac').addEventListener('click', () => rehberAc());
  }

  /** İlk giriş rehberi (adım adım pencere) */
  function rehberAc() {
    if ($('rehber-modal')) return;
    let adim = 0;
    const kapla = document.createElement('div');
    kapla.id = 'rehber-modal';
    kapla.className = 'modal-overlay';

    const kapat = () => { depoYaz(REHBER_ANAHTARI, '1'); kapla.remove(); };
    const ciz = () => {
      const a = REHBER[adim];
      const son = adim === REHBER.length - 1;
      kapla.innerHTML = `
        <div class="panel modal" role="dialog" aria-modal="true">
          <h2 class="panel-title">${esc(a.baslik)}</h2>
          <p>${esc(a.metin)}</p>
          <div class="dots">${REHBER.map((_, i) => `<span class="dot ${i === adim ? 'on' : ''}"></span>`).join('')}</div>
          <div class="row" style="justify-content:space-between;margin-top:16px">
            <button class="btn btn-ghost btn-sm" data-yon="atla" type="button">${son ? 'Kapat' : 'Atla'}</button>
            <span class="row" style="gap:8px">
              <button class="btn btn-ghost btn-sm" data-yon="geri" type="button" ${adim === 0 ? 'disabled' : ''}>Geri</button>
              <button class="btn btn-sm" data-yon="ileri" type="button">${son ? 'Başla!' : 'İleri'}</button>
            </span>
          </div>
        </div>`;
    };
    kapla.addEventListener('click', (ev) => {
      const y = ev.target.closest('[data-yon]');
      if (!y) { if (ev.target === kapla) kapat(); return; }
      if (y.dataset.yon === 'atla') return kapat();
      if (y.dataset.yon === 'geri' && adim > 0) adim--;
      if (y.dataset.yon === 'ileri') { if (adim === REHBER.length - 1) return kapat(); adim++; }
      ciz();
    });
    ciz();
    document.body.appendChild(kapla);
  }

  function ilkGirisRehberi() {
    if (!depoOku(REHBER_ANAHTARI)) rehberAc();
  }

  function girisSart(sayfa) {
    const o = oturumOku();
    if (!o || !o.kullanici_id || !o.jeton) {
      location.href = 'index.html';
      return null;
    }
    kabukCiz(sayfa);
    ustBarGuncelle(o.kullanici);
    return o;
  }

  /* =========================================================
     4. SAYFA: GİRİŞ / KAYIT (index.html)
     ========================================================= */
  function girisSayfasi() {
    if (oturumOku()) { location.href = 'anasayfa.html'; return; }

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
        location.href = 'anasayfa.html';
      } catch (e) {
        mesaj.className = 'msg error';
        mesaj.textContent = e.message;
        dugme.disabled = false;
      }
    });
    modAyarla('giris');
  }

  /* =========================================================
     5. SAYFA: ANA SAYFA (anasayfa.html)
     ========================================================= */
  function anaSayfa() {
    const o = girisSart('anasayfa');
    if (!o) return;
    ilkGirisRehberi();
    sayacBaslat($('sayac'));

    (async function yukle() {
      try {
        const [d, s] = await Promise.all([
          api('oduller', { action: 'durum' }),
          api('liderlik', { action: 'liste' }),
        ]);
        ustBarGuncelle(d.kullanici);
        $('karsilama').textContent = `Merhaba ${d.kullanici.kullanici_adi}!`;
        $('seri-yazi').textContent = d.kullanici.gunluk_seri > 0
          ? `${d.kullanici.gunluk_seri} günlük serin var. Bozma!`
          : 'Bugün oyna ve serini başlat.';

        const kasaOk = d.kullanici.altin >= d.kasa_fiyat;
        const gorevler = [
          { ad: 'Günün sorusu', bitti: d.soru_bitti, link: 'tahmin.html',
            not: d.soru_bitti ? 'Tamamlandı' : 'Henüz oynamadın' },
          { ad: 'Günlük giriş ödülü', bitti: d.gunluk_odul.alindi, link: 'oduller.html',
            not: d.gunluk_odul.alindi ? 'Alındı' : `+${d.gunluk_odul.miktar} altın seni bekliyor` },
          { ad: 'Şans çarkı', bitti: d.cark.cevrildi, link: 'oduller.html',
            not: d.cark.cevrildi ? `Bugün ${d.cark.sonuc} altın kazandın` : 'Günde bir kez çevir' },
          { ad: 'Kasa', bitti: false, link: 'kasa.html',
            not: kasaOk ? 'Kasa açabilirsin!' : `${d.kasa_fiyat - d.kullanici.altin} altın eksik`, vurgu: kasaOk },
        ];
        $('gorevler').innerHTML = gorevler.map((g) => `
          <a class="task ${g.bitti ? 'done' : ''} ${g.vurgu ? 'hot' : ''}" href="${g.link}">
            <span class="task-ad">${esc(g.ad)}</span>
            <span class="task-not">${esc(g.not)}</span>
            <span class="badge ${g.bitti ? 'ok' : 'todo'}">${g.bitti ? 'Tamam' : 'Git'}</span>
          </a>`).join('');

        $('mini-siralama').innerHTML = s.liste.slice(0, 5).map((x) => `
          <div class="mini-row ${x.ben ? 'me' : ''}">
            <span class="rank rank-${x.sira}">${x.sira}</span>
            <span class="mini-ad">${esc(x.kullanici_adi)}</span>
            <span class="muted">${esc(x.xp)} XP</span>
          </div>`).join('') || '<p class="muted">Henüz kimse yok.</p>';
      } catch (e) {
        $('gorevler').innerHTML = `<p class="msg error">${esc(e.message)}</p>`;
      }
    })();
  }

  /* =========================================================
     6. SAYFA: TAHMİN (tahmin.html)
     ========================================================= */
  function tahminSayfasi() {
    if (!girisSart('tahmin')) return;
    sayacBaslat($('sayac'));

    const yanlisTahminler = [];
    let oncekiAcik = 0;
    const SONUC_ANAHTARI = 'animeOyunSonuc';

    function paylasimMetni(v) {
      const kare = v.dogru
        ? '🟥'.repeat(v.deneme_no - 1) + '🟩'
        : '🟥'.repeat(v.deneme_no);
      const tarih = new Date().toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' });
      return `Anime Gacha ${tarih}\n${kare}\n${v.dogru ? v.deneme_no + '. tahminde bildim!' : 'Bu sefer bilemedim.'}`;
    }

    function paylasDugmesi() {
      const alan = $('paylas-alani');
      alan.innerHTML = '';
      let kayit = null;
      try { kayit = JSON.parse(depoOku(SONUC_ANAHTARI)); } catch (e) { kayit = null; }
      const bugun = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
      if (!kayit || kayit.tarih !== bugun) return;
      const b = document.createElement('button');
      b.className = 'btn btn-gold btn-sm';
      b.type = 'button';
      b.textContent = 'Sonucu paylaş';
      b.addEventListener('click', async () => {
        try {
          if (navigator.share) await navigator.share({ text: kayit.metin });
          else { await navigator.clipboard.writeText(kayit.metin); toast('Sonuç kopyalandı!'); }
        } catch (e) { /* paylaşım iptal */ }
      });
      alan.appendChild(b);
    }

    function soruCiz(soru, sonuc) {
      $('soru-yok').classList.add('hidden');
      $('soru-alani').classList.remove('hidden');
      $('kategori').textContent = soru.kategori || 'Anime';

      const url = guvenliUrl(soru.gorsel_url);
      const img = $('soru-gorsel');
      if (url) {
        img.src = url;
        const bulanik = soru.bitti || soru.yanlis >= 3 ? 'blur-3' : soru.yanlis >= 1 ? 'blur-2' : 'blur-1';
        img.className = 'guess-image ' + bulanik;
      } else {
        img.className = 'guess-image hidden';
      }

      const liste = $('ipucu-listesi');
      liste.innerHTML = '';
      for (let i = 0; i < soru.toplam_ipucu; i++) {
        const li = document.createElement('li');
        const acik = i < soru.ipuclari.length;
        const yeni = acik && i === soru.ipuclari.length - 1 && soru.ipuclari.length > oncekiAcik && oncekiAcik > 0;
        li.className = 'hint' + (acik ? '' : ' locked') + (yeni ? ' reveal' : '');
        li.innerHTML = `<span class="hint-no">${i + 1}</span><span>${acik ? esc(soru.ipuclari[i]) : 'Kilitli. Yanlış tahminde açılır.'}</span>`;
        liste.appendChild(li);
      }
      oncekiAcik = soru.ipuclari.length;

      $('yanlislar').innerHTML = yanlisTahminler.map((t) => `<span class="wrong-chip">${esc(t)}</span>`).join('');
      $('kalan-hak').textContent = soru.bitti ? '' : `Kalan hak: ${soru.kalan_hak}`;
      $('tahmin-formu').classList.toggle('hidden', !!soru.bitti);

      const kutu = $('sonuc');
      if (soru.bitti) {
        kutu.classList.remove('hidden');
        if (sonuc) {
          const od = sonuc.odul;
          kutu.className = 'result-box ' + (sonuc.dogru ? 'win' : 'lose');
          kutu.innerHTML = `
            <h3>${sonuc.dogru ? 'Doğru bildin!' : 'Bilemedin...'}</h3>
            <p>Cevap: <strong>${esc(sonuc.dogru_cevap)}</strong></p>
            <div class="reward">
              <span class="xp">+${esc(od.xp)} XP</span>
              <span class="gold">+${esc(od.altin + od.seri_bonusu)} Altın</span>
            </div>
            ${od.seri_bonusu ? `<p class="muted">Seri bonusu dahil: +${esc(od.seri_bonusu)} altın</p>` : ''}
            <p class="muted">Yeni soruya kalan: <span class="sayac-yazi">${yeniSoruyaKalan()}</span></p>`;
        } else {
          kutu.className = 'result-box';
          kutu.innerHTML = `
            <h3>Bugünü bitirdin</h3>
            <p>Cevap: <strong>${esc(soru.dogru_cevap)}</strong></p>
            <p class="muted">Yeni soruya yukarıdaki sayaç kadar var.</p>`;
        }
      } else {
        kutu.classList.add('hidden');
      }
      paylasDugmesi();
    }

    async function soruYukle() {
      try {
        const v = await api('tahmin', { action: 'soru' });
        soruCiz(v.soru);
        ustBarGuncelle(v.kullanici);
      } catch (e) {
        $('soru-alani').classList.add('hidden');
        $('soru-yok').classList.remove('hidden');
        $('soru-yok').textContent = e.durum === 404
          ? 'Bugün için soru girilmemiş. Sonra tekrar bak!'
          : e.message;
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
          depoYaz(SONUC_ANAHTARI, JSON.stringify({
            tarih: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }),
            metin: paylasimMetni(v),
          }));
          soruCiz(v.soru, v);
          ustBarGuncelle(v.kullanici);
          toast(v.dogru ? 'Tebrikler!' : 'Haklar bitti.');
        } else {
          yanlisTahminler.push(metin);
          soruCiz(v.soru);
          const kutu = $('soru-kutusu');
          kutu.classList.remove('shake');
          void kutu.offsetWidth;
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

    soruYukle();
  }

  /* =========================================================
     7. SAYFA: KASA (kasa.html)
     ========================================================= */
  function kasaSayfasi() {
    if (!girisSart('kasa')) return;
    const SON_ANAHTARI = 'animeOyunSon_' + (oturumOku().kullanici_id || '');
    let fiyat = 100;

    function sonCekilenler(yeni) {
      let liste = [];
      try { liste = JSON.parse(depoOku(SON_ANAHTARI)) || []; } catch (e) { liste = []; }
      if (yeni) {
        liste.unshift({ esya_adi: yeni.esya_adi, nadirlik: yeni.nadirlik });
        liste = liste.slice(0, 8);
        depoYaz(SON_ANAHTARI, JSON.stringify(liste));
      }
      $('son-cekilenler').innerHTML = liste.length
        ? liste.map((x) => `<span class="title-badge ${nadirlikSinifi(x.nadirlik)}">${esc(x.esya_adi)}</span>`).join(' ')
        : '<span class="muted">Henüz kasa açmadın.</span>';
    }

    async function icerikYukle() {
      try {
        const v = await api('kasa', { action: 'icerik' });
        fiyat = v.fiyat;
        $('kasa-fiyat').textContent = fiyat;
        ustBarGuncelle(v.kullanici);
        const yuzde = v.toplam_cesit ? Math.round((v.sahip_cesit / v.toplam_cesit) * 100) : 0;
        $('koleksiyon-ozet').textContent = `${v.sahip_cesit} / ${v.toplam_cesit} eşya toplandı`;
        $('ilerleme').style.width = yuzde + '%';

        const sirali = v.icerik.slice().sort((a, b) =>
          NADIRLIKLER.indexOf(String(b.nadirlik).toLowerCase()) - NADIRLIKLER.indexOf(String(a.nadirlik).toLowerCase()));
        $('icerik-listesi').innerHTML = sirali.map((e) => kartHtml(e, {
          adet: e.sahip, soluk: e.sahip === 0,
          alt: `<span class="oran">%${esc(e.yuzde)}</span> ${e.sahip ? 'Sende var' : 'Henüz yok'}`,
        })).join('');
      } catch (e) {
        $('icerik-listesi').innerHTML = `<p class="msg error">${esc(e.message)}</p>`;
      }
    }

    function sonucGoster(esya) {
      const sinif = nadirlikSinifi(esya.nadirlik);
      const katman = document.createElement('div');
      katman.className = 'reveal-overlay glow-' + sinif.replace('rarity-', '');
      katman.innerHTML = `
        <div class="reveal-card">
          ${kartHtml(esya)}
          <p style="margin:16px 0 12px">${esc(esya.nadirlik)} eşya kazandın!</p>
          <button class="btn btn-gold btn-sm" type="button">Harika!</button>
        </div>`;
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
      katman.addEventListener('click', (ev) => {
        if (ev.target === katman || ev.target.tagName === 'BUTTON') katman.remove();
      });
      document.body.appendChild(katman);
    }

    $('kasa-ac').addEventListener('click', async () => {
      const dugme = $('kasa-ac');
      const sandik = $('sandik');
      dugme.disabled = true;
      sandik.classList.remove('open');
      sandik.classList.add('shaking');
      try {
        const [v] = await Promise.all([
          api('kasa', {}),
          new Promise((r) => setTimeout(r, 1300)),
        ]);
        sandik.classList.remove('shaking');
        sandik.classList.add('open');
        ustBarGuncelle(v.kullanici);
        sonucGoster(v.esya);
        sonCekilenler(v.esya);
        icerikYukle();
        setTimeout(() => sandik.classList.remove('open'), 1500);
      } catch (e) {
        sandik.classList.remove('shaking');
        toast(e.message);
      } finally {
        dugme.disabled = false;
      }
    });

    sonCekilenler();
    icerikYukle();
  }

  /* =========================================================
     8. SAYFA: ÖDÜLLER (oduller.html)
     ========================================================= */
  function odulSayfasi() {
    if (!girisSart('oduller')) return;
    let durum = null;

    function ciz() {
      const d = durum;
      // Günlük ödül
      $('gunluk-ozet').textContent = d.gunluk_odul.alindi
        ? `Bugünkü ödülünü aldın (+${d.gunluk_odul.miktar} altın). Yarın tekrar gel!`
        : `Bugünkü ödülün: +${d.gunluk_odul.miktar} altın (serin arttıkça büyür).`;
      $('gunluk-al').disabled = d.gunluk_odul.alindi;
      $('gunluk-al').textContent = d.gunluk_odul.alindi ? 'Alındı' : 'Ödülü al';

      // Çark
      $('cark-tablo').innerHTML = d.cark_tablo.map((a, i) =>
        `<div class="wheel-seg ${a >= 100 ? 'big' : ''}" data-i="${i}">${a}</div>`).join('');
      $('cark-cevir').disabled = d.cark.cevrildi;
      $('cark-cevir').textContent = d.cark.cevrildi ? 'Bugün çevirdin' : 'Çarkı çevir';
      $('cark-sonuc').textContent = d.cark.cevrildi ? `Bugün ${d.cark.sonuc} altın kazandın.` : '';

      // Kopyalar
      const kop = d.kopyalar;
      const toplam = kop.reduce((t, e) => t + e.kopya * e.fiyat, 0);
      $('hepsini-sat').disabled = !kop.length;
      $('hepsini-sat').textContent = kop.length ? `Tüm kopyaları sat (+${toplam} altın)` : 'Satılacak kopya yok';
      $('kopya-listesi').innerHTML = kop.length
        ? kop.map((e) => `
          <div class="sell-row" data-id="${esc(e.esya_id)}">
            <div class="sell-kart">${kartHtml(e, { adet: e.adet })}</div>
            <div class="sell-bilgi">
              <strong>${esc(e.esya_adi)}</strong>
              <span class="muted">${e.kopya} kopya · tanesi ${e.fiyat} altın</span>
              <span class="row" style="gap:6px">
                <button class="btn btn-sm btn-gold" data-sat="1" type="button">1 sat (+${e.fiyat})</button>
                ${e.kopya > 1 ? `<button class="btn btn-sm btn-gold" data-sat="${e.kopya}" type="button">${e.kopya} sat (+${e.kopya * e.fiyat})</button>` : ''}
              </span>
            </div>
          </div>`).join('')
        : '<p class="muted">Aynı karttan birden fazla çıkınca burada görünür. Her eşyadan 1 tane hep sende kalır.</p>';
    }

    async function yukle() {
      try {
        durum = await api('oduller', { action: 'durum' });
        ustBarGuncelle(durum.kullanici);
        ciz();
      } catch (e) {
        toast(e.message);
        $('gunluk-ozet').textContent = e.message;
      }
    }

    $('gunluk-al').addEventListener('click', async () => {
      $('gunluk-al').disabled = true;
      try {
        const v = await api('oduller', { action: 'gunluk' });
        ustBarGuncelle(v.kullanici);
        toast(`+${v.miktar} altın kazandın!`);
      } catch (e) { toast(e.message); }
      yukle();
    });

    $('cark-cevir').addEventListener('click', async () => {
      const dugme = $('cark-cevir');
      dugme.disabled = true;
      try {
        const v = await api('oduller', { action: 'cark' });
        // Dilimler arasında dönen ışık, yavaşlayarak sonuca iner
        const segler = Array.from(document.querySelectorAll('.wheel-seg'));
        const n = segler.length;
        const adimlar = n * 3 + v.indeks;
        let i = 0;
        await new Promise((bitti) => {
          const adim = () => {
            segler.forEach((s) => s.classList.remove('active'));
            segler[i % n].classList.add('active');
            i++;
            if (i > adimlar) return bitti();
            setTimeout(adim, 60 + Math.pow(i / adimlar, 3) * 340);
          };
          adim();
        });
        ustBarGuncelle(v.kullanici);
        $('cark-sonuc').textContent = `${v.altin} altın kazandın!`;
        toast(`Çark: +${v.altin} altın`);
        setTimeout(yukle, 800);
      } catch (e) {
        toast(e.message);
        yukle();
      }
    });

    async function sat(govde) {
      try {
        const v = await api('oduller', Object.assign({ action: 'sat' }, govde));
        ustBarGuncelle(v.kullanici);
        toast(`${v.satilan} kart satıldı: +${v.altin_kazanc} altın`);
        durum.kopyalar = v.kopyalar;
        durum.kullanici = v.kullanici;
        ciz();
      } catch (e) { toast(e.message); }
    }

    $('kopya-listesi').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-sat]');
      const satir = ev.target.closest('.sell-row');
      if (!b || !satir) return;
      b.disabled = true;
      sat({ esya_id: satir.dataset.id, adet: Number(b.dataset.sat) });
    });
    $('hepsini-sat').addEventListener('click', () => {
      $('hepsini-sat').disabled = true;
      sat({ hepsi: true });
    });

    yukle();
  }

  /* =========================================================
     9. SAYFA: SIRALAMA (siralama.html)
     ========================================================= */
  function siralamaSayfasi() {
    if (!girisSart('siralama')) return;
    let liste = [];
    let mod = 'xp';

    function ciz() {
      const sirali = liste.slice().sort((a, b) =>
        mod === 'xp' ? b.xp - a.xp : (b.gunluk_seri - a.gunluk_seri) || (b.xp - a.xp));
      $('liderlik-govde').innerHTML = sirali.length
        ? sirali.map((s, i) => {
          const kart = s.vitrin_karti && guvenliUrl(s.vitrin_karti.gorsel_url)
            ? `<img class="mini-card" src="${esc(guvenliUrl(s.vitrin_karti.gorsel_url))}" alt="${esc(s.vitrin_karti.esya_adi)}" title="${esc(s.vitrin_karti.esya_adi)}">`
            : '<span class="mini-card empty"></span>';
          const unvan = s.unvan
            ? `<span class="title-badge ${nadirlikSinifi(s.unvan.nadirlik)}">${esc(s.unvan.esya_adi)}</span>`
            : '<span class="muted">-</span>';
          return `
            <tr class="${s.ben ? 'me' : ''}">
              <td class="rank ${i < 3 ? 'rank-' + (i + 1) : ''}">${i + 1}</td>
              <td><span class="row">${kart}<span>${esc(s.kullanici_adi)}</span></span></td>
              <td>${esc(s.xp)}</td>
              <td>${unvan}</td>
              <td>${esc(s.gunluk_seri)}</td>
            </tr>`;
        }).join('')
        : '<tr><td colspan="5" class="muted">Henüz kimse yok.</td></tr>';
    }

    document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
      mod = t.dataset.sira;
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
      ciz();
    }));

    (async function yukle() {
      try {
        const v = await api('liderlik', { action: 'liste' });
        liste = v.liste;
        ciz();
      } catch (e) {
        $('liderlik-govde').innerHTML = `<tr><td colspan="5" class="muted">${esc(e.message)}</td></tr>`;
      }
    })();
  }

  /* =========================================================
     10. SAYFA: PROFİL (profil.html)
     ========================================================= */
  function profilSayfasi() {
    if (!girisSart('profil')) return;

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
     11. SAYFA: REHBER (rehber.html)
     ========================================================= */
  function rehberSayfasi() {
    if (!girisSart('rehber')) return;
    const b = $('rehber-tekrar');
    if (b) b.addEventListener('click', () => rehberAc());
  }

  /* =========================================================
     12. BAŞLAT
     ========================================================= */
  document.addEventListener('DOMContentLoaded', () => {
    const sayfa = document.body.dataset.sayfa;
    const sayfalar = {
      giris: girisSayfasi, anasayfa: anaSayfa, tahmin: tahminSayfasi, kasa: kasaSayfasi,
      oduller: odulSayfasi, siralama: siralamaSayfasi, profil: profilSayfasi, rehber: rehberSayfasi,
    };
    if (sayfalar[sayfa]) sayfalar[sayfa]();
  });
})();
