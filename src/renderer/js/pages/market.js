'use strict';
// Pazar yeri fiyatı (0.24.0): ürünü Trendyol'a veya Dolap'a hangi fiyatla koymalı? Pazar yeri sayfanın başında seçilir; kesintiler
// düşüldükten sonra hedeflenen kârı veren fiyat ve satışın tam dökümü çıkar. Hesap ana süreçte (market.js, dolap.js) yapılır.
const MARKET_GOALS = [['same', 'Programdaki kârı koru'], ['margin', 'Kâr marjı'], ['profit', 'Kâr tutarı'], ['price', 'Fiyatı ben yazayım']];
const MARKET_TEXT = {
  trendyol: {
    a: "Trendyol'a", da: "Trendyol'da", daki: "Trendyol'daki", dan: "Trendyol'dan", in: "Trendyol'un",
    sub: 'Kategori komisyonu, kargo, hizmet bedeli', comm: 'Kategori komisyonu', payout: "Trendyol'un yatıracağı hakediş",
    commHelp: () => 'Satıcı panelindeki oran (içinde KDV var).',
    desiHelp: 'En × boy × yükseklik (cm) ÷ 3000.',
    edge: () => 'kargo ücreti artıyor',
  },
  dolap: {
    a: "Dolap'a", da: "Dolap'ta", daki: "Dolap'taki", dan: "Dolap'tan", in: "Dolap'ın",
    sub: 'Satıcı komisyonu ve paket boyuna göre kargo', comm: 'Satıcı komisyonu', payout: "Dolap Bakiyem'e geçecek kazanç",
    commHelp: (cfg) => `Hesap türünüz: ${cfg.seller === 'pro' ? 'profesyonel satıcı' : 'bireysel satıcı'} (aşağıdaki ayarlarda). Boşsa ayardaki oran.`,
    desiHelp: 'En × boy × yükseklik (cm) ÷ 3000; kilosu daha büyükse kilosu. 2 desinin altı küçük, 6 desinin altı orta paket.',
    edge: (from) => ({ 25000: 'kargonun bir kısmı size geçiyor', 40000: 'kargonun tamamı size geçiyor', 1000000: 'komisyon sabit 2.000 ₺ oluyor' }[from] || 'kesinti artıyor'),
  },
};
const MARKET_SHARED = ['vat', 'kdv_payer', 'stopaj', 'stopaj_offset', 'income_tax', 'rounding']; // iki pazar yerinde ortak ayarlar
const MARKET_OFFER_MAX = 30;

