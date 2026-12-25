'use strict';
// QR kodun açtığı sayfa. Android uygulamasının içinde de (bağlantı kurulmamışken) aynı sayfa görünür.
(() => {
  const K = window.KatmanLink;
  const native = window.KatmanNative || null;
  const CFG = 'katman.telefon';
  const body = document.getElementById('body');
  const msg = document.getElementById('msg');
  const say = (t) => { msg.textContent = t || ''; msg.hidden = !t; };
  const saved = () => { try { return JSON.parse(localStorage.getItem(CFG)); } catch (_) { return null; } };
  const q = new URLSearchParams(location.hash.slice(1));
  const pair = K.readPairing(location.hash);
  const enter = () => location.replace('/app/index.html');
  const paste = `<details><summary>Bağlantıyı elle yapıştır</summary><p class="muted" style="margin-top:10px">QR kodun açtığı adresin tamamını yapıştırın.</p><textarea id="link" aria-label="Bağlantı adresi" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea><button class="btn" id="use">Bağlan</button></details>`;
  const bindPaste = () => { document.getElementById('use').onclick = () => { const p = K.readPairing(document.getElementById('link').value.trim()); if (!p) { say('Bu bir Katman bağlantısı değil. Bilgisayardaki QR kodun açtığı adresin tamamını yapıştırın.'); return; } if (native) ask(p); else begin(p); }; };
  const old = window.CSS && window.Promise.any && CSS.supports('selector(:has(a))') && CSS.supports('color', 'color-mix(in srgb, red, blue)') ? ''
    : native ? 'Bu telefonda "Android System WebView" eski. Play Store\'dan güncelleyin, yoksa ekranlar bozuk görünür.' : 'Tarayıcınız eski. Telefonu güncelleyin, yoksa ekranlar bozuk görünür.';
  say(q.get('mesaj') || old);

  // Uygulamanın içi: bilgisayarı bul, ekranları telefona al, programı aç
  async function begin(p) {
    // Ana ekran simgesi hep bu bağlantıyla açılır: aynı telefonun kayıt kopyası bilgisi silinmez
    if (!native) { if ((saved() || {}).d !== p.d) localStorage.setItem(CFG, JSON.stringify({ d: p.d, k: p.k, a: p.a, r: p.r })); enter(); return; }
    say('');
    body.innerHTML = '<p role="status" id="st">Bilgisayara bağlanılıyor…</p>';
    const client = K.createClient({ device: p.d, key: p.k, post: K.nativePost(native) });
    const hi = (a) => client.raw(a, { t: 'hello', device: native.device() }, { timeout: 8000 }).then((m) => ({ a, m }));
    const lan = (list) => list.map((x) => hi(`http://${x}`));
    try {
      const { a, m } = await Promise.any([...lan(p.a), ...(p.r ? [new Promise((r) => { setTimeout(r, 1200); }).then(() => hi(`https://${p.r}`))] : [])]).catch(async (e) => {
        const gone = e.errors.find((x) => ['REMOVED', 'UNKNOWN'].includes(x.code));
        if (gone) throw new Error('Bu QR kodun süresi dolmuş veya telefon kaldırılmış. Bilgisayarda yeni bir QR kod açın.');
        const found = await K.nativeScan(native, Number((p.a[0] || ':4780').split(':')[1]));
        return Promise.any(lan(found)).catch(() => { throw new Error(p.r ? 'Bilgisayara ulaşılamadı. Telefonun interneti açık mı ve bilgisayarda program çalışıyor mu?' : 'Bilgisayara ulaşılamadı. Telefon bilgisayarla aynı Wi-Fi ağında mı ve program açık mı? Windows izin sorduysa "İzin ver"e basın.'); });
      });
      if (m.error) throw new Error(m.error);
      document.getElementById('st').textContent = 'Ekranlar telefona alınıyor…';
      if (native.uiHash() !== m.ui) await K.installUi({ client, base: a, disk: K.diskOf(native) });
      localStorage.setItem(CFG, JSON.stringify({ d: p.d, k: p.k, a: m.a, r: m.r, last: a.startsWith('http://') ? a.slice(7) : null }));
      enter();
    } catch (e) { say(window.Promise.any ? e.message : old); inApp(p); }
  }
  function inApp(again) {
    body.innerHTML = `<p>Programın bilgisayardaki hâlini telefondan kullanmak için bir kez bağlanın.</p>
      <ol><li><b>Bilgisayarda QR kodu açın</b><span class="muted">Ayarlar → Telefon → Telefon ekle</span></li>
      <li><b>Telefonun kamerasıyla okutun</b><span class="muted">Çıkan bağlantıyı açın ve "Uygulamada aç" düğmesine basın.</span></li></ol>${again ? '<button class="btn primary" id="again">Yeniden dene</button>' : ''}${paste}`;
    bindPaste();
    if (again) document.getElementById('again').onclick = () => begin(again);
  }

  // Bağlı telefona yeni bir bağlantı gelirse önce sorulur; eski bilgisayarın kopyası silinmeden yenisi açılmaz
  function ask(p) {
    if (saved() && saved().d === p.d) { begin(p); return; }
    // Bağlantıyı bir web sayfası da açmış olabilir: ev ağı dışındaki bir adrese sorulmadan bağlanılmaz
    if (!saved() && p.r) {
      body.innerHTML = '<p>Bu telefon bilgisayarınıza bağlanacak.</p><p class="muted">QR kodu <b>kendi bilgisayarınızdaki</b> programdan okuttuysanız devam edin. Size gönderilen bir bağlantıdan geldiyseniz vazgeçin.</p><button class="btn primary" id="yes">Bağlan</button><button class="btn" id="no">Vazgeç</button>';
      document.getElementById('yes').onclick = () => begin(p);
      document.getElementById('no').onclick = () => inApp();
      return;
    }
    if (!saved()) { begin(p); return; }
    body.innerHTML = '<p>Bu telefon zaten bir bilgisayara bağlı. Yeni QR koddaki bilgisayara bağlanılsın mı?</p><p class="muted">Telefondaki eski kopya silinir; bilgisayardaki kayıtlara dokunulmaz.</p><button class="btn primary" id="yes">Yeni bilgisayara bağlan</button><button class="btn" id="no">Vazgeç, programı aç</button>';
    document.getElementById('yes').onclick = () => { localStorage.removeItem(CFG); native.clearAll(); begin(p); };
    document.getElementById('no').onclick = enter;
  }
  if (native) { if (pair) { history.replaceState(null, '', '/'); ask(pair); } else if (saved() && native.uiHash()) enter(); else inApp(); return; }

  const standalone = K.installed();
  if (standalone) { if (pair) begin(pair); else if (saved()) enter(); }
  if (standalone && (pair || saved())) return;
  if (!pair) {
    body.innerHTML = `<p>Bu sayfa bilgisayardaki Katman programına ait. Telefonu bağlamak için QR kod gerekir.</p>
      <ol><li><b>Bilgisayarda QR kodu açın</b><span class="muted">Ayarlar → Telefon → Telefon ekle</span></li><li><b>Telefonun kamerasıyla okutun</b><span class="muted">Çıkan bağlantıyı açın.</span></li></ol>
      ${saved() ? '<button class="btn primary" id="go">Programı aç</button>' : ''}${paste}`;
    bindPaste();
    if (saved()) document.getElementById('go').onclick = enter;
    return;
  }
  if (/Android/i.test(navigator.userAgent)) {
    // Bağlantı bilgisi yalnız bizim uygulamaya gider (paket adı belirtilir)
    const open = `intent://bagla?d=${pair.d}&k=${pair.k}&a=${encodeURIComponent(pair.a.join(','))}${pair.r ? `&r=${pair.r}` : ''}#Intent;scheme=katman;package=tr.katman.telefon;S.browser_fallback_url=${encodeURIComponent(location.origin + '/katman.apk')};end`;
    body.innerHTML = `<p>Uygulamayı kurun, sonra bu sayfaya dönüp açın.</p>
      <ol><li><b>Uygulamayı indirip kurun</b><span class="muted">Dosya bilgisayarınızdan iner. Telefon "bilinmeyen uygulama" için izin isterse tarayıcıya izin verin.</span><a class="btn" href="/katman.apk" download="Katman.apk">Uygulamayı indir</a></li>
      <li><b>Uygulamada açın</b><span class="muted">Kurulum bitince buraya dönün; telefon kendiliğinden bağlanır.</span><a class="btn primary" href="${open}">Uygulamada aç</a></li></ol>`;
    return;
  }
  const share = '<svg class="share" viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M7 11H5v10h14V11h-2"/></svg>';
  body.innerHTML = `<p>Programı ana ekrana ekleyin; uygulama gibi açılır.</p>
    <ol><li><b>Paylaş düğmesine dokunun ${share}</b><span class="muted">Safari'de ekranın altında veya adres çubuğunun yanında.</span></li>
    <li><b>"Ana Ekrana Ekle"yi seçin</b><span class="muted">Sonra sağ üstteki "Ekle"ye dokunun.</span></li>
    <li><b>Ana ekrandaki Katman simgesinden açın</b><span class="muted">Telefon bilgisayara kendiliğinden bağlanır.</span></li></ol>
    <button class="btn" id="go">Eklemeden tarayıcıda aç</button>`;
  document.getElementById('go').onclick = () => begin(pair);
})();
