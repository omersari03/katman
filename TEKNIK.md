# Teknik dokümantasyon

## Mimari ve kararlar

| Katman | Seçim | Neden |
|---|---|---|
| Masaüstü | Electron 45 | Tek kurulum dosyası, Windows 10/11 x64, çalışma ortamını kendi içinde taşır. Tauri, Rust araç zinciri gerektirdiği için bu makinede kurulu değildi. |
| Veritabanı | SQLite (sql.js / WebAssembly) | Native derleme gerektirmez, kurulumda sürüm uyumsuzluğu riski yoktur. Tek dosya olduğu için yedeği ve bulut paylaşımı kolaydır. |
| İş kuralları | `src/main/services.js` (ana süreç) | Tüm hesaplar ve doğrulamalar burada yapılır; arayüz yalnızca bu fonksiyonları çağırır. |
| Arayüz | Bağımlılıksız HTML/CSS/JS | Derleme adımı yoktur ve hızlı açılır. Grafikler kendi SVG bileşenimizdir. |
| Dışa aktarma | exceljs (xlsx), CSV (UTF-8 BOM, `;`), PDF (Chromium printToPDF) | Türkçe karakter sorunu yoktur. |

Taslakta önerilen Python/FastAPI + React mimarisi yerine bu sade yapı seçildi. Program tek kullanıcılı ve çevrimdışı çalışıyor, ayrı bir sunucu süreci gereksiz risk ve kurulum yükü getirirdi. İş kuralları arayüzden ayrı tutulduğu için ileride bir sunucuya (ve PostgreSQL'e) taşınabilir: `services.js` yalnızca `db.all/get/run/tx` arayüzünü kullanır.

### Güvenlik
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. Arayüz yalnızca `preload.js` köprüsündeki `api` ve `sys.*` kanallarına erişebilir.
- İçerik Güvenlik Politikası satır içi betikleri engeller. Dış bağlantılar varsayılan tarayıcıda açılır, uygulama içinde başka sayfaya gidilmez.
- Tüm SQL sorguları parametrelidir. Görsel yüklemede uzantı ve boyut sınırı vardır.
- Hata ayrıntıları `%APPDATA%\lume-studio-siparis\hata-kaydi.log` dosyasına yazılır, kullanıcıya Türkçe ve sade mesaj gösterilir.
- Ağ dinleyen bir sunucu yoktur.

## Veri bütünlüğü
- **Para**: tüm tutarlar tam sayı kuruş olarak tutulur (`*_kurus`), kayan nokta yuvarlama hatası oluşmaz.
- **Transaction**: her yazma işlemi `db.tx()` içinde çalışır; hata olursa ROLLBACK yapılır, yarım kayıt kalmaz. Ardından dosya atomik olarak yazılır (geçici dosya + yeniden adlandırma).
- **Çift kayıt koruması**: sipariş, ödeme ve finans kayıtları arayüzün ürettiği `client_ref` ile benzersizdir. Aynı istek iki kez gelirse mevcut kayıt döner.
- **Silme yok**: ödemeler ve finans hareketleri silinmez, iptal edildi olarak işaretlenir. Ürünler ve varyasyonlar pasife alınır.
- **Migration**: `src/main/schema.js`. Şema değişikliği yalnızca yeni bir migration ile yapılır, mevcut veriler korunur.

## Veritabanı tabloları
`settings`, `counters` (yıllık sipariş/ürün numarası), `accounts` (kasa/banka), `categories`, `filaments`, `filament_movements` (stok hareketleri), `products`, `product_variants`, `product_cost_history`, `customers`, `orders` (teslimat adresi anlık görüntüsü dahil), `order_items` (fiyat/maliyet anlık görüntüsü + `cost_snapshot` JSON), `order_status_history`, `payments`, `transactions`, `audit_logs`, `backup_history`, `schema_migrations`.

## Önemli iş kuralları
1. Sipariş satırı, oluşturulduğu andaki fiyatı, maliyeti ve maliyet parametrelerini saklar. Sonradan yapılan fiyat değişiklikleri eski siparişi etkilemez.
2. Teslimat adresi siparişe kopyalanır. Müşteri kartı değişse de eski siparişin adresi aynı kalır.
3. Ödeme durumu (ödemelerden hesaplanır) sipariş durumundan bağımsızdır. Üretilen adet ile sipariş durumu ise birlikte değişir (bkz. "Sipariş durumu ve üretim hattı").
4. Geçersiz durum geçişleri engellenir: iptal edilen sipariş yeniden açılamaz, teslim edilen sipariş yalnızca iade edilebilir veya kargoya geri alınabilir, teslimden önce iade değil iptal kullanılır.
5. Rezerve filament fiziksel stoktan düşülmez; açık siparişlerin üretilmemiş adetlerinden hesaplanır ve iptal edilince kendiliğinden serbest kalır. Gerçek tüketim, "Üretildi" kaydında stoktan bir kez düşer. Tüketilmiş malzeme iptal nedeniyle stoğa geri eklenmez.
6. Negatif stok engellenir. Stok düzeltmesi ve firede açıklama zorunludur.
7. Ciro, tahsilat, alacak, gider ve nakit ayrı kavramlardır. Transfer ve sermaye gelir değildir, sahip çekimi gider değildir. Stok ve makine alımları kâr hesabına girmez (tüketim maliyeti ve amortisman ile zaten sayılır).
8. Fire karşılığı ürün maliyetinde tahmini olarak yer alır; gerçekleşen fire ayrı raporlanır.

## Maliyet formülleri (`src/main/cost.js`)
- Filament = (net + destek + purge) g ÷ 1000 × kg fiyatı
- Elektrik = W ÷ 1000 × saat × TL/kWh
- Makine = saat × (amortisman + bakım) saatlik ücreti
- İşçilik = aktif dakika ÷ 60 × saatlik ücret (yazıcının kendi bastığı süre dahil değildir)
- Fire karşılığı = (filament + elektrik + makine) × fire %
- Kâr marjı = kâr ÷ satış fiyatı · Başabaş = maliyet ÷ (1 − komisyon) · Önerilen = maliyet ÷ (1 − komisyon − hedef marj)

## STL analizi (`src/main/stl.js`)
Bir dilimleyici değil, hacim ve yüzey analizine dayalı tahmindir. İkili ve ASCII STL okunur.
- **Ölçü**: sınır kutusu. **Hacim**: işaretli dörtyüzlü hacimleri toplamı (normaller ters ise işaret düzeltilir). **Kapalılık**: her kenar çift sayıda üçgende mi (400 bin üçgene kadar).
- **Kabuk hacmi** = Σ üçgen alanı × (|nz| × üst/alt kalınlığı + √(1−nz²) × duvar kalınlığı), model hacmiyle sınırlı. Duvar kalınlığı = duvar sayısı × çizgi genişliği; üst/alt = katman sayısı × katman yüksekliği.
- **Dolgu** = (hacim − kabuk) × dolgu %. **Ağırlık** = (kabuk + dolgu) × yoğunluk × kalibrasyon katsayısı.
- **Destek**: normali nz < −sin(eşik) olan yüzeyler. Her yüzey, ızgara hücresi boyutuna göre birden çok noktadan örneklenir; her noktadan aşağı ışın atılıp altındaki en yüksek yukarı bakan yüzey bulunur (XY ızgarası ile hızlandırılmış). Destek hacmi = Σ izdüşüm alanı × yükseklik × destek yoğunluğu. Aynı yükseklikte birleşen gövdeler destek saymaz.
- **Süre** = (kabuk ÷ (akış × 0,55) + dolgu ÷ akış + destek ÷ (akış × 0,8) + katman × katman değişim süresi) × 1,15 (boşta gezinme) × kalibrasyon katsayısı.
- **Kalibrasyon**: kullanıcı dilimleyici sonucunu girince katsayı = eski katsayı × gerçek ÷ tahmin (0,25–4 arası).
- Testler: 20 mm küp (bağımsız elle hesapla), mantar şekli (çıkıntı alanı ve destek hacmi), ters çevirme, ASCII/ikili eşitliği, ters normal, açık model, bozuk dosya.
- 640 bin üçgenlik model ≈ 0,5 sn analiz edilir. Önizleme ve ürün görseli arayüzde WebGL gerektirmeyen yazılımsal z-buffer çiziciyle (`js/stlview.js`) üretilir.
- STL dosyası veri klasöründe `modeller/<sha256>.stl` adıyla saklanır; ürün yalnızca bu adı, orijinal dosya adını ve analiz sonucunu (`stl_analysis` JSON) tutar. Arayüzden gelen dosya adı `^[a-f0-9]{64}\.stl# Teknik dokümantasyon

## Mimari ve kararlar

| Katman | Seçim | Neden |
|---|---|---|
| Masaüstü | Electron 45 | Tek kurulum dosyası, Windows 10/11 x64, çalışma ortamını kendi içinde taşır. Tauri, Rust araç zinciri gerektirdiği için bu makinede kurulu değildi. |
| Veritabanı | SQLite (sql.js / WebAssembly) | Native derleme gerektirmez, kurulumda sürüm uyumsuzluğu riski yoktur. Tek dosya olduğu için yedeği ve bulut paylaşımı kolaydır. |
| İş kuralları | `src/main/services.js` (ana süreç) | Tüm hesaplar ve doğrulamalar burada yapılır; arayüz yalnızca bu fonksiyonları çağırır. |
| Arayüz | Bağımlılıksız HTML/CSS/JS | Derleme adımı yoktur ve hızlı açılır. Grafikler kendi SVG bileşenimizdir. |
| Dışa aktarma | exceljs (xlsx), CSV (UTF-8 BOM, `;`), PDF (Chromium printToPDF) | Türkçe karakter sorunu yoktur. |

Taslakta önerilen Python/FastAPI + React mimarisi yerine bu sade yapı seçildi. Program tek kullanıcılı ve çevrimdışı çalışıyor, ayrı bir sunucu süreci gereksiz risk ve kurulum yükü getirirdi. İş kuralları arayüzden ayrı tutulduğu için ileride bir sunucuya (ve PostgreSQL'e) taşınabilir: `services.js` yalnızca `db.all/get/run/tx` arayüzünü kullanır.

### Güvenlik
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. Arayüz yalnızca `preload.js` köprüsündeki `api` ve `sys.*` kanallarına erişebilir.
- İçerik Güvenlik Politikası satır içi betikleri engeller. Dış bağlantılar varsayılan tarayıcıda açılır, uygulama içinde başka sayfaya gidilmez.
- Tüm SQL sorguları parametrelidir. Görsel yüklemede uzantı ve boyut sınırı vardır.
- Hata ayrıntıları `%APPDATA%\lume-studio-siparis\hata-kaydi.log` dosyasına yazılır, kullanıcıya Türkçe ve sade mesaj gösterilir.
- Ağ dinleyen bir sunucu yoktur.

## Veri bütünlüğü
- **Para**: tüm tutarlar tam sayı kuruş olarak tutulur (`*_kurus`), kayan nokta yuvarlama hatası oluşmaz.
- **Transaction**: her yazma işlemi `db.tx()` içinde çalışır; hata olursa ROLLBACK yapılır, yarım kayıt kalmaz. Ardından dosya atomik olarak yazılır (geçici dosya + yeniden adlandırma).
- **Çift kayıt koruması**: sipariş, ödeme ve finans kayıtları arayüzün ürettiği `client_ref` ile benzersizdir. Aynı istek iki kez gelirse mevcut kayıt döner.
- **Silme yok**: ödemeler ve finans hareketleri silinmez, iptal edildi olarak işaretlenir. Ürünler ve varyasyonlar pasife alınır.
- **Migration**: `src/main/schema.js`. Şema değişikliği yalnızca yeni bir migration ile yapılır, mevcut veriler korunur.

## Veritabanı tabloları
`settings`, `counters` (yıllık sipariş/ürün numarası), `accounts` (kasa/banka), `categories`, `filaments`, `filament_movements` (stok hareketleri), `products`, `product_variants`, `product_cost_history`, `customers`, `orders` (teslimat adresi anlık görüntüsü dahil), `order_items` (fiyat/maliyet anlık görüntüsü + `cost_snapshot` JSON), `order_status_history`, `payments`, `transactions`, `audit_logs`, `backup_history`, `schema_migrations`.

## Önemli iş kuralları
1. Sipariş satırı, oluşturulduğu andaki fiyatı, maliyeti ve maliyet parametrelerini saklar. Sonradan yapılan fiyat değişiklikleri eski siparişi etkilemez.
2. Teslimat adresi siparişe kopyalanır. Müşteri kartı değişse de eski siparişin adresi aynı kalır.
3. Ödeme durumu (ödemelerden hesaplanır) sipariş durumundan bağımsızdır. Üretilen adet ile sipariş durumu ise birlikte değişir (bkz. "Sipariş durumu ve üretim hattı").
4. Geçersiz durum geçişleri engellenir: iptal edilen sipariş yeniden açılamaz, teslim edilen sipariş yalnızca iade edilebilir veya kargoya geri alınabilir, teslimden önce iade değil iptal kullanılır.
5. Rezerve filament fiziksel stoktan düşülmez; açık siparişlerin üretilmemiş adetlerinden hesaplanır ve iptal edilince kendiliğinden serbest kalır. Gerçek tüketim, "Üretildi" kaydında stoktan bir kez düşer. Tüketilmiş malzeme iptal nedeniyle stoğa geri eklenmez.
6. Negatif stok engellenir. Stok düzeltmesi ve firede açıklama zorunludur.
7. Ciro, tahsilat, alacak, gider ve nakit ayrı kavramlardır. Transfer ve sermaye gelir değildir, sahip çekimi gider değildir. Stok ve makine alımları kâr hesabına girmez (tüketim maliyeti ve amortisman ile zaten sayılır).
8. Fire karşılığı ürün maliyetinde tahmini olarak yer alır; gerçekleşen fire ayrı raporlanır.
9. (v3) Kargoya ödenen tutar, seçilen kasa/bankadan siparişe bağlı (`transactions.order_id`) "Kargo" gideri olarak düşer. Kâr hesabında yalnızca sipariş maliyetinde sayılır; faaliyet giderine ve aylık "Giderler" grafiğine ikinci kez girmez. Tutar/hesap değişince eski kayıt iz bırakarak iptal edilir. Bağlı kayıt Finans'tan iptal edilemez.
10. (v3) `non_pl_categories` listesindeki giderler kasadan düşer ama kâra ikinci kez girmez. Güncellemeyle listeye Elektrik, Makine bakımı ve Satış komisyonu eklendi (ürün maliyetindeki elektrik/makine payı ve siparişteki komisyon ile zaten sayılırlar). Kullanıcı listeyi Ayarlar'dan değiştirebilir.
11. (v3) Komisyon = sipariş toplamı × oran; oran sipariş oluşurken siparişe yazılır (`commission_rate`, `commission_kurus`), sonradan ayar değişse de eski sipariş değişmez. Ürün raporunda satır tutarı ÷ sipariş toplamı oranında paylaştırılır.
12. (v3) İptal/iade siparişin zararı = kargoya ödenen + `tuketim` hareketlerinin maliyeti (fire ayrı satırda sayıldığı için hariç). Özet raporda "İade/iptal zararı" satırı, sipariş listesinde negatif kâr.
13. (v3) Ürün düzenleme yalnızca "Alındı / Tasarım / Üretim sırasında / Beklemede" durumunda ve hiç üretim/fire kaydı yokken. Aynı ürün-seçenek satırının maliyet anlık görüntüsü korunur; toplam, maliyet ve komisyon yeniden hesaplanır; geçmişe ve denetim kaydına yazılır.
14. (v3) Kargoya verme (`orders.ship`) kargo bilgisi, ücret, kasa ve durum değişikliğini tek işlemde yapar; geçersiz geçişte hiçbir şey kaydedilmez.
15. (v4) Üretim işi (`print_jobs`) yalnızca elle atanır. Bir sipariş satırında hatta olan adet (`sirada`+`basiyor`) + üretilen ≤ sipariş adedi; elle "Üretildi" de bu sınırı aşamaz.
16. (v4) Yazıcı başına en fazla bir `basiyor` iş. Bakımda/Arızalı yazıcıda iş başlatılamaz; iş çalışırken yazıcı durumu elle değiştirilemez.
17. (v4) Bitir, `produceInTx` ile siparişteki "Üretildi" mantığını kullanır; `tuketim` hareketi `job_id` ile işe bağlanır ve iş `bitti` olduğundan ikinci kez düşülemez. Elle stok/deneme işinde hareket siparişsiz yazılır.
18. (v4) Fire, mevcut fire hareketini (`job_id` ile) yazar; iş `sirada`ya ve sıranın başına döner, yazıcı Boşta olur. Hareketi olan iş silinmez, `iptal` olur.
19. (v4) İptal/iade edilmiş siparişin işi bitirilirse harcanan filament siparişe zarar olarak yazılır, üretilen adet artmaz.
21. (v5) Kalıcı silme (`src/main/deletion.js`): `X.deleteCheck` engelleri döndürür, `X.delete` yeniden kontrol edip tek işlemde siler ve denetim kaydı yazar. `main.js` her `*.delete` çağrısında önce kontrol, sonra `silme-oncesi` yedeği alır; yedek doğrulanamazsa silmez. Kullanılmış kayıt (sipariş, ödeme, stok hareketi, üretim) silinmez. Finans kayıtları silinmez, iptal edilir.
22. (v5) Yazıcı gücü `printers.power_w` / `printer_catalog.power_w` (ortalama W). Ürün `printer_id` ile yazıcıya bağlanır; güç ürüne kopyalanır (`products.power_w`), maliyet ürünün kendi değeriyle hesaplanır. Yazıcı silinirse bağ NULL olur, güç korunur.
20. (v4) Katalog CSV'si: boş hücre `NULL` kalır (tahmin yok). Marka+model (büyük/küçük harf duyarsız) benzersizdir; içe aktarma yalnızca yeni modeli ekler. Sığma kontrolü X/Y'de 90° döndürmeye izin verir, yalnızca uyarır.

## Maliyet formülleri (`src/main/cost.js`)
- Filament = (net + destek + purge) g ÷ 1000 × kg fiyatı
- Elektrik = W ÷ 1000 × saat × TL/kWh
- Makine = saat × (amortisman + bakım) saatlik ücreti
- İşçilik = aktif dakika ÷ 60 × saatlik ücret (yazıcının kendi bastığı süre dahil değildir)
- Fire karşılığı = (filament + elektrik + makine) × fire %
- Kâr marjı = kâr ÷ satış fiyatı · Başabaş = maliyet ÷ (1 − komisyon) · Önerilen = maliyet ÷ (1 − komisyon − hedef marj)

 ile doğrulanır.

## Şema sürümleri
- v1: ilk şema. v2: `products.stl_file`, `stl_name`, `stl_analysis` ve `slice_*` ayarları.
- v3: `orders.commission_rate`, `commission_kurus`, `shipping_tx_id`; `transactions.order_id`; `non_pl_categories` listesine eksik maliyet kategorileri eklenir (mevcut liste korunur).
- v5: `printer_catalog.power_w`, `printers.power_w`, `products.printer_id`.
- v4: `printer_catalog` (ilk açılışta `assets/yazici-katalogu.csv`'den), `printers`, `print_jobs`; `filament_movements.job_id`.
- Var olan bir veritabanında yeni migration çalışacaksa, `Database.open(..., { beforeMigrate })` kancası değişiklikten önce eski dosyanın yedeğini `yedekler/lume-…-surum-N-guncelleme-oncesi` klasörüne yazar.

## Ürün dosyalarının Drive kopyası
- `src/main/drive.js`: seçilen klasöre `Kategori/Ürün/özgün dosya adı` düzeninde tek yönlü kopya. Google hesabı veya API'si kullanılmaz; klasörü buluta Masaüstü için Google Drive gönderir. Hangi dosyanın nereye yazıldığı veri klasöründeki `drive-yedegi.json` dosyasındadır, ad veya kategori değişince klasör taşınır.
- Dosya geçici adla yazılır, özeti doğrulanınca yerine alınır. Hiçbir şey silinmez: değişen dosyanın eskisi "Eski sürümler"e gider. Kullanıcının o klasöre koyduğu dosyaların üstüne yazılmaz.
- Klasör yoksa (Drive kapalı, disk takılı değil) 5 dakikada bir yeniden denenir; ayrıca 6 saatte bir tam denetim yapılır.

## Sipariş durumu ve üretim hattı (`src/main/orderflow.js`)
- Kural: `OPEN` (alindi, tasarim, sirada, uretimde) durumundaki siparişin üretilecek adedi vardır; `DONE` (uretildi … teslim) durumundaki siparişin bütün adetleri üretilmiştir ve hatta işi yoktur. `beklemede` ikisiyle de çelişmez; iptal ve iade ayrı işlenir.
- Durumu değiştiren her yol (`orders.setStatus`, `orders.ship`, Pano) `apply`'dan geçer; üretim hattındaki her işlem `syncProduced` / `syncLine` ile durumu günceller. Yeni bir durum yolu eklenirse `apply` atlanmamalıdır.
- `orders.flowPlan` yalnız okur: seçilen durumda ne olacağını (yeniden üretilecekler, üretilmiş sayılacaklar, raf, basan işler) döndürür; pencere bunu gösterir (`src/renderer/js/orderflow.js`). Telefonda da okuma işlemidir (`link.js` `READS`).
- `orders.reopen` `mode: 'geri_al'` tüketimi ters hareketle (`tuketim`, artı gram) geri yazar; `'yeniden'` aynı gramı fireye çevirir. `orders.settle` eksik adetleri üretilmiş sayar.
- Kapanmış (iptal, iade, kargoda, teslim) siparişin sıradaki işi `syncOrders` içinde hattan kalkar; basılmış tablası veya hareketi olan iş silinmez, `iptal` olur.
- `tests/consistency.test.js` rastgele işlemlerle programı kullanır ve her adımdan sonra bütün toplamları yeniden hesaplayıp karşılaştırır. Daha uzun deneme: `TUTARLILIK_TUR=40`.

## Baskı renkleri (`src/main/jobcolors.js`)
- İşin rengi, işin kendi kopyasında değişir: `print_jobs.filament_id`, `materials` ve çok tablalı işte `plates[].materials`. Ürün ve `order_items` satırı değişmez.
- Değişen ek renk veya destek, üründeki filamentini `own` alanında taşır. Ana rengin tanımlı filamenti sipariş satırından veya üründen okunur (`own_filament_id`).
- Ekranla konuşma: her renk satırının `key` değeri `rol|üründeki filament|şu anki filament`; `jobs.assign / manual / finish / waste` ve `orders.produce / waste` işlemleri `colors: [{ key, filament_id }]` alır. Tablada birlikte basılan işlerde `job_id` de gönderilir. Bilinmeyen anahtar bütün işlemi geri alır.
- Çok tablalı işte seçim yalnız basılan tablaya (`all` ile kalan tablalara) yazılır. Bütün tablalarda aynı olan renk işin kendisine de geçer.
- Ayrılan gram sipariş satırının renginde durur; hattaki iş başka renkteyse o işin gramı seçilen renge taşınır (`filamentsList`).
- Ekran: `src/renderer/js/jobcolors.js` (`L.colorBox`) bütün pencerelerde ortaktır.

## Ekranın geri getirilmesi (`src/main/windowguard.js`)
- `render-process-gone` ve `did-fail-load` olaylarında pencere 0,3 / 2 / 6 sn aralıklarla yeniden yüklenir; iki dakika içinde dördüncü kapanışta `askReload` Windows penceresiyle sorar. Pencere saatin yanına gizliyse soru sorulmaz, açılınca (`showWindow`) yeniden yüklenir.
- Yeniden yüklenen sayfa `?yeniden=1` (bellek azsa `bellek`) ile açılır; `app.js` açıklamayı gösterir. İlk kapanışta kalınan sayfaya, sonrakilerde ana sayfaya dönülür.
- `Database.save` dosyaya yazamazsa son yazılan hâle döner (`revert`) ve hatayı `unsaved` işaretiyle atar. sql.js verilen Buffer'ı kopyalamadan kullandığı için veritabanına her zaman kopya verilir (`load`).
- `openData` yeni kaydı sorunsuz açmadan eskisini kapatmaz. Açılışta kayıt okunamazsa `startData` yeniden denemeyi veya son sağlam yedeği önerir.

## Ürün barkodu (`src/main/barcode.js`)
- Şema v21: `products.barcode`, `product_variants.barcode` (`COLLATE NOCASE`, boş olmayanlarda benzersiz dizin). İki tablo arasındaki benzersizliği `services.js` (`barcodeHolder`) sağlar.
- Biçim: `FİRMA-ÜRÜN-STOKKODU-Vnn-RNK-GGAAYY-XXX`, en fazla 40 karakter (Trendyol `barcode` alanının sınırı; özel karakter olarak yalnız `.` `-` `_`). Ürün adı kalan yere sığdığı kadar yazılır; son üç karakter `crypto.randomInt` ile seçilir.
- Barkod kaydedildikten sonra kendiliğinden değişmez: Trendyol'da onaylanmış ürünün barkodu güncellenemez. `products.save` içinde alan hiç gönderilmezse kayıttaki kalır (eski telefon ekranları), boş gönderilirse yenisi üretilir. Değişiklik `audit_logs` tablosuna eski ve yeni değeriyle yazılır (`barkod_degistir`).
- Barkodu olmayan kayıtlara program açılırken `products.barcodeFill` verir; tekrar çalışması bir şey değiştirmez. Kaldırılmış (pasif) varyasyona barkod verilmez, eski barkodu yeniden kullanılabilir.
- Etiket: `products.labels` çizgi barkodu (Code 128 B) ve karekodu SVG olarak döndürür, `L.print.barcodeLabels` belgeyi kurar.
- Arama: bütün barkodlar firma adıyla başladığı için kısa metin barkodun parçasıyla eşleşmez (en az 8 karakter ve bir rakam, ya da barkodun tamamı).

## Bambu Studio'da açma (`src/main/slicerview.js`)
- Saklanan dosya hiç açılmaz: kendi adıyla bir kopyası program ayar klasöründe `bambu/<kimlik>/<ad>` olarak hazırlanır, Bambu Studio ayrı süreç olarak başlatılır (`sys.bambuOpen`). Değişmemiş kopya yeniden kullanılır. 30 günden eski ve değişmemiş kopyalar silinir; kullanıcının kaydettiği dosya silinmez.
- `acilanlar.json` her kopya için ürünün bildiği sürümleri ve son görülen içeriği tutar. Pencere öne gelince ve program açılınca `sys.bambuChanges` boyutu veya tarihi değişen `.3mf` dosyalarının özetini alır; yarım yazılan dosya bir sonraki bakışa kalır. Yanıt `sys.bambuSettle` ile saklanır, aynı kayıt bir daha sorulmaz. Yanıtlanmadan kapatılan soru program yeniden açılınca gelir.
- Onaydan sonra `L.fileSwap` (`products.js`) dosyayı kendiliğinden değiştirir ve kayıt `products.calc` ile, ürünün `updated_at` damgası tutuyorsa yazılır. Tablaların sayısı veya yeri değişmişse, model boyanmışsa, parçadan birden çok varsa veya tablanın hangi dosyadan geldiği belirsizse kendiliğinden yazılmaz; ürün formu açılır.
- Bu işlemler telefona kapalıdır (`PHONE_SYS` listesinde yoktur).

## Telefon bağlantısı
- **Tek kaynak bilgisayardır.** `src/main/phone.js` program içinde küçük bir HTTP sunucusu açar (4780; varsayılan kapalı, ilk telefon eklenince açılır). Telefon aynı `services.js` işlemlerini çağırır; ayrı iş kuralı veya eşitleme yoktur.
- **Ekranlar** `src/renderer` dosyalarının aynısıdır. `src/main/phoneui.js` bunlara telefon düzenini (`src/phone/phone.css`) ve `preload.js` yerine geçen köprüyü (`src/phone/phone.js`) ekler. İçerik özeti değişince telefon yeni ekranları kendiliğinden alır.
- **Güvenlik:** her telefona 256 bit anahtar, yalnız QR kodun `#` bölümünde taşınır (sunucuya gitmez). İletiler NaCl secretbox ile şifreli ve tekrar oynatmaya karşı sıralıdır. Bilgisayarda anahtarlar Windows kullanıcısına bağlı şifrelenir (`safeStorage`). Telefona açık işlemler `PHONE_SYS` listesindedir; klasör, geri yükleme, güncelleme ve telefon yönetimi kapalıdır. Doğrudan bağlantıda yalnız yerel ağ ve Tailscale adresleri kabul edilir. Ürün görselleri de şifreli iletiyle gelir (`image`).
- **Ev dışından bağlantı:** `src/kopru/worker.mjs` kullanıcının Cloudflare hesabına kurulan aracıdır (Worker + tek Durable Object). `src/main/bridge.js` bilgisayardan dışarıya WebSocket açar (`/pc`, `Authorization: Bearer`); telefonun HTTPS isteği bu bağlantıdan çerçeveler hâlinde yerel telefon sunucusuna iletilir. Aracı yalnız belirli yolları geçirir (`PATHS`, iki dosyada aynıdır), içeriği çözemez, saklamaz ve günlüğe yazmaz. Modemde kapı açılmaz.
- **Kurulum:** `src/main/cloudflare.js` kullanıcının yapıştırdığı belgeyle aracıyı yükler. Belge saklanmaz; aracının kendi anahtarı `safeStorage` ile şifrelenir. Aracı kodu değişirse kullanıcının yeniden **Kur** demesi gerekir.
- **Adres seçimi (Android):** önce ev ağı, 0,5 sn yanıt gelmezse aynı anda aracı denenir; dışarıdan bağlıyken eve dönülürse doğrudan bağlantıya geçilir.
- **Aracının denenmesi:** `tests/relay.test.js` Worker'ı sahte Durable Object ile, bridge'i gerçek WebSocket ile dener. Cloudflare'in gerçek motorunda (workerd) denemek için proje dışında `npm i miniflare@4` kurup `worker.mjs` dosyasını `durableObjects: { KOPRU: { className: 'Kopru', useSQLite: true } }` ile çalıştırın.
- **Çift kayıt olmaz:** her istek numaralıdır; yanıt kaybolup istek yinelenirse ilk sonuç döner.
- **Hız:** kayıtların kopyası güncelse (`rev` ve `boot` aynı, sıkıştırılmış hâli 1,5 MB'a kadar) telefon ekranları ağa çıkmadan bu kopyadan açılır. Kopya yoksa okuma yanıtları (`link.js` → `READS`) kayıt değişene kadar bellekte tutulur. Yeni bir okuma işlemi eklenirse adı `READS` kalıbına uymalı ve hiçbir kayıt yazmamalıdır (`tests/phone-speed.test.js` denetler). 1 KB'tan büyük yanıtlar sıkıştırılır (`z`; eski telefon istemezse düz gider). iPhone'un ekran dosyaları `v<özet>/` adresinden süresiz saklanır.
- **Telefonda saklama (`link.js` → `diskOf`):** Android'de uygulamanın klasörü (`nativeDisk`), iPhone'da ana ekran uygulamasının Cache Storage deposu (`webDisk`). iPhone'da yalnız güvenli adreste (aracının HTTPS adresi) ve ana ekrana eklenmiş sayfada çalışır; sıradan sekmede ve ev ağı adresinde (`http://192.168…`) hiçbir kayıt saklanmaz.
- **iPhone ekranları:** paket şifreli iletiyle (`ui`) alınır ve `katman-ekran-<özet>` deposuna yazılır; `/app/hazir` işareti en son konur, işaretsiz depo kullanılmaz. `src/phone/sw.js` (service worker, kapsam `/`) sayfaları bu depodan açar, bulamadığını bilgisayardan ister; `/k/` iletilerine karışmaz. Güvenlik başlığını (`PAGE_CSP`) `phoneui.js` dosyanın içine yazar. `Service-Worker-Allowed` başlığı `bridge.js` → `KEEP` listesinden geçer; aracı (`worker.mjs`) değişmedi.
- **Bağlantı yokken:** kayıtların kopyası `db.js` + `services.js` ile telefonda açılır (`PRAGMA query_only`). Yeni sipariş `engine.check()` ile kopyada denenir ve geri alınır, sonra telefonda bekler (`localStorage` → `katman.bekleyen`). Bağlantı gelince aynı `client_ref` ile gönderilir; `orders.create` aynı numarayı ikinci kez kaydetmez.
- **Kabuk sürümü:** `MainActivity.level()` ile `src/main/phone.js` içindeki `SHELL` aynı olmalıdır. Kabuğa yeni işlev eklenince ikisi birlikte artırılır; düşük sürümlü telefonda ekranlar o işlevi göstermez ve **Uygulamayı güncelle** düğmesi çıkar.
- **Paylaşım (Android):** `SEND` / `SEND_MULTIPLE` ile yalnız `content:` adresleri alınır (en çok 60) ve `/paylasilan/<id>` üzerinden bir kez okunur.
- **Android kabuğu** (`telefon/android`): tek sınıf, ek kitaplık ve Gradle yok, yalnız ağ izni. `KatmanNative` arayüzünü sağlar: ağ, ekran ve kopya dosyaları, indirme, dosya / kamera seçici.

## Dosya yapısı
```
src/main/      main.js (pencere, IPC, yedek, veri klasörü), db.js, schema.js, services.js, production.js (yazıcı ve üretim hattı), deletion.js (kalıcı silme kuralları), catalog.js (katalog CSV okuma), stlstore.js, slicer.js (dilimleme), slicerview.js (Bambu Studio'da açma), barcode.js (ürün barkodu), windowguard.js (ekranı geri getirme), jobcolors.js (baskı renkleri), orderflow.js (sipariş durumu ↔ üretim hattı), cost.js, stl.js, exporter.js, preload.js, devshots.js (yalnızca geliştirme)
src/renderer/  index.html, app.css, js/core.js (yardımcılar, modal, tablo, router), js/app.js, js/charts.js, js/print.js, js/stlview.js, js/pages/*.js
src/kopru/     Cloudflare'e kurulan aracı sunucu (worker.mjs)
src/phone/     telefon: link.js (şifreli konuşma), phone.js (köprü), phone.css (düzen), giris.* (QR sayfası), sw.js (iPhone'da ekranları saklanan kopyadan açar)
telefon/android/  Android kabuğu ve üretim betiği (yap.js)
tests/         core.test.js (iş kuralları), export.test.js (Excel/CSV/PDF/yedek), stl.test.js (STL analizi, şema güncellemesi), stage1.test.js, stlstore.test.js, production.test.js
scripts/       seed-demo.js (ayrı örnek veritabanı)
```
