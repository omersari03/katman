'use strict';
// Aracı sunucuyu (src/kopru/worker.mjs) kullanıcının kendi Cloudflare hesabına kurar. Yetki belgesi (API token) yalnız kurulum
// sırasında kullanılır, hiçbir yere yazılmaz. Kaynak: developers.cloudflare.com (Workers Scripts / Subdomains API), 24.12.2026.
const { UserError } = require('./services');

const API = 'https://api.cloudflare.com/client/v4';
const TAG = 'v1'; // Kopru sınıfının kurulum adımı; sınıf adı değişirse artar
// Belge sayfası gereken iki yetki seçili olarak açılır; kullanıcı yalnız onaylar ve kopyalar
const TOKEN_URL = `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent(JSON.stringify([{ key: 'workers_scripts', type: 'edit' }, { key: 'account_settings', type: 'read' }]))}&accountId=*&zoneId=all&name=${encodeURIComponent('Atölye telefon bağlantısı')}`;

/** @returns {Promise<string>} aracı sunucunun adresi (ör. katman-1a2b.hesap.workers.dev) */
async function install({ token, name, key, code, random, fetch = globalThis.fetch, api = API }) {
  if (!/^[\w-]{30,200}$/.test(token)) throw new UserError('Bu bir Cloudflare belgesine benzemiyor. Cloudflare\'in gösterdiği uzun kodun tamamını kopyalayıp yapıştırın.');
  const call = async (method, path, body) => {
    let r;
    const form = body instanceof FormData;
    try {
      r = await fetch(api + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) }, body: body && !form ? JSON.stringify(body) : body, signal: AbortSignal.timeout(60000) });
    } catch (_) { throw new UserError('Cloudflare\'e ulaşılamadı. İnternet bağlantınızı denetleyip yeniden deneyin.'); }
    const j = await r.json().catch(() => null);
    if (r.ok && j && j.success !== false) return j.result;
    const first = (j && j.errors && j.errors[0]) || {};
    throw Object.assign(new Error(`${method} ${path.replace(/[a-f0-9]{32}/g, '…')}: ${r.status} ${first.code || ''} ${first.message || ''}`), { status: r.status, code: first.code, text: first.message });
  };
  const explain = (what) => (e) => {
    if (e instanceof UserError) throw e;
    if (e.status === 401 || /invalid access token/i.test(e.text) || (e.status === 400 && [6003, 6111].includes(e.code))) throw new UserError('Cloudflare bu belgeyi kabul etmedi. Belgenin tamamını kopyaladığınızdan emin olun veya yenisini oluşturun.');
    if (e.status === 403) throw new UserError('Belgenin yetkisi yetmiyor. Belgeyi buradaki "Belge sayfasını aç" düğmesiyle oluşturun ve seçili yetkileri değiştirmeyin.');
    if (e.status === 429) throw new UserError('Cloudflare çok fazla istek aldı. Birkaç dakika sonra yeniden deneyin.');
    throw Object.assign(new UserError(`${what} Cloudflare'in yanıtı: ${e.text || e.status || e.message}`), { cause: e });
  };

  const list = await call('GET', '/accounts?per_page=50').catch(explain('Hesap okunamadı.'));
  if (!Array.isArray(list) || !list.length) throw new UserError('Belgede hesap görünmüyor. Belgeyi "Belge sayfasını aç" düğmesiyle yeniden oluşturun.');
  const at = `/accounts/${list[0].id}/workers`;

  let sub = await call('GET', `${at}/subdomain`).then((r) => r && r.subdomain).catch((e) => { if (e.status === 404 || e.code === 10007) return null; return explain('Adres okunamadı.')(e); });
  if (!sub) sub = (await call('PUT', `${at}/subdomain`, { subdomain: `atolye-${random}` }).catch(explain('Hesaba adres alınamadı.'))).subdomain;

  const old = (await call('GET', `${at}/scripts`).catch(explain('Hesaptaki sunucular okunamadı.')) || []).find((s) => s.id === name);
  const form = new FormData();
  form.set('metadata', new Blob([JSON.stringify({
    main_module: 'worker.mjs', compatibility_date: '2026-01-01',
    bindings: [{ type: 'durable_object_namespace', name: 'KOPRU', class_name: 'Kopru' }, { type: 'secret_text', name: 'ANAHTAR', text: key }],
    ...(old && old.migration_tag === TAG ? {} : { migrations: { new_tag: TAG, new_sqlite_classes: ['Kopru'] } }),
  })], { type: 'application/json' }));
  form.set('worker.mjs', new Blob([code], { type: 'application/javascript+module' }), 'worker.mjs');
  await call('PUT', `${at}/scripts/${name}`, form).catch(explain('Aracı sunucu yüklenemedi.'));
  await call('POST', `${at}/scripts/${name}/subdomain`, { enabled: true, previews_enabled: false }).catch(explain('Aracı sunucu açılamadı.'));
  return `${name}.${sub}.workers.dev`;
}

module.exports = { install, TOKEN_URL };
