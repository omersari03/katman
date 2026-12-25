'use strict';
// Ev dışından bağlantının bilgisayar tarafı (0.27.0). Bilgisayar, kullanıcının aracı sunucusuna (src/kopru/worker.mjs) dışarı doğru
// tek bir bağlantı açar; modemde kapı açılmaz. Aracıdan gelen istek buradaki telefon sunucusuna (phone.js) aynen verilir,
// yetki denetimi (telefona özel anahtar) orada yapılır.
const http = require('http');

const PATHS = /^\/(?:$|app\/?$|app\/[\w./-]+$|(?:nacl|link|giris)\.js$|giris\.css$|(?:icon|logo)\.png$|katman\.apk$|k\/[a-f0-9]{16}$)/;
const HOST = /^[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.workers\.dev$/;
const BODY_MAX = 16 * 1024 * 1024;
const HELD_MAX = 64 * 1024 * 1024; // aynı anda bellekte bekleyen istek gövdeleri
const CHUNK = 256 * 1024;
const WINDOW = 8;                  // aracının onaylamadığı en çok parça
const PING_MS = 25000;
const REQ = 1; const BODY = 2; const ACK = 3; const CANCEL = 4; const RES = 5; const DATA = 6; const END = 7;
const KEEP = ['content-type', 'content-disposition', 'content-security-policy', 'cache-control', 'x-content-type-options', 'referrer-policy', 'x-frame-options', 'location', 'service-worker-allowed'];

const frame = (type, id, data = Buffer.alloc(0)) => { const h = Buffer.alloc(5); h[0] = type; h.writeUInt32LE(id, 1); return Buffer.concat([h, data]); };

/**
 * @param {object} o
 * @param {() => {host: string, key: string}|null} o.config  aracı sunucunun adresi ve parolası; kurulmadıysa null
 * @param {() => number} o.port  bu bilgisayardaki telefon sunucusunun kapısı (kapalıysa 0)
 * @param {(host: string, key: string) => WebSocket} [o.connect]
 */
function createBridge({ config, port, log = () => {}, onState = () => {}, connect = (host, key) => new WebSocket(`wss://${host}/pc`, { headers: { Authorization: `Bearer ${key}` } }), ping = PING_MS, first = 1000 }) {
  let ws = null; let up = false; let wanted = false; let retry = null; let beat = null; let wait = first; let pong = true; let since = 0;
  const open = new Map(); // istek no -> { m, p, n, got, parts, req, res, free, more }
  let held = 0;
  const set = (v) => { if (up !== v) { up = v; since = Date.now(); onState(); } };
  const send = (b) => { if (ws && ws.readyState === 1) ws.send(b); };
  const end = (id) => { const r = open.get(id); if (!r) return null; open.delete(id); held -= r.got; r.got = 0; r.parts = []; return r; };
  const cancel = (id) => { const r = end(id); if (r && r.req) r.req.destroy(); };
  const refuse = (id, status, text) => { end(id); const b = Buffer.from(text); send(frame(RES, id, Buffer.from(JSON.stringify({ s: status, h: { 'content-type': 'text/plain; charset=utf-8' }, n: b.length })))); send(frame(DATA, id, b)); send(frame(END, id)); };

  function pass(id) {
    const r = open.get(id);
    const at = port();
    if (!at) { refuse(id, 503, 'Telefon bağlantısı bilgisayarda kapalı.'); return; }
    const body = Buffer.concat(r.parts);
    r.req = http.request({ host: '127.0.0.1', port: at, method: r.m, path: r.p, headers: r.m === 'POST' ? { 'Content-Length': body.length } : {}, timeout: 90000 }, (res) => {
      const n = r.m === 'HEAD' ? 0 : res.headers['content-length'] === undefined ? null : Number(res.headers['content-length']);
      send(frame(RES, id, Buffer.from(JSON.stringify({ s: res.statusCode, h: Object.fromEntries(KEEP.filter((k) => res.headers[k]).map((k) => [k, res.headers[k]])), n }))));
      if (n === 0) { res.resume(); end(id); return; }
      r.free = WINDOW;
      (async () => {
        for await (const c of res) for (let i = 0; i < c.length; i += CHUNK) {
          while (r.free <= 0 && open.has(id)) await new Promise((go) => { r.more = go; });
          if (!open.has(id)) return;
          r.free -= 1;
          send(frame(DATA, id, c.subarray(i, i + CHUNK)));
        }
        if (end(id)) send(frame(END, id));
      })().catch(() => { if (end(id)) send(frame(CANCEL, id)); });
    });
    r.req.on('timeout', () => r.req.destroy(new Error('süre doldu')));
    r.req.on('error', () => { if (end(id)) send(frame(CANCEL, id)); });
    r.req.end(body);
  }
  function got(data) {
    const b = Buffer.from(data);
    if (b.length < 5) return;
    const id = b.readUInt32LE(1); const rest = b.subarray(5);
    if (b[0] === REQ) {
      const { m, p, n } = JSON.parse(rest.toString('utf8'));
      open.set(id, { m, p, n, got: 0, parts: [], req: null, free: 0, more: null });
      if (!PATHS.test(p) || p.includes('..') || !(p.startsWith('/k/') ? ['POST'] : ['GET', 'HEAD']).includes(m)) { refuse(id, 404, 'Bulunamadı.'); return; }
      if (!(n >= 0 && n <= BODY_MAX) || held + n > HELD_MAX) { refuse(id, 503, 'Bilgisayar meşgul.'); return; }
      if (!n) pass(id);
      return;
    }
    const r = open.get(id);
    if (!r) return;
    if (b[0] === BODY && !r.req) {
      if (r.got + rest.length > r.n) { cancel(id); send(frame(CANCEL, id)); return; }
      r.parts.push(rest); r.got += rest.length; held += rest.length;
      if (r.got === r.n) pass(id);
    } else if (b[0] === ACK) { r.free += 1; if (r.more) { const go = r.more; r.more = null; go(); } } else if (b[0] === CANCEL) { cancel(id); if (r.more) r.more(); }
  }

  function begin() {
    clearTimeout(retry); retry = null;
    const c = config();
    if (!wanted || ws || !c) return;
    let s;
    try { s = connect(c.host, c.key); } catch (e) { log('aracı sunucu', e); again(); return; }
    ws = s; s.binaryType = 'arraybuffer';
    // Yanıt vermeyen ağda bağlantı denemesi sonsuza dek askıda kalmasın
    const slow = setTimeout(() => { if (ws === s && s.readyState !== 1) lost(s); }, 20000);
    s.onopen = () => {
      clearTimeout(slow);
      if (ws !== s) { s.close(); return; }
      wait = first; pong = true; set(true);
      clearInterval(beat);
      beat = setInterval(() => { if (!pong) { lost(s); return; } pong = false; try { s.send('ping'); } catch (_) { lost(s); } }, ping);
    };
    s.onmessage = (e) => { if (ws !== s) return; pong = true; if (typeof e.data === 'string') return; try { got(e.data); } catch (x) { log('aracıdan gelen istek', x); } };
    s.onclose = () => { clearTimeout(slow); lost(s); };
    s.onerror = () => { clearTimeout(slow); lost(s); };
  }
  function lost(s) {
    if (ws !== s) return;
    ws = null;
    clearInterval(beat);
    try { s.close(); } catch (_) { /* zaten kapalı */ }
    for (const id of [...open.keys()]) { const r = open.get(id); cancel(id); if (r.more) r.more(); }
    set(false);
    again();
  }
  function again() { if (!wanted || retry) return; retry = setTimeout(begin, wait); if (retry.unref) retry.unref(); wait = Math.min(30000, wait * 2); }

  return {
    start() { if (wanted && (ws || retry)) return; wanted = true; wait = first; begin(); },
    stop() { wanted = false; clearTimeout(retry); retry = null; if (ws) lost(ws); },
    /** Adres değişti veya bilgisayar uykudan uyandı: bağlantı baştan kurulur. */
    restart() { wanted = wanted || !!port(); if (ws) lost(ws); clearTimeout(retry); retry = null; wait = first; begin(); },
    get on() { return up; },
    get since() { return since; },
    get host() { const c = config(); return c ? c.host : null; },
  };
}

module.exports = { createBridge, HOST };
