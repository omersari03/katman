// Aracı sunucu (0.27.0): kullanıcının kendi Cloudflare hesabında çalışır, ev dışındaki telefon ile evdeki bilgisayarı buluşturur.
// Bilgisayar buraya dışarı doğru bir bağlantı açar (/pc); telefondan gelen istekler o bağlantıdan bilgisayara iletilir.
// Hiçbir şey saklamaz. Kayıtlar telefona özel anahtarla şifreli geçer (src/phone/link.js); anahtar buraya hiç gelmez.
import { DurableObject } from 'cloudflare:workers';

// src/main/bridge.js ile aynı liste: görsel, dosya ve kayıtlar yalnız şifreli /k/ adresinden geçer
const PATHS = /^\/(?:$|app\/?$|app\/[\w./-]+$|(?:nacl|link|giris)\.js$|giris\.css$|(?:icon|logo)\.png$|katman\.apk$|k\/[a-f0-9]{16}$)/;
const BODY_MAX = 16 * 1024 * 1024;
const CHUNK = 512 * 1024;
const OPEN_MAX = 60;
const REPLY_MS = 100000;
const REQ = 1; const BODY = 2; const ACK = 3; const CANCEL = 4; const RES = 5; const DATA = 6; const END = 7;
const utf8 = new TextEncoder();
const say = (status, text) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

const frame = (type, id, data = new Uint8Array(0)) => {
  const out = new Uint8Array(5 + data.length);
  out[0] = type;
  new DataView(out.buffer).setUint32(1, id, true);
  out.set(data, 5);
  return out;
};

// Uzunluk farkı veya ilk farklı harf, süreden anlaşılmasın
async function sameKey(a, b) {
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(s)))));
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === '/pc') {
      if (!env.ANAHTAR || !(await sameKey(req.headers.get('Authorization') || '', `Bearer ${env.ANAHTAR}`))) return say(401, 'Yetkisiz.');
      if (req.headers.get('Upgrade') !== 'websocket') return say(426, 'Bağlantı türü yanlış.');
    } else {
      if (!PATHS.test(pathname) || pathname.includes('..')) return say(404, 'Bulunamadı.');
      if (!(pathname.startsWith('/k/') ? ['POST'] : ['GET', 'HEAD']).includes(req.method)) return say(405, 'Bu istek kabul edilmiyor.');
      if (Number(req.headers.get('Content-Length')) > BODY_MAX) return say(413, 'Çok büyük.');
    }
    return env.KOPRU.get(env.KOPRU.idFromName('pc')).fetch(req);
  },
};

export class Kopru extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.open = new Map(); // istek no -> { ws, head, fail, writer }
    this.next = crypto.getRandomValues(new Uint32Array(1))[0];
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // boşta beklerken ücretsiz kotadan yemez
  }

  pc() { return this.ctx.getWebSockets().filter((w) => w.readyState === 1).pop() || null; }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/pc') {
      for (const w of this.ctx.getWebSockets()) { this.drop(w); try { w.close(4000, 'yeni bağlantı'); } catch (_) { /* zaten kapalı */ } }
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (!this.pc()) return say(503, 'Bilgisayar şu anda bağlı değil. Bilgisayarda programın açık olduğundan emin olun.');
    if (this.open.size >= OPEN_MAX) return say(503, 'Çok fazla istek var. Biraz sonra yeniden deneyin.');
    const body = req.method === 'POST' ? new Uint8Array(await req.arrayBuffer()) : new Uint8Array(0);
    if (body.length > BODY_MAX) return say(413, 'Çok büyük.');
    const ws = this.pc();
    if (!ws) return say(503, 'Bilgisayar şu anda bağlı değil.');
    const id = this.next = (this.next + 1) >>> 0;
    const r = { ws, writer: null };
    const head = new Promise((resolve, reject) => { r.head = resolve; r.fail = reject; });
    const timer = setTimeout(() => r.fail(new Error('süre doldu')), REPLY_MS);
    this.open.set(id, r);
    try {
      ws.send(frame(REQ, id, utf8.encode(JSON.stringify({ m: req.method, p: url.pathname, n: body.length }))));
      for (let at = 0; at < body.length; at += CHUNK) ws.send(frame(BODY, id, body.subarray(at, at + CHUNK)));
      return await head;
    } catch (_) {
      this.open.delete(id);
      try { ws.send(frame(CANCEL, id)); } catch (__) { /* bağlantı koptu */ }
      return say(504, 'Bilgisayardan yanıt gelmedi.');
    } finally { clearTimeout(timer); }
  }

  async webSocketMessage(ws, m) {
    if (typeof m === 'string') return;
    const b = new Uint8Array(m);
    const id = new DataView(m).getUint32(1, true);
    const r = this.open.get(id);
    if (!r || r.ws !== ws) return;
    if (b[0] === RES) {
      const { s, h, n } = JSON.parse(new TextDecoder().decode(b.subarray(5)));
      const empty = n === 0;
      const stream = empty ? null : Number.isInteger(n) ? new FixedLengthStream(n) : new TransformStream();
      if (empty) this.open.delete(id); else r.writer = stream.writable.getWriter();
      r.head(new Response(stream && stream.readable, { status: s, headers: h }));
    } else if (b[0] === DATA && r.writer) {
      // Telefon yavaşsa bilgisayar bekler: her parça alındıkça sıradaki istenir
      try { await r.writer.write(b.subarray(5)); ws.send(frame(ACK, id)); } catch (_) { this.open.delete(id); try { ws.send(frame(CANCEL, id)); } catch (__) { /* bağlantı koptu */ } }
    } else if (b[0] === END) {
      this.open.delete(id);
      if (r.writer) r.writer.close().catch(() => {}); else r.fail(new Error('yanıt yok'));
    } else if (b[0] === CANCEL) {
      this.open.delete(id);
      if (r.writer) r.writer.abort('yarım kaldı').catch(() => {}); else r.fail(new Error('yanıt yok'));
    }
  }

  drop(ws) {
    for (const [id, r] of this.open) if (r.ws === ws) { this.open.delete(id); if (r.writer) r.writer.abort('bağlantı koptu').catch(() => {}); else r.fail(new Error('bağlantı koptu')); }
  }

  webSocketClose(ws) { this.drop(ws); }

  webSocketError(ws) { this.drop(ws); }
}
