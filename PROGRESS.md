# İlerleme raporu

## Sürüm 0.33.0 — Sipariş durumu ile üretim hattı birlikte yürür (29.12.2026)
- **Hata:** basılıp "Bitti" denen sipariş, Siparişler'de yeniden **Sipariş alındı** veya **Baskıda** yapılınca Üretim hattında görünmüyordu. Durum düğmesi yalnız yazıyı değiştiriyor, üretim kaydı "üretildi" olarak kalıyordu. Tersi de vardı: üretilmeden **Teslim edildi** yapılan siparişin filamenti stoktan hiç düşmüyordu.
- **Geriye alma:** üretilmiş sipariş **Sipariş alındı … Baskıda** durumlarından birine alınınca hangi ürünlerin yeniden üretileceği sorulur. "Yanlış işaretlendi, basılmadı" filamenti stoğa, raftan verileni rafa döndürür; "Basıldı ama yeniden basılacak" harcananı fireye yazar. Ürün **Atanmayı bekleyenler** listesine döner.
- **İleri alma:** üretilmemiş ürün varken **Üretim tamamlandı … Teslim edildi** seçilince o adetler üretilmiş sayılır; filament stoktan veya raftan düşer, hattaki işleri kapanır.
- Siparişte ürün satırına **Geri al**, basan işe **Başlatmayı geri al** eklendi. Yanlışlıkla **Teslim edildi** yapılan sipariş **Kargoya verildi**ye dönebilir.
- **Eski kayıtlar:** çelişkili siparişler Üretim hattında ve siparişin içinde bildirilir, tek düğmeyle düzelir. Program bunları kendiliğinden değiştirmez.
- **Bulunan diğer mantık hataları:**
  - Sipariş indirimi ürün raporlarına yansımıyordu; ürün cirosu ve kârı olduğundan yüksek çıkıyordu.
  - İptal edilen siparişin işi, fire yazılınca veya çok tablalı üründe bir tablası bitince hatta geri dönüyordu.
  - Para iadesi yapılmış tahsilat iptal edilebiliyor, ödenen tutar eksiye düşüyordu.
  - Kullanımdan kaldırılan hesap içinde para varken panel toplamından düşüyor, Finans'ta da görünmüyordu.
  - "Gelir - gider" raporu girişi, çıkışı ve transferi tek sütunda topluyordu; artık üç sütun. Sipariş listesinin toplamı iptal ve iadeyi saymaz.
  - Panelde gecikmiş sipariş sayısı en çok 10 görünüyordu; kargodaki sipariş "yaklaşan teslimat" sayılıyordu; **Bekleyen tahsilat** kartı açılan listeyle tutmuyordu.
  - Raftaki tek ürün, aynı üründen iki satırı olan siparişte ikisine de sayılıyordu.
  - Sırasında iş olan yazıcı kullanımdan kaldırılınca işleri görünmez oluyordu; artık önce işlerin taşınması istenir. Birlikte basılan işlerin sırası ↑/↓ ile bozulmaz.
  - Aynı adda hesap veya kategori ve başka müşterinin telefonu girilince anlaşılmaz hata çıkıyordu.
  - Siparişte ürün satırının düğmeleri tablonun sağında kesiliyordu; artık ürünün altında.
- Kod: `src/main/orderflow.js`, `src/renderer/js/orderflow.js`. Veritabanı şeması değişmedi (21).
- Testler: `tests/orderflow.test.js` (22), `tests/consistency.test.js` (rastgele kullanımda her adımdan sonra durum, hat, stok, raf, yazıcı, ödeme, kasa ve rapor tutarlılığı). Toplam 410/410.
- Denenenler (gerçek programda, örnek veriyle): bildirilen hata, iki yönde durum değişimi, Pano'da sürükleme, eski çelişkilerin düzeltilmesi, baskıdayken iptal, fire, kargoya verme, raftan verme ve geri alma, sipariş düzenleme, pasif yazıcı, bütün sayfalar açık / koyu / dar ekranda, telefon ekranı.
- Sınırlar: çok tablalı ürünün geri alınan üretimi bütün tablalarıyla yeniden hatta girer. Gerçek telefonda denenmedi.

## Sürüm 0.32.0 — Baskı rengi üretimde seçilir (28.12.2026)
- **Eksik:** siparişten üretime verilen işte renk seçilemiyordu; ürün başka renkle basılsa da stok hep ürünün tanımlı renginden düşüyordu. Birden çok ürün tek tablada farklı renklerle basılınca da öyleydi.
- **Üretime verirken seçim:** **Ata** ve **Elle iş ekle** pencerelerinde "Hangi renkle basılacak?" listesi. Ürünün rengiyle dolu gelir; her ürünün her rengi ayrı değiştirilir.
- **Bitirirken düzeltme:** aynı liste **Bitir** ve **Fire** pencerelerinde "Hangi renkle basıldı?" olarak çıkar; siparişteki **Üretildi** ve **Fire** pencerelerinde de vardır.
- Kart, "stok yetersiz" uyarısı, ayrılan gram, stok düşümü, siparişin gerçekleşen filament maliyeti ve baskı geçmişi seçilen renge göre olur. Ürünün ve sipariş satırının tanımlı rengi değişmez.
- Çok tablalı üründe bitirirken seçilen renk yalnız o tablaya yazılır.
- **Düzeltme:** Elle iş ekle'de seçilen filament yalnız ana renge ve dosyadaki bütün ürünlere birden uygulanıyordu. Artık her renk ayrı seçilir; gram elle yazılınca ek renklerin payı da korunur.
- **Düzeltme:** birlikte basılan işler yazıcı penceresinden bitirilirken yalnız ilk işin adı ve gramı görünüyordu.
- **Düzeltme:** iptal edilmiş siparişin çok tablalı işi, ayrılan gramı eksik gösterebiliyordu.
- Kod: `src/main/jobcolors.js`, `src/renderer/js/jobcolors.js`. Veritabanı şeması değişmedi (21).
- Denenenler (gerçek programda, örnek veriyle): Ata, iki işi tek tablada iki ayrı renkle bitirme, çok tablalı işte tabla tabla ve toplu bitirme, fire, yazıcı penceresinden bitirme, elle iş ekleme, siparişten Üretildi.
- Sınırlar: raftaki hazır ürün renge göre ayrı sayılmaz. Daha önce yanlış renkten düşmüş gramlar kendiliğinden düzelmez; **Filament ve stok** sayfasından düzeltilir. Üretim föyü ürünün tanımlı rengini yazar.
- Testler: `tests/jobcolors.test.js` (10). Toplam 377/377.

## Sürüm 0.31.1 — Beyaz ekran ve kayıt güvenliği (27.12.2026)
- **Beyaz ekran:** pencerenin ekranı ayrı bir süreçtir. Bilgisayarın belleği bitince Windows'ta kapandı, ana program arka planda çalışmayı sürdürdü ve pencere bembeyaz kaldı; yeniden tıklamak aynı ölü pencereyi gösteriyordu. Artık ekran kendiliğinden, kalınan sayfada yeniden açılır (`src/main/windowguard.js`). Art arda kapanırsa program bir Windows penceresiyle nedenini söyler: **Yeniden dene / Programı kapat**.
- **Neden:** Bambu Studio çok ayrıntılı bir modelde (1 milyonun üstünde üçgen) belleği bitirebiliyor; Windows o sırada programın ekran sürecini 0xE0000008 (bellek ayrılamadı) ile kapatıyor.
- **Ağır model uyarısı:** 50 MB'tan büyük STL Bambu Studio'da açılırken modeli basitleştirme önerilir.
- **Yanıt vermeyen ekran:** **Bekle / Ekranı yeniden aç** sorulur; ekran kendine gelirse soru kapanır.
- **Düzeltme (çift kayıt):** kayıt dosyasına yazılamayınca program "kaydedilmedi" diyordu ama kayıt bellekte kalıyor, yeniden denenince iki kez oluşuyordu.
- **Düzeltme:** kayıt dosyası dışarıdan değişip o an okunamazsa (eşitleme sürüyorsa) program kapanıp açılana kadar çalışmıyordu. Artık eldeki kayıtla sürer, birkaç saniye sonra yeniden bakar.
- **Düzeltme:** kayıt dosyası açılamazsa program yalnız hata verip kapanıyordu. Artık yeniden denenebilir veya son sağlam yedekten açılabilir; açılamayan dosya silinmez.
- **Düzeltme:** veri klasörü değiştirilince otomatik yedek, yedek klasörü oluşana kadar "başarısız" yazılıyordu.
- Hata kaydına ekran ve yardımcı süreç kapanmaları, boş bellekle birlikte yazılır.
- Denenenler (gerçek programda, örnek veriyle): 0.31.0'da ekranı çökertip beyaz kalması; yeni sürümde tek ve art arda çökme, açılırken çökme, donan ekran, diske yazamama, bozuk kayıt dosyası, belge hazırlarken çökme. 13 sayfa 13 kez gezildi: sayfa hatası yok, bellek 1,3 MB'tan 2,2 MB'a çıktı.
- Sınırlar: bellek bittiğinde Windows ana programı da kapatabilir; o zaman yeniden açmak gerekir. Kaydedilmemiş form geri gelmez. Belleğin gerçekten dolduğu durum yeniden oluşturulmadı, ekran süreci elle çökertildi.
- Testler: `tests/recovery.test.js` (7). Toplam 367/367.

