'use strict';
// Ortak yardımcılar: biçimlendirme, API çağrısı, modal, bildirim, tablo, router.
const L = (window.L = { pages: {}, state: {} });
L.phone = (window.lume && window.lume.phone) || null; // telefonda çalışıyorsa src/phone/phone.js verir

// ---------------------------------------------------------------- simgeler
const ICON_PATHS = {
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.5L22 8H6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  board: '<rect x="3" y="3" width="5" height="18" rx="1.5"/><rect x="10" y="3" width="5" height="12" rx="1.5"/><rect x="17" y="3" width="4" height="8" rx="1.5"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  spool: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M3 12h6M15 12h6"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2.5"/><path d="M3 10h18"/><path d="M16 15h2"/><path d="M6 6V4.5A1.5 1.5 0 0 1 7.5 3H17"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  printer3d: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 8h18"/><path d="M10 8v4h4V8"/><path d="M12 12v2"/><path d="M7 18h10"/>',
  printer: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>',
  truck: '<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
  money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6"/><path d="M10 11v6M14 11v6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  insta: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.6-.8 1.6-1.6 0-.5-.2-.8-.5-1.1-.3-.3-.5-.7-.5-1.1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4.1-4-7.6-9-7.6z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  layersplus: '<path d="m12 2 10 5-10 5L2 7z"/><path d="M2 12l10 5 10-5"/><path d="M19 17v6M16 20h6"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.5 2.8.7a2 2 0 0 1 1.7 2z"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.7A8.4 8.4 0 1 1 21 11.5z"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  calc: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h8"/>',
};
L.icon = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name] || ''}</svg>`;

// ---------------------------------------------------------------- biçimlendirme
L.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const moneyFmt = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
L.money = (k) => moneyFmt.format((Number(k) || 0) / 100 || 0); // || 0: eksi sıfır "-₺0,00" görünmesin
// Kâr gibi eksi olabilen tutar: artı yeşil, eksi kırmızı
L.moneySigned = (k) => `<span class="${k >= 0 ? 'pos' : 'neg'}">${L.money(k)}</span>`;
L.moneyShort = (k) => {
  const v = (Number(k) || 0) / 100;
  if (Math.abs(v) >= 1e6) return (v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' Mn ₺';
  if (Math.abs(v) >= 1e4) return (v / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' B ₺';
  return v.toLocaleString('tr-TR', { maximumFractionDigits: 0 }) + ' ₺';
};
L.num = (n, d = 0) => (Number(n) || 0).toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: 0 });
L.pct = (n) => '%' + (Number(n) || 0).toLocaleString('tr-TR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
L.kurusToInput = (k) => (k === null || k === undefined || k === '' ? '' : ((Number(k) || 0) / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }));
// "1.234,50" / "1234.5" / "1234,5" -> kuruş (tam sayı). Boş -> null. Geçersiz -> NaN
L.parseMoney = (s) => {
  let t = String(s ?? '').replace(/[₺\s]|TL/gi, '');
  if (t === '') return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const v = Number(t);
  return Number.isFinite(v) ? Math.round(v * 100) : NaN;
};
L.parseNum = (s) => { const t = String(s ?? '').trim().replace(',', '.'); if (t === '') return null; const v = Number(t); return Number.isFinite(v) ? v : NaN; };
L.date = (iso) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '—');
L.dateTime = (ts) => (ts ? `${L.date(ts)} ${ts.slice(11, 16)}` : '—');
L.today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(new Date());
L.addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
L.minutes = (m) => { m = Math.round(Number(m) || 0); const h = Math.floor(m / 60); const r = m % 60; return h ? `${h} sa ${r ? r + ' dk' : ''}`.trim() : `${r} dk`; };
L.grams = (g) => { g = Number(g) || 0; return g >= 1000 ? L.num(g / 1000, 2) + ' kg' : L.num(g, 1) + ' g'; };
L.uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
L.initial = (s) => L.esc(String(s || '?').trim().charAt(0).toLocaleUpperCase('tr-TR'));
L.imgUrl = (name) => (name ? L.state.info.imagesUrl + encodeURIComponent(name) : '');
// İşletmenin kendi logosu seçildiyse o, yoksa programın logosu (kenar çubuğu, sipariş özeti, kargo etiketi)
L.logoUrl = () => { const f = L.state.settings && L.state.settings.business_logo; return f ? L.imgUrl(f) : L.state.info.logoUrl; };

L.STATUS_COLOR = {
  alindi: 'var(--blue)', tasarim: 'var(--pink)', sirada: 'var(--indigo)', uretimde: 'var(--orange)', uretildi: '#65A30D', son_islem: 'var(--purple)',
  kalite: 'var(--teal)', paketlendi: 'var(--amber)', kargoda: 'var(--cyan)', teslim: 'var(--green)', beklemede: 'var(--slate)', iptal: 'var(--red)', iade: 'var(--wine)',
};
L.PAY_COLOR = { 'Ödenmedi': 'var(--red)', 'Kısmi ödendi': 'var(--orange)', 'Tamamı ödendi': 'var(--green)', 'Fazla ödeme': 'var(--purple)', 'İade bekliyor': 'var(--wine)', 'İade edildi': 'var(--slate)' };
L.statusLabel = (k) => (L.state.statuses.find((s) => s.key === k) || { label: k }).label;
L.statusPill = (k) => `<span class="pill" style="--c:${L.STATUS_COLOR[k] || 'var(--slate)'}">${L.esc(L.statusLabel(k))}</span>`;
L.payPill = (p) => `<span class="pill" style="--c:${L.PAY_COLOR[p] || 'var(--slate)'}">${L.esc(p)}</span>`;

// ---------------------------------------------------------------- API
class Handled extends Error {}
L.Handled = Handled;
L.call = async (method, args, { quiet = false } = {}) => {
  const r = await window.lume.api(method, args);
  if (!r.ok) { if (!quiet) L.toast(r.error, 'error'); throw new Handled(r.error); }
  return r.data;
};
L.sys = async (channel, args, { quiet = false } = {}) => {
  const r = await window.lume.sys(channel, args);
  if (!r.ok) { if (!quiet) L.toast(r.error, 'error'); throw new Handled(r.error); }
  return r.data;
};
// Satış kanalları: Ayarlar → Listeler'deki kanallar; Trendyol ve Dolap her zaman seçilebilir (kesintileri ayrı hesaplanır)
L.MARKETS = ['Trendyol', 'Dolap'];
L.channels = () => [...new Set([...(L.state.settings.channels || []), 'Instagram', ...L.MARKETS].filter(Boolean))];
// Siparişteki kesintinin açıklaması: "%3 + ₺2,50"
L.feeText = (o) => [o.commission_rate ? `%${L.num(o.commission_rate, 1)}` : '', o.sale_fee_kurus ? L.money(o.sale_fee_kurus) : ''].filter(Boolean).join(' + ');
L.feeLabel = (channel) => (L.MARKETS.includes(channel) ? `${channel} kesintisi` : 'Satış komisyonu');
// Alıcıya ulaşma: Ara (yalnız telefonda), WhatsApp, Instagram, Haritada aç. Yalnız bilgisi olan düğme çıkar; ileti gönderilmeden önce görülür.
L.waPhone = (p) => { const d = String(p || '').replace(/\D/g, '').replace(/^00/, ''); return /^0?5\d{9}$/.test(d) ? `90${d.slice(-10)}` : d.length >= 11 && !d.startsWith('0') ? d : ''; };
L.contactHtml = ({ phone, instagram, address, text = '' }) => {
  const wa = L.waPhone(phone); const ig = String(instagram || '').replace(/^@/, '').trim();
  const b = (url, icon, label) => `<button type="button" class="btn sm" data-reach="${L.esc(url)}">${L.icon(icon)} ${label}</button>`;
  const list = [
    phone && L.phone && L.phone.dial ? b(`tel:${String(phone).replace(/[^\d+]/g, '')}`, 'phone', 'Ara') : '',
    wa ? b(`https://wa.me/${wa}${text ? `?text=${encodeURIComponent(text)}` : ''}`, 'chat', 'WhatsApp') : '',
    /^[\w.]{1,30}$/.test(ig) ? b(`https://www.instagram.com/${ig}/`, 'insta', 'Instagram') : '',
    address ? b(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`, 'pin', 'Harita') : '',
  ].join('');
  return list ? `<div class="reach">${list}</div>` : '';
};
L.contactBind = (root) => L.$$('[data-reach]', root).forEach((b) => { b.onclick = () => (b.dataset.reach.startsWith('tel:') ? L.phone.dial(b.dataset.reach.slice(4)) : L.sys('sys.openExternal', { url: b.dataset.reach })); });
// Programa yüklenmiş dosya veya görseli bilgisayara kaydeder
L.downloadFile = async (file, name) => {
  const r = await L.sys('sys.stlExport', { file, name });
  if (r) L.toast(r.source === 'arsiv' ? 'Dosya kaydedildi (yedek arşivinden alındı).' : 'Dosya kaydedildi.', 'success');
};
L.downloadImage = async (file, name) => { if (await L.sys('sys.imageExport', { file, name })) L.toast('Görsel kaydedildi.', 'success'); };
window.addEventListener('unhandledrejection', (e) => {
  if (e.reason instanceof Handled) { e.preventDefault(); return; }
  L.toast('Beklenmeyen hata: ' + (e.reason && e.reason.message ? e.reason.message : e.reason), 'error');
});

// ---------------------------------------------------------------- bildirim
L.toast = (msg, type = 'info', ms = 3800) => {
  const box = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.remove(), type === 'error' ? ms + 2500 : ms);
};

// ---------------------------------------------------------------- modal
L.modal = ({ title, body = '', size = '', actions = [], onOpen, onClose, headExtra = '' }) => {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true">
    <div class="modal-head"><h2>${L.esc(title)}</h2>${headExtra}<button class="btn ghost icon" data-close title="Kapat (Esc)">${L.icon('x')}</button></div>
    <div class="modal-body">${body}</div>
    ${actions.length ? `<div class="modal-foot">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-act="${i}">${a.label}</button>`).join('')}</div>` : ''}
  </div>`;
  const root = back.querySelector('.modal');
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    back.remove();
    document.removeEventListener('keydown', onKey, true);
    if (onClose) onClose();
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && document.querySelectorAll('.modal-back').length && document.querySelector('.modal-back:last-of-type') === back) { e.stopPropagation(); close(); }
  };
  document.addEventListener('keydown', onKey, true);
  back.addEventListener('mousedown', (e) => { if (e.target === back) back.dataset.down = '1'; });
  back.addEventListener('mouseup', (e) => { if (e.target === back && back.dataset.down) close(); delete back.dataset.down; });
  root.querySelector('[data-close]').onclick = close;
  root.querySelectorAll('[data-act]').forEach((b) => {
    b.onclick = async () => {
      const a = actions[Number(b.dataset.act)];
      if (!a.onClick) { close(); return; }
      b.disabled = true;
      try {
        const res = await a.onClick(root, close);
        if (res !== false) close();
      } catch (e) {
        if (!(e instanceof Handled)) L.toast(e.message || String(e), 'error');
      } finally { b.disabled = false; }
    };
  });
  document.body.appendChild(back);
  if (onOpen) onOpen(root, close);
  const first = root.querySelector('.modal-body input:not([type=hidden]):not([readonly]), .modal-body select, .modal-body textarea');
  if (first) setTimeout(() => first.focus(), 30);
  return { root, close };
};
// fn kutuları yeniden çizerse yazılmakta olan kutuya ve imlecin yerine geri dönülür
L.keepFocus = (root, fn) => {
  const a = document.activeElement;
  const sel = a && a !== root && root.contains(a) ? [...a.attributes].filter((x) => x.name === 'id' || x.name === 'name' || x.name.startsWith('data-')).map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join('') : '';
  const i = sel ? L.$$(sel, root).indexOf(a) : -1;
  const at = i >= 0 && /^(text|search)$/.test(a.type || '') ? [a.selectionStart, a.selectionEnd] : null;
  fn();
  const b = i >= 0 && !a.isConnected ? L.$$(sel, root)[i] : null;
  if (!b) return;
  b.focus();
  if (at && b.setSelectionRange) b.setSelectionRange(...at);
};
// Açık pencereleri kendi Kapat düğmeleriyle kapatır (kapanış işlemleri çalışır)
L.closeModals = () => { [...document.querySelectorAll('.modal-back [data-close]')].reverse().forEach((b) => b.click()); };
// true / no düğmesinde false / seçim yapılmadan kapatılırsa null
L.confirm = (message, { title = 'Onay', ok = 'Evet', no = 'Vazgeç', danger = false, detail = '' } = {}) => new Promise((resolve) => {
  let answer = null;
  L.modal({
    title, body: `<p style="margin:0 0 6px">${L.esc(message)}</p>${detail ? `<p class="muted small" style="margin:0">${L.esc(detail)}</p>` : ''}`,
    actions: [{ label: no, onClick: () => { answer = false; } }, { label: ok, cls: danger ? 'danger solid' : 'primary', onClick: () => { answer = true; } }],
    onClose: () => resolve(answer),
  });
});
// Kalıcı silme: önce engel kontrolü (kullanılmış kayıt silinmez, nedeni ve alternatif gösterilir), sonra açık onay.
// kind: 'filaments' | 'customers' | 'orders' | 'products' | 'printers' | 'printerCatalog'
// alt: { label, run } — engel varsa sunulacak alternatif işlem (ör. Pasife al)
L.deleteRecord = async (kind, id, { onDone, alt } = {}) => {
  const c = await L.call(`${kind}.deleteCheck`, { id });
  if (!c.ok) {
    L.modal({
      title: 'Kalıcı olarak silinemez',
      body: `<p style="margin:0 0 8px"><b>${L.esc(c.label)}</b> başka kayıtlarda kullanıldığı için silinemez; silinirse geçmiş siparişler, raporlar ve stok hesabı bozulur.</p>
        <ul class="small" style="margin:0 0 8px 18px;padding:0">${c.reasons.map((r) => `<li>${L.esc(r)}</li>`).join('')}</ul>
        ${c.alternative ? `<div class="note-box small">${L.esc(c.alternative)}</div>` : ''}`,
      actions: [{ label: 'Kapat' }, ...(alt ? [{ label: alt.label, cls: 'primary', onClick: async () => { await alt.run(); if (onDone) onDone(); } }] : [])],
    });
    return false;
  }
  const yes = await L.confirm(`"${c.label}" kalıcı olarak silinecek. Bu işlem geri alınamaz.`, {
    title: 'Kalıcı olarak sil', ok: 'Kalıcı olarak sil', danger: true,
    detail: 'Silmeden hemen önce otomatik yedek alınır (Ayarlar → Yedekleme). Silme işlem kaydına yazılır.',
  });
  if (!yes) return false;
  await L.call(`${kind}.delete`, { id });
  L.toast(`"${c.label}" silindi. Silme öncesi yedek alındı.`, 'success');
  if (onDone) onDone();
  return true;
};
// Basit form penceresi: fields = [{name,label,type,value,options,required,col,help}]
L.form = ({ title, fields, submit = 'Kaydet', size = '', intro = '', onSubmit }) => L.modal({
  title, size,
  body: `${intro}<div class="form-grid">${fields.map(L.fieldHtml).join('')}</div>`,
  actions: [{ label: 'Vazgeç' }, { label: submit, cls: 'primary', onClick: async (root) => onSubmit(L.readForm(root), root) }],
});
L.fieldHtml = (f) => {
  const col = f.col || 'c12';
  if (f.type === 'section') return `<div class="form-section c12">${L.esc(f.label)}</div>`;
  const req = f.required ? ' <b>*</b>' : '';
  const v = f.value ?? '';
  let input;
  if (f.type === 'select') {
    input = `<select name="${f.name}">${(f.options || []).map((o) => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${L.esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${L.esc(lab)}</option>`; }).join('')}</select>`;
  } else if (f.type === 'textarea') {
    input = `<textarea name="${f.name}" placeholder="${L.esc(f.placeholder || '')}">${L.esc(v)}</textarea>`;
  } else if (f.type === 'check') {
    return `<label class="check ${col}"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> ${L.esc(f.label)}</label>`;
  } else if (f.type === 'money') {
    input = `<div class="input-suffix"><input type="text" inputmode="decimal" name="${f.name}" data-type="money" value="${L.esc(v === '' ? '' : L.kurusToInput(v))}" placeholder="0,00"><em>₺</em></div>`;
  } else if (f.type === 'number') {
    input = `<div class="input-suffix"><input type="text" inputmode="decimal" name="${f.name}" data-type="number" value="${L.esc(v)}" placeholder="${L.esc(f.placeholder || '')}">${f.suffix ? `<em>${f.suffix}</em>` : ''}</div>`;
  } else {
    input = `<input type="${f.type || 'text'}" name="${f.name}" value="${L.esc(v)}" placeholder="${L.esc(f.placeholder || '')}" ${f.readonly ? 'readonly' : ''}>`;
  }
  return `<label class="field ${col}"><span>${L.esc(f.label)}${req}</span>${input}${f.help ? `<small>${L.esc(f.help)}</small>` : ''}</label>`;
};
// Görselli seçim listesi: dosyadaki ürünlerden / tablalardan hangileri. rows: [{ id, no, image, title, sub, right, qty, checked }]
L.pickList = (rows, { qty = false, locked = false } = {}) => `<div class="pick-list" data-picklist>
  ${rows.length > 1 ? `<label class="check pick-all"><input type="checkbox" data-pall ${rows.every((r) => r.checked) ? 'checked' : ''} ${locked ? 'disabled' : ''}> Hepsini seç</label>` : ''}
  ${rows.map((r) => `<div class="pick-row"><label class="pick-main"><input type="checkbox" data-pid="${r.id}" ${r.checked ? 'checked' : ''} ${locked ? 'disabled' : ''}>${r.image ? `<img src="${L.imgUrl(r.image)}" alt="">` : `<span class="pp-no">${r.no === undefined ? L.icon('box') : L.esc(r.no ?? '')}</span>`}
    <span><b>${L.esc(r.title)}</b><span class="muted small">${r.sub || ''}</span></span></label>${r.right ? `<b class="nowrap">${r.right}</b>` : ''}${qty ? `<div class="input-suffix pick-qty"><input type="text" inputmode="numeric" data-pqty="${r.id}" value="${r.qty || 1}" aria-label="${L.esc(r.title)} adedi"><em>ad.</em></div>` : ''}</div>`).join('')}</div>`;
L.pickBind = (root, onChange = () => {}) => {
  const all = root.querySelector('[data-pall]');
  const boxes = [...root.querySelectorAll('[data-pid]')];
  const sync = () => { if (all) { const n = boxes.filter((b) => b.checked).length; all.checked = n === boxes.length; all.indeterminate = n > 0 && n < boxes.length; } onChange(); };
  if (all) all.onchange = () => { boxes.forEach((b) => { b.checked = all.checked; }); sync(); };
  boxes.forEach((b) => { b.onchange = sync; });
  // Adet yazılan satır seçilmiş sayılır
  root.querySelectorAll('[data-pqty]').forEach((q) => { q.onfocus = () => q.select(); q.oninput = () => { boxes.find((b) => b.dataset.pid === q.dataset.pqty).checked = Number(q.value) > 0; sync(); }; });
  sync();
};
// Seçilenler: [{ id, qty }]; adet geçersizse hata
L.pickRead = (root) => [...root.querySelectorAll('[data-pid]')].filter((b) => b.checked).map((b) => {
  const el = root.querySelector(`[data-pqty="${b.dataset.pid}"]`);
  const qty = el ? Number(el.value.trim()) : 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > 9999) { el.classList.add('invalid'); el.focus(); throw new Error('Adet en az 1 olan tam sayı olmalı.'); }
  return { id: Number(b.dataset.pid), qty };
});
// En küçük – en büyük değer (dosyadaki ürünlerin gramı, süresi, fiyatı)
L.minMax = (list, fmt) => { const a = Math.min(...list); const b = Math.max(...list); return a === b ? fmt(a) : `${fmt(a)} – ${fmt(b)}`; };
// Tablası ayrı satılan ürünün satırları (varyasyonları)
L.plateItems = (p) => (p && p.separate ? p.variants.filter((v) => v.plate) : []);
L.plateRows = (p) => L.plateItems(p).map((v) => ({ id: v.id, no: v.plate, image: v.image, title: v.name, sub: `${L.num(v.weight_g, 1)} g · ${L.minutes(v.print_minutes)}${v.filament_name ? ` · ${L.esc(v.filament_name)}` : ''}` }));
L.readForm = (root) => {
  const o = {};
  root.querySelectorAll('[name]').forEach((el) => {
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.dataset.type === 'money') {
      const v = L.parseMoney(el.value);
      el.classList.toggle('invalid', Number.isNaN(v));
      if (Number.isNaN(v)) throw new Error('Tutar alanında geçersiz değer var.');
      o[el.name] = v;
    } else if (el.dataset.type === 'number') {
      const v = L.parseNum(el.value);
      el.classList.toggle('invalid', Number.isNaN(v));
      if (Number.isNaN(v)) throw new Error('Sayı alanında geçersiz değer var.');
      o[el.name] = v;
    } else o[el.name] = el.value;
  });
  return o;
};

