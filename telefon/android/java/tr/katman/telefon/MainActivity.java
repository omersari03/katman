package tr.katman.telefon;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Proxy;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Katman telefon uygulaması: programın ekranlarını gösteren ince kabuk.
 * Ekranlar bilgisayardan bir kez alınır ve telefonda saklanır; kayıt işlemleri şifreli olarak bilgisayara gider
 * (src/phone/link.js, src/phone/phone.js). Buradaki kod yalnız ağ, dosya ve pencere işlerini yapar.
 */
public class MainActivity extends Activity {
    private static final String ORIGIN = "https://telefon.katman.local";
    private static final int PICK = 1;
    private static final Pattern HASH = Pattern.compile("[a-f0-9]{16}");
    private static final Pattern FILE = Pattern.compile("(ui/[a-f0-9]{16}/[\\w-]+(/[\\w-]+)*(\\.[\\w-]+)+|gorsel/[\\w-]+\\.(?i:png|jpe?g|webp)|kopya\\.gz)(\\.yeni)?");
    private static final Pattern IMAGE = Pattern.compile("[\\w-]+\\.(png|jpe?g|webp)", Pattern.CASE_INSENSITIVE);
    // Yalnız ev / işyeri ağı ve Tailscale adresleri (link.js ile aynı kural)
    private static final String LAN = "http://(10\\.\\d{1,3}|192\\.168|172\\.(1[6-9]|2\\d|3[01])|100\\.(6[4-9]|[7-9]\\d|1[01]\\d|12[0-7]))\\.\\d{1,3}\\.\\d{1,3}:\\d{2,5}";
    // Ev dışından: kullanıcının kendi aracı sunucusu; yalnız https (link.js RELAY ile aynı kural)
    private static final String RELAY = "https://[a-z0-9-]{1,63}\\.[a-z0-9-]{1,63}\\.workers\\.dev";
    private static final Pattern POST_URL = Pattern.compile("(" + LAN + "|" + RELAY + ")/k/[a-f0-9]{16}");
    private static final Pattern BASE = Pattern.compile(LAN + "|" + RELAY);
    private static final Pattern PAGE = Pattern.compile("yeni-siparis|siparisler|uretim"); // simge kısayolları (res/xml/kisayollar.xml)
    private static final int SHARED_MAX = 60;
    private static final Pattern IMAGE_URL = Pattern.compile(LAN + "/g/[a-f0-9]{24}/");

    private WebView web;
    private FrameLayout root;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> picker;
    private Uri photo;
    private volatile String imageBase = "";
    private final ExecutorService net = Executors.newCachedThreadPool();
    private final Map<String, byte[]> answers = new ConcurrentHashMap<>();
    private final Map<String, Saved> saved = new ConcurrentHashMap<>();
    private final List<Uri> incoming = Collections.synchronizedList(new ArrayList<>()); // "Paylaş" ile gelen, sayfanın henüz almadığı dosyalar
    private final Map<String, Uri> shared = new ConcurrentHashMap<>();
    private Network lan;