## Sürüm 0.31.0 — Ürün barkodu (27.12.2026)
- **Her ürüne ve varyasyona barkod** (`src/main/barcode.js`): ürün formunda stok kodunun altında. Firma, ürün, stok kodu, varyasyon, renk, giriş tarihi ve rastgele ekten oluşur, ör. `LUME-DALGALIVAZ-00007-V01-SIY-271226-K7Q`. Parçaların anlamı kutunun altında yazar.
- **Trendyol kuralı:** en fazla 40 karakter, özel karakter olarak yalnız nokta, tire ve alt çizgi (developers.trendyol.com, ürün aktarma v2, 27.12.2026'da bakıldı). Onaylanmış ürünün barkodu orada değiştirilemediği için programda da sabittir: ad, renk, stok kodu değişse de aynı kalır; değiştirmeden önce sorulur.
- **Eski ürünler** ilk açılışta barkod alır; öncesinde kayıtların yedeği alınır.
- **Kopyala** düğmesi listede, formda ve varyasyon satırlarında. Kendi barkodu (GS1 veya sitede kayıtlı) olan elle yazabilir; aynı barkod iki kayıtta kullanılamaz.
- **Etiket:** karekod + çizgi barkod, A4'e yan yana veya 100 × 50 mm etikete.
- **Okuyucu:** yeni siparişte aramaya okutulan varyasyon doğrudan sepete girer. Ürün araması barkodu da bulur.
- Ürün listesi raporuna **Stok Kodu** ve **Barkod** sütunları eklendi; varyasyonların barkodu adının yanında.
- **Ayarlar → İşletme → Barkoddaki firma adı:** boşsa işletme adının ilk kelimesi.
- **Düzeltme:** yeni siparişte "I" harfi geçen stok kodu (ör. KIS-0001) aranınca bulunmuyordu.
- Veritabanı şeması v21.
- Denenenler: 0.30.0 kaydının yükseltilmesi, form, vazgeçme, elle barkod, boşaltıp yenileme, kullanılan barkod hatası, tek dosyadan ayrı satılan ürünler, etiketin A4 ve 100 × 50 mm PDF'i, okuyucu benzetimi, koyu tema, telefon genişliği.
- Sınırlar: kod GS1 (EAN-13) numarası değildir. Trendyol'a gerçek ürün yüklenerek denenmedi. Etiket gerçek yazıcı ve okuyucuyla denenmedi; çizgiler sınamada geri okunarak doğrulandı. 40 karakterlik kodun çizgileri incedir (yaklaşık 0,19 mm), düşük çözünürlüklü etiket yazıcısında karekodu okutun.
- Testler: `tests/barcode.test.js` (17). Toplam 360/360.

## Sürüm 0.30.0 — Dosyayı Bambu Studio'da açma ve değişikliği geri alma (25.12.2026)
- **Bambu'da aç** (`src/main/slicerview.js`, `src/renderer/js/bambu.js`): ürün formunda her dosyanın yanında, üretim hattında bekleyen ürünün ve yazıcıdaki işin kartında. Dosyayı indirmeden Bambu Studio'da açar. Ayrı satılan tablada yalnız o tablanın dosyası, montaj ürününde modellerin hepsi tek pencerede açılır; birden çok proje varsa sorulur. Bambu Studio kurulu değilse ve telefonda düğme çıkmaz.
- **Değişikliği geri alma:** açılan 3MF değiştirilip kaydedilirse programa dönünce sorulur. Evet: ürün yeni dosyayı kullanır, gram ve süre yeniden hesaplanır; fiyat, adet, tabla adı, filament seçimi ve varyasyonlar korunur. Hayır: ürün değişmez. Tabla eklenmiş, silinmiş veya taşınmışsa ürün formu açılır. STL'den başlanıp kopyanın yanına kaydedilen proje de sorulur.
- Yeniden hesaplanan tablada aynı renk, kullanıcının seçtiği stok filamentinde kalır (önce en yakın renge yeniden eşleniyordu).
- **Üründe zaten dosya var** penceresi, birden çok dosyalı üründe "Hepsinin yerine koy" seçeneğinin hangi dosyaları kaldıracağını yazar; önerilen seçenek "Yanına ekle"dir.
- Veritabanı şeması değişmedi (v20).
- Denenenler: gerçek Bambu Studio 02.09.02.65 ayrı masaüstünde ve ayrı ayar klasöründe; STL, iki STL birlikte, proje, dilimlenmiş dosya, Türkçe ve işaretli dosya adı, açık Bambu Studio varken açma, projeyi değiştirip kaydetme. Programda: düğmeler, dolgusu değişen projenin gerçek dilimlemeyle yenilenmesi, form açıkken güncelleme, vazgeçme, Hayır, iki tablaya çıkan proje, STL'nin yanına kaydedilen proje.
- Sınırlar: Bambu Studio açıkken dosya ikinci pencerede açılır. Pencere 15–25 saniyede gelir. Birden çok STL'de Bambu Studio kendi sorusunu sorar (tek nesne olarak yüklensin mi). Verilmiş siparişlerin gramı ve süresi değişmez. Arayüzden dışa aktarılmış, modelsiz `.gcode.3mf` denenmedi.
- Testler: `tests/bambu.test.js` (20). Toplam 343/343.

## Sürüm 0.29.0 — iPhone bağlantı yokken de açılır (25.12.2026)
- **iPhone, ana ekran uygulaması:** ekranlar ve kayıtların kopyası telefonda saklanır. Bilgisayar kapalıyken veya internet yokken simge programı açar, son kayıtları gösterir ve yeni sipariş alır; sipariş bağlanınca bir kez kaydedilir. App Store ve ücretli Apple üyeliği gerekmez.
- **Koşulu:** telefon ev dışından bağlantı (Cloudflare aracısı) üzerinden eklenmiş olmalı, iOS 16.4 veya üstü. Aracıyı yeniden kurmak gerekmez. Ev ağı adresiyle eklenen iPhone eskisi gibi çalışır.
- **Hız:** kopya güncelken iPhone sayfaları da ağa çıkmadan açılır. Tekrar açılış 1,8 → 1,1 sn (istek başına 160 ms gecikme, Chromium, 5 açılışın ortancası).
- **Düzeltme:** bilgisayardan kaldırılan iPhone yeniden açıldığında "ulaşılamıyor" diyordu; artık kaldırıldığını söyler ve telefondaki kopya silinir.
- **Düzeltme:** telefonda yer kalmadığında kopya 1,5 saniyede bir yeniden indirilmeye çalışılıyordu; denemelerin arası giderek açılır (en çok 5 dakika). Kopya dosyası silinmişse kendiliğinden yeniden alınır.
- Android uygulamasının kabuğu değişmedi; yeniden kurmak gerekmez.
- Denenenler: gerçek Cloudflare motoru (workerd), gerçek telefon sunucusu ve Chromium ile ilk açılış, bilgisayar kapalı, ağ tamamen yok, bekleyen siparişin tek kayıt olması, program güncellemesi ve kaldırma.
- Sınırlar: gerçek iPhone'da ve Safari'de denenmedi. Paylaş menüsü ve simge kısayolları iPhone'da yoktur (Apple web uygulamalarına izin vermez). Bildirim eklenmedi.
- Testler: `tests/phone-iphone.test.js` (9), `tests/phone-speed.test.js` (12); ortak sahte telefon `tests/phone-box.js`. `tests/drive.test.js` içindeki bir test yüklü bilgisayarda sabit 300 ms beklediği için ara sıra düşüyordu; artık dosyanın adını bekler. Toplam 323/323.

## Sürüm 0.28.0 — Hızlı telefon, bağlantı yokken sipariş, eksik çıkan toplamlar (25.12.2026)
- **Eksik hesap düzeltildi:** 2000'den çok siparişte bekleyen tahsilat, alacak ve sipariş raporları en yeni 2000 kaydı sayıyordu; pano eski açık siparişleri göstermiyordu. Müşteri listesi 500, gelir-gider listesi 2000 kayıtta kesiliyordu. Artık hepsi eksiksizdir. Listeler Türkçe alfabeyle sıralanır.
- **Güncelleme bulma düzeltildi:** GitHub'ın noktalı dosya adı (`Katman.Setup.x.y.z.exe`) tanınmıyordu.
- **Sayfa karışması düzeltildi:** yavaş bağlantıda hızlı sayfa değiştirince önceki sayfanın verisi yenisinin üstüne yazılabiliyor veya "Bir hata oluştu" çıkıyordu.
- **Program hızı** (2500 siparişlik uydurma örnek): panel 464 → 36 ms, sipariş listesi 244 → 162 ms, arama 277 → 147 ms, rapor özeti 53 → 2,4 ms.
- **Telefon hızı** (160 ms gecikmeli bağlantı, Chromium): ekranların ikinci açılışı 4,7 → 0,8 sn; ikinci kez girilen sayfalar 0,2–1,2 sn yerine 5–40 ms. Android'de kopya güncelken sayfalar ağa hiç çıkmaz.
- **Bağlantı yokken sipariş (Android):** sipariş telefonda bekler, bağlanınca bir kez kaydedilir. Kaydedilemeyen sipariş nedeni ile durur; düzenlenebilir veya silinebilir.
- **Telefon ekranları:** sipariş, ürün ve müşteri listeleri kompakt kart; üretimde Bekleyenler / Yazıcılar geçişi; Ara, WhatsApp, Instagram, Harita düğmeleri; başka uygulamadan Paylaş ile model ve fotoğraf ekleme; simge kısayolları; uygulama güncelleme düğmesi.
- **Android uygulaması yenilendi:** 0.28.0 uygulaması eskisinin üstüne kurulur, bağlantı korunur. 0.27.1 uygulaması çalışmayı sürdürür ama Paylaş, kısayol ve Ara düğmesi onda yoktur. Aracı sunucuyu yeniden kurmak gerekmez.
- Denenenler: Android 11 sanal telefonda eşleme, sayfa hızı, bağlantısız açılış, bekleyen sipariş, dosya ve fotoğraf paylaşma, kısayol, arama, 0.27.1 uygulamasıyla uyum ve üstüne kurma; masaüstünün 11 sayfası; yeni ve eski sürümün 15 sorguda aynı sonucu verdiği.
- Sınırlar: gerçek telefon, iPhone ve mobil veriyle denenmedi; süreler benzetimdir. Sanal telefonun 2020 model WebView'i eksik işlevlerle desteklenerek çalıştırıldı.
- Testler: `tests/scale.test.js` (7), `tests/render.test.js` (2), `tests/phone-speed.test.js` (11). `tests/phone.test.js` içinde kaldırma testi, artık bellekten yanıtlanan liste yerine kayıt işlemiyle dener. Toplam 313/313.

## Sürüm 0.27.1 — Drive diskinin kendisi seçilince kopyalama (25.12.2026)
- **Hata:** klasör olarak Google Drive diskinin kendisi (`G:\`) seçilince hiçbir dosya kopyalanmıyordu; disk yalnız içindeki "Drive'ım" klasörüne yazmaya izin veriyor. Artık `Drive'ım` kendiliğinden kullanılır; önceden yapılmış seçim de düzelir.
- Yazılamayan klasör seçim anında söylenir. Aynı kopyalama hatası kayıt dosyasına bir kez yazılır.
- Denenenler: kopyalama, klasör taşıma ve eski sürüm saklama gerçek Google Drive programında (uydurma dosyalarla). Aracı sunucu kullanıcının gerçek Cloudflare hesabına kuruldu ve internetten yanıt verdi.
- Testler: `tests/drive.test.js` (+2). Toplam 293/293.

## Sürüm 0.27.0 — Ürün dosyaları Drive'da, ev dışından kullanım, arka planda çalışma (24.12.2026)
- **Drive kopyası** (`src/main/drive.js`): ürünün STL, 3MF, STEP, dilimlenmiş dosyası ve görseli seçilen klasöre `Kategori/Ürün/dosya` olarak kendiliğinden kopyalanır. Ad veya kategori değişince klasör taşınır. Tek yönlüdür, hiçbir şey silmez; değişen dosyanın eskisi "Eski sürümler"dedir.
- **Ev dışından bağlantı:** bilgisayar kayıtların tek yeri olarak kalır. Kullanıcının ücretsiz Cloudflare hesabına programın içinden küçük bir aracı sunucu kurulur (`src/kopru/worker.mjs`, `src/main/cloudflare.js`, `src/main/bridge.js`). Aracı şifreli içeriği okuyamaz. Android evdeyken doğrudan, dışarıdayken aracıdan bağlanır; iPhone güvenli (https) adresle çalışır ve indirilen dosya paylaş menüsünden kaydedilir.
- **Arka planda çalışma:** Windows ile gizli açılır, pencere kapatılınca saatin yanında sürer, uykuya geçişi engeller. Ev dışından bağlantı kurulunca kendiliğinden işaretlenir, kapatılabilir.
- **Şifreleme genişledi:** ürün görselleri artık ev ağında da şifreli gelir. Aracı adresiyle gelen eşlemede telefon önce onay ister.
- **Android uygulaması yenilendi:** ev dışından bağlantı için 0.27.0 uygulaması eskisinin üstüne kurulmalıdır (kayıtlı bağlantı korunur). Eski uygulama evde çalışmayı sürdürür.
- Denenenler: aracı Cloudflare'in gerçek motorunda (workerd) yerelde; kurulum, kaldırma ve yeniden kurma sahte Cloudflare API'siyle ekrandan; Android 11 sanal telefonda yalnız aracıdan eşleme, kayıt, 24,8 MB dosya indirme, bilgisayar kapanınca kopya, eve dönünce doğrudan bağlantı; telefon boyutunda Chromium'da yükleme ve indirme.
- Sınırlar: gerçek Cloudflare hesabı, gerçek Google Drive programı, gerçek telefonlar ve mobil veri ile denenmedi. Bilgisayar kapalıyken telefondan kayıt girilemez.
- Testler: `tests/drive.test.js` (10), `tests/relay.test.js` (9), `tests/phone.test.js` (+2). Toplam 291/291.

## Sürüm 0.26.0 — Telefondan kullanım: Android uygulaması ve iPhone (24.12.2026)
- **Tek kayıt yeri bilgisayar:** program içinde yerel ağa açılan küçük bir sunucu vardır (`src/main/phone.js`, varsayılan kapalı). Telefon aynı ekranları ve aynı işlemleri kullanır; sipariş, ürün, stok, üretim iki tarafta anında görünür. Bulut hesabı yoktur.
- **Telefondan model ve fotoğraf:** 3MF, STL, STEP, G-code telefonun dosya seçicisinden yüklenir, analiz ve dilimleme bilgisayarda yapılır. Telefon kapansa da başlamış hesap bilgisayarda sürer ve ürüne yazılır. Dosya, Excel ve PDF telefona indirilir.
- **Android uygulaması** (`telefon/android`, Android 10+): ince kabuk, yalnız ağ izni, ek kitaplık yok. Ekranları bilgisayardan alır, program güncellenince kendiliğinden yenilenir. Bağlantı yokken son kopya yalnız okunur açılır. Kurulumun içinde gelir; telefon QR sayfasından indirir.
- **iPhone:** Safari → Ana Ekrana Ekle. Çevrimdışı kullanım yoktur (mağaza dışı uygulama için Mac ve Apple geliştirici hesabı gerekir).
- **Güvenlik:** her telefona özel 256 bit anahtar (yalnız QR kodda), şifreli iletiler, tek tek kaldırma, yalnız yerel ağ / Tailscale adresleri. Klasör, geri yükleme, güncelleme ve telefon yönetimi telefona kapalıdır.
- **Bulunan eski hatalar düzeltildi:** Raporlar'da **Genel özet** ve **Renk / Varyasyon** Excel'e aktarılırken hata veriyordu.
- Denemede bulunup düzeltilen: kaldırılan telefonda bağlantı anahtarı kalabiliyordu; bağlantı da kopya da yokken sayfa boş kalıyordu; koyu görünümde durum çubuğu okunmuyordu.
- Sınırlar: gerçek iPhone ve gerçek Android telefonda denenmedi (Android 11 sanal telefon ve telefon boyutunda Chromium ile denendi). Sanal telefonun 2020 model WebView'i eksik işlevlerle desteklenerek çalıştırıldı; çevrimdışı motorun WASM hâli ayrıca güncel Chromium'da sınandı. Ürün görselleri ve iPhone indirmeleri yerel ağda şifresizdir. Tailscale denenmedi.
- Testler: `tests/phone.test.js` (13), `tests/export.test.js` (+1). Toplam 270/270.

## Sürüm 0.25.0 — Beklemeden dosya ekleme, bütün maliyet kalemleri, kayan yazılar (24.12.2026)
- **Kayan yazılar:** boşluksuz uzun adlar (dosya adından gelen ürün adı) satır içinde bölünmüyor, maliyet kartını ve tabloları genişletiyordu. Maliyet tablosu, panel listesi, üretim kartı, sipariş listesi ve detayı, pencere başlığı düzeltildi. Bütün ekranlar uzun adlarla açık ve koyu temada tarandı; çok uzun adda sipariş detayının ürün tablosu kendi içinde kayar.
- **Dosya ekleme beklemiyor** (`src/renderer/js/calc.js`): pencere tahmini değerlerle hemen açılır, Bambu Studio arka planda sırayla (küçük dosya önce) dilimler. Sonuç açık forma, form kaydedildiyse kayıtlı ürüne yazılır (`products.calc`; ürün arada değiştiyse yeniden okunur). Elle değiştirilen gram / süre korunur. Kaydedilmeden kapatılan formun hesabı durur. Yarıda kalan hesap **Kesin hesapla** ile sürer. Beş dosyalık denemede bekleme 3–5 saniye (önce dilimleme bitene kadar, dosya başına 4–49 sn).
- **Dilimleme sonucu saklanır** (program ayar klasöründe `dilimleme`, en yeni 400 sonuç): aynı dosya, aynı ayar ve aynı Bambu Studio sürümüyle yeniden hesaplanmaz. İki dosya aynı anda okunur, toplam 16 MB sınırıyla. Dilimlenmemiş projede tabla resmi de hemen gelir. Program kapanırken dilimleyici durdurulur, eski geçici klasörler temizlenir.
- **Ayarlar → Maliyet yenilendi:** amortisman alış bedeli, kalan değer ve ömürden kendisi hesaplanır (değerler saklanır; **Hesapla** penceresi kalktı). Yeni kalemler: bakım ve yedek parça, aylık sabit giderler ÷ aylık baskı saati, yeni üründe işçilik süresi ile etiket / yardımcı malzeme, sipariş başına işlem ücreti, satıcının ödediği kargo payı, isteğe bağlı KDV ve gelir vergisi. Canlı **Örnek hesap** programın kendi hesabını kullanır (`settings.preview`).
- Yeni kalemlerin varsayılanı 0'dır: doldurulmadıkça hiçbir ürünün maliyeti değişmez. İşlem ücreti siparişin kendi kaydındadır (`orders.sale_fee_kurus`, **v20 göçü**, öncesinde otomatik yedek).
- **Çift sayım yok:** ürün maliyetine dağıtılan sabit gider, Finans'taki aynı adlı gider kaydından kâr hesabında bir kez düşer (`overhead_in_cost_kurus`).
- Sınırlar: vergi yalnız ürün fiyatı hesabındadır; sipariş ve Finans vergi öncesidir. KDV mükellefi maliyetleri KDV hariç yazmalıdır. Yazıcı bilgisi tek ortalama yazıcı içindir.
- Testler: `tests/calc.test.js` (8), `tests/cost.test.js` (7), `tests/layout.test.js` (3). İki eski göç testinin eski sürüm verisi artık düz SQL ile kurulur; denetledikleri aynıdır. Toplam 256/256.

## Sürüm 0.24.0 — Pazar yeri fiyatı: Trendyol ve Dolap tek sayfada (23.12.2026)
- **Tek sayfa** (`L.pages.pazaryeri`, menüde **Pazar yeri fiyatı**): Trendyol / Dolap sayfanın başında seçilir, son seçim hatırlanır. Ürün, maliyet ve hedef ortaktır; iki pazar yerinin fiyatı düğmelerin üstünde ve ürün listesinde yan yana görünür. Ayrı "Trendyol fiyatı" sayfası kalktı.
- **Dolap hesabı** (`src/main/dolap.js`; kaynak: Dolap Üyelik Sözleşmesi Ek-1 ve Ek-2, 23.12.2026): komisyon (profesyonel %18, bireysel %15, 100 ₺ altı sabit 20 ₺, 10.000 ₺ ve üstü sabit 2.000 ₺), fiyata ve paket boyuna göre kargo payı, 7 kargo seçeneğinin ek ücreti ve 6–30 desi tarifesi, "Kargo bedava", iade, öne çıkarma payı, %1 stopaj, KDV. Alıcının ödeyeceği toplam ve Dolap Bakiyem'e geçecek kazanç görünür.
- **Pazarlık payı:** alıcının en çok %30 indirimli teklifine karşı hedefi koruyan ilan fiyatı.
- **Zarar ettiren aralıklar:** fiyat sınırlarında (Dolap 250 / 400 / 10.000 ₺, Trendyol baremleri) her aralık ayrı çözülür; zarar eden aralıklar, daha ucuz ama daha kârlı fiyat ve paketi küçültmenin kazancı yazılır.
- Hesap motoru ortaklaştı (`src/main/market.js`); vergi ve yuvarlama ayarları iki pazar yerinde ortaktır (`settings.trendyol`), Dolap'a özel olanlar `settings.dolap` içindedir. Ürüne özel Dolap komisyonu, desisi ve fiyatı `products.dolap` (**v19 göçü**); ayrı tablalı ürünlerde tablaya özeldir.
- **Sipariş kanalı Dolap:** kârdan Dolap komisyonu ve stopaj düşer. Kargo payı siparişte "Kargoya ödenen" olarak girilir.
- **Değişen davranış:** Trendyol siparişinde artık ürüne kaydedilmiş komisyon kullanılır (önce yalnız varsayılan oran kullanılıyordu). Kayıtlı siparişler düzenlenmedikçe değişmez.
- Ürün formunun maliyet kartında iki pazar yerinin fiyatı; Raporlar → **Pazar yeri fiyat listesi** (iki pazar yeri birlikte).
- Denemede bulunup düzeltilen: değer değiştirilir değiştirilmez **Bu ürüne kaydet**'e basılınca önceki hesabın fiyatı kaydediliyordu; hesap sürerken sayfadan çıkılınca hata bildirimi çıkıyordu.
- Sınırlar: sözleşme komisyona KDV eklenip eklenmediğini yazmaz, içinde kabul edildi. İadede gidiş kargosunun satıcıda kaldığı varsayıldı. Dolap'ın en düşük satış fiyatı yalnız uygulamada göründüğü için programda denetlenmez.
- Testler: `tests/dolap.test.js` (10 yeni). Toplam 238/238.

## Sürüm 0.23.0 — Tek dosya düğmesi, her tabla ayrı ürün, dilimleyiciyle aynı gram ve süre (23.12.2026)
- **Sorun:** dosya için üç ayrı düğme vardı; 5 ürünlü tek dosya siparişte ve üretimde tek ürün sayılıyordu; dilimlenmemiş dosyanın gram ve süresi kaba tahmindi (hızlı yazıcılarda süre çok sapıyordu).
- **Tek düğme:** ürün formunda **Dosyalar → Dosya seç** (veya sürükle bırak). 3MF, STL, STEP, G-code ve birden çok dosya aynı yerden; türü program anlar (`sys.filePick`, `sys.fileImport`).
- **Her tabla ayrı ürün** (`sliced.mode` = `ayri` / `parca`, `product_variants.plate`; **v18 göçü**): tabla satırının gramı, süresi, malzemesi, resmi, ölçüsü, fiyatı, maliyeti ve kârı kendine aittir. Tabladan birden çok adet çıkabilir (`plates[].qty`). Önceki kayıtlar tek ürün olarak kalır; ürün formundan tek tıkla ayrılır.
- **Seçim:** yeni siparişte ve elle işte hangi ürünler, kaçar adet; üretime verirken hangi tablalar (`production.assignPlates`, `order_items.plates`). Seçime göre satırın gramı, süresi, malzemesi, rezervi ve maliyeti yenilenir, satış fiyatı değişmez. Bir kısmı hatta olan satırın seçimi değişmez. Teklif, ürün listesi, Trendyol fiyat listesi ve raf da ürün ürün çalışır.
- **Gram ve süre** (`src/main/slicer.js`): dilimlenmemiş dosyayı bilgisayarda kurulu Bambu Studio arka planda dilimler; sonuç G-code'dan okunur, destek payı ayrılır. 3MF projesi kendi ayarlarıyla, STL / STEP yazıcının profiliyle (Bambu Studio, Anycubic Slicer Next, OrcaSlicer profilleri). Kullanıcı dosyası değişmez, geçici klasör silinir, dosyadaki `post_process` komutları temizlenir. Vazgeçilebilir, 5 dakikada durur. Kapatma: Ayarlar → Maliyet.
- **Tahmin** yenilendi: ince cidarlı modelde duvar payı düzeltildi; süre formülü akış + katman başına ek süre. Varsayılanlar 8 mm³/s + 2 sn yerine 12 mm³/s + 9 sn; elle değiştirilmiş ayar aynı süreyi verecek karşılığına çevrilir (v18).
- **Eski hata düzeltildi (0.4.0'dan beri):** Ayarlar → Maliyet sayfası kaydedilemiyordu; `slice_flow_mm3s` adındaki rakam yüzünden bütün form "Geçersiz ayar anahtarı" ile reddediliyordu. Elektrik, işçilik, marj ve dilimleme ayarları artık kaydedilir.
- Kalınlığı olmayan (düz yüzey) dosya 0 gramlık ürün olarak alınmaz, nedeni söylenir.
- **Trendyol:** tablası ayrı ürünlerde fiyat ve desi tablaya özeldir (`trendyol.variants`, `trendyol.variant_desi`).
- **Sadeleşen:** iki ayrı dosya düğmesi, "Dosyadan tabla ekle", ayrı ürünlerde ikinci kez görünen gram / süre / ölçü alanları ve kullanılmayan üç IPC kanalı kalktı.
- Sınırlar: aynı tabladaki farklı modeller tek ürün sayılır. Dilimleyiciyle hesap yalnız Bambu Studio kurulu bilgisayarda ve yazıcının profili bulunursa (STL / STEP) çalışır; yoksa "Tahmin" yazar.
- Testler: `tests/separate.test.js` (22 yeni). Toplam 228/228.

## Sürüm 0.22.0 — Trendyol fiyatı ve kârlılık hesabı (21.12.2026)
- **Trendyol fiyatı** sayfası (Katalog altında): ürünün maliyeti ve programdaki fiyatından, Trendyol'da aynı net kârı (veya istenen marjı / tutarı) bırakan satış fiyatını bulur. Elle yazılan fiyatın net kârını da gösterir. Başabaş fiyatı, kendi kanalınızla yan yana döküm, Trendyol'un yatıracağı hakediş ve bu satıştan ödenecek KDV görünür.
- Hesap (`src/main/market.js`, kuruş cinsinden): komisyon KDV dahil satış fiyatından (Trendyol Akademi'nin tarifi); kargo barem / desi tarifesi ve platform hizmet bedeli (10,99 ₺, "Bugün Kargoda" 4,99 ₺) KDV eklenerek; %1 e-ticaret stopajı KDV hariç tutardan; satıştaki KDV'den giderlerin KDV'si düşülür. İsteğe bağlı: iade oranı (kargo gidiş-dönüş + hizmet bedeli), reklam payı, gelir / kurumlar vergisi, stopaj mahsubu, KDV mükellefi olmama, kendi kargo anlaşması. Barem aralıkları ayrı ayrı çözülür, en düşük uygun fiyat seçilir, yuvarlama (,90 / tam lira) hedefi bozmaz.
- Tarifeler 05.10.2026 tarihli (TEX, PTT, Aras, Sürat, Yurtiçi; 1–30 desi). Bütün oranlar sayfadaki ayarlardan değiştirilip varsayılan olarak saklanır (`settings.trendyol`).
- Ürüne özel komisyon, desi ve Trendyol fiyatı saklanır (`products.trendyol`, **v17 göçü**). Desi girilmemişse ürün ölçüsüne 2 cm ambalaj payı eklenerek tahmin edilir. Ürün formunun maliyet kartında "Trendyol fiyatı" satırı vardır.
- Bütün ürünlerin Trendyol fiyat listesi sayfada ve Excel / PDF / CSV olarak (Raporlar → Trendyol fiyat listesi).
- **Satış kanalı** yeni siparişte seçilir. Trendyol siparişinde kârdan komisyon + hizmet bedeli + stopaj ("Trendyol kesintisi") düşer; sipariş düzenlenince yeniden hesaplanır. Yeni rapor: **Satış kanalları** (kanal bazında ciro, kesinti, kâr, marj).
- Testler: `tests/market.test.js` (8 yeni). Toplam 206/206.

## Sürüm 0.21.0 — Tabla tabla gram, renk ve süre (20.12.2026)
- **Sorun:** çok tablalı üründe yalnız toplam gram ve süre değiştirilebiliyordu; hangi tablaya hangi renkten ne kadar gittiği görünmüyor, yazılamıyordu. Üretim hattı da 5 tablalık işi tek baskı sayıyordu.
- **Tablalar penceresi** (`L.slicedDialog`): her satır bir tabla, her renk bir sütun. Tabla başına ad, süre, renk renk gram, toplam ve filament tutarı yazılır / görünür. Boş tabla, renk ve ikinci dosyadan tabla eklenir; tabla kopyalanır, silinir. En alttaki toplam değişirse fark seçili tablalara oranlı dağıtılır.
- **Elle giriş:** dosya olmadan da açılır (**Tablaları elle gir**); formdaki filament, gram ve süre ilk tabla olur. Eski ürünlerde de çalışır. Ürün formunda salt okunur tabla dökümü vardır; form değeri tablalardan farklıysa söylenir.
- **Üretim hattı** (`print_jobs.plates`, **v16 göçü**): iş açılırken ürünün tablaları kopyalanır. Her tabla ayrı başlatılır ve bitirilir (istenen sırayla); filament o tablanın kendi renklerinden düşer, rezervden çıkar. Ürün yalnız son tablada "Üretildi" olur ya da rafa girer. Fire yalnız basılan tablayı etkiler. Kalan tablalar tek kayıtla da bitirilebilir. Tek tablalı işler eskisi gibidir.
- Üretim föyünde tabla listesi; sipariş ekranındaki firede tabla seçimi; baskı geçmişinde her tabla ayrı baskı sayılır.
- **İncelemede bulunup düzeltilenler:** 0,01 g'lık destek / renk değeri yuvarlanınca ürün kaydedilemiyordu; ek renk veya destek olarak kullanılan filament kalıcı silinebiliyor, sonra o iş bitirilemiyordu; stok yetmeyeceği ancak "Bitir"de anlaşılıyordu (iş kartında önceden uyarılır); basılan işte tahmini bitiş saati yoktu.
- Sınırlar: bir işin tablaları aynı anda iki yazıcıda basılamaz (kalan tablalarla başka yazıcıya taşınabilir). Tablaları basılmaya başlamış işin adedi bölünemez. Güncellemeden önce sıraya alınmış işler tablasız devam eder.
- **Yüklenen her şey geri indirilir:** dilimlenmiş dosyanın özgün hâli artık ürünle saklanır (`products.sliced.files`; `modeller` klasöründe içerik özetiyle, aynı dosya bir kez, yedeğe girer) ve ürün formundan indirilir. Eski kayıtlara dosya **Dosyayı ürünle sakla** ile eklenir. Ürün görseli, baskı fotoğrafı ve logo da indirilir; yazıcı kataloğu yeniden içe aktarılabilir CSV olarak, ürün ve müşteri listeleri Raporlar'dan Excel / PDF / CSV olarak alınır. Görseller özgün adıyla değil ürün adıyla iner.
- Testler: `tests/plates.test.js` (12 yeni), `tests/download.test.js` (6 yeni). Toplam 198/198.

## Sürüm 0.20.2 — Dilimlenmiş dosya sonradan düzenlenir (19.12.2026)
- **Sorun:** dilimlenmiş dosyadan okunan tabla / renk bilgisi forma yazıldıktan sonra atılıyordu; gramı tabla ve renk bazında düzeltmek için dosyayı yeniden seçmek gerekiyordu.
- **Kayıt:** `products.sliced` (JSON, **v15 göçü**; doğrulama `src/main/sliced.js`). Tabla tabla gram ve süre, dilimleyicinin ilk değerleri (`grams0`, `minutes0`), seçili tablalar, adet, stok eşlemesi ve roller. Tabla resimleri `gorseller` klasöründe dosyadır (yedeğe girer). Ürün listesine gönderilmez; kayıtta gönderilmezse korunur, kopyalanan ürüne geçer.
- **Arayüz:** ürün formunda dosya kutusu: **Gram ve süreyi düzenle** / Başka dosya seç / Kaldır. Pencerede gram ve süre yazılabilir; toplamdaki değişiklik seçili tablalara oranlı dağıtılır; **Dilimleyici değerlerine dön** vardır. Formdaki değer kayıttan farklıysa uyarılır.
- Yeniden dilimlenen dosya seçilince sırası, türü ve rengi aynı kalan filamentin eşlemesi ve rolü korunur. Stokta kalmamış ama daha önce seçilmiş filament listede kalır.
- Düzeltmeler: Bambu Studio düz `.gcode` dosyasında süre iki kez sayılıyordu; yalnız destekte kullanılan filament artık `slice_info` bilgisinden tanınır; çok tablalı 3MF modeli eklenince tabla dizilişinden gelen ölçüler ilk yüklemede de yazılmaz.
- 0.20.1 ve öncesinde aktarılan ürünlerde kayıt yoktur; düzenleme düğmesi için dosya bir kez daha seçilmelidir.
- Testler: `tests/gcode.test.js` (4 yeni). Toplam 180/180.

## Sürüm 0.20.1 — Çok tablalı 3MF (19.12.2026)
- **Sorun:** birden çok tablalı `.gcode.3mf` dosyasında "Dilimlenmiş dosyadan doldur" yalnız listeden seçili tablanın süre ve gramını aktarıyordu; 5 tablalık işte 1.208 g yerine 225 g yazılıyordu.
- **Düzeltme:** bütün tablalar resim, gram ve süreleriyle listelenir, hepsi seçili gelir ve toplamları aktarılır (`L.slicedMerge`: filamentler sıra numarasına göre birleşir, yükseklik en yüksek tabladan). Tabla çıkarılabilir; ürün görseli ayrıca seçilir. Birden çok tablada adet varsayılanı 1'dir; pencerede ürün başına gram ve süre görünür.
- Projede dilimlenmemiş tabla varsa toplamın eksik kalacağı bildirilir (`unsliced`). Gramlar artık 0,01 g hassasiyetle toplanır.
- **3B model ekleme:** 3MF'teki tabla sayısı gösterilir (ağırlık ve süre zaten bütün tablaların toplamıydı); tablaların yan yana dizilişinden gelen ölçüler varsayılan olarak aktarılmaz. `.gcode.3mf` model olarak eklenirse doğru düğmeye yönlendirilir.
- Hız testleri tek ölçüm yerine en çok 3 denemeyle ölçülür (sınır aynı: 6 sn); 0.20.0'daki işlemci süresi ölçümü paralel koşuda yetmemişti.
- Veritabanı değişmedi (v14). Testler: `tests/gcode.test.js` (3 yeni). Toplam 176/176.

## Sürüm 0.20.0 — Tekrarlar sadeleşti (18.12.2026)
- **Üretim ve fire tek yoldan:** sipariş detayındaki "Üretildi" ve "Fire" artık üretim hattındaki Bitir / Fire ile aynı alanları kullanır: yazıcı (varsayılan ürünün yazıcısı), sonuç, 10 nedenlik liste, not, fotoğraf. Yazıcı seçilince kayıt `print_jobs`'a (`kind='siparis'`, tarif fotoğrafıyla) yazılır ve filament hareketi bu kayda bağlanır; ölçülen fire oranı, yazıcı geçmişi ve danışmanın kanıtlı tarifi bunu görür (`production.itemAttempt`). Yazıcı eklenmemiş atölyede eski davranış sürer (yalnız adet ve stok). Ortak alanlar `L.RESULT_FIELD` ve `L.bindResultReason`.
- **Menü 13 → 11 satır:** "Üretim panosu" (Siparişler → Pano) ve "Yazıcı kataloğu" (Yazıcılarım → Yazıcı kataloğu) menüden çıktı; açıldıklarında üst sayfanın satırı işaretli kalır. Siparişler başlığındaki ikinci "Yeni sipariş" düğmesi kaldırıldı (üst çubukta ve menüde duruyor).
- **Ortak tarih aralığı:** Yönetim paneli, Finans ve Raporlar aynı aralığı ve aynı kısayolları kullanır (`L.range`, `L.rangeHtml`, `L.bindRange`); birinde seçilen aralık ötekilerde de geçerli. Eksi olabilen tutarlar için ortak `L.moneySigned`.
- **Yönetim paneli 8 kart → 4:** Ciro (alt satırda bugün ve son 7 gün), İşletme kârı (brüt kâr, marj), Bekleyen tahsilat, Kasa + banka. Kullanılmayan `month_summary` kaldırıldı.
- **Ürün formu:** baskı tarifinin yazıcı ve filamenti boşsa "Üretim bilgileri"ndekinden gelir ve tarifte ayrı seçilmedikçe onu izler. Tarifin sonucu elle girilmez: seçili yazıcı + filamentin son kayıtlı baskısından gösterilir (`products.recipeOutcome`); geçmiş yoksa eski sürümde girilmiş değer kalır. Üretim hattındaki tarif kartı ve tarif metni de aynı sonucu kullanır.
- Düzeltme: iki hız testi duvar saati yerine işlem süresiyle ölçülüyor; testler paralel koşarken ara sıra boş yere kalıyordu (sınır aynı: 6 sn).
- Veritabanı değişmedi (v14). Testler: `tests/v020.test.js` (5 yeni). Toplam 173/173.

## Sürüm 0.19.1 — Büyük modellerde donma giderildi (13.12.2026)
- **Sorun:** 2,6 milyon üçgenli 3MF eklenince pencere "Yanıt Vermiyor" oluyordu. Okuma, analiz ve risk ölçümü ana süreçteydi (aynı bilgisayarda 8,6 sn + 38 sn + 5 dakikadan uzun); önizleme 1,5 milyon üçgeni arayüzde çiziyor ve üçgen atladığı için delikli görünüyordu.
- **Arka plan:** `modelservice.js` her işi ayrı iş parçacığında (`model-worker.js`) çalıştırır; model paylaşımlı bellektedir. Yeni yön seçilince veya pencere kapanınca eski iş durdurulur. Dilimlenmiş dosya (G-code / .gcode.3mf) okuması da buraya taşındı. Yeni `src/main` modülü iş parçacığında kullanılırsa `package.json → asarUnpack` listesine eklenmeli (test denetler).
- **Hesap:** ortak ızgara ve köşe birleştirme `meshgrid.js`'te; hücre boyu üçgen sayısına göre. 150'den çok düz alt bölge varsa küçükleri örneklenir. Aynı dosyada analiz ≈ 2 sn, risk ≈ 18–23 sn. 10 gerçek 3MF'te bütün sonuçlar 0.19.0 ile birebir aynı. 3MF ağ verisi metne çevrilmeden bayttan okunur (17 dosyada bayt bayt aynı).
- **Önizleme:** `meshsimplify.js` köşe kümelemeyle en çok 500 bin üçgenlik deliksiz kopya üretir (yalnız gösterim; hesaplar tam modelle). Ekran ölçeğinde keskin çizilir, döndürürken 60 bin üçgenlik kopya kullanılır. Siyah filamentte ayrıntı görünür. Ürün formundaki küçük resim program klasöründeki önbellekten gelir.
- **Model ekleme:** dosya adı, geçen süre ve "Vazgeç" düğmesi olan durum satırı. Çoklu eklemede okunamayan dosya diğerlerini engellemez. Kapalılık denetimi artık 400 binden büyük modelde de yapılır.
- **Diğer düzeltmeler:** bildirimler Kaydet / Vazgeç düğmelerini örtmüyor (üst ortada); parça kartında dosya adı görünüyor; uyarı kutuları mor yerine sarı; sipariş no ve tarihler bölünmüyor; "-₺0,00" yerine "₺0,00"; bilinmeyen ayar sekmesi boş sayfa açmıyor; "akıllı doldur" komşuluk hesabı ≈ 6 kat hızlı; güncelleme hatasının gerçek nedeni gösteriliyor.
- Veritabanı değişmedi (v14). Testler: `tests/bigmodel.test.js` (11 yeni), `tests/threemf.test.js` (1 yeni). Toplam 168/168.

## Sürüm 0.19.0 — Yeni görünüm (13.12.2026)
- **Renkler:** krem/altın/kahve yerine açık lila beyaz zemin, koyu mürdüm yazı, tek ana renk mor. Değişkenler yeniden adlandırıldı: `--gold*` → `--accent*`, `--bronze` → `--accent-ink`, `--serif` → `--display`.
- **Bölüm rengi:** menünün dört bölümü dört renk taşır (`--l1..--l4`: pembe, sarı, mor, turkuaz). Açık bölümün rengi `--sec` ile menüde ve sayfa başlığının altındaki dalga çizgisinde görünür.
- **Koyu tema** kahve-siyah yerine daha açık mürdüm. Kayıtlı tema seçimi değişmez.
- **Yazı tipi:** başlık ve rakamlarda Nunito (OFL, `src/renderer/fonts`); programla gelir, internet gerekmez.
- Yönetim panelinde kart renkleri anlama göre azaltıldı: satış mor, alacak turuncu, kâr yeşil, tahsilat ve kasa turkuaz.
- Sipariş özeti, teklif, kargo etiketi, üretim föyü, PDF ve Excel raporları aynı renklere geçti.
- Düzeltme: görselsiz ürün kutularında simge görünmüyordu. Klavye odağı belirginleşti, "hareketi azalt" ayarına uyulur.
- Veritabanı değişmedi (v14). Testler: `tests/theme.test.js` (3 yeni: tanımsız renk değişkeni, iki temada AA kontrast, yazı tipi dosyaları). Toplam 156/156.

## Sürüm 0.18.0 — Fire ve sonuç kayıtları baskı ayarlarına bağlandı (11.12.2026)
- **Veritabanı v14** (öncesinde otomatik yedek): `print_jobs` tablosuna `recipe_snapshot`, `result`, `defect_reason`, `result_note`, `result_photo`, `attempt_of`.
- **Tarif fotoğrafı:** iş başlayınca ürünün tarifi kopyalanır; tarif sonradan değişse de eski kayıt değişmez. Tarifi olmayan işte "Tarif yok".
- **Her fire ayrı satır** (`status='fire'`, `attempt_of` = asıl iş): iş sıraya dönüp yeniden basılınca önceki denemenin tarifi ve nedeni kaybolmaz. Stok hareketi asıl işe bağlı kalır, bir kez düşer.
- **Bitir / Fire:** Bitir'de sonuç (Sorunsuz / Kusurlu) seçilir; kusurlu ve firede 10 nedenlik listeden seçim zorunlu (servis de denetler), not ve fotoğraf isteğe bağlı. Tablada sonuç bütün işlere yazılır.
- **Ürün → Baskı geçmişi** sekmesi ve "Tahmini fire oranı" yanında "Ölçülen: %x (n baskı)" (baskı sayısına göre; değer değiştirilmez). Yüzdeler yalnız sonucu kayıtlı baskılardan.
- **Danışman** (`src/main/workshop.js`, kurallar `advisor-rules.json` → `workshop`): ürün + yazıcı + filament eşleşen sorunsuz baskıdan "Kanıtlı tarif (n)"; aynı yazıcı + filamentte son 30 günde aynı neden ≥ 2 ise öneri. Kusurlu baskılar da sayılır, bir tabla tek baskıdır. Yalnız öneri.
- **Filament kartı:** sorunsuz, kusurlu, fire sayısı ve en sık fire nedeni.
- Testler: `tests/workshop.test.js` (9 yeni), toplam 153/153. Büyük model süre sınırı 3 → 6 sn. Fire testlerindeki serbest metin nedenler listeye uyduruldu.

## Sürüm 0.17.0 — Filament kalibrasyonu ve ürün baskı tarifi (11.12.2026)
- **Veritabanı v13** (öncesinde otomatik yedek): filamentte `calib_nozzle_c`, `calib_bed_c`, `calib_fan_pct`, `flow_ratio`, `pressure_advance`, `max_flow_mm3s`, `calib_printer_id`, `calib_date`, `calib_note`; üründe `print_recipe` (JSON). Hepsi isteğe bağlı; göndermeyen kayıt mevcut değeri silmez.
- **Filament kartı → Kalibrasyon:** her alanda kısa açıklama, yazıcı seçimi. "Kalibre edildi" kalibre nozul sıcaklığı girilince açılır (form ve servis). Yazıcı silinirse değerler durur, bağ kalkar.
- **Danışman (F1):** filament seçili yazıcıda kalibreyse nozul, tabla, fan kalibrasyondan (güven Yüksek, "Filament kartı (kalibre)"); akış oranı, PA, en çok akış ayrı satır. Başka yazıcıda kalibreyse kullanılmaz, bilgi verilir (T5 · F1). Değişiklik: eski "kalibre edildi" işareti yazıcı ve kalibre nozul girilmeden artık Yüksek güven vermez.
- **Ürün → Baskı tarifi** (`src/main/recipe.js`): "Danışmandan doldur" modeli ölçüp öneriyi yazar (duvar/dolguda aralığın üstü, fanda ortası; çok parçalıda en ağır parça); "Dilimleyiciye kopyala" sade metin verir. Eşik dikeyden saklanır, metinde tabladandır (Y5: 55° → 35°). Yazıcı/filament silinse de adı tarifte kalır.
- **Üretim hattı iş kartı ve yazıcı ayrıntısı:** tarif özeti, açılınca bütün ayarlar; iş tarifinkinden farklı yazıcı veya filamentteyse uyarı.
- Testler: `tests/recipe.test.js` (8 yeni). 0.16.0'ın iki testi yeni kalibrasyon kuralına göre güncellendi. Toplam 144/144. Deneme modunda filament formu, tarif doldurma/kopyalama/yeniden açma, iş kartı ve danışman penceresi denendi.
- Bilinen: "büyük model 3 saniyenin altında" testi tek başına ≈ 2 sn; bilgisayar yoğunken sınırı aşabiliyor (0.16.3 ölçümleri süreyi uzattı).

## Sürüm 0.16.4 — Ürün formunda filament seçimi (11.12.2026)
- **Sorun:** Filament türü / Marka / Özellik yalnız filtreydi; renge tıklanmadan kaydedilince filament boş gidiyor, ürün yeniden açılınca Marka ve Özellik "Tümü" görünüyordu.
- Açılışta ve dilimlenmiş dosyadan doldurmada üç kutu seçili filamentin değerleriyle dolar (özellik boşsa "Standart (özellik yok)").
- Filtre seçimi listeyi tek renge indirirse o renk otomatik seçilir. "Tümü"ye dönmek otomatik seçim yapmaz (filament kaldırılabilsin).
- Filtre seçili, renk seçili değilse Kaydet durur: "Filament seçilmedi: Renk satırından bir renge tıklayın." Renk alanı kırmızı çerçeveyle vurgulanır; başka sekmedeyse "Ürün bilgileri" açılır. Üç kutu da "Tümü" ise filamentsiz ürün eskisi gibi kaydedilir.
- Filtre değişip seçili filament listeden çıkarsa seçim kalkar; eski filament gizlice kaydedilmez.
- Seçili renkte yeşil "✓ Seçili" etiketi.
- Testler: `tests/filament-picker.test.js` (6 yeni; gerçek core.js + products.js, sahte DOM). Toplam 136/136. Deneme modunda kaydet engeli, kaydetme, yeniden açma ve sekme geçişi denendi.

## Sürüm 0.16.3 — Yanlış destek alarmları (11.12.2026)
- Dayanak: bilgi bankası "İkinci kanıt grubu". Filamix PLA+ ile desteksiz, sorunsuz basılan 3 model (BEAN buddy, spiral mumluk, obj_1) için danışman 2'sinde destek istiyordu; artık üçünde de PLA+ için "Desteksiz denenebilir".
- **Yüzen ada sınıflandırması (printrisk):** her yerel en alçak nokta için alttaki yüzeye uzaklık ve ilk 1 mm yükseklikteki bağlı aşağı bakan alan ölçülür.
  - Uzaklık ≤ 2 × katman (0,2 mm'de 0,4 mm) → **eklem / dar boşluk** (`eklem_boslugu`); ada sayılmaz, bilgi uyarısı (G14a).
  - Alan < 150 mm² → **küçük ada** (`kucuk_ada`); PLA/PLA+ için destek istemez, sarı uyarı "desteksiz denenebilir" (G14b). Diğer malzemelerde gerçek ada gibi G14.
  - Kalanlar gerçek ada (`islands`) → G14 zorunlu destek.
  - Not: istenen ölçü "en alçak noktanın 1 mm çevresinde < 5 mm²" idi; 1 mm yarıçaplı bölge en fazla ≈ 3,1 mm² olduğundan her ada küçük sayılırdı (20 × 20 mm düz tabanlı blok dâhil). Bunun yerine 1 mm bantta bağlı alan kullanıldı; eşik BEAN buddy'nin desteksiz basılan 6 adasına (58–108 mm²) göre 150 mm².
- **Kısa köprü (G6/G4, yalnız PLA/PLA+):** sarkan yüzeyler örneklenir; iki yanı 8 yönden birinde ≤ 30 mm içinde gövdeye dayanan kısım kısa köprü, altındaki modele ≤ 2 katman kalan kısım eklem sayılır. Düz alt yüzeyler bölge bölge değerlendirilir (bölgenin ortanca açıklığı ≤ 30 mm ise tamamı köprü). PLA/PLA+'da bu alan sarkmadan ve "büyük düz alt yüzey"den düşülür; destek kararını tetiklemez, "Köprü: Köprü ayarı · fan %100" önerilir ve G6 destek uyarısı çıkmaz. PETG, ABS, ASA, TPU'da eski kural (eklem payı hariç).
- Risk tablosunda "Küçük ada" ve "Eklem / dar boşluk" satırları; yeni risk alanları `largest_flat_open_cm2`, `overhang_near_cm2`, `overhang_bridged_cm2`, `island_info`.
- Testler: `tests/voxels.js` ortak yardımcı; 7 yeni (0,4 mm eklem, 20 × 20 mm gerçek ada, PLA+ 27 mm köprü ↔ PETG/ABS/ASA/TPU, PLA+ 35 mm köprü, küçük ada PLA+ ↔ PETG, büyük ada PLA+, eklem danışman). Eski "kolun ucundan sarkan uç → ada" testi yeni tanıma göre "küçük ada" olarak güncellendi (uç 30 mm²). Toplam 130/130.

## Sürüm 0.16.2 — Danışman: G15 malzeme kısıtı, Filamix PLA+ (11.12.2026)
- **G15 yalnız PLA/PLA+** (gerçek vazo kontrolünde eSUN PETG için de "Desteksiz denenebilir" çıkıyordu; kanıt yalnız Filamix PLA+). PETG, ABS, ASA ve TPU'da 0.16.0'daki destek önerisi aynen geçerli; yazıcıda o malzeme için test açısı girilmişse o kullanılır. Kural dosyasında G15'e `materials: ["PLA"]` eklendi; bilgi bankası metni de güncellendi (ayrı commit).
- **Marka tablosu:** Filamix normal PLA+ satırı (nozul 210–230 °C, tabla 60 °C, kaynak "Makara etiketi (Ömer, 11.12.2026)"). Hyper PLA+ satırı önce eşleşir; adında/malzemesinde "PLA+" geçen diğer Filamix filamentleri bu satırı alır, düz PLA genel aralıkta kalır.
- Testler: 2 yeni (sınırdaki vazo PLA+ ↔ PETG/ABS/ASA/TPU ve PETG test açısı; Filamix PLA+ 220/60 °C, güven Orta, Hyper ayrımı). Toplam 123/123.

## Sürüm 0.16.1 — Danışman düzeltmeleri (11.12.2026)
- **G15 sınırdaki sarkma** (bilgi bankası güncellemesi): eşiği aşan sarkmanın tamamı eşik–70° arasındaysa, 70° üstü 1 cm²'den azsa, yüzen ada ve büyük düz alt yüzey yoksa öneri "Desteksiz denenebilir" (güven Orta, G15). Destekli seçenek aynı satırda "İkinci seçenek" olarak görünür ve kopyalanan metne girer. Dayanak: Filamix PLA+ vazo (45–70° ≈ 72 cm²) Kobra S1'de desteksiz sorunsuz basıldı; 0.16.0 bu vazoya destek öneriyordu. 70° üstü büyük sarkma, yüzen ada veya büyük düz alt yüzey varsa destek önerisi değişmedi.
- **Yazıcılarım → Çok renk birimi** (isteğe bağlı: Yok / ACE Pro / ACE 2 Pro / AMS / AMS lite / AMS 2 Pro / CFS / MMU3 / Diğer). Doluysa danışman marka tahmini yerine bunu kullanır; boşsa tahmin sürer. Kurutma (A1) birimin en yüksek kurutma sıcaklığına göre (ACE Pro 55 °C, ACE 2 Pro 65 °C); TPU uyumu bilgi bankasında olmayan birimlerde (ACE 2 Pro, AMS, AMS 2 Pro, Diğer) kesin hüküm yerine "üreticiyi kontrol edin" uyarısı. "Yok" seçiliyken çok renk işaretlenirse not düşer.
- **Yazıcılarım → Test edilmiş sarkma açısı** (malzeme başına PLA/PETG/ABS/ASA/TPU, dikeyden 10–89°). Doluysa o yazıcı + malzeme için G2 ve G15 yerine kullanılır; "Neden"de "sarkma testinizle belirlendi", güven Yüksek; dilimleyiciye yazılacak açı da buna göre.
- Veritabanı v12 (`printers.multi_unit`, `printers.overhang_tests`), güncelleme öncesi otomatik yedek. Alanları göndermeyen kayıtlar (ör. kullanımdan kaldırma) değerleri silmez. Yazıcı ayrıntısında da görünür.
- Testler: 5 yeni (G15 vazosu, G15'in uygulanmadığı üç durum, test açısı, çok renk birimi, yazıcı kartı v12). `tests/vase-model.js`'e isteğe bağlı `flare` (ağız açılımı; varsayılan aynı). 0.16.0'daki G3 testinin sarkması 65–70°'den 75–80°'ye taşındı (yeni G15 kuralı 65–70°'yi doğru olarak "desteksiz denenebilir" sayıyor). Toplam 121/121.

## Sürüm 0.16.0 — Baskı Danışmanı: ayar önerisi, gerekçe ve güven (11.12.2026)
- Model analizi penceresinde yeni **Baskı Danışmanı** bölümü. Seçimler: yazıcı (Yazıcılarım), filament, hedef (Kalite / Dengeli / Hız / Dayanım / Seri üretim), kullanım (Dekoratif / Standart / Fonksiyonel / Yük taşıyan / Esnek), çok renkli.
- Çıktı bir tablo: Ayar | Öneri | Neden | Güven | Kural. Kapsadığı ayarlar: katman, duvar, üst/alt, dolgu ve desen, destek ve eşik, dilimleyiciye yazılacak eşik (Orca ailesi tabladan ölçer, Y5), brim, nozul/tabla sıcaklığı, fan, kurutma. Altında ayrı bir **Uyarılar** listesi; **Kopyala** düğmesi düz metni panoya alır.
- Öneri hiçbir yere uygulanmaz ve kaydedilmez. Ürünün ağırlık/destek/süre hesapları değişmedi.
- Kurallar ayrı dosyada (`src/main/advisor-rules.json`); değerlendirme `src/main/advisor.js`. Her kuralın kodu, koşulu, önerisi, gerekçesi, güveni ve kaynağı var. Kaynak: `docs/BILGI-BANKASI.md` (11.12.2026 güncel hâli: eSUN ABS+ 95–111 °C, G2 PLA/PLA+ 55° · ABS/ASA 45°, G7 üç kademe, fan başlangıç değerleri).
- Sıcaklık kaynağı sırası: filament kartı → marka/seri tablosu → malzeme genel aralığı; hangisi kullanıldıysa "Neden"de yazar. Güven üç kademe: kalibre edilmiş kart Yüksek, makara etiketi veya marka tablosu Orta, genel aralık Düşük. Yazıcının en yüksek nozul/tabla sıcaklığı hiçbir zaman aşılmaz; malzemenin alt sınırı yazıcıyı aşıyorsa "basamayabilir" uyarısı. TPU'da genel aralık yok: değer önerilmez, "makara etiketinden girin" uyarısı.
- Destek kararı malzemeye göre eşikle verilir; bunun için risk ölçümü sarkma alanını 5°'lik açı dilimlerinde de döndürür (`overhang_hist_cm2`). Diğer ölçümler değişmedi.
- Filament kartı (veritabanı v11, güncelleme öncesi otomatik yedek): isteğe bağlı nozul en düşük/en yüksek, tabla en düşük/en yüksek, kurutma °C ve saat, "kalibre edildi". Filament formunda "Baskı değerleri" bölümü; aralık ve en düşük ≤ en yüksek doğrulaması.
- Testler (`tests/advisor.test.js`, 11 yeni): yivli PLA+ vazo + Kobra S1 + Dekoratif → destek yok (55°), brim yok, katman 0,20–0,28 (aynı vazo PETG/45° ile destek ister); küçük tabanlı uzun parça → brim 5 mm (G11, Düşük); eSUN PETG + Fonksiyonel → 3–4 duvar, %20–30, tabla 75–91; ABS + ACE Pro → A1, kapalı kasada kasa uyarısı yok; TPU + çok renk → A2/Y2; kaynak ve güven kademeleri; yazıcı sınırı; G14/G3; kopyalanan metin; filament kartı v11. Toplam 116/116.
- Bilinen sınırlar: G12 (tablada çok parça) ve T1'in "3 saatten uzun" koşulu uygulanmadı (danışmana parça sayısı/süre gelmiyor; T1 kapalı kasa + PLA durumunda süreden bağımsız uyarı veriyor). Y3 (karton makara) için kartta alan yok. Yazıcıya bağlı çok renk birimi markadan çıkarılıyor (Anycubic → ACE Pro).

## Sürüm 0.15.1 — Yön karşılaştırması düzeltmesi ve uyarı eşikleri (11.12.2026)
- **Hata:** 200 bin üçgen üstünde yön karşılaştırması köşe kümelemeyle (simplify, ~1,5 mm hücre) sadeleştirilmiş kopyada yapılıyordu; ince duvarlar bozulup sahte sarkma çıkıyordu (gerçek vazo, 545 bin üçgen: "Dosyadaki gibi" 178,7 g ↔ analyze() 9,2 g; model desteksiz basıldı). Yapay vazo testinde eski yöntem 82 g ↔ 186,5 g (%56 sapma).
- **Düzeltme:** sadeleştirme kaldırıldı. Büyük modelde destek ve sarkma tam model üzerinde, analyze() ile aynı yöntemle (eşik, tabla payı, ızgara, "altındaki yüzey" araması) hesaplanır; yalnızca sarkan üçgenler tabakalı örneklenir (en çok 40 bin). Yapay vazoda altı yönün hepsi analyze() ile %0,1 içinde.
- Hız: döndürme ara dizi üretmeden, normaller bir kez hesaplanıp yöne göre eşlenir, ızgara tipli dizilerle kurulur; sarkma bölgelerinde "altı boş mu" testi grup başına en çok 300 üçgende. 540 bin üçgen ≈ 1,3 s, 1,2 milyon üçgen ≈ 2–2,5 s.
- İnce duvar uyarısı kademeli: nozul çapı altı kırmızı "basılmayabilir"; nozul – 2 × çizgi genişliği arası sarı "dilimleyici önizlemesinde kontrol edin"; 1,2 mm altı sarı "taşıyıcı duvar için ince".
- Ayarlar → STL analizi: yeni **Nozul çapı** (varsayılan 0,4 mm; yalnızca risk hesabında, kayıtlı analizleri değiştirmez). Destek eşiği (sarkma açısı) risk ve yön hesaplarında kullanılıyordu; artık pencerede kullanılan açı, nozul ve çizgi genişliği yazılı. Destek eşiği 10–89°, nozul 0,1–2 mm doğrulaması.
- Marka derlemesi: Lumé logosu kalıcı olarak `ozel/assets/logo.png`; `ozel/lume-marka-hazirla.js` derleme kopyasına kendisi kopyalar (yoksa hata verir).
- Testler: duvar kademeleri, destek eşiğinin etkisi, ince duvarlı yivli vazo regresyonu (`tests/vase-model.js`, 435 bin üçgen). Toplam 105/105.

## Sürüm 0.15.0 — Baskı riski analizleri (11.12.2026)
- `src/main/printrisk.js` (yeni, bu proje için yazıldı, MIT): seçili baskı yönünde yalnızca ölçüm ve uyarı; ayar önerisi yok. `analyze()` sonuçları değişmedi, risk ayrı döner (`sys.stlRisk`) ve ürüne kaydedilmez.
  - Taban temas alanı, taban kısa kenarı, yükseklik / taban oranı, ağırlık merkezi yüksekliği (hacim integrali). Uyarı: taban < 100 mm² veya oran > 3 → devrilme / kalkma, brim önerilir; ağırlık merkezi tabanın dışındaysa ayrıca uyarı.
  - En ince duvar: yüzeyden içeri ışın (3B ızgara + DDA, 3000 örnek, %1'lik dilim). < 2 × çizgi genişliği → "basılmayabilir"; < 1,2 mm → "taşıyıcı duvar için ince".
  - Köprü / konsol: altı boş yatay alt yüzeyler XY ızgarasında X ve Y yönünde taranır; iki ucu dayalı = köprü, tek ucu = konsol. > 5 mm → sarkma uyarısı.
  - Sarkma bölgeleri (komşu üçgen grupları): sayı, en büyük alan, büyük düz alt yüzey (≥ 1 cm²).
  - Yüzen ada: altında model / tabla olmayan yerel en alçak nokta veya düzlük (iç/dış testi sarım sayısıyla, üst üste binen gövdelerde de doğru).
  - En küçük dikey detay: yan yana duran tam yatay yüzeyler arasındaki en kısa Z farkı.
  - Yön önerisi: 6 yön mevcut `analyze()` ile puanlanır (destek %40, çıkıntı %20, yükseklik %15, taban %15, devrilme %10); en iyisi "Önerilen", otomatik uygulanmaz. 200 bin üçgen üstünde karşılaştırma sadeleştirilmiş kopyada yapılır.
- `stl.analyze`: yalnızca yön karşılaştırması için isteğe bağlı `skip_watertight` (varsayılan davranış aynı).
- Model analizi penceresi: salt okunur **Baskı riskleri** bölümü (ölçümler, Türkçe uyarılar, yön tablosu; "Bu yönü seç" yönü seçip yeniden hesaplar). Hesaplanıyor / hata durumları.
- Süre: 500 bin üçgen ≈ 0,8 s, 1,2 milyon üçgen ≈ 1,8 s (geliştirme bilgisayarı).
- Testler: `tests/printrisk.test.js` (11; voksel tabanlı kapalı yapay modeller). Toplam 103/103.
- Bilinen sınır: sarkan bir ucu olan kolda, kolun altı "köprü" sayılır (uç desteklenince gerçekten köprü olur); ölçümler yaklaşıktır.

## Sürüm 0.14.0 — Katalogda yazıcı gücü, filament seçiminde renk/tür (08.12.2026)
- `assets/yazici-katalogu.csv`: 52 modele `guc_w` (PLA baskı ortalaması). 26'sı üretici ortalaması veya bağımsız ölçüm, 26'sı ölçüm bulunamadığı için tahmini; notta kaynak yazar.
- Veritabanı v10 (veri güncellemesi): katalogda boş güçler dolar (kullanıcı değeri korunur, düzenlenmemiş kayıtların notu güncellenir); kataloğa bağlı, gücü boş yazıcılar katalog değerini alır.
- `L.filamentOption` / `L.filamentSelectInfo`: stok hareketi, elle iş ekleme ve takılı filament listelerinde tür · marka · özellik · renk; stok hareketinde seçilen filamentin renk kutusu ve ayrıntısı.
- Testler: `tests/v014.test.js` (3). Toplam 92/92.

## Sürüm 0.13.0 — Siparişlerde ve üretim hattında ürün görselleri (08.12.2026)
- `orders.list` artık `item_images` döndürür (siparişteki ürünlerin farklı görselleri, `|` ile); üretim işleri `product_image` taşır.
- `L.prodImg` / `L.prodThumbs` (core.js): küçük resim ve üst üste binen küçük resim grubu; dosyası bulunamayan görselde yer tutucu.
- Sipariş listesi, sipariş panosu, sipariş ayrıntısı ürün tablosu, üretim hattı bekleyenler ve iş kartları.

## Sürüm 0.12.0 — Dilimlenmiş dosyadan (G-code / .gcode.3mf) ürün bilgisi doldurma (08.12.2026)
- `src/main/gcode.js`: Orca tabanlı (Anycubic Slicer Next, OrcaSlicer, Bambu Studio), PrusaSlicer ve Cura G-code yorumlarından süre, filament başına gram / renk / tür / ad, destek filamenti, tabladaki adet, katman / dolgu / nozul, yükseklik ve PNG önizleme; .gcode.3mf'te `slice_info.config` + `plate_N.gcode` + `plate_N.png` (çok plakalı). Büyük G-code'un yalnızca baş ve son 3 MB'ı okunur.
- `sys.slicedImport`: dosya seçimi ve okuma; önizleme data URL olarak döner.
- Ürün formu: isteğe bağlı **Dilimlenmiş dosyadan doldur** penceresi (plaka seçimi, adet, stok filament eşleme, ana / ek renk / destek rolü; süre, gram, görsel, yükseklik ve ayar notu aktarımı). Filament seçiciye dışarıdan seçim (`bind` artık `{ set }` döndürür).
- Testler: `tests/gcode.test.js` (5 test). Toplam 89/89.

## Sürüm 0.11.0 — Model boyama, raf stoğu, tabla, teklif, stok uyarısı, filament alımı → finans, güncelleme (08.12.2026)
- Model renklendirme (Renk ver): 3MF'teki parça / filament atamaları ve PrusaSlicer–Bambu–Orca boyaması okunur; parçaya renk verme, fırça, akıllı doldurma ve silgi. Gram tahmini: gövde hacim payı + boyalı yüzeyin kabuk kalınlığı. Renkler ürünün "Ek renkler" listesine yazılır. Kayıt `stl_parts[i].color` (RLE).
- Veritabanı v9: `product_stock_moves` (raf stoğu), `order_items.from_stock_qty`, `print_jobs.plate_id`, `print_jobs.variant_id`, `product_variants.materials`.
- Raf (hazır ürün) stoğu: "Stok için baskı" bitince rafa girer; siparişte "Raftan ver" (filament düşmez); iptal edilen siparişin raftan verilenleri geri döner; elle düzeltme (açıklama zorunlu). Ürün listesinde "Raf" sütunu, ürün formunda "Raf stoğu" sekmesi, yeni siparişte "rafta N" ipucu.
- Tabla: aynı yazıcıdaki sıradaki işler seçilip tek baskıda birleşir; birlikte başlar / biter, gerçek gram ve süre tahmini paylarına göre bölünür; fire tüm işleri sıraya döndürür.
- Renk kombinasyonlu varyasyon: varyasyonda her ek rengin filamenti ayrı seçilir (maliyet, rezerv ve tüketim buna göre).
- Yeni siparişte filament yetersizlik uyarısı (diğer açık siparişlerin rezervi düşülür; düzenlemede siparişin kendi rezervi sayılmaz).
- Filament stok girişinde ödenen tutar → Finans'a "Filament alımı" gideri; istenirse kg fiyatı güncellenir.
- Müşteri fiyat teklifi (PDF / yazdır, geçerlilik tarihi, siparişe dönüştürme).
- Güncelleme kontrolü: İndirilenler / Masaüstü / seçilen klasörde daha yeni kurulum dosyası → üst çubukta "Güncelleme var"; kurmadan önce otomatik yedek.
- Testler: tests/v011.test.js (7 test; toplam 84/84). Gerçek veri kopyasında arayüz denetimi (tabla, raf, teklif, renk ver, varyasyon renkleri, stok uyarısı).
## Sürüm 0.10.0 — Çok renkli ürün, otomatik sipariş durumu, otomatik stok kodu (08.12.2026)
- Veritabanı v8: `products.materials`, `order_items.materials`, `print_jobs.materials` (JSON). Ürüne ek renk ve destek malzemesi eklenir; ana filament kalan gramı alır. Maliyet her filamentin kendi fiyatıyla (karışık kg fiyatı, filament tutarı birebir korunur).
- Sipariş satırı ve baskı işi dağılımın anlık görüntüsünü tutar; rezerv, tüketim (Üretildi / Bitir / iptal edilmiş sipariş / stok işi) ve fire her filamente payı kadar dağıtılır.
- Yeni sipariş durumu **Üretim tamamlandı** (Baskıda ile Son işlemde arası; panoda sütun). Üretim hattı: atama → Üretim sırasında, başlat → Baskıda, tüm ürünler üretilince → Üretim tamamlandı. Yalnızca ileri ve yalnızca Alındı/Tasarım/Sırada/Baskıda durumlarından; geçmişe "(otomatik)" notu.
- Otomatik stok kodu: sayısal kodlar sürdürülür (00006 → 00007), değilse kategori ön eki + sıra (ANA-0001); çakışan kod engellenir, kopyalanan ürün yeni kod alır.
- Testler: tests/multicolor.test.js (6 test; toplam 77/77). Gerçek veri kopyasında arayüz: 4 renkli ürün eklendi, hatta basıldı, stok 4 filamentten dağıtılarak düştü, sipariş panoda "Üretim tamamlandı" sütununa geçti.

## Sürüm 0.9.0 — STEP dosyası desteği (08.12.2026)
- `src/main/step.js` + `step-worker.js`: STEP/STP okuma occt-import-js (OpenCascade WASM, LGPL-2.1) ile ayrı bir iş parçacığında; arayüz donmaz. Birimler milimetreye çevrilir, ISO-10303-21 başlığı denetlenir, boş/dış referanslı montajlar anlaşılır hata verir.
- STEP ağı `modeller/<sha256>.step.mesh` olarak önbelleğe yazılır; yeniden analiz ve açılışlar hızlıdır. Paketlenmiş sürümde işçi dosyası ve WASM `asarUnpack` ile dışarıda tutulur.
- İçe aktarma, sürükle-bırak, analiz, indirme (STEP indir) ve parça listesi STEP'i kabul eder. Veritabanı değişmedi.
- Testler: üretilen B-rep küp (10 mm = 1 cm³), santimetre birimli .stp, bozuk/boş dosya. Bu bilgisayardaki 98 gerçek STEP dosyası denendi: 87'si okundu, 11'i katı içermeyen dış referanslı montaj; hata yok.

## Sürüm 0.8.0 — 3MF dosyası desteği (08.12.2026)
- `src/main/threemf.js`: ek kütüphanesiz 3MF okuyucu (ZIP + ZIP64, deflate; XML'den nesneler, bileşenler/p:path, dönüşüm matrisleri, birimler; build item'lar plakadaki yerleşimiyle, kopyalar dahil). Büyük dosyalar için hızlı yol ve tipli dizi.
- Model dosyaları içerik özeti + kendi uzantısıyla saklanır (`<sha256>.stl` / `.3mf`); içe aktarma, analiz, indirme (3MF indir), parça listesi ve sürükle-bırak 3MF'i kabul eder. Veritabanı değişmedi.
- STL analizi: hacim modelin merkezine göre hesaplanır (kapalı modelde sonuç aynı; açık ve orijinden uzak modelde hata küçük), hacim sınır kutusunu aşamaz.
- Testler 68/68 (yeni: tek nesne, Bambu tipi bileşen + iki kopya, birim, bozuk dosyalar, saklama/indirme adı, açık model hacmi).
- Bu bilgisayardaki 17 gerçek 3MF dosyası okundu (Bambu/Anycubic/Fusion 360; en büyüğü 2,3 milyon üçgen ≈5 sn). Arayüzde 2 adet 3MF + 1 STL birlikte ve tek 3MF analiz penceresiyle eklendi; toplamlar tutuyor.

## Sürüm 0.7.0 — Montaj ürünleri: bir ürüne birden çok STL parçası (08.12.2026)
- Veritabanı v7: `products.stl_parts` (JSON: file, name, qty, no_support, analysis). Eski `stl_file/stl_name/stl_analysis` ilk parçayı tutmaya devam eder; yalnızca eski alanları dolu ürünler tek parça olarak okunur.
- STL seçme penceresinde çoklu seçim ve çoklu sürükle-bırak; **Parça ekle (STL)**; parça başına **Adet**, Yeniden hesapla, STL indir, kaldır. Birden çok dosya birlikte eklenince analiz penceresi açılmaz, parçalar varsayılan yönle eklenir.
- Ürün değerleri: ağırlık/destek/süre = Σ parça × adet (desteksiz işaretli parçanın desteği 0); ölçüler = her eksende en büyük parça. Parça/adet değişince yalnızca STL'den gelen veya boş alanlar güncellenir, elle değiştirilenlere dokunulmaz.
- Filament malzemesi değişince tek uyarı + **Tümünü yeniden hesapla**.
- Testler 62/62 (yeni: çok parçalı kayıt, kopyalama, boşaltma, geçersiz girdi, eski kayıt). Arayüzde denendi: 3 parça birlikte ekleme, adet 4, kaydet/yeniden aç, tümünü yeniden hesapla (PETG), parça silme — veritabanındaki toplamlar elle hesapla tutuyor.

## Sürüm 0.6.0 — Ürün formunda filament seçimi: tür → marka → özellik → renk (08.12.2026)
- Filamente isteğe bağlı **Özellik** alanı eklendi (Mat, Silk, Parlak…). Veritabanı v6 (`filaments.feature`); güncellemeden önce otomatik yedek alınır.
- Ürün formunda tek açılır liste yerine: **Filament türü**, **Marka**, **Özellik** seçimi ve renk kutucukları (renk, marka/özellik, kalan stok). Yalnızca aktif ve stoğu olan filamentler listelenir; ürüne önceden bağlı olan filament bitmişse "stokta yok" olarak görünür. Varyasyon listesi de aynı kurala ve "marka · tür · özellik · renk" adına geçti.
- Örnek veriye 5 renk Filamix PLA+ (biri stoksuz) ve markalar eklendi. Testler 61/61.
- Denendi: örnek veride arayüzden ürün kaydı (seçilen renk doğru kaydedildi), kullanıcı verisinin kopyasında v6 güncellemesi ve paketlenmiş programla açılış.
- Kurulum dosyası kullanıcının markasıyla üretildi: `dist/Lumé Studio Sipariş Setup 0.6.0.exe` (≈133 MB, imzasız). Marka dönüşümü depo dışında: `ozel/lume-marka-hazirla.js` + `ozel/assets` (kopya klasörde `npm ci` sonra `electron-builder`; node_modules bağlantı/junction ile verilirse exceljs alt modülleri pakete girmez).
- Denenmeyen: kurulum sihirbazının 0.4.0 üzerine güncellemesi.

## Sürüm 0.5.0 — GitHub sürümü kurulum dosyası (08.12.2026)
`dist/Katman Setup 0.5.0.exe` (≈137 MB, imzasız) — GitHub'daki Katman sürümü (nötr ad ve logo). Testler 60/60; depodan temiz indirme + kurulum + testler 60/60.
Paketlenmiş program temiz örnek veriyle açıldı: ad Katman, sipariş öneki SP, Logo seç çalışıyor, konsolda hata yok. GitHub Releases sayfasına v0.5.0 olarak eklendi.
**Kullanıcının kendi bilgisayarı için bu dosya kullanılmaz**: kullanıcı kendi markasıyla `Lumé Studio Sipariş Setup 0.4.0.exe` kullanmaya devam eder (kullanıcı kararı).
Denenmeyen: kurulum sihirbazı ve temiz Windows'ta kurulum.

## Ad değişikliği ve GitHub hazırlığı (08.12.2026)
- Program adı **Katman** oldu; yeni katman logosu (`assets/logo.svg`, PNG'ler `scripts/render-logo.js` ile üretilir). Instagram adı kaldırıldı. Sipariş öneki varsayılanı `SP`.
- Ayarlar → İşletme → **Logo seç**: işletme kendi logosunu seçebilir (kenar çubuğu, sipariş özeti, raporlar). Eski logo yalnızca bu bilgisayarda `ozel/` klasöründe (depoya girmez).
- Uyumluluk için iç adlar korundu: `lume.db`, `lume-…` yedek adı, `LUME_*` ortam değişkenleri, appId, eski veri klasörü `Lume Studio Veri` ve eski ayar klasörü (varsa onlar kullanılır; mevcut kurulum verisini bulur).
- README (TR/EN), MIT LICENSE, CONTRIBUTING, .gitignore yazıldı. Depoya giden dosyalarda veritabanı, müşteri/sipariş verisi, şifre, kişisel e-posta taranıp bulunmadı.
- GitHub'a tek temiz kayıtla (eski geçmiş yerelde `gecmis-yerel` dalında) **gizli** depo olarak yüklendi. Herkese açma kullanıcı onayı bekliyor.
- Testler 60/60. Yeni kurulum dosyası bu değişikliklerle henüz üretilmedi.

## Sürüm 0.4.0 kurulum dosyası (08.12.2026)
`dist/Lumé Studio Sipariş Setup 0.4.0.exe` (≈138 MB, imzasız) — 0.3.0 + kalıcı silme ve yazıcı gücü. Testler 60/60.
Paketlenmiş program örnek veriyle açıldı: sürüm 0.4.0, eski veri güncellemeden önce yedeklendi, katalogda 52 model, filament silmede `silme-oncesi` yedeği alındı, konsolda hata yok.
Denenmeyen: kurulum sihirbazı ve temiz Windows'ta kurulum (Test 20).

## Ek — Kalıcı silme ve yazıcı gücü (08.12.2026) · kullanıcı onayladı
Durum: kod tamam, otomatik testler geçti, örnek veriyle arayüzde denendi. Veritabanı sürüm 5 (güncelleme öncesi otomatik yedek).
1. **Kalıcı sil** düğmesi: filament (detay penceresi), müşteri (müşteri kartı), sipariş (detay altı), ürün (ürün formu), yazıcı (yazıcı detayı), katalog modeli (katalog formu).
2. Kural: kullanılmış kayıt silinmez; pencere nedenleri madde madde ve alternatifi gösterir ("Pasife al", "Kullanımdan kaldır", "İptal edildi + arşiv").
   - Filament: yalnızca açılış stoğu/düzeltme hareketi varsa silinir (hareketleriyle). Üründe/seçenekte, siparişte, yazıcıda, üretim işinde, tüketim/fire hareketinde kullanıldıysa silinmez.
   - Müşteri: siparişi yoksa (arşivdekiler dahil).
   - Sipariş: ödeme (iptal edilmiş dahil), kargo ücreti, üretim, filament hareketi, üretim hattı işi yoksa; satırları ve durum geçmişiyle silinir. Sipariş numarası tekrar kullanılmaz.
   - Ürün: siparişte veya üretim işinde kullanılmadıysa (seçenekleri ve maliyet geçmişiyle).
   - Yazıcı: hiç üretim işi yoksa; ürünlerdeki yazıcı bağı kaldırılır, ürünün güç değeri korunur.
   - Katalog modeli: bağlı yazıcı yoksa.
3. Her silmede açık onay ("geri alınamaz"), silmeden hemen önce doğrulanan yedek (`yedekler/lume-…-silme-oncesi`; yedek doğrulanamazsa silinmez) ve denetim kaydı. Engel kontrolü hem arayüzde hem serviste yapılır.
4. Finans kayıtlarına (gelir/gider/ödeme) silme eklenmedi; mevcut "İptal" kullanılır.
5. **Yazıcı gücü**: Yazıcılarım ve Yazıcı kataloğunda "Ortalama güç (W)". Katalogdan model seçilince dolar; paketteki katalogda güç bilgisi yok, boş gelir (tahmin yok). CSV'de isteğe bağlı `guc_w` sütunu okunur. Ürün formunda "Yazıcı" seçimi: seçilince "Yazıcı gücü" o yazıcının gücüyle dolar (değiştirilebilir), seçim üründe saklanır. Güç girilmemiş yazıcıda uyarı verir, alanı değiştirmez. Eski siparişlerin maliyeti değişmez.

### Testler (`npm test`): 60 / 60 başarılı
Yeni `tests/deletion.test.js` (8 test): filament silme ve engelleri, müşteri, yanlış sipariş (kasa/stok/rezerv/numara), ödemeli-iptal ödemeli/üretimli/fireli/kargolu/hattaki siparişin silinmemesi, ürün-yazıcı-katalog, yazıcı gücü (katalogdan dolma, elle değer, doğrulama, elektrik maliyeti 95 W × 5 sa × 2 TL = 0,95 TL), CSV `guc_w`, v4→v5 güncellemesi ve yedek.
Arayüzde örnek veriyle denendi: yeni filamentin silinmesi (onay penceresi, liste ve bildirim), müşteri silme ve siparişi olan müşteride engel penceresi, yanlış sipariş silme ve ödemeli siparişte engel, katalog modeli silme, ürün formunda yazıcı seçince gücün 110 W dolması ve elektrik maliyetinin güncellenmesi. Her silmede `silme-oncesi` yedeği oluştu. Konsolda hata yok.
Denenmeyen: yazıcı detayındaki "Kalıcı sil" ekranda tıklanmadı (servis testi var); kurulum dosyası bu ek için üretilmedi.

## Sürüm 0.3.0 kurulum dosyası (08.12.2026)
`dist/Lumé Studio Sipariş Setup 0.3.0.exe` (≈138 MB, imzasız) — Aşama 1, STL indir ve Aşama 2'yi içerir. Testler 52/52.
Paketlenmiş program (`dist/win-unpacked`) örnek veriyle açıldı: sürüm 2 verisi güncellemeden önce yedeklendi, katalogda 52 model yüklendi, yazıcı eklenip üretim hattı göründü, manuel yedek doğrulandı, konsolda hata yok.
Denenmeyen: kurulum sihirbazının kendisi ve temiz bir Windows'ta kurulum (Test 20). İmza olmadığı için Windows "bilinmeyen yayıncı" uyarısı verebilir.

## Aşama 2 — Üretim hattı (08.12.2026) · kullanıcı onayladı
Durum: kod tamam, otomatik testler geçti, örnek veriyle arayüzde denendi, kullanıcı onayladı. Veritabanı sürüm 4 (güncelleme öncesi otomatik yedek örnek veride doğrulandı).
1. **Yazıcı kataloğu** (Üretim → Yazıcı kataloğu): `assets/yazici-katalogu.csv` (52 model) ilk açılışta yüklenir; CSV'de boş olan değerler boş kalır, tahmin edilmez. Kayıtlar düzenlenebilir, yeni model eklenebilir. "CSV'den içe aktar" yalnızca katalogda olmayan modelleri ekler (düzenlenmiş kayıtların üzerine yazmaz); hatalı satırlar satır numarasıyla gösterilir.
2. **Yazıcılarım**: katalogdan model seçince teknik bilgiler dolar (değiştirilebilir) ya da tamamen elle girilir. Ad, nozzle çapı, takılı filament, not, durum (Boşta / Basıyor / Bakımda / Arızalı).
3. **Üretim hattı**: solda atanmayı bekleyen sipariş ürünleri (kalan adet = sipariş adedi − üretilen − hatta olan), her yazıcı için bir sütun. Atama yalnızca elle: sürükle-bırak veya "Ata" (adet seçilerek bölünebilir). İşler "Böl" ile ikiye ayrılır, "Taşı" veya sürükleyerek başka yazıcıya geçer, ↑/↓ ile sırası değişir, × ile sıradan çıkar. Otomatik atama yok.
4. **Elle iş**: siparişe bağlı olmayan stok/deneme baskısı (ürün seçilirse gram/süre/filament üründen gelir).
5. **Başlat / Bitir / Fire**: Başlat yazıcıyı "Basıyor" yapar (yazıcı başına tek çalışan iş; Bakımda/Arızalı yazıcıda başlatılamaz). Bitir gerçek gram ve süreyi alır; siparişte mevcut "Üretildi" kaydını yapar, filament stoktan **bir kez** düşer (hareket işe bağlanır, tekrar bitirilemez). Fire mevcut fire kaydını yapar, iş başa döner, yazıcı boşa çıkar. Siparişteki elle "Üretildi" hatta olan adetleri aşamaz.
6. **Yazıcı detayı**: yazıcı başlığına tıklayınca durum düğmeleri, şu an basılan, sıradaki işler (toplam süre), geçmiş (gerçek ve tahmini gram/süre), fire kayıtları, teknik bilgiler.
7. **Sığma uyarısı**: ürün ölçüsü yazıcının baskı alanına sığmıyorsa kartta kırmızı uyarı (X/Y 90° döndürme hesaba katılır). Engellemez. Ölçü yoksa "ölçü yok" denir. Takılı filament farklıysa ve sipariş iptal edildiyse de uyarı çıkar.
8. Ürün maliyet hesabı değişmedi. Sipariş durumları otomatik değişmez.

### Testler (`npm test`): 52 / 52 başarılı
Yeni `tests/production.test.js` (11 test): CSV okuma (BOM, `;`, tırnak, boş alan, sayı hatası), katalog yüklemesinde 52 satırın birebir aktarılması ve boşların boş kalması, düzenleme/ekleme/yeniden içe aktarmada üzerine yazmama, yazıcı kaydı ve katalogdan doldurma, atama/bölme/silme ve hatta olan adet sınırı, sıralama ve taşıma, başlat/bitir ile filamentin tek düşmesi ve tekrar bitirilememesi, fire, elle iş, sığma hesabı, iptal edilen sipariş, v3→v4 güncellemesinde veri korunması ve yedek.
Arayüzde örnek veriyle denendi (`deneme/ornek-veri` kopyası): katalog ekranı, katalogdan yazıcı ekleme (alanlar doldu), yazıcı listesi, sürükleyerek ve "Ata" ile atama (adet bölme), farklı filament uyarısı, başlat → bitir (152,5 g / 95 dk geçmişte göründü), başlat → fire (iş sıraya döndü, kartta "Fire: 35 g"), elle iş ekleme, yazıcı detayı, siparişte "Hatta: 4", sığmayan ürün uyarısı (200×150×220 mm → 180 mm alan). Konsolda program hatası yok.
Denenmeyen: gerçek fareyle sürükleme (olaylar programla tetiklendi); CSV içe aktarmanın dosya seçme penceresi (içe aktarma mantığı testte denendi); kurulum dosyası bu aşama için oluşturulmadı.

## Aşama 1 — Düzeltmeler (08.12.2026) · kullanıcı onayladı
Durum: kod tamam, otomatik testler geçti, örnek veriyle arayüzde denendi, kullanıcı onayladı.
1. Kargoya ödenen tutar seçilen kasa/bankadan düşer, kârda tek sayılır (sipariş maliyetinde). Siparişe bağlı kargo gideri Finans'tan iptal edilemez; siparişten düzeltilir.
2. Elektrik, Makine bakımı (ve Satış komisyonu) giderleri kasadan düşer, kâra ikinci kez girmez. Ayarlar → Listeler'den değiştirilebilir.
3. İade/iptal edilen siparişlerin kargo ve harcanan filament zararı Finans ve Genel özet raporunda "İade/iptal zararı" satırında; sipariş detayında ve sipariş listesi raporunda negatif kâr olarak görünür.
4. Komisyon sipariş oluşurken toplam tutar üzerinden hesaplanıp siparişe yazılır; sipariş, sepet, özet ve ürün kârından düşer. Eski siparişlerde 0.
5. Üretime başlamamış siparişte "Ürünleri düzenle" (ürün ekle/çıkar, adet, fiyat, indirim, kargo/ek ücret). Fazla ödeme uyarısı, zaman çizelgesi kaydı.
6. Panoda "Kargoya verildi"ye taşıma kargo penceresi açar (vazgeçilirse kart yerinde kalır); "Teslim edildi" onay ister.
7. (Ek) Ürün formundaki STL kutusunda "STL indir": kaydetme penceresi orijinal adla açılır, dosya kopyalanır (programdaki silinmez). Sıra: `modeller` → yedekteki `modeller-arsivi` (ayarlı yedek klasörü ve varsayılan `yedekler`). İçerik parmak iziyle (sha256) doğrulanır; bozuk kopya verilmez. Hiçbir yerde yoksa açık mesaj. Kod: `src/main/stlstore.js`, IPC `sys.stlExport`.
- Veritabanı sürüm 3; güncelleme öncesi otomatik yedek alınıyor (örnek veride doğrulandı).
- Deneme modu: `DENEME-BASLAT.cmd` örnek veriyle ayrı klasörde açar (ayrı ayarlar, ekranda kırmızı "DENEME MODU" yazısı); `DENEME-SIFIRLA.cmd` deneme verisini sıfırlar. Gerçek veriye dokunmaz.

### Testler (`npm test`): 41 / 41 başarılı
Ek: `tests/stlstore.test.js` (5 test): modeller'den kopyalama ve kaynağın korunması, arşivden alma, hiçbir yerde yok mesajı, bozuk kopyanın reddi ve sağlam arşiv kopyasına geçiş, yol enjeksiyonu / ad temizleme / kaynağın üzerine yazmama.
STL indir arayüzde: düğme görünüyor; dosya hiçbir yerde yokken mesaj doğru. Windows kaydetme penceresi otomatik testte sürülemediği için başarılı kaydetme elle denenmeli.
Yeni `tests/stage1.test.js` (7 test, beklenen değerler elle hesaplandı): kargo/kasa/kâr ve düzeltme, elektrik-bakım çift sayımı, güncellemede kullanıcı ayarının korunması + yedek, iade/iptal zararı (fire tekrar sayılmadan), komisyon (eski sipariş, sepet, rapor, elle gider), ürün düzenleme ve kilitlenme koşulları, kargoya vermenin tek işlem olması.
Arayüzde örnek veriyle denendi: düzenleme sayfası ve kaydetme, panodan kargoya taşıma penceresi ve kayıt, teslim onayı ve vazgeçme, iade sonrası Finans ve sipariş detayında zarar, Genel özet raporu. Konsolda hata yok.
Denenmeyen: gerçek fareyle sürükleme (olaylar programla tetiklendi); kurulum dosyası bu aşama için oluşturulmadı.
Not: örnek veride daha önce girilmiş "Elektrik" gideri artık kârdan düşmüyor (istenen davranış); gerçek verinizde de geçmiş elektrik/bakım giderleri için kâr rakamı bu kadar yükselir.

---

## Sürüm 0.2.0 (08.12.2026) — STL'den otomatik hesap
- Ürün formunda STL yükleme (dosya seçme veya sürükle-bırak). İkili ve ASCII STL.
- Otomatik: ölçüler, hacim, yüzey, ürün ağırlığı (filament yoğunluğuna göre), destek ihtiyacı ve ağırlığı, baskı süresi, katman sayısı, ürün görseli.
- Döndürülebilir 3D önizleme, destek gereken yüzeylerin vurgulanması, baskı yönü seçimi ve yeniden analiz.
- Aktarılacak değerler seçilebilir; alanlarda "STL" / "Manuel" işareti. Elle giriş tamamen opsiyonel olarak duruyor.
- Dilimleyici sonucuyla kalibrasyon (gramaj ve süre katsayısı). Ayarlar → Maliyet'te dilimleme varsayımları.
- Uyarılar: açık (kapalı olmayan) model, ters normaller, şüpheli birim (çok küçük/büyük model).
- STL dosyaları `modeller/` klasöründe, yedeklerde ortak `modeller-arsivi`nde (tekrar kopyalanmaz).
- **Veri güvenliği**: program güncellemesi veritabanı yapısını değiştirmeden önce otomatik yedek alır.

### Testler (`npm test`): 29 / 29 başarılı
Yeni: 20 mm küp (bağımsız elle hesap), ASCII/ikili eşitliği, mantar şeklinde destek ve ters çevirme, dolgu/yoğunluk/kalibrasyon, ters normal/açık model/bozuk dosya, STL alanlarının ürün kaydında saklanması ve yol enjeksiyonunun reddi, v1→v2 şema güncellemesinde veri korunması ve öncesinde yedek kancası.

Elle doğrulananlar (gerçek uygulamada, 0.1.0 örnek verisiyle): 0.1.0 veritabanı açılınca güncelleme öncesi yedeği alındı ve veriler korundu; test STL'si yüklendi, analiz penceresi, döndürme/ters çevirme, kalibrasyon (20 g / 50 dk girildi, tahmin 19,9 g / 50 dk oldu), ürüne aktarma, STL/Manuel işaretleri, otomatik ürün görseli, kaydetme ve yeniden açma, ayarlar ekranı. Konsolda hata yok. 640 bin üçgenli modelin analizi ≈ 0,5 sn.

Denenmeyen: sürükle-bırak ile yükleme otomatik testte çalıştırılamadı (dosya seçme yolu denendi); elle denenmeli.

Bilinen sınırlar: tahminler dilimleyiciyle birebir aynı değildir (kalibrasyon önerilir). Destek hesabı ağaç (tree) destek değil normal destek varsayar. Model otomatik yatırılmaz; yön elle seçilir. Çok parçalı 3MF dosyaları desteklenmez.

---

## Sürüm 0.1.0

## Çalışan modüller
- **Yönetim paneli**: bugün, son 7 gün, ay ve yıl cirosu, bekleyen tahsilat, brüt ve işletme kârı, kasa/banka, 30 günlük satış grafiği, sipariş durum dağılımı, geciken ve yaklaşan teslimler, en çok satanlar, kritik stok, hızlı işlemler. Tüm rakamlar veritabanından hesaplanır.
- **Yeni sipariş (sepet)**: katalog arama, kategori filtresi, varyasyon seçimi, adet, siparişe özel fiyat, satır ve sipariş indirimi, kargo ve ek ücret, katalog dışı ürün, kayıtlı müşteri tanıma, başlangıç durumu, öncelik, teslim tarihi, kapora. Canlı toplam ve işletmeye özel kâr kutusu.
- **Siparişler**: filtreli liste (durum, ödeme, tarih, geciken, arşiv), sütun gizleme, sıralama, sayfalama, sürükle-bırak kanban panosu. Sipariş detayında durum değiştirme, kısmi üretim, fire, tahsilat, iade, ödeme iptali (iz bırakarak), alıcı ve kargo düzenleme, zaman çizelgesi, kopyalama, arşivleme.
- **Belgeler**: sipariş özeti (yazdır/PDF, maliyet bilgisi içermez), 10×15 kargo etiketi, üretim föyü.
- **Ürünler**: otomatik veya manuel maliyet, canlı maliyet dökümü, marj, başabaş ve önerilen fiyat, varyasyonlar (fiyat ve filament farkı), görsel, kopyalama, pasife alma, satış ve fiyat/maliyet geçmişi, kategoriler.
- **Filament ve stok**: fiziksel, rezerve ve kullanılabilir stok, stok değeri, hareket geçmişi, giriş/düzeltme/fire, minimum stok uyarısı.
- **Müşteriler**: kart, istatistikler (sipariş, toplam, tahsilat, açık borç), sipariş ve ödeme geçmişi.
- **Finans**: birden fazla kasa/banka hesabı ve bakiyeler, gelir, gider, transfer, sermaye, sahip çekimi, kâr/zarar ve nakit akışı tablosu, gider dağılımı.
- **Raporlar**: 10 rapor türü (özet, günlük, sipariş, ürün kârlılığı, varyasyon, müşteri, tahsilat, alacak, gelir-gider, filament) ve yıllık grafik. Excel, PDF ve CSV çıktısı.
- **Ayarlar**: işletme bilgileri, maliyet parametreleri ve makine maliyeti hesaplayıcı, düzenlenebilir listeler, açık/koyu/sistem teması, veri klasörü (bulut paylaşımı), yedekleme ve geri yükleme.

## Testler (`npm test`): 22 / 22 başarılı
Taslaktaki zorunlu senaryolar: 1 (kalıcılık), 2 (sipariş toplamı), 3 (kısmi ödeme), 4 (filament maliyeti 49,50 ₺), 5 (elektrik 1,80 ₺), 6/7 (rezerv ve gerçek tüketim), 8 (fire), 9 (geçmiş maliyet korunur), 10 (iptal ve iade), 11 (kısmi üretim), 13 (transfer), 14 (çift kayıt), 15 (rapor doğrulaması), 17 (Excel/CSV Türkçe), 18 (yedek ayrı ortamda açılır).
Ek testler: durum geçişleri, adres anlık görüntüsü, negatif stok, transaction geri alma, PDF içeriği.

Elle doğrulananlar (gerçek uygulamada, örnek veriyle): 14 ekranın görüntüsü (açık ve koyu tema), arayüzden tıklanarak sipariş oluşturma, sipariş özeti/kargo etiketi/rapor PDF'leri (Türkçe karakterler doğru), otomatik ve manuel yedek ile doğrulaması. Konsolda hata yok.

## Bu sürümde olmayanlar (sonraki adımlar)
| Özellik | Not |
|---|---|
| Kullanıcı girişi ve roller (Test 19) | Tek kullanıcılı. Personel hesabı gerekirse eklenecek. |
| 3D yazıcı kartları, iş emri ve tabla planlama (Test 16) | Makine maliyeti şimdilik ayarlardaki saatlik ücretle hesaplanıyor. |
| Tedarikçi ve satın alma modülü | Filament alımı gider olarak ve stok girişi olarak ayrı ayrı giriliyor. |
| Kalite kontrol formu | Fire kaydı ve nedenleri var, kontrol listesi yok. |
| Tasarım dosyası, revizyon ve müşteri onayı takibi | "Tasarım / onay bekleniyor" durumu var. |
| Takvim görünümü ve bildirim merkezi | Panelde geciken ve yaklaşan teslimler, kritik stok gösteriliyor. |
| Kısmi kargo (bir siparişte birden çok paket) | Sipariş başına tek kargo kaydı. |
| KDV hesabı | Fatura kesilmediği için fiyatlar tek tutar olarak tutuluyor. |
| Excel'den ürün içe aktarma | — |
| Temiz Windows'ta kurulum testi (Test 20) | Kurulum dosyası üretildi; temiz bir test makinesinde denenmedi (0.2.0 için de geçerli). |