// ---------------------------------------------------------------- tablo (sıralama + sayfalama + sütun gizleme)
// columns: [{key,label,cls,render(row),sort(row)->value,hidden}]
// card(row): telefonda tablo yerine çizilecek kısa kart; verilmezse her satır, sütun adlarıyla kart olur
const TR_SORT = new Intl.Collator('tr', { numeric: true });
L.table = (container, { columns, rows, onRow, empty = 'Kayıt bulunamadı.', pageSize = 50, id, footer, card }) => {
  const hiddenKey = id ? `lume.cols.${id}` : null;
  const hidden = new Set(hiddenKey ? JSON.parse(localStorage.getItem(hiddenKey) || '[]') : []);
  let sortKey = null;
  let dir = 1;
  let page = 0;
  const draw = () => {
    const cols = columns.filter((c) => !hidden.has(c.key));
    let data = rows.slice();
    if (sortKey) {
      const c = columns.find((x) => x.key === sortKey);
      const get = c.sort || ((r) => r[c.key]);
      data.sort((a, b) => { const x = get(a); const y = get(b); return (typeof x === 'string' && typeof y === 'string' ? TR_SORT.compare(x, y) : x > y ? 1 : x < y ? -1 : 0) * dir; });
    }
    const pages = Math.max(1, Math.ceil(data.length / pageSize));
    page = Math.min(page, pages - 1);
    const slice = data.slice(page * pageSize, page * pageSize + pageSize);
    const list = !!(L.phone && card);
    const sorts = columns.filter((c) => c.label && !c.nosort);
    const tools = !id ? '' : !L.phone ? `<div class="row" style="justify-content:flex-end;margin:-6px 0 6px"><button class="btn ghost sm" data-cols>${L.icon('menu')} Sütunlar</button></div>`
      : rows.length > 1 ? `<div class="list-tools"><span class="muted small">${rows.length} kayıt</span><select data-sortby aria-label="Sırala"><option value="">Varsayılan sıra</option>${sorts.map((c) => `<option value="${c.key}" ${c.key === sortKey ? 'selected' : ''}>${L.esc(c.label)}</option>`).join('')}</select>${sortKey ? `<button type="button" class="btn icon sm" data-sortdir aria-label="${dir > 0 ? 'Küçükten büyüğe; değiştir' : 'Büyükten küçüğe; değiştir'}">${dir > 0 ? '▲' : '▼'}</button>` : ''}</div>` : '';
    container.innerHTML = list && slice.length ? `${tools}
      <div class="list">${slice.map((r, i) => `<div class="list-item ${onRow ? 'click' : ''}" ${onRow ? 'role="button" tabindex="0"' : ''} data-i="${page * pageSize + i}">${card(r)}</div>`).join('')}</div>
      ${footer ? `<div class="list-foot">${columns.filter((c) => footer[c.key]).map((c) => `<span><span class="muted">${L.esc(c.label)}</span> <b>${footer[c.key]}</b></span>`).join('')}</div>` : ''}
      ${pages > 1 ? `<div class="pager">Sayfa ${page + 1}/${pages} <button class="btn sm" data-p="-1" ${page ? '' : 'disabled'}>‹ Önceki</button><button class="btn sm" data-p="1" ${page < pages - 1 ? '' : 'disabled'}>Sonraki ›</button></div>` : ''}` : `${tools}
      <div class="table-wrap"><table class="t cards"><thead><tr>${cols.map((c) => `<th class="${c.cls || ''} ${c.nosort ? '' : 'sortable'}" data-k="${c.key}">${L.esc(c.label)}${sortKey === c.key ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
      <tbody>${slice.length ? slice.map((r, i) => `<tr class="${onRow ? 'click' : ''}" data-i="${page * pageSize + i}">${cols.map((c) => `<td class="${c.cls || ''}" data-l="${L.esc(c.label)}">${c.render ? c.render(r) : L.esc(r[c.key])}</td>`).join('')}</tr>`).join('')
        : `<tr><td colspan="${cols.length}"><div class="empty"><div class="ico">${L.icon('layers')}</div><h4>${L.esc(empty)}</h4></div></td></tr>`}</tbody>
      ${footer && slice.length ? `<tfoot><tr>${cols.map((c) => `<td class="${c.cls || ''}" data-l="${L.esc(c.label)}">${footer[c.key] ?? ''}</td>`).join('')}</tr></tfoot>` : ''}
      </table></div>
      ${pages > 1 ? `<div class="pager">${data.length} kayıt · Sayfa ${page + 1}/${pages} <button class="btn sm" data-p="-1" ${page ? '' : 'disabled'}>‹ Önceki</button><button class="btn sm" data-p="1" ${page < pages - 1 ? '' : 'disabled'}>Sonraki ›</button></div>` : `<div class="pager">${data.length} kayıt</div>`}`;
    container.querySelectorAll('th.sortable').forEach((th) => { th.onclick = () => { if (sortKey === th.dataset.k) dir = -dir; else { sortKey = th.dataset.k; dir = 1; } draw(); }; });
    container.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { page += Number(b.dataset.p); draw(); }; });
    if (onRow) container.querySelectorAll('tbody tr[data-i], .list-item[data-i]').forEach((tr) => {
      tr.onclick = (e) => { if (e.target.closest('button, a, input, select')) return; onRow(data[Number(tr.dataset.i)]); };
      if (list) tr.onkeydown = (e) => { if (e.key === 'Enter' && e.target === tr) onRow(data[Number(tr.dataset.i)]); };
    });
    const by = container.querySelector('[data-sortby]');
    if (by) by.onchange = () => { sortKey = by.value || null; dir = 1; page = 0; draw(); };
    const turnBtn = container.querySelector('[data-sortdir]');
    if (turnBtn) turnBtn.onclick = () => { dir = -dir; draw(); };
    const colsBtn = container.querySelector('[data-cols]');
    if (colsBtn) colsBtn.onclick = () => L.form({
      title: 'Görünen sütunlar', submit: 'Uygula',
      fields: columns.map((c) => ({ name: c.key, label: c.label, type: 'check', value: !hidden.has(c.key), col: 'c6' })),
      onSubmit: (v) => { hidden.clear(); for (const c of columns) if (!v[c.key]) hidden.add(c.key); localStorage.setItem(hiddenKey, JSON.stringify([...hidden])); draw(); },
    });
  };
  draw();
  return { redraw: draw };
};

L.emptyState = (title, text, actionHtml = '', icon = 'layers') => `<div class="empty"><div class="ico">${L.icon(icon)}</div><h4>${L.esc(title)}</h4><div>${L.esc(text)}</div>${actionHtml ? `<div class="mt">${actionHtml}</div>` : ''}</div>`;
// Art arda sorulan aynı istekte (arama kutusu, süzgeç) yalnız son sorunun yanıtı çizilir; geç gelen eski yanıt atılır
L.latest = (ask, draw) => { let n = 0; return async () => { const my = ++n; const r = await ask(); if (my === n) draw(r); }; };
L.debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
L.$ = (sel, root = document) => root.querySelector(sel);
L.$$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------------------------------------------------------------- router
L.go = (hash) => { if (location.hash === hash) L.render(); else location.hash = hash; };
L.render = async ({ quiet = false } = {}) => {
  const [name, ...rest] = (location.hash.replace(/^#\/?/, '') || 'panel').split('/');
  const page = L.pages[name] || L.pages.panel;
  L.$$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === name || (name === '' && a.dataset.page === 'panel')));
  // Her sayfa kendi kutusuna çizilir: yavaş bağlantıda geç gelen eski sayfa, sonradan açılanın üstüne yazamaz
  const root = document.getElementById('view');
  let view = root.firstElementChild;
  if (!quiet || !view) { view = document.createElement('div'); view.innerHTML = '<div class="loading">Yükleniyor…</div>'; root.replaceChildren(view); }
  try {
    await page(view, rest);
  } catch (e) {
    if (!view.isConnected) return;
    if (e instanceof Handled) view.innerHTML = L.emptyState('Sayfa yüklenemedi', e.message, '<button class="btn" data-retry>Tekrar dene</button>', 'alert');
    else { console.error(e); view.innerHTML = L.emptyState('Bir hata oluştu', e.message || String(e), '<button class="btn" data-retry>Tekrar dene</button>', 'alert'); }
  }
};
document.addEventListener('click', (e) => { if (e.target.closest('[data-retry]')) L.render(); });
// Kayıt başka yerden (telefon ↔ bilgisayar) değişti: açık sayfa yerinde yenilenir. Pencere açıksa veya yazı yazılıyorsa
// beklenir; bilgi girilen sayfalara dokunulmaz, yarım iş silinmez.
const ENTRY_PAGES = /^#\/(yeni-siparis|siparis-duzenle|ayarlar|pazaryeri)/;
let stale = null;
const freshen = async () => {
  const view = document.getElementById('view');
  const a = document.activeElement;
  if (document.querySelector('.modal-back') || (a && view.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  clearInterval(stale); stale = null;
  L.state.settings = await L.call('settings.get', undefined, { quiet: true });
  if (ENTRY_PAGES.test(location.hash)) return;
  const top = view.scrollTop;
  await L.render({ quiet: true });
  view.scrollTop = top;
};
L.refresh = () => { if (!stale) { stale = setInterval(() => freshen().catch(() => {}), 800); freshen().catch(() => {}); } };

// Ürün görseli küçük resimleri (sipariş listesi, pano, üretim hattı)
L.prodImg = (img, cls = '') => (img
  ? `<img class="pthumb ${cls}" src="${L.imgUrl(img)}" alt="" loading="lazy">`
  : `<span class="pthumb noimg ${cls}">${L.icon('box')}</span>`);
// "a.png|b.png" veya dizi → üst üste binen küçük resimler; fazlası "+N"
L.prodThumbs = (images, { max = 4, cls = '' } = {}) => {
  const list = (Array.isArray(images) ? images : String(images || '').split('|')).filter(Boolean);
  if (!list.length) return `<span class="pthumbs ${cls}">${L.prodImg(null)}</span>`;
  const more = list.length - max;
  return `<span class="pthumbs ${cls}">${list.slice(0, more > 0 ? max - 1 : max).map((x) => L.prodImg(x)).join('')}${more > 0 ? `<span class="pthumb more">+${more + 1}</span>` : ''}</span>`;
};
// Görsel dosyası silinmiş / taşınmışsa kırık resim yerine boş kutu gösterilir
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains('pthumb')) return;
  if (img.dataset.broken) return;
  img.dataset.broken = '1';
  img.classList.add('noimg');
  img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 40 40" fill="none" stroke="#9389AD" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>');
}, true);

// Yönetim paneli, Finans ve Raporlar aynı tarih aralığını kullanır (0.20.0): birinde seçilen aralık ötekilerde de geçerlidir.
L.range = () => L.state.range || (L.state.range = { from: L.today().slice(0, 8) + '01', to: L.today() });
const RANGE_CHIPS = [['bugun', 'Bugün'], ['hafta', 'Son 7 gün'], ['ay', 'Bu ay'], ['gecen', 'Geçen ay'], ['yil', 'Bu yıl']];
const rangeOf = (k) => {
  const t = L.today();
  if (k === 'bugun') return { from: t, to: t };
  if (k === 'hafta') return { from: L.addDays(t, -6), to: t };
  if (k === 'gecen') { const last = L.addDays(t.slice(0, 8) + '01', -1); return { from: last.slice(0, 8) + '01', to: last }; }
  if (k === 'yil') return { from: t.slice(0, 5) + '01-01', to: t };
  return { from: t.slice(0, 8) + '01', to: t };
};
L.rangeHtml = () => {
  const r = L.range();
  return `<div class="card range-card"><div class="filters">
    <label class="field"><span>Başlangıç</span><input type="date" data-range="from" value="${r.from}"></label>
    <label class="field"><span>Bitiş</span><input type="date" data-range="to" value="${r.to}"></label>
    <div class="chips">${RANGE_CHIPS.map(([k, l]) => { const x = rangeOf(k); return `<button type="button" class="chip ${x.from === r.from && x.to === r.to ? 'on' : ''}" data-rng="${k}">${l}</button>`; }).join('')}</div></div></div>`;
};
L.bindRange = (view) => {
  const r = L.range();
  L.$$('[data-range]', view).forEach((inp) => { inp.onchange = () => { if (!inp.value) return; r[inp.dataset.range] = inp.value; L.render(); }; });
  L.$$('[data-rng]', view).forEach((c) => { c.onclick = () => { Object.assign(r, rangeOf(c.dataset.rng)); L.render(); }; });
};