    private static final class Saved { Uri uri; String mime; OutputStream out; }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("katman", MODE_PRIVATE);
        cleanOldUi();
        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, in) -> {
                Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        paint(prefs.getBoolean("koyu", false));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setDefaultFocusHighlightEnabled(false); // klavye takılıyken bütün sayfa gri görünmesin
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Chooser());
        web.addJavascriptInterface(new Bridge(), "KatmanNative");
        if (state == null) open(getIntent()); else web.loadUrl(ORIGIN + "/");
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String page = page(i);
        if (take(i)) js("window.katmanShared && katmanShared()");
        else if (page != null) js("window.katmanGo && katmanGo('" + page + "')");
        else if (i.getData() != null) open(i);
    }

    private void js(String code) { web.evaluateJavascript(code, null); }

    private static String page(Intent i) {
        Uri u = i == null ? null : i.getData();
        String p = u != null && "katman".equals(u.getScheme()) && "git".equals(u.getHost()) ? u.getLastPathSegment() : null;
        return p != null && PAGE.matcher(p).matches() ? p : null;
    }

    /** Başka uygulamadan "Paylaş": yalnız o uygulamanın okuma izni verdiği içerik alınır, dosya yolu kabul edilmez. */
    @SuppressWarnings("deprecation")
    private boolean take(Intent i) {
        String a = i == null ? null : i.getAction();
        List<Uri> list = new ArrayList<>();
        try {
            if (Intent.ACTION_SEND.equals(a)) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) list.add(u); }
            else if (Intent.ACTION_SEND_MULTIPLE.equals(a)) { List<Uri> l = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (l != null) list.addAll(l); }
            else return false;
        } catch (RuntimeException e) { return false; }
        incoming.clear(); shared.clear();
        for (Uri u : list) if (u != null && "content".equals(u.getScheme()) && incoming.size() < SHARED_MAX) incoming.add(u);
        if (prefs.getString("ui", "").isEmpty()) say("Dosya eklemek için önce telefonu bilgisayara bağlayın.");
        return !incoming.isEmpty();
    }

    /** QR kodun açtığı sayfadaki "Uygulamada aç" buraya gelir; bilgi sayfaya aktarılır ve orada denetlenir. */
    private void open(Intent i) {
        Uri u = i == null ? null : i.getData();
        String page = page(i);
        take(i);
        String hash = page == null ? "" : "#/" + page;
        if (u != null && "katman".equals(u.getScheme()) && "bagla".equals(u.getHost()) && !u.isOpaque()) {
            hash = "#d=" + enc(u.getQueryParameter("d")) + "&k=" + enc(u.getQueryParameter("k")) + "&a=" + enc(u.getQueryParameter("a")) + "&r=" + enc(u.getQueryParameter("r"));
        }
        setIntent(new Intent());
        // Telefon bağlıysa ekranlar doğrudan açılır; bağlantı bilgisi yoksa phone.js bağlantı sayfasına döner
        boolean ready = (hash.isEmpty() || page != null) && new File(getFilesDir(), "ui/" + prefs.getString("ui", "-") + "/index.html").isFile();
        web.loadUrl(ORIGIN + (ready ? "/app/index.html?" : "/?") + System.currentTimeMillis() + hash);
    }

    private static String enc(String s) { return Uri.encode(s == null ? "" : s); }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        web.evaluateJavascript("!!(window.katmanBack && katmanBack())", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
    }

    @Override
    protected void onDestroy() { net.shutdownNow(); root.removeAllViews(); web.destroy(); super.onDestroy(); }

    private void paint(boolean dark) {
        int c = Color.parseColor(dark ? "#211C33" : "#F6F5FB");
        root.setBackgroundColor(c);
        web.setBackgroundColor(c);
        if (Build.VERSION.SDK_INT < 35) { getWindow().setStatusBarColor(c); getWindow().setNavigationBarColor(c); }
        // Android 11'de temanın eski bayrağı yeni ayarı ezer; bu yüzden ikisi birlikte verilir
        getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController k = getWindow().getInsetsController();
            int bars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (k != null) k.setSystemBarsAppearance(dark ? 0 : bars, bars);
        }
    }

    private void say(String t) { runOnUiThread(() -> Toast.makeText(this, t, Toast.LENGTH_LONG).show()); }

    // ------------------------------------------------------------------ dosyalar
    private File dir(String name) { File d = new File(getFilesDir(), name); d.mkdirs(); return d; }

    private static void delete(File f) { File[] in = f.listFiles(); if (in != null) for (File x : in) delete(x); f.delete(); }

    private void cleanOldUi() {
        File[] all = dir("ui").listFiles();
        if (all != null) for (File f : all) if (!f.getName().equals(prefs.getString("ui", ""))) delete(f);
    }

    private static byte[] all(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[65536];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        return out.toByteArray();
    }

    private static String mime(String p) {
        String e = p.substring(p.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (e) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "webp": return "image/webp";
            case "svg": return "image/svg+xml";
            case "woff2": return "font/woff2";
            case "wasm": return "application/wasm";
            default: return "application/octet-stream";
        }
    }

    private WebResourceResponse reply(int status, String type, InputStream body) {
        Map<String, String> h = new HashMap<>();
        h.put("X-Content-Type-Options", "nosniff");
        h.put("Cache-Control", "no-store");
        boolean text = type.startsWith("text/");
        return new WebResourceResponse(type, text ? "utf-8" : null, status, status == 200 ? "OK" : "Yok", h, body);
    }

    private WebResourceResponse none() { return reply(404, "text/plain", new ByteArrayInputStream(new byte[0])); }

    // ------------------------------------------------------------------ sayfalar: hiçbir şey internetten yüklenmez
    private final class Pages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!u.toString().startsWith(ORIGIN + "/")) return none();
            String p = u.getPath() == null ? "/" : u.getPath();
            try {
                if (p.startsWith("/net/")) {
                    byte[] b = answers.remove(p.substring(5));
                    return b == null ? none() : reply(200, "application/octet-stream", new ByteArrayInputStream(b));
                }
                if (p.startsWith("/app/")) {
                    String f = "ui/" + prefs.getString("ui", "") + "/" + p.substring(5);
                    return FILE.matcher(f).matches() ? file(new File(getFilesDir(), f)) : none();
                }
                if (p.equals("/dosya/kopya.gz")) return file(new File(getFilesDir(), "kopya.gz"));
                if (p.startsWith("/g/")) return image(p.substring(3));
                if (p.startsWith("/paylasilan/")) {
                    Uri s = shared.remove(p.substring(12));
                    InputStream in = s == null ? null : getContentResolver().openInputStream(s);
                    return in == null ? none() : reply(200, "application/octet-stream", in);
                }
                return reply(200, mime(p.equals("/") ? ".html" : p), getAssets().open(p.equals("/") ? "giris.html" : p.substring(1)));
            } catch (IOException | SecurityException e) {
                return none();
            }
        }

        private WebResourceResponse file(File f) throws IOException {
            return f.isFile() ? reply(200, mime(f.getName()), new FileInputStream(f)) : none();
        }

        /** Ürün görseli: telefonda varsa oradan, yoksa bilgisayardan alınıp saklanır. */
        private WebResourceResponse image(String name) throws IOException {
            if (!IMAGE.matcher(name).matches()) return none();
            File f = new File(dir("gorsel"), name);
            String base = imageBase;
            if (!f.isFile() && !base.isEmpty()) {
                HttpURLConnection c = connect(base + name, 10000);
                try {
                    if (c.getResponseCode() == 200) {
                        File t = new File(dir("gorsel"), name + "." + UUID.randomUUID());
                        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(t)) { out.write(all(in)); }
                        if (!t.renameTo(f)) t.delete();
                    }
                } finally { c.disconnect(); }
            }
            return file(f);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (r.getUrl().toString().startsWith(ORIGIN + "/")) return false;
            external(r.getUrl());
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
    }

    private void external(Uri u) {
        if (!"https".equals(u.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { say("Bu bağlantıyı açacak uygulama yok."); }
    }

    // ------------------------------------------------------------------ dosya seçme (fotoğraf için kamera da çıkar)
    private final class Chooser extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams o) {
            if (picker != null) picker.onReceiveValue(null);
            picker = cb;
            photo = null;
            boolean image = o.getAcceptTypes().length > 0 && o.getAcceptTypes()[0].startsWith("image/");
            Intent get = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(image ? "image/*" : "*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, o.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            Intent ask = Intent.createChooser(get, image ? "Görsel seç" : "Dosya seç");
            if (image) {
                ContentValues c = new ContentValues();
                c.put(MediaStore.Images.Media.DISPLAY_NAME, "Katman-" + System.currentTimeMillis() + ".jpg");
                c.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                photo = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, c);
                if (photo != null) {
                    Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo)
                            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    cam.setClipData(ClipData.newRawUri("", photo));
                    ask.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
                }
            }
            try { startActivityForResult(ask, PICK); } catch (ActivityNotFoundException e) { picked(null); say("Dosya seçici açılamadı."); }
            return true;
        }
    }

    private void picked(Uri[] list) { ValueCallback<Uri[]> p = picker; picker = null; if (p != null) p.onReceiveValue(list); }

    @Override
    protected void onActivityResult(int code, int result, Intent d) {
        if (code != PICK) return;
        List<Uri> list = new ArrayList<>();
        if (result == RESULT_OK && d != null && d.getClipData() != null) for (int i = 0; i < d.getClipData().getItemCount(); i++) list.add(d.getClipData().getItemAt(i).getUri());
        else if (result == RESULT_OK && d != null && d.getData() != null) list.add(d.getData());
        boolean shot = result == RESULT_OK && photo != null && size(photo) > 0;
        if (list.isEmpty() && shot) list.add(photo);
        if (photo != null && !shot) getContentResolver().delete(photo, null, null); // çekilmeyen fotoğrafın boş kaydı kalmasın
        photo = null;
        picked(list.isEmpty() ? null : list.toArray(new Uri[0]));
    }

    private long size(Uri u) {
        try (InputStream in = getContentResolver().openInputStream(u)) { return in == null ? 0 : in.read() < 0 ? 0 : 1; } catch (IOException | SecurityException e) { return 0; }
    }

    // ------------------------------------------------------------------ ağ
    /** İnternetsiz Wi-Fi'da telefon mobil veriye geçebilir; ev ağındaki bilgisayara bu yüzden doğrudan Wi-Fi üzerinden gidilir. */
    private synchronized Network wifi() {
        ConnectivityManager m = getSystemService(ConnectivityManager.class);
        for (Network n : m.getAllNetworks()) {
            NetworkCapabilities c = m.getNetworkCapabilities(n);
            if (c != null && !c.hasTransport(NetworkCapabilities.TRANSPORT_VPN) && (c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) {
                // Açık bağlantılar Network nesnesinde saklanır: aynı ağ için aynı nesne kullanılmazsa her istek baştan bağlanır
                if (!n.equals(lan)) lan = n;
                return lan;
            }
        }
        lan = null;
        return null;
    }

    private HttpURLConnection connect(String url, int timeout) throws IOException {
        URL u = new URL(url);
        Network n = url.startsWith("https:") || url.startsWith("http://100.") ? null : wifi();
        HttpURLConnection c = (HttpURLConnection) (n == null ? u.openConnection(Proxy.NO_PROXY) : n.openConnection(u, Proxy.NO_PROXY));
        c.setConnectTimeout(Math.min(timeout, 4000));
        c.setReadTimeout(timeout);
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        return c;
    }

    private void done(String id, int status, byte[] body) {
        if (body != null) answers.put(id, body);
        runOnUiThread(() -> web.evaluateJavascript("window.__net && __net('" + id + "'," + status + ")", null));
    }

    private static boolean okId(String id) { return id != null && id.matches("[a-z0-9-]{3,40}"); }

    private void find(String id, int port) {
        List<String> found = Collections.synchronizedList(new ArrayList<>());
        try {
            Network n = wifi();
            List<InetAddress> hosts = new ArrayList<>();
            for (NetworkInterface i : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!i.isUp() || i.isLoopback() || !i.getName().matches("(s?wlan|eth|ap|rndis|br)\\d*.*")) continue; // mobil operatör ağı taranmaz
                for (InetAddress a : Collections.list(i.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                    byte[] b = a.getAddress();
                    for (int k = 1; k < 255; k++) if (k != (b[3] & 255)) hosts.add(InetAddress.getByAddress(new byte[]{b[0], b[1], b[2], (byte) k}));
                }
            }
            ExecutorService pool = Executors.newFixedThreadPool(48);
            CountDownLatch left = new CountDownLatch(hosts.size());
            for (InetAddress h : hosts) pool.execute(() -> {
                try (Socket s = new Socket()) {
                    if (n != null) n.bindSocket(s);
                    s.connect(new InetSocketAddress(h, port), 600);
                    found.add(h.getHostAddress() + ":" + port);
                } catch (IOException e) { /* bu adreste bilgisayar yok */ } finally { left.countDown(); }
            });
            left.await(8, TimeUnit.SECONDS);
            pool.shutdownNow();
        } catch (IOException e) { /* ağ yok: boş liste */ } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        synchronized (found) { done(id, 200, new JSONArray(found).toString().getBytes(StandardCharsets.UTF_8)); }
    }

    // ------------------------------------------------------------------ sayfanın kullandığı işlevler
    private final class Bridge {
        /** Sayfanın bu kabuktan bekleyebilecekleri: 2 = ev dışından bağlantı ve görsel saklama (0.27.0); 3 = arama, paylaşılan dosya, kısayol, güncelleme (0.28.0). phone.js SHELL ile aynı olmalı. */
        @JavascriptInterface
        public int level() { return 3; }

        /** Numara çeviricide açılır; aramayı kullanıcı başlatır. */
        @JavascriptInterface
        public void dial(String no) {
            if (no == null || !no.matches("\\+?\\d{3,15}")) return;
            runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", no, null))); } catch (ActivityNotFoundException e) { say("Telefonda arama uygulaması yok."); } });
        }

        /** Bilgisayardaki programla gelen yeni uygulama dosyasını tarayıcıda indirir. */
        @JavascriptInterface
        public void update(String base) {
            if (base == null || !BASE.matcher(base).matches()) return;
            runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(base + "/katman.apk"))); } catch (ActivityNotFoundException e) { say("Dosyayı indirecek tarayıcı yok."); } });
        }

        /** Paylaşılan dosyalar: [{ id, name, type }]. İçerik /paylasilan/id adresinden bir kez okunur. */
        @JavascriptInterface
        public String shared() {
            JSONArray a = new JSONArray();
            synchronized (incoming) {
                for (Uri u : incoming) {
                    String name = null; String type = null;
                    try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                        if (c != null && c.moveToFirst()) name = c.getString(0);
                        type = getContentResolver().getType(u);
                    } catch (RuntimeException e) { /* adı bilinmiyor */ }
                    String id = UUID.randomUUID().toString();
                    try { a.put(new JSONObject().put("id", id).put("name", name == null ? "" : name).put("type", type == null ? "" : type)); } catch (JSONException e) { continue; }
                    shared.put(id, u);
                }
                incoming.clear();
            }
            return a.toString();
        }

        @JavascriptInterface
        public String device() {
            String m = Build.MODEL; String b = Build.MANUFACTURER;
            return m.toLowerCase(Locale.ROOT).startsWith(b.toLowerCase(Locale.ROOT)) ? m : b.substring(0, 1).toUpperCase(Locale.ROOT) + b.substring(1) + " " + m;
        }

        @JavascriptInterface
        public void post(String id, String url, String data, int timeout) {
            if (!okId(id)) return;
            if (!POST_URL.matcher(url).matches()) { done(id, 0, null); return; }
            net.execute(() -> {
                HttpURLConnection c = null;
                try {
                    byte[] b = Base64.decode(data, Base64.NO_WRAP);
                    c = connect(url, Math.max(1000, Math.min(timeout, 120000)));
                    c.setRequestMethod("POST");
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(b.length);
                    c.setRequestProperty("Content-Type", "application/octet-stream");
                    try (OutputStream o = c.getOutputStream()) { o.write(b); }
                    int st = c.getResponseCode();
                    InputStream in = st < 400 ? c.getInputStream() : c.getErrorStream();
                    byte[] r = new byte[0];
                    if (in != null) try (InputStream x = in) { r = all(x); } // sonuna kadar okunan bağlantı açık kalır, sonraki istek onu kullanır
                    done(id, st, r);
                } catch (IOException | RuntimeException e) { if (c != null) c.disconnect(); done(id, 0, null); }
            });
        }

        @JavascriptInterface
        public void scan(String id, int port) { if (okId(id) && port > 0 && port < 65536) net.execute(() -> find(id, port)); }

        @JavascriptInterface
        public String uiHash() { String h = prefs.getString("ui", ""); return new File(getFilesDir(), "ui/" + h + "/index.html").isFile() ? h : ""; }

        @JavascriptInterface
        public void setUi(String hash) { if (HASH.matcher(hash).matches()) prefs.edit().putString("ui", hash).commit(); }

        @JavascriptInterface
        public boolean putFile(String path, String data, boolean append) {
            if (!FILE.matcher(path).matches()) return false;
            File f = new File(getFilesDir(), path);
            f.getParentFile().mkdirs();
            try (OutputStream o = new FileOutputStream(f, append)) { o.write(Base64.decode(data, Base64.NO_WRAP)); return true; } catch (IOException | IllegalArgumentException e) { return false; }
        }

        /** Yarım kalan yazma eski kopyayı bozmasın: yeni dosya tamamlanınca yerine geçer. */
        @JavascriptInterface
        public boolean commitFile(String path) {
            return FILE.matcher(path).matches() && !path.endsWith(".yeni") && new File(getFilesDir(), path + ".yeni").renameTo(new File(getFilesDir(), path));
        }

        @JavascriptInterface
        public void imageBase(String url) { imageBase = IMAGE_URL.matcher(url).matches() ? url : ""; }

        @JavascriptInterface
        public String images() {
            JSONArray a = new JSONArray(); String[] n = dir("gorsel").list();
            if (n != null) for (String x : n) if (IMAGE.matcher(x).matches()) a.put(x);
            return a.toString();
        }

        @JavascriptInterface
        public void clearAll() {
            imageBase = "";
            for (String x : new String[]{"ui", "gorsel", "kopya.gz", "kopya.gz.yeni"}) delete(new File(getFilesDir(), x));
            prefs.edit().remove("ui").commit();
        }

        @JavascriptInterface
        public String saveBegin(String name, String mime) {
            ContentValues c = new ContentValues();
            c.put(MediaStore.Downloads.DISPLAY_NAME, name.replaceAll("[\\\\/:*?\"<>|]", "-"));
            c.put(MediaStore.Downloads.MIME_TYPE, mime);
            c.put(MediaStore.Downloads.RELATIVE_PATH, "Download/Katman");
            c.put(MediaStore.Downloads.IS_PENDING, 1);
            Saved s = new Saved();
            try {
                s.uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, c);
                if (s.uri == null) return "";
                s.mime = mime;
                s.out = getContentResolver().openOutputStream(s.uri);
            } catch (IOException | RuntimeException e) { return ""; }
            String id = UUID.randomUUID().toString();
            saved.put(id, s);
            return id;
        }

        @JavascriptInterface
        public boolean savePart(String id, String data) {
            Saved s = saved.get(id);
            if (s == null || s.out == null) return false;
            try { s.out.write(Base64.decode(data, Base64.NO_WRAP)); return true; } catch (IOException e) { return false; }
        }

        @JavascriptInterface
        public boolean saveEnd(String id, boolean ok) {
            Saved s = saved.get(id);
            if (s == null) return false;
            try { if (s.out != null) s.out.close(); } catch (IOException e) { ok = false; }
            s.out = null;
            if (!ok) { saved.remove(id); getContentResolver().delete(s.uri, null, null); return false; }
            ContentValues c = new ContentValues();
            c.put(MediaStore.Downloads.IS_PENDING, 0);
            getContentResolver().update(s.uri, c, null, null);
            return true;
        }

        @JavascriptInterface
        public void openSaved(String id, boolean share) {
            Saved s = saved.get(id);
            if (s == null) return;
            Intent i = share ? new Intent(Intent.ACTION_SEND).setType(s.mime).putExtra(Intent.EXTRA_STREAM, s.uri) : new Intent(Intent.ACTION_VIEW).setDataAndType(s.uri, s.mime);
            i.setClipData(ClipData.newRawUri("", s.uri));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            runOnUiThread(() -> { try { startActivity(share ? Intent.createChooser(i, "Paylaş") : i); } catch (ActivityNotFoundException e) { say("Telefonda bu dosyayı açacak uygulama yok. Dosya İndirilenler / Katman klasöründe."); } });
        }

        @JavascriptInterface
        public void openUrl(String url) { runOnUiThread(() -> external(Uri.parse(url))); }

        @JavascriptInterface
        public void theme(boolean dark) { prefs.edit().putBoolean("koyu", dark).apply(); runOnUiThread(() -> paint(dark)); }
    }
}
