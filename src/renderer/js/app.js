'use strict';
// Uygulama kabuğu: menü, tema, genel arama, kısayollar, başlatma.
const NAV = [
  ['Genel', [['panel', 'Yönetim paneli', 'home'], ['yeni-siparis', 'Yeni sipariş', 'cart'], ['siparisler', 'Siparişler', 'list'], ['siparisler/kanban', 'Üretim panosu', 'board']]],
  ['Üretim', [['uretim', 'Üretim hattı', 'layers'], ['yazicilar', 'Yazıcılarım', 'printer3d'], ['yazici-katalogu', 'Yazıcı kataloğu', 'list']]],
  ['Katalog', [['urunler', 'Ürünler', 'box'], ['stok', 'Filament ve stok', 'spool'], ['musteriler', 'Müşteriler', 'users']]],
  ['İşletme', [['finans', 'Finans', 'wallet'], ['raporlar', 'Raporlar', 'chart'], ['ayarlar', 'Ayarlar', 'gear']]],
];

L.applyTheme = () => {
  const t = L.state.settings.theme;
  const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.getElementById('themeBtn').innerHTML = L.icon(dark ? 'sun' : 'moon');
};
L.applyBranding = () => {
  const s = L.state.settings;
  document.getElementById('brandLogo').src = L.logoUrl();
  const name = String(s.business_name || 'Katman').trim();
  const parts = name.split(/\s+/);
  document.getElementById('brandName').textContent = parts[0];
  document.querySelector('.brand .t2').textContent = parts.slice(1).join(' ');
  document.title = name;
};

function drawNav() {
  document.getElementById('nav').innerHTML = NAV.map(([grp, items], gi) => `<div class="nav-grp" data-sec="${gi + 1}"><div class="nav-label">${grp}</div>${items.map(([k, l, ic]) => `<a href="#/${k}" data-page="${k.split('/')[0] === 'siparisler' && k.includes('kanban') ? 'kanban' : k}" title="${L.esc(l)}">${L.icon(ic)}<span>${L.esc(l)}</span></a>`).join('')}</div>`).join('');
}
// "Siparişler" ve "Üretim panosu" aynı sayfayı farklı görünümle açar; aktif menüyü ayırt et
const baseRender = L.render;
L.render = async () => {
  await baseRender();
  const h = location.hash;
  L.$$('#nav a').forEach((a) => {
    if (a.dataset.page === 'kanban') a.classList.toggle('active', /siparisler\/kanban/.test(h));
    if (a.dataset.page === 'siparisler' && /siparisler\/kanban/.test(h)) a.classList.remove('active');
  });
  // Sayfa başlığındaki çizgi, menüde açık olan bölümün rengini alır
  const on = L.$('#nav a.active');
  document.documentElement.dataset.sec = on ? on.closest('.nav-grp').dataset.sec : '1';
};

function setupSearch() {
  const input = document.getElementById('globalSearch');
  const box = document.getElementById('searchResults');
  let sel = -1;
  let links = [];
  const close = () => { box.hidden = true; sel = -1; };
  const run = L.debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) { close(); return; }
    const [orders, customers, products] = await Promise.all([
      L.call('orders.list', { search: q, includeArchived: true }, { quiet: true }).catch(() => []),
      L.call('customers.list', { search: q }, { quiet: true }).catch(() => []),
      L.call('products.list', { search: q, includeInactive: true }, { quiet: true }).catch(() => []),
    ]);
    const grp = (title, arr, fn) => (arr.length ? `<div class="grp">${title}</div>${arr.map(fn).join('')}` : '');
    box.innerHTML = grp('Siparişler', orders.slice(0, 6), (o) => `<a data-go="order:${o.id}"><span><b>${L.esc(o.order_no)}</b> · ${L.esc(o.ship_name)}</span>${L.statusPill(o.status)}</a>`)
      + grp('Müşteriler', customers.slice(0, 5), (c) => `<a data-go="cust:${c.id}"><span>${L.esc(c.first_name)} ${L.esc(c.last_name || '')}</span><span class="muted small">${L.esc(c.phone || (c.instagram ? '@' + c.instagram : ''))}</span></a>`)
      + grp('Ürünler', products.slice(0, 5), (p) => `<a data-go="prod:${p.id}"><span>${L.esc(p.name)}</span><span class="muted small">${L.money(p.price_kurus)}</span></a>`)
      || '<div class="muted small" style="padding:12px">Sonuç bulunamadı.</div>';
    box.hidden = false;
    links = L.$$('[data-go]', box);
    links.forEach((a) => { a.onmousedown = (e) => { e.preventDefault(); open(a.dataset.go); }; });
  }, 200);
  const open = (target) => {
    const [kind, id] = target.split(':');
    close();
    input.value = '';
    input.blur();
    if (kind === 'order') L.openOrder(Number(id));
    if (kind === 'cust') L.openCustomer(Number(id));
    if (kind === 'prod') L.editProduct(Number(id), () => { if (/urunler/.test(location.hash)) L.render(); });
  };
  input.oninput = run;
  input.onblur = () => setTimeout(close, 150);
  input.onkeydown = (e) => {
    if (box.hidden || !links.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
      links.forEach((a, i) => a.classList.toggle('sel', i === sel));
    } else if (e.key === 'Enter') { e.preventDefault(); open(links[Math.max(0, sel)].dataset.go); } else if (e.key === 'Escape') { close(); input.blur(); }
  };
}