L.pages.pazaryeri = async (view) => {
  const [products, meta, list] = await Promise.all([L.call('products.list', {}), L.call('market.meta'), L.call('market.products')]);
  const KEYS = Object.keys(meta);
  const cfgs = {};
  const loadCfgs = () => Promise.all(KEYS.map(async (k) => { cfgs[k] = await L.call('market.config', { market: k }); }));
  await loadCfgs();
  const st = L.state.market || (L.state.market = { key: null, product_id: null, variant_id: null, goal: 'same', target: { margin: 20, profit: 0 }, price: {} });
  if (L.state.marketKey) { st.key = L.state.marketKey; L.state.marketKey = null; }
  if (!KEYS.includes(st.key)) st.key = KEYS.includes(localStorage.getItem('lume.market')) ? localStorage.getItem('lume.market') : KEYS[0];
  if (L.state.marketProduct) { st.product_id = L.state.marketProduct; st.variant_id = null; st.price = {}; L.state.marketProduct = null; }
  // Dosyadaki her ürün listede ayrı seçenektir: "ürün" veya "ürün:tabla satırı"
  const choices = products.flatMap((p) => (L.plateItems(p).length ? L.plateItems(p).map((v) => ({ key: `${p.id}:${v.id}`, p, v })) : [{ key: String(p.id), p, v: null }]));
  const pickKey = (pid, vid) => { const c = choices.find((x) => x.p.id === pid && (x.v ? x.v.id === vid : true)) || choices.find((x) => x.p.id === pid) || null; st.product_id = c && c.p.id; st.variant_id = c && c.v ? c.v.id : null; return c; };
  const chosen = () => choices.find((x) => x.p.id === st.product_id && (x.v ? x.v.id : null) === st.variant_id) || null;
  pickKey(st.product_id, st.variant_id);
  let cfg = { ...cfgs[st.key] };
  const T = () => MARKET_TEXT[st.key];
  const name = () => meta[st.key].name;
  const pctIn = (v) => String(v ?? '').replace('.', ',');

  view.innerHTML = `
  <div class="page-head"><div><h1>Pazar yeri fiyatı</h1><div class="sub">Pazar yerini seçin; kesintiler, kargo ve vergiler düşüldükten sonra istediğiniz kârı bırakan satış fiyatı çıkar</div></div>
    <div class="actions"><button class="btn" id="mkExport">${L.icon('download')} Fiyat listesini Excel'e aktar</button></div></div>
  <div class="mk-switch" id="mkSwitch" role="group" aria-label="Pazar yeri">${KEYS.map((k) => `<button type="button" data-m="${k}"><b>${L.esc(meta[k].name)}</b><span class="small">${MARKET_TEXT[k].sub}</span><span class="mk-sw-price" data-mprice="${k}"></span></button>`).join('')}</div>
  <div class="grid mk-grid mt">
    <div class="card" id="mkIn">
      <label class="field"><span>Ürün</span><select id="mkProd"><option value="">— Ürün seçmeden hesapla —</option>${choices.map((c) => `<option value="${c.key}">${L.esc(c.p.name)}${c.v ? ` · ${L.esc(c.v.name)}` : ''} · ${L.esc(c.p.code)}</option>`).join('')}</select></label>
      <div class="form-grid mt-s">
        <label class="field c6"><span>Birim üretim maliyeti</span><div class="input-suffix"><input type="text" inputmode="decimal" id="mkCost" placeholder="0,00"><em>₺</em></div><small id="mkCostHelp">Ürün seçilince programdaki maliyet gelir.</small></label>
        <label class="field c6"><span>Programdaki satış fiyatı</span><div class="input-suffix"><input type="text" inputmode="decimal" id="mkPrice" placeholder="0,00"><em>₺</em></div><small>Kendi kanalınızdan (Instagram vb.) sattığınız fiyat, KDV dahil.</small></label>
        <label class="field c6"><span id="mkCommLabel"></span><div class="input-suffix"><input type="text" inputmode="decimal" id="mkComm"><em>%</em></div><small id="mkCommHelp"></small></label>
        <label class="field c6"><span>Paket desisi</span><div class="input-suffix"><input type="text" inputmode="decimal" id="mkDesi"><em>desi</em></div><small id="mkDesiHelp"></small></label>
        <details class="c12 mk-dims"><summary class="small">Paket ölçüsünden desi hesapla</summary><div class="row wrap mt-s">
          <div class="input-suffix"><input type="text" inputmode="decimal" data-dim aria-label="Paket eni" placeholder="En"><em>cm</em></div><div class="input-suffix"><input type="text" inputmode="decimal" data-dim aria-label="Paket boyu" placeholder="Boy"><em>cm</em></div><div class="input-suffix"><input type="text" inputmode="decimal" data-dim aria-label="Paket yüksekliği" placeholder="Yükseklik"><em>cm</em></div></div></details>
        <label class="field c12" id="mkOfferBox"><span>Pazarlık payı</span><div class="input-suffix" style="max-width:220px"><input type="text" inputmode="decimal" id="mkOffer" placeholder="0"><em>%</em></div><small>Dolap'ta alıcı en çok %${MARKET_OFFER_MAX} indirim teklif edebilir. Buraya yazdığınız kadar indirimi kabul etseniz de hedefiniz tutar.</small></label>
      </div>
      <div class="section-title">Hedef</div>
      <div class="seg wrap" id="mkGoal" role="group" aria-label="Hedef">${MARKET_GOALS.map(([k, l]) => `<button type="button" data-g="${k}">${l}</button>`).join('')}</div>
      <div id="mkTarget" class="mt-s"></div>
      <div class="row wrap mt"><button class="btn primary" id="mkSave" disabled>${L.icon('check')} Bu ürüne kaydet</button><span class="muted small" id="mkSaveHelp"></span></div>
      <details class="mt mk-set" id="mkSet"><summary><b id="mkSetTitle"></b> <span class="muted small" id="mkSetSum"></span></summary><div class="form-grid mt-s" id="mkCfg"></div>
        <div class="row wrap mt-s"><button class="btn" id="mkCfgSave">${L.icon('check')} Varsayılan olarak kaydet</button><button class="btn ghost" id="mkCfgReset">Kayıtlı ayarlara dön</button></div></details>
    </div>
    <div class="card"><div id="mkOut" aria-live="polite"><div class="muted">Hesaplanıyor…</div></div>
      <details class="mt mk-set" id="mkRules"><summary><b>Dolap'ta satarken bilmeniz gerekenler</b></summary><ul class="small mk-rules">
        <li>Aynı ürünü sık yükleyen veya "diğer" markalı ürünü çok olan hesabı Dolap <b>profesyonel satıcı</b> sayar (%18). Tür son 6 aya bakılarak her gün belirlenir.</li>
        <li>Kargoyu 250 ₺ altında alıcı, 250–399 ₺ arasında ikiniz, 400 ₺ ve üstünde siz ödersiniz. Paket kargoda yeniden ölçülür; büyük çıkarsa fark kazancınızdan kesilir.</li>
        <li>Şirket olarak satışta fiyat KDV dahil yazılır, fatura kesilir ve alıcının yasal cayma hakkı vardır. İade kargosunu siz ödemezsiniz.</li>
        <li>Her renk ve beden için ayrı ilan açılır. Fotoğrafta firma logosu, başka sitenin adı veya bağlantısı olamaz.</li>
        <li>Telif hakkını ihlal eden ürünler (örneğin lisanssız karakter figürleri) ve Dolap'ta kategorisi olmayan ürünler satılamaz.</li>
        <li>15 gün içinde kargoya verilmeyen sipariş iptal olur ve sizin iptaliniz sayılır. Siparişe göre basıyorsanız süreyi hesaba katın.</li>
        <li>Kazanç, teslimden en geç 1 gün sonra bakiyenize, 4 iş günü sonra kendiliğinden banka hesabınıza geçer.</li>
        <li>1 Ocak 2027'de "ürüne özel komisyon" ve "süper satıcı" uygulaması kalkıyor; komisyon ve kargo tablosu değişmiyor.</li></ul></details></div>
  </div>
  <div class="section-title">Bütün ürünler <span class="muted small">— programdaki kârı koruyan fiyatlar; satıra tıklayınca hesaplayıcıda açılır</span></div>
  <div id="mkList"></div>`;

  const q = (s) => L.$(s, view);
  // Hesap sürerken sayfadan çıkılabilir: geç gelen sonuç başka sayfaya (veya yeniden açılan bu sayfaya) yazılmaz
  const out = q('#mkOut');
  const alive = () => out.isConnected;
  // ---- ayarlar
  const drawCfg = () => {
    const f = (o) => L.fieldHtml(o);
    const dolap = st.key === 'dolap';
    q('#mkCfg').innerHTML = [
      ...(dolap ? [
        f({ name: 'seller', label: 'Dolap hesabım', type: 'select', options: [['pro', `Profesyonel satıcı (%${meta.dolap.sellers.pro})`], ['bireysel', `Bireysel satıcı (%${meta.dolap.sellers.bireysel})`]], value: cfg.seller, col: 'c6', help: 'Uygulamadaki etiketinize bakın.' }),
        f({ name: 'commission', label: 'Satıcı komisyonu', type: 'number', suffix: '%', value: pctIn(cfg.commission), col: 'c6', help: '100 ₺ altında sabit 20 ₺, 10.000 ₺ ve üstünde sabit 2.000 ₺.' }),
        f({ name: 'carrier', label: 'Kargo firması', type: 'select', options: meta.dolap.carriers, value: cfg.carrier, col: 'c12', help: 'Ek ücreti her fiyatta satıcı öder. 6 desi ve üstünde firmanın desi fiyatı uygulanır.' }),
        f({ name: 'free_cargo', label: '250 ₺ altında da kargoyu ben ödeyeyim ("Kargo bedava")', type: 'check', value: cfg.free_cargo, col: 'c12' }),
        f({ name: 'cargo_own', label: 'Tarife değiştiyse: kargo payımı kendim yazayım', type: 'check', value: cfg.cargo_own, col: 'c6' }),
        f({ name: 'cargo_own_kurus', label: 'Gönderi başı kargo payım (KDV dahil)', type: 'money', value: cfg.cargo_own_kurus, col: 'c6' }),
        f({ name: 'ad_rate', label: 'Öne çıkarma payı', type: 'number', suffix: '%', value: pctIn(cfg.ad_rate), col: 'c6', help: '"Satılırsa öde" kullanıyorsanız 15 yazın; roket alıyorsanız satışa düşen payı.' }),
        f({ name: 'return_rate', label: 'İade oranı', type: 'number', suffix: '%', value: pctIn(cfg.return_rate), col: 'c6', help: 'İadede gidiş kargosunun sizde kaldığı varsayılır; komisyon alınmaz.' }),
      ] : [
        f({ name: 'carrier', label: 'Kargo firması', type: 'select', options: meta.trendyol.carriers, value: cfg.carrier, col: 'c6' }),
        f({ name: 'service_kurus', label: 'Platform hizmet bedeli (KDV hariç)', type: 'money', value: cfg.service_kurus, col: 'c6' }),
        f({ name: 'fast', label: '1 günde kargoya veriyorum (barem Tablo 1)', type: 'check', value: cfg.fast, col: 'c6' }),
        f({ name: 'same_day', label: '"Bugün Kargoda" (hizmet bedeli 4,99 ₺ + KDV)', type: 'check', value: cfg.same_day, col: 'c6' }),
        f({ name: 'cargo_own', label: 'Kendi kargo anlaşmam var', type: 'check', value: cfg.cargo_own, col: 'c6' }),
        f({ name: 'cargo_own_kurus', label: 'Gönderi başı kargo (KDV hariç)', type: 'money', value: cfg.cargo_own_kurus, col: 'c6' }),
        f({ name: 'commission', label: 'Varsayılan komisyon', type: 'number', suffix: '%', value: pctIn(cfg.commission), col: 'c4', help: 'Ürüne özel oran girilmemişse.' }),
        f({ name: 'ad_rate', label: 'Reklam payı', type: 'number', suffix: '%', value: pctIn(cfg.ad_rate), col: 'c4', help: 'Satışa düşen reklam harcaması.' }),
        f({ name: 'return_rate', label: 'İade oranı', type: 'number', suffix: '%', value: pctIn(cfg.return_rate), col: 'c4', help: 'İadede kargo (gidiş + dönüş) ve hizmet bedeli sizde kalır.' }),
      ]),
      f({ type: 'section', label: 'Vergi ve yuvarlama (Trendyol ve Dolap için ortak)' }),
      f({ name: 'kdv_payer', label: 'KDV mükellefiyim (fatura kesiyorum)', type: 'check', value: cfg.kdv_payer, col: 'c12' }),
      f({ name: 'vat', label: 'Ürünün KDV oranı', type: 'number', suffix: '%', value: pctIn(cfg.vat), col: 'c4' }),
      f({ name: 'stopaj', label: 'E-ticaret stopajı', type: 'number', suffix: '%', value: pctIn(cfg.stopaj), col: 'c4' }),
      f({ name: 'income_tax', label: 'Gelir / kurumlar vergisi', type: 'number', suffix: '%', value: pctIn(cfg.income_tax), col: 'c4', help: 'Kâra uygulanır. 0 = hesaba katma.' }),
      f({ name: 'stopaj_offset', label: 'Stopajı gelir vergisinden düşebiliyorum', type: 'check', value: cfg.stopaj_offset, col: 'c6' }),
      f({ name: 'rounding', label: 'Fiyat yuvarlama', type: 'select', options: [['90', 'Yukarı, ,90 ile biten (459,90)'], ['tl', 'Yukarı, tam lira'], ['none', 'Yuvarlama']], value: cfg.rounding, col: 'c6' }),
    ].join('');
    if (dolap) q('[name=seller]').onchange = (e) => { q('#mkCfg [name=commission]').value = pctIn(meta.dolap.sellers[e.target.value]); };
    q('[name=cargo_own_kurus]').closest('.field').hidden = !cfg.cargo_own;
    q('#mkSetTitle').textContent = `${name()} ve vergi ayarları`;
    const carrier = meta[st.key].carriers.find((c) => c[0] === cfg.carrier)[1].split(':')[0];
    q('#mkSetSum').textContent = `· ${dolap ? `${cfg.seller === 'pro' ? 'profesyonel' : 'bireysel'} satıcı, ` : ''}${carrier}, KDV %${L.num(cfg.vat, 1)}${cfg.kdv_payer ? '' : ', KDV mükellefi değil'}`;
    q('#mkComm').placeholder = pctIn(cfg.commission);
    q('#mkCommHelp').textContent = T().commHelp(cfg);
  };
  const readCfg = () => ({ ...cfg, ...L.readForm(q('#mkCfg')) });

  // ---- pazar yeri
  const drawMarket = () => {
    L.$$('#mkSwitch [data-m]', view).forEach((b) => { b.classList.toggle('on', b.dataset.m === st.key); b.setAttribute('aria-pressed', String(b.dataset.m === st.key)); });
    q('#mkCommLabel').textContent = T().comm;
    q('#mkDesiHelp').textContent = T().desiHelp;
    q('#mkOfferBox').hidden = st.key !== 'dolap';
    q('#mkOffer').value = cfg.offer_rate ? pctIn(cfg.offer_rate) : '';
    q('#mkRules').hidden = st.key !== 'dolap';
    q('#mkSaveHelp').textContent = prod() ? `Komisyon, desi ve ${name()} fiyatı ürünle saklanır.` : 'Kaydetmek için ürün seçin.';
    drawCfg();
    drawTarget();
  };
  const setMarket = async (key) => {
    if (key === st.key) return;
    try { cfg = readCfg(); } catch (_) { /* hatalı yazılmış ayar taşınmaz */ }
    cfgs[st.key] = cfg;
    for (const k of KEYS) for (const s of MARKET_SHARED) cfgs[k][s] = cfg[s];
    st.key = key;
    localStorage.setItem('lume.market', key);
    cfg = { ...cfgs[key] };
    if (!prod()) q('#mkComm').value = '';
    drawMarket();
    drawList();
    await fillFromProduct(true);
  };

  // ---- girdiler
  const prod = () => (chosen() || { p: null }).p;
  const money = (id) => { const v = L.parseMoney(q(id).value); return Number.isNaN(v) ? NaN : v; };
  const number = (id) => { const v = L.parseNum(q(id).value); return Number.isNaN(v) ? NaN : v; };
  function drawTarget() {
    L.$$('#mkGoal [data-g]', view).forEach((b) => { b.classList.toggle('on', b.dataset.g === st.goal); b.setAttribute('aria-pressed', String(b.dataset.g === st.goal)); });
    const own = st.price[st.key];
    q('#mkTarget').innerHTML = {
      same: `<p class="muted small" style="margin:0">${T().dan} da programdaki fiyatla kendi kanalınızdan sattığınızdaki kadar kâr kalır.</p>`,
      margin: `<label class="field" style="max-width:260px"><span>Hedef net kâr marjı (KDV hariç satış üzerinden)</span><div class="input-suffix"><input type="text" inputmode="decimal" id="mkT" value="${pctIn(st.target.margin)}"><em>%</em></div></label>`,
      profit: `<label class="field" style="max-width:260px"><span>Ürün başına hedef net kâr</span><div class="input-suffix"><input type="text" inputmode="decimal" id="mkT" value="${L.kurusToInput(st.target.profit)}"><em>₺</em></div></label>`,
      price: `<label class="field" style="max-width:260px"><span>${T().daki} ilan fiyatı (KDV dahil)</span><div class="input-suffix"><input type="text" inputmode="decimal" id="mkT" value="${own ? L.kurusToInput(own) : ''}" placeholder="0,00"><em>₺</em></div></label>`,
    }[st.goal];
    const ti = q('#mkT');
    if (ti) ti.oninput = () => {
      const v = st.goal === 'margin' ? L.parseNum(ti.value) : L.parseMoney(ti.value);
      ti.classList.toggle('invalid', Number.isNaN(v));
      if (Number.isNaN(v)) return;
      if (st.goal === 'price') st.price[st.key] = v || 0; else st.target[st.goal] = v || 0;
      run();
    };
  }
  // keep: pazar yeri değişti, elle yazılmış maliyet ve fiyat kalsın
  async function fillFromProduct(keep = false) {
    const p = prod();
    q('#mkSave').disabled = !p;
    q('#mkSaveHelp').textContent = p ? `Komisyon, desi ve ${name()} fiyatı ürünle saklanır.` : 'Kaydetmek için ürün seçin.';
    if (!p) { q('#mkCostHelp').textContent = 'Maliyeti elle yazın.'; q('#mkDesiHelp').textContent = T().desiHelp; run(); return; }
    const key = st.key;
    const { product: r, desi } = await L.call('market.quote', { market: key, product_id: p.id, variant_id: st.variant_id, goal: 'same' });
    if (key !== st.key || !alive()) return;
    if (!keep) { q('#mkCost').value = L.kurusToInput(r.cost_kurus); q('#mkPrice').value = L.kurusToInput(r.price_kurus); }
    q('#mkComm').value = r.listing && r.listing.commission !== null ? pctIn(r.listing.commission) : '';
    q('#mkDesi').value = pctIn(desi);
    q('#mkCostHelp').textContent = 'Programdaki birim maliyet (filament, elektrik, makine, işçilik, ambalaj, fire payı).';
    q('#mkDesiHelp').textContent = !r.desi_guess ? `Ürüne kaydedilmiş desi. ${key === 'dolap' ? T().desiHelp : ''}`
      : r.desi_from ? `${r.desi_from} için kaydettiğiniz paket. ${key === 'dolap' ? 'Dolap\'ta 2 ve 6 desi sınırı önemlidir; yuvarlamadan yazın.' : ''}`
        : r.desi_known ? `Ürün ölçüsüne 2 cm ambalaj payı eklenerek tahmin edildi; paketinizi ölçüp düzeltin. ${key === 'dolap' ? '2 desinin altı küçük, 6 desinin altı orta paket.' : ''}` : 'Ürün ölçüsü yok, 1 desi varsayıldı; paketinizi ölçüp yazın.';
    if (!st.price[key] && r.listing && r.listing.price_kurus) st.price[key] = r.listing.price_kurus;
    drawTarget();
    run();
  }

  // ---- sonuç
  const neg = (v) => (v ? `−${L.money(v)}` : '—');
  const tip = (html) => `<div class="mk-tip small mt-s">${html}</div>`;
  const draw = (r) => {
    const a = r.at; const d = r.direct;
    if (!a) {
      q('#mkOut').innerHTML = `<h3>Sonuç</h3>${r.warnings.map((w) => `<div class="note-box mt-s">${L.esc(w)}</div>`).join('') || L.emptyState('Fiyat yazın', `${name()} fiyatını yazın veya hedef seçin.`, '', 'calc')}`;
      return;
    }
    const dolap = r.market === 'dolap';
    const payer = r.config.kdv_payer;
    const offer = r.full ? r.config.offer_rate : 0;
    const row = (l, x, y, cls = '') => `<tr class="${cls}"><td>${l}</td><td>${x}</td><td>${y}</td></tr>`;
    const mine = st.goal === 'price';
    const diff = d.P > 0 ? ((r.price - d.P) / d.P) * 100 : null;
    const loss = r.loss_ranges.map((x) => { const t = `<b>${L.money(x.from)} – ${L.money(x.to)}</b> arasında satarsanız zarar edersiniz: ${L.money(x.from)} fiyattan itibaren ${T().edge(x.from)}.`; return a.P >= x.from && a.P <= x.to ? `<div class="note-box mt-s">${t}</div>` : tip(t); }).join('');
    q('#mkOut').innerHTML = `
      <div class="mk-hero"><div class="muted small">${mine ? 'Bu fiyatta ürün başına net kârınız' : `${T().a} koyacağınız ilan fiyatı`}</div>
        <div class="mk-price">${mine ? `<span class="${a.net >= 0 ? 'pos' : 'neg'}">${L.money(a.net)}</span>` : L.money(r.price)}</div>
        <div class="small">${mine ? `${L.money(a.P)} satışta · marj ${L.pct(a.margin)}` : `KDV dahil${r.exact !== null && r.exact !== r.price ? ` · yuvarlanmadan ${L.money(r.exact)}` : ''}`}${diff !== null && !mine ? ` · programdaki fiyattan ${diff >= 0 ? '%' + L.num(diff, 0) + ' fazla' : '%' + L.num(-diff, 0) + ' az'}` : ''}</div>
        ${offer ? `<div class="small">%${L.num(offer, 1)} indirimle <b>${L.money(a.P)}</b> satışta net kâr <b>${L.money(a.net)}</b> · indirimsiz satılırsa <b>${L.money(r.full.net)}</b></div>` : ''}
        <div class="small muted">Başabaş fiyatı (kâr sıfır): <b>${r.breakeven !== null ? L.money(r.breakeven) : '—'}</b>${dolap && r.breakeven !== null ? ' · bunun altındaki teklifi kabul etmeyin' : ''}</div></div>
      ${r.warnings.map((w) => `<div class="note-box mt-s">${L.esc(w)}</div>`).join('')}${loss}
      ${r.better ? tip(`<b>${L.money(r.better.price)}</b> fiyatla satarsanız ürün başına ${L.money(r.better.net)} kalır; bu fiyattan ${L.money(r.better.net - a.net)} fazla.`) : ''}
      ${r.pack ? tip(`Paketi ${r.pack.below} desinin altına indirebilirseniz (örneğin ${r.pack.below === 2 ? '20 × 20 × 14' : '25 × 25 × 28'} cm) kargo ${L.money(r.pack.save)} azalır.`) : ''}
      <div class="table-wrap mt"><table class="cost-table mk-table"><thead><tr><th></th><th>Kendi kanalınız</th><th>${L.esc(name())}${offer ? ` (%${L.num(offer, 1)} indirimle)` : ''}</th></tr></thead><tbody>
        ${row('Satış fiyatı', L.money(d.P), `<b>${L.money(a.P)}</b>`)}
        ${payer ? row(`Satıştaki KDV <span class="muted small">(%${L.num(r.config.vat, 1)}, devlete)</span>`, neg(d.vatOut), neg(a.vatOut)) : ''}
        ${row(`${L.esc(name())} komisyonu <span class="muted small">(${a.commFixed ? 'sabit tutar' : `%${L.num(r.commission, 2)}`}${dolap ? '' : ', KDV dahil'})</span>`, d.comm ? neg(d.comm) : '—', neg(a.comm))}
        ${row(`${dolap ? 'Kargo payınız' : 'Kargo'} <span class="muted small">(${L.esc(a.cargoLabel)}, KDV dahil)</span>`, '—', neg(a.cargo))}
        ${d.fixed ? row('İşlem ücreti ve kargo payınız <span class="muted small">(Ayarlar → Maliyet)</span>', neg(d.fixed), '—') : ''}
        ${dolap ? '' : row('Platform hizmet bedeli <span class="muted small">(KDV dahil)</span>', '—', neg(a.service))}
        ${row(`E-ticaret stopajı <span class="muted small">(%${L.num(r.config.stopaj, 1)}${r.config.stopaj_offset ? ', vergiden düşülür' : ''})</span>`, '—', r.config.stopaj_offset ? `<span class="muted">${L.money(a.stopaj)}</span>` : neg(a.stopaj))}
        ${a.returns ? row(`İade payı <span class="muted small">(%${L.num(r.config.return_rate, 1)})</span>`, '—', neg(a.returns)) : ''}
        ${a.ad ? row(`${dolap ? 'Öne çıkarma' : 'Reklam'} <span class="muted small">(%${L.num(r.config.ad_rate, 1)})</span>`, '—', neg(a.ad)) : ''}
        ${payer && a.inVat ? row('Giderlerdeki KDV <span class="muted small">(satıştaki KDV\'den düşülür)</span>', '—', `+${L.money(a.inVat)}`) : ''}
        ${row('Üretim maliyeti', neg(d.cost), neg(a.cost))}
        ${a.tax || d.tax ? row('Vergi öncesi kâr', L.money(d.profit), L.money(a.profit), 'sub') + row(`Gelir / kurumlar vergisi <span class="muted small">(%${L.num(r.config.income_tax, 1)})</span>`, neg(d.tax), neg(a.tax)) : ''}
        ${row('Net kâr', `<b class="${d.net >= 0 ? 'pos' : 'neg'}">${L.money(d.net)}</b>`, `<b class="${a.net >= 0 ? 'pos' : 'neg'}">${L.money(a.net)}</b>`, 'total')}
        ${row(`Kâr marjı <span class="muted small">(${payer ? 'KDV hariç ' : ''}satış üzerinden)</span>`, L.pct(d.margin), L.pct(a.margin))}
      </tbody></table></div>
      <div class="mk-facts small mt-s">
        <div><span class="muted">${T().payout}${a.ad && dolap ? ' (öne çıkarma hariç)' : ''}</span><b>${L.money(a.payout)}</b></div>
        ${dolap ? `<div><span class="muted">Alıcının ödeyeceği toplam (hizmet bedeli ${L.money(a.buyerFee)}${a.buyerCargo ? `, kargo ${L.money(a.buyerCargo)}` : ''} dahil)</span><b>${L.money(a.P + a.buyerFee + (a.buyerCargo || 0))}</b></div>` : ''}
        ${payer ? `<div><span class="muted">${a.vatDue >= 0 ? 'Bu satıştan ödenecek KDV' : 'Devreden KDV'}</span><b>${L.money(Math.abs(a.vatDue))}</b></div>` : ''}
        <div><span class="muted">Stopaj (vergi dairesine ${L.esc(name())} öder)</span><b>${L.money(a.stopaj)}</b></div></div>
      <p class="muted small mt-s">${dolap ? `Komisyon ve kargo, Dolap Üyelik Sözleşmesi'nin ${L.date(r.tariff_date)} tarihinde okunan tablosundandır; komisyonun içinde KDV olduğu kabul edilir. Dolap bir tutarı değiştirirse bu sayfadaki ayarlardan düzeltin.`
    : `Kargo ve hizmet bedeli Trendyol'un ${L.date(r.tariff_date)} tarifesindendir (KDV hariç ücretlere %20 KDV eklenir). Kategori komisyonunuzu, kampanya ve kargo ücretlerini satıcı panelinden kontrol edin; değişince bu sayfadaki ayarlardan düzeltin.`} ${payer ? 'Malzeme alımlarınızdaki KDV de indirilebilir; maliyet KDV dahil alındığı için hesap temkinlidir. ' : ''}Programdaki fiyat KDV dahil kabul edilir.</p>`;
  };
  // Düğmelerin üstünde iki pazar yerinin fiyatı yan yana görünür
  const drawSwitch = (prices) => { for (const k of KEYS) q(`[data-mprice="${k}"]`).textContent = prices[k] ? L.money(prices[k]) : ''; };

  let seq = 0;
  // Yazılı değerlerin sonucunu döndürür; değer geçersizse null. Bu arada yeni hesap başladıysa ekrana onun sonucu yazılır.
  const compute = async () => {
    if (!alive()) return null;
    const my = (seq += 1);
    let config;
    try { config = readCfg(); } catch (e) { q('#mkOut').innerHTML = `<div class="note-box">${L.esc(e.message)}</div>`; return null; }
    const vals = { cost: money('#mkCost'), price: money('#mkPrice'), commission: number('#mkComm'), desi: number('#mkDesi'), offer: number('#mkOffer') };
    const ids = { cost: '#mkCost', price: '#mkPrice', commission: '#mkComm', desi: '#mkDesi', offer: '#mkOffer' };
    if (vals.offer !== null && (vals.offer < 0 || vals.offer > MARKET_OFFER_MAX)) vals.offer = NaN;
    const bad = Object.keys(vals).find((k) => Number.isNaN(vals[k]));
    L.$$('#mkIn input[id]', view).forEach((el) => el.classList.remove('invalid'));
    if (bad) { q(ids[bad]).classList.add('invalid'); return null; }
    cfg = st.key === 'dolap' ? { ...config, offer_rate: vals.offer || 0 } : config;
    q('[name=cargo_own_kurus]').closest('.field').hidden = !cfg.cargo_own;
    q('#mkComm').placeholder = pctIn(cfg.commission);
    q('#mkCommHelp').textContent = T().commHelp(cfg);
    const ask = { cost: vals.cost ?? 0, price: vals.price ?? 0, goal: st.goal, target: st.goal === 'same' || st.goal === 'price' ? 0 : st.target[st.goal] };
    try {
      const r = await L.call('market.quote', { ...ask, market: st.key, commission: vals.commission, desi: vals.desi, list_price: st.price[st.key] || 0, config: cfg }, { quiet: true });
      if (my !== seq || !alive()) return r;
      draw(r);
      const prices = { [st.key]: r.price };
      if (st.goal !== 'price') for (const k of KEYS.filter((x) => x !== st.key)) {
        const shared = Object.fromEntries(MARKET_SHARED.map((s) => [s, cfg[s]]));
        const o = await L.call('market.quote', { ...ask, market: k, ...(prod() ? { product_id: st.product_id, variant_id: st.variant_id } : { desi: vals.desi }), config: { ...cfgs[k], ...shared } }, { quiet: true });
        prices[k] = o.price;
      }
      if (my === seq && alive()) drawSwitch(prices);
      return r;
    } catch (e) { if (my === seq && alive()) q('#mkOut').innerHTML = `<div class="note-box">${L.esc(e.message)}</div>`; return null; }
  };
  const run = L.debounce(compute, 150);

  // ---- olaylar
  const showChoice = () => { q('#mkProd').value = chosen() ? chosen().key : ''; };
  const choose = (pid, vid) => { pickKey(pid, vid); st.price = {}; showChoice(); if (!st.product_id) q('#mkComm').value = ''; return fillFromProduct(); };
  showChoice();
  q('#mkProd').onchange = (e) => { const [a, b] = e.target.value.split(':').map(Number); choose(a || null, b || null); };
  L.$$('#mkSwitch [data-m]', view).forEach((b) => { b.onclick = () => setMarket(b.dataset.m); });
  L.$$('#mkIn input[id]', view).forEach((el) => { el.addEventListener('input', run); });
  L.$$('[data-dim]', view).forEach((el) => { el.oninput = () => {
    const v = L.$$('[data-dim]', view).map((x) => L.parseNum(x.value));
    if (v.every((x) => x > 0)) { q('#mkDesi').value = pctIn(Math.ceil((v[0] * v[1] * v[2]) / 30 - 1e-9) / 100); run(); }
  }; });
  L.$$('#mkGoal [data-g]', view).forEach((b) => { b.onclick = () => { st.goal = b.dataset.g; drawTarget(); run(); }; });
  q('#mkCfg').addEventListener('input', run);
  q('#mkCfg').addEventListener('change', run);
  q('#mkCfgSave').onclick = async () => {
    try { await L.call('market.saveConfig', { ...readCfg(), market: st.key }); } catch (e) { if (e.message) L.toast(e.message, 'error'); return; }
    await loadCfgs();
    cfg = { ...cfgs[st.key] };
    drawCfg(); L.toast(`${name()} ayarları kaydedildi.`, 'success'); reloadList(); run();
  };
  q('#mkCfgReset').onclick = async () => { await loadCfgs(); cfg = { ...cfgs[st.key] }; drawMarket(); run(); };
  q('#mkSave').onclick = async () => {
    // Son yazılan değerlerle hesaplanır: önceki hesabın fiyatı kaydedilmez
    const c = chosen();
    const rec = { market: st.key, id: st.product_id, variant_id: st.variant_id, commission: number('#mkComm'), desi: number('#mkDesi') };
    const label = c && `${c.p.name}${c.v ? ` · ${c.v.name}` : ''}: ${name()}`;
    const r = c ? await compute() : null;
    if (!r || !r.price) { L.toast('Önce hesaplanabilen bir fiyat bulun.', 'error'); return; }
    await L.call('market.saveProduct', { ...rec, price_kurus: r.price });
    L.toast(`${label} fiyatı ${L.money(r.price)} olarak kaydedildi.`, 'success');
    reloadList();
  };
  q('#mkExport').onclick = async (e) => {
    e.currentTarget.disabled = true;
    try { const t = L.today(); if (await L.sys('sys.export', { type: 'pazaryeri', from: t, to: t, format: 'xlsx' })) L.toast('Fiyat listesi kaydedildi.', 'success'); } finally { q('#mkExport').disabled = false; }
  };

  // ---- ürün listesi: iki pazar yerinin fiyatı yan yana, başabaş ve kayıtlı fiyat seçili pazar yerinin
  let rows = list;
  function drawList() {
    const cur = (r) => r.markets[st.key];
    L.table(q('#mkList'), {
      id: 'market', rows, empty: 'Aktif ürün yok.', pageSize: 25,
      onRow: (r) => { choose(r.id, r.variant_id); view.scrollIntoView({ block: 'start' }); },
      columns: [
        { key: 'name', label: 'Ürün', render: (r) => `<div class="row">${L.prodImg(r.image)}<div><b>${L.esc(r.name)}</b><div class="muted small">${L.esc(r.code)} · %${L.num(cur(r).commission, 1)} · ${L.num(cur(r).desi, 2)} desi</div></div></div>` },
        { key: 'cost_kurus', label: 'Maliyet', cls: 'n', render: (r) => L.money(r.cost_kurus) },
        { key: 'price_kurus', label: 'Programdaki fiyat', cls: 'n', render: (r) => L.money(r.price_kurus) },
        ...KEYS.map((k) => ({ key: `price_${k}`, label: `${meta[k].name} fiyatı`, cls: 'n', sort: (r) => r.markets[k].price_kurus || 0,
          render: (r) => { const x = r.markets[k]; const t = L.money(x.price_kurus); return x.price_kurus ? (k === st.key ? `<b>${t}</b>` : `<span class="muted">${t}</span>`) : `<span class="muted small">${L.esc(x.warning || '—')}</span>`; } })),
        { key: 'breakeven', label: `${name()} başabaş`, cls: 'n', sort: (r) => cur(r).breakeven_kurus || 0, render: (r) => (cur(r).breakeven_kurus ? L.money(cur(r).breakeven_kurus) : '—') },
        { key: 'listed', label: `${T().daki} fiyat`, cls: 'n', sort: (r) => cur(r).listed_kurus || 0, render: (r) => { const x = cur(r); return x.listed_kurus ? `${L.money(x.listed_kurus)}<div class="small ${x.listed_net_kurus >= 0 ? 'pos' : 'neg'}">${L.money(x.listed_net_kurus)} kâr · ${L.pct(x.listed_margin)}</div>` : '<span class="muted">—</span>'; } },
      ],
    });
  }
  const reloadList = async () => { rows = await L.call('market.products'); if (alive()) drawList(); };

  drawMarket();
  drawList();
  if (!st.product_id) q('#mkDesi').value = '1';
  await fillFromProduct();
};