L.boot = async (reloadOnly = false) => {
  L.state.info = await L.sys('sys.info');
  L.state.settings = await L.call('settings.get');
  L.state.statuses = await L.call('meta.statuses');
  L.applyTheme();
  L.applyBranding();
  if (!reloadOnly) {
    drawNav();
    setupSearch();
    const app = document.getElementById('app');
    if (localStorage.getItem('lume.collapsed') === '1') app.classList.add('collapsed');
    const cb = document.getElementById('collapseBtn');
    cb.innerHTML = L.icon('menu');
    cb.onclick = () => { app.classList.toggle('collapsed'); localStorage.setItem('lume.collapsed', app.classList.contains('collapsed') ? '1' : '0'); };
    document.getElementById('themeBtn').onclick = async () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      L.state.settings = await L.call('settings.set', { theme: next });
      L.applyTheme();
      L.render();
    };
    document.getElementById('topActions').innerHTML = `<button class="btn primary" id="topNew" title="Ctrl+N">${L.icon('plus')} Yeni sipariş</button>`;
    document.getElementById('topNew').onclick = () => L.go('#/yeni-siparis');
    document.addEventListener('keydown', (e) => {
      if (!e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === 'k') { e.preventDefault(); document.getElementById('globalSearch').focus(); }
      if (k === 'n') { e.preventDefault(); L.go('#/yeni-siparis'); }
      if (k === 'b') { e.preventDefault(); document.getElementById('collapseBtn').click(); }
    });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', L.applyTheme);
    window.addEventListener('hashchange', L.render);
    window.lume.onDataReloaded(async () => {
      L.toast('Veriler başka bir bilgisayardaki değişikliklerle güncellendi.', 'info');
      await L.boot(true);
    });
  }
  await L.render();
  if (!reloadOnly) setTimeout(() => L.checkUpdate(false), 2500);
};

// Güncelleme: İndirilenler / Masaüstü / seçilen klasörde daha yeni kurulum dosyası varsa üst çubukta düğme çıkar
L.installUpdate = async (u) => {
  if (!(await L.confirm(`Sürüm ${u.version} kurulsun mu?`, { detail: `Program kapanır, önce verileriniz yedeklenir ve kurulum başlar. Verileriniz silinmez.\n${u.file}` }))) return;
  await L.sys('sys.updateInstall', { file: u.file });
  L.toast('Kurulum başlatılıyor…', 'info');
};
L.checkUpdate = async (manual) => {
  const r = await L.sys('sys.updateCheck').catch(() => null);
  if (!r) return null;
  const box = document.getElementById('topActions');
  const old = document.getElementById('updBtn');
  if (old) old.remove();
  if (r.update) {
    const b = document.createElement('button');
    b.className = 'btn'; b.id = 'updBtn'; b.style.borderColor = 'var(--teal)';
    b.innerHTML = `${L.icon('download')} Güncelleme var: ${L.esc(r.update.version)}`;
    b.title = r.update.file;
    b.onclick = () => L.installUpdate(r.update);
    box.prepend(b);
    if (!manual) L.toast(`Yeni sürüm bulundu: ${r.update.version}. Üst çubuktaki "Güncelleme var" düğmesiyle kurabilirsiniz.`, 'info', 6000);
  } else if (manual) L.toast(`Program güncel (sürüm ${r.current}). Yeni kurulum dosyası bulunamadı.`, 'success');
  return r;
};

L.boot();
