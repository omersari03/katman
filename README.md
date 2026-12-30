# Katman

**Türkçe** · [English](README.en.md)

3D baskı işletmesi için sipariş, üretim, stok ve finans takip programı. Windows masaüstü uygulamasıdır; internet yalnız ev dışından telefonla bağlanmak ve Drive yedeği için gerekir. Android telefon ve iPhone'dan da kullanılır. Veriler sizin bilgisayarınızda (veya seçtiğiniz bulut klasöründe) durur; bu depoda hiçbir gerçek müşteri, sipariş veya maliyet verisi yoktur.

Lisans: [MIT](LICENSE) (başlık yazı tipi Nunito: [SIL OFL 1.1](src/renderer/fonts/OFL-Nunito.txt)) · Katkı: [CONTRIBUTING.md](CONTRIBUTING.md)

**Konular:** [Kurulum](#kurulum) · [İlk açılış](#ilk-açılışta-yapılacaklar) · [Günlük kullanım](#günlük-kullanım) · [Maliyet kalemleri](#maliyet-kalemleri) · [Pazar yeri fiyatı](#pazar-yeri-fiyatı-trendyol-ve-dolap) · [Telefondan kullanım](#telefondan-kullanım-android-ve-iphone) · [Ev dışından kullanma](#ev-dışından-mobil-veriyle-kullanma) · [Google Drive yedeği](#ürün-dosyaları-google-driveda) · [Yedekleme](#yedekleme) · [Geliştirici notları](#geliştirici-notları)

## Kurulum

1. Kurulum dosyasını (`Katman.Setup.x.y.z.exe`) [**Releases**](https://github.com/omersari03/katman/releases/latest) sayfasından indirip çalıştırın ya da kendiniz üretin (`npm run dist`, aşağıda).
2. Kurulum klasörünü seçin ve **Kur**'a tıklayın. Masaüstüne ve Başlat menüsüne kısayol eklenir.
3. Windows "bilinmeyen yayımcı" uyarısı verirse **Ek bilgi → Yine de çalıştır** deyin. Program dijital imzalı olmadığı için bu uyarı normaldir.

Programı başka bir bilgisayara kurmak için aynı kurulum dosyasını orada da çalıştırmanız yeterlidir.

**Güncelleme:** yeni kurulum dosyasını eskisinin üstüne çalıştırın. Kayıtlarınız korunur; veritabanı yapısı değişiyorsa önce otomatik yedek alınır.

**Telefon:** Android uygulaması kurulumun içindedir, telefon onu programdaki QR koddan indirir. İsterseniz `Katman.x.y.z.Android.apk` dosyasını Releases sayfasından da indirebilirsiniz. Adımlar: [Telefondan kullanım](#telefondan-kullanım-android-ve-iphone).

## İlk açılışta yapılacaklar

1. **Ayarlar → İşletme**: telefon, Instagram ve adres. Adres kargo etiketinde gönderen olarak çıkar.
2. **Ayarlar → Maliyet**: yazıcının alış bedeli (amortisman kendisi hesaplanır), elektrik, işçilik, aylık sabit giderler, satış giderleri. Sağdaki **Örnek hesap** her değeri yazarken yenilenir. Ayrıntı: [Maliyet kalemleri](#maliyet-kalemleri).
3. **Filament ve stok → Yeni filament**: her makara için malzeme (PLA+, PETG…), marka, özellik (Mat, Silk, Parlak…; boş bırakılabilir), renk adı ve rengi, kg fiyatı ve mevcut gram.
4. **Ürünler → Yeni ürün**: ad, satış fiyatı, filament, gramaj ve baskı süresi. Maliyet, kâr marjı ve önerilen fiyat sağda anında hesaplanır.
   Filament seçimi: önce **Filament türü** (ör. PLA+ seçince bütün PLA+'lar listelenir), isterseniz **Marka** ve **Özellik** ile daraltın, sonra **Renk** kutucuklarından birine tıklayın. Her kutucukta renk, marka/özellik ve kalan stok görünür. Yalnızca stokta olan filamentler listelenir; ürüne daha önce bağlanmış bir filament bitmişse "stokta yok" olarak görünmeye devam eder. Seçili renge tekrar tıklamak seçimi kaldırır.
5. **Yeni sipariş**: ürün kartına tıklayın, alıcıyı yazın, varsa kaporayı girin ve **Siparişi oluştur** deyin.

## Günlük kullanım

| İş | Nerede |
|---|---|
| Sipariş almak | **Yeni sipariş** (Ctrl+N). Ürüne tıklayınca sepete eklenir; fiyat, indirim ve not satırda değiştirilebilir. Katalogda olmayan işler için **Katalog dışı ürün**. |
| Kayıtlı müşteri | Telefonu yazınca program müşteriyi tanır ve bilgileri doldurmayı önerir. **Kayıtlı müşteri seç** ile listeden de seçebilirsiniz. |
| Durum değiştirmek | Sipariş detayında üstteki durum düğmeleri veya Siparişler'de **Pano** görünümünde kartı sürükleyip bırakma. Her değişiklik tarih ve saatiyle zaman çizelgesine yazılır. Üretim hattı da birlikte değişir ([ayrıntı](#sipariş-durumu-ve-üretim-hattı)). |
| Üretim kaydı | Sipariş detayında **Üretildi**. Kısmi üretim desteklenir (5 adetten 3'ü gibi). Gerçek gramı girerseniz filament stoğundan o kadar düşer. Yazıcı eklediyseniz pencere üretim hattındaki **Bitir** ile aynıdır: hangi yazıcıda basıldığını ve sonucu (Sorunsuz / Kusurlu + neden) seçersiniz; kayıt ürünün baskı geçmişine yazılır. |
| Başarısız baskı | Sipariş detayında **Fire**. Harcanan filament stoktan düşer ve siparişin gerçek maliyetine eklenir. Neden, üretim hattındaki 10 nedenlik listeden seçilir; yazıcı seçilirse fire baskı geçmişine ve ölçülen fire oranına girer. |
| Kargo | Durumu **Kargoya verildi** yapınca firma, takip numarası ve kargoya ödediğiniz tutar sorulur. **Kargo etiketi** 10×15 cm yazdırılır. |
| Ödeme | Sipariş detayında **Tahsilat ekle**. Bir siparişe birden fazla ödeme (kapora + kalan) girilebilir. İptalde parayı geri verirseniz **Para iadesi**. |
| Gider | **Finans → Gider** (reklam, elektrik, kira…). Hesaplar arası para aktarımı için **Transfer**. |
| Rapor | **Raporlar**: rapor türü ve tarih aralığı seçip **Excel**, **PDF** veya **CSV**. |
| Arama | Üstteki arama kutusu (Ctrl+K): sipariş no, isim, telefon, @instagram, ürün, takip no. |

### Üretim hattı (yazıcılar)
1. **Üretim → Yazıcılarım → Yazıcı kataloğu**: hazır 52 model. Bilinmeyen değerler boş durur. **Model ekle** ile kendi modelinizi, **CSV'den içe aktar** ile yeni bir listeyi ekleyebilirsiniz (var olan modellerin üzerine yazılmaz).
2. **Üretim → Yazıcılarım → Yazıcı ekle**: katalogdan model seçin (ölçüler dolar) veya elle girin; ad, nozzle, takılı filament ve durum.
3. **Üretim → Üretim hattı**: soldaki bekleyen ürünü bir yazıcıya sürükleyin ya da **Ata**'ya basın; adet bölünebilir. İş kartında **Başlat**, **Bitir** (gerçek gram/süre), **Fire**, **Başlatmayı geri al**, **Böl**, **Taşı**, ↑/↓ sıra, × sıradan çıkar. **Bambu'da aç** ürünün dosyasını Bambu Studio'da açar.
4. **Elle iş ekle**: siparişe bağlı olmayan stok veya deneme baskısı.
5. Yazıcı başlığına tıklayınca o yazıcının şu anki işi, sırası ve geçmişi açılır.
Bitir, siparişe "Üretildi" yazar ve filamenti stoktan bir kez düşer. Ürün yazıcıya sığmıyorsa kartta kırmızı uyarı çıkar (engellemez).

### Ürünü başka renkle basma
Ürünün tanımlı rengi dışında bastığınızda rengi iki yerde seçebilirsiniz:
- **Üretime verirken:** **Ata** veya **Elle iş ekle** penceresindeki "Hangi renkle basılacak?" listesinde. Aynı siparişi iki renge bölmek için önce bir kısmını, sonra kalanını ayrı renkle atayın.
- **Bitirirken:** **Bitir** veya **Fire** penceresindeki "Hangi renkle basıldı?" listesinde. Birkaç ürün tek tablada basıldıysa her birinin rengi ayrı satırdır.

Filament, seçtiğiniz renkten düşer; siparişin gerçekleşen maliyeti de onun fiyatıyla hesaplanır. Ürünün tanımlı rengi değişmez. Raftaki hazır ürünler renge göre ayrı sayılmaz.

### Yanlış kaydı silme
Filament, müşteri, sipariş, ürün, yazıcı ve katalog modelinin penceresinde **Kalıcı sil** vardır. Kayıt hiç kullanılmadıysa onaydan sonra silinir; silmeden önce otomatik yedek alınır. Kullanıldıysa (sipariş, ödeme, stok hareketi, üretim) program silmez, nedenini ve yerine yapılabilecek işlemi (Pasife al, İptal + Arşivle) gösterir. Finans kayıtları silinmez, **İptal** edilir.

### Yazıcı gücü
Yazıcılarım'da her yazıcıya **Ortalama güç (W)** girin (baskı sırasındaki ortalama çekiş). Ürün formunda **Yazıcı** seçince "Yazıcı gücü" kendiliğinden dolar.

### Dosya ekleme: 3MF, STL, STEP, G-code
Ürün formunda **Dosyalar** kutusunda tek düğme vardır: **Dosya seç**. Dosyayı kutuya sürükleyebilirsiniz de. Birden çok dosya birlikte eklenebilir; türünü program anlar.

- **Her tabla ayrı üründür.** 3MF'te 5 tabla varsa 5 ürün satırı gelir; her birinin gramı, süresi, renkleri, resmi, fiyatı, maliyeti ve kârı ayrıdır. Birden çok STL eklerseniz her STL bir üründür.
- **Tablalar tek ürünün parçalarıysa** açılan pencerede **Hepsi tek ürün**'ü seçin. Sonradan ürün formundaki **Hepsini tek ürün say** / **Her tablayı ayrı ürün yap** ile değiştirebilirsiniz.
- Bir tabladan aynı üründen birkaç tane çıkıyorsa **Tabladan çıkan adet**'i yazın; gram ve süre adede bölünür.
- Aynı tablada yan yana duran farklı modeller tek ürün sayılır. Ayrı ürün olsunlar isterseniz dilimleyicide ayrı tablalara koyun.

**Siparişte ve üretimde seçim:** yeni siparişte bu ürüne tıklayınca hangilerinin, kaçar adet istendiği sorulur; her biri siparişte ayrı satır olur ve üretime tek tek verilir. **Elle iş ekle**'de de aynı liste çıkar. Birden çok tablalı tek üründe **Ata** penceresi hangi tabloların üretileceğini sorar; işaretlemedikleriniz üretilmez, siparişin gramı ve maliyeti seçime göre yenilenir, satış fiyatı değişmez.

### Gram ve süre nereden gelir?
1. **Dilimlenmiş dosya** (`.gcode`, `.gcode.3mf`): dilimleyicinin kendi değeri okunur.
2. **Dilimlenmemiş dosya, Bambu Studio kuruluysa:** program dosyayı arka planda Bambu Studio'ya dilimletir ve sonucunu okur; pencere açılmaz, dosyanız değişmez. 3MF projesi kendi ayarlarıyla, STL ve STEP yazıcınızın profiliyle ve Ayarlar'daki katman, dolgu, duvar değerleriyle dilimlenir. Hesabı beklemezsiniz: ürün hemen tahmini değerlerle açılır, kesin gram ve süre hazır oldukça yerine yazılır. Ürünü kaydedip kapatsanız da hesap sürer ve sonuç ürüne işlenir; elle yazdığınız gram ve süreye dokunulmaz. Aynı dosya ikinci kez eklenince sonuç bekletmeden gelir. Dosyada gelen komut dosyaları (post-processing) hiçbir zaman çalıştırılmaz.
3. **İkisi de yoksa tahmin yapılır** ve değerin yanında "Tahmin" yazar.

Dilimleyicinin durumu ve açma / kapama kutusu **Ayarlar → Maliyet → Gram ve süre hesabı**'ndadır. Yazıcınızın profili bulunamazsa STL ve STEP için tahmin kullanılır.

Tahmin şunlardan hesaplanır: modelin hacmi ve yüzeyi (duvar, üst/alt katman, dolgu), filamentin yoğunluğu, 45°'den yatık yüzeylerin desteği, malzeme miktarı ve katman sayısı.

**3MF dosyaları:** Bambu Studio, Orca, Anycubic Slicer Next, PrusaSlicer, Cura ve Fusion 360 çıktıları okunur. Tablalar, parça adları ve projenin katman / dolgu / duvar / destek ayarları dosyadan alınır.

**STEP dosyaları:** `.step` / `.stp` (SolidWorks, Fusion 360, Inventor, CATIA, FreeCAD vb. CAD çıktıları). STEP katı modeli OpenCascade (occt-import-js) ile üçgenlere çevrilir; birim (mm, cm, inç) otomatik milimetreye dönüştürülür. Okuma arka planda yapılır, program donmaz; çok büyük montajlarda ilk okuma bir dakikayı bulabilir. İçinde katı model bulunmayan (yalnızca dış dosyalara başvuran) montaj STEP'leri okunamaz; parçaları ayrı ayrı ekleyin.

**Montaj ürünleri (birden çok parça):** parçaları birlikte ekleyip **Hepsi tek ürün**'ü seçin. Ürünün ağırlığı ve süresi bütün parçaların toplamıdır.

**Yön ve riskler:** tek STL eklendiğinde açılan (sonradan model kartındaki **Yön ve riskler** ile de açılan) pencerede modeli fareyle döndürebilir, **baskı yönünü** değiştirebilirsiniz; destek ihtiyacı yöne göre değişir. Dosya eklemeden her şeyi elle girmeye devam edebilirsiniz.

**Tahminin doğruluğunu artırmak için** (Bambu Studio kurulu değilse):

1. **Ayarlar → Maliyet → Gram ve süre hesabı** bölümüne dilimleyicinizdeki katman yüksekliği, dolgu, duvar sayısını yazın. "Ortalama baskı akışı" yazıcınızın hızını temsil eder (hızlı yazıcılarda 12 civarı, klasiklerde 5–8 mm³/s).
2. Bir ürünü dilimleyicide dilimleyin, model penceresinde **Dilimleyici sonucuyla kalibre et**'e tıklayıp dilimleyicinin verdiği gramı ve süreyi girin. Program bundan sonraki tüm tahminlerini bu orana göre düzeltir.

Eklediğiniz dosyalar veri klasöründeki `modeller` klasöründe saklanır, ürün formundan **İndir** ile geri alınır ve yedeklere eklenir.

### Dosyayı Bambu Studio'da açma
Bambu Studio kuruluysa ürün formunda her dosyanın yanında ve **Üretim hattı**'ndaki kartlarda **Bambu'da aç** düğmesi vardır. Dosyayı indirmeden Bambu Studio'da açar; pencerenin gelmesi yarım dakikayı bulabilir.

- STL ve STEP hazırlık alanına model olarak gelir. 3MF projesi tablaları, renkleri ve ayarlarıyla, dilimlenmiş `.gcode` önizlemede açılır.
- Üretim hattında ürünün modelleri birlikte açılır. Birden çok projesi varsa hangisinin açılacağı sorulur.
- Açılan, dosyanın kopyasıdır; üründeki dosya bozulmaz. Projeyi Bambu Studio'da değiştirip **kaydederseniz** (Ctrl+S), programa döndüğünüzde "Üründeki dosya güncellensin mi?" diye sorulur. **Evet** derseniz ürün yeni dosyayı kullanır, gram ve süre yeniden hesaplanır; fiyat, adet ve filament seçimleri kalır. **Hayır** derseniz ürün değişmez.
- Projeye tabla eklediyseniz, sildiyseniz veya yerlerini değiştirdiyseniz ürün formu açılır, tabloyu görüp siz kaydedersiniz.
- STL'den başlayıp projeyi önerilen klasöre kaydederseniz program onu da ürüne eklemeyi önerir. Başka klasöre kaydettiğiniz projeyi **Dosya ekle** ile ekleyin.
- Verilmiş siparişlerin gramı ve süresi değişmez. Düğme yalnız bilgisayardadır, telefonda çıkmaz.

### Maliyet kalemleri
**Ayarlar → Maliyet**'te girilen kalemler bütün ürünlerin maliyetine ve önerilen fiyatına işler. Boş bıraktığınız kalem hesaba girmez.

| Kalem | Nasıl hesaplanır? |
|---|---|
| **Amortisman** | (Yazıcı alış bedeli − ömrü bitince satış değeri) ÷ yazıcının ömrü (saat) × baskı süresi. Birden çok yazıcınız varsa ortalamasını yazın. |
| **Bakım ve yedek parça** | Saatlik pay × baskı süresi (nozul, tabla, kayış). |
| **Elektrik** | Yazıcı gücü × süre × kWh fiyatı. |
| **İşçilik** | Üründeki aktif işçilik süresi × saatlik ücret. |
| **Aylık sabit giderler** | Kira, internet, muhasebe, Bağ-Kur… toplamı ÷ ayda toplam baskı saati × ürünün baskı süresi. Program son 30 günde biten baskıların süresini önerir. |
| **Ambalaj, etiket ve yardımcı malzeme** | Yeni ürünün formuna kendiliğinden gelir; üründe değiştirilebilir. |
| **Fire karşılığı** | (Filament + elektrik + amortisman + bakım) × fire oranı. |
| **Komisyon ve işlem ücreti** | Sipariş toplamının yüzdesi + sipariş başına sabit tutar. Yeni siparişlerde kârdan düşer; Trendyol ve Dolap siparişlerinde kendi kesintileri kullanılır. |
| **Sizin ödediğiniz kargo payı** | Ücretsiz kargo veriyorsanız ortalama tutar. Yalnız ürünün fiyat hesabına girer; siparişte gerçek kargo ücretini yazarsınız. |
| **KDV ve gelir vergisi** | İsteğe bağlı. **Fiyat hesabında vergiyi de düş** açılırsa ürün fiyatından düşülür. Oranlar pazar yeri hesabıyla ortaktır; kendi oranınızı muhasebecinize sorun. |

Sabit gideri hem buraya hem Finans'a yazabilirsiniz: ürün maliyetinde sayılan kısım, aynı adlı gider kaydından kâr hesabında ikinci kez düşülmez. Sipariş ve Finans ekranları vergiden önceki kârı gösterir. Kayıtlı siparişler oluşturulduğu günkü maliyetle kalır.

### Çok renkli / çok malzemeli ürünler
Tek baskıda birden çok renk çıkan ürünler (ör. kahve, beyaz ve sarıdan oluşan bir takım) tek ürün olarak girilir. Ürün formunda **Üretim bilgileri → Ek renkler ve destek malzemesi** bölümünden **Renk / malzeme ekle** ile her ek renk için filamenti ve gramını girin. Farklı malzemeden destek (ör. PVA) için satırın türünü **Destek malzemesi** yapın.

- **Ürün ağırlığı** bütün renklerin toplamıdır; yukarıda seçilen **ana filament** kalan gramı alır (ağırlık − ek renkler + destek − destek malzemesi + purge). Formdaki özet satırı bu dağılımı gösterir.
- Maliyet her filamentin kendi kilogram fiyatıyla hesaplanır ve maliyet kutusunda renk renk listelenir.
- Sipariş verildiğinde dağılım siparişe kaydedilir; rezerv stok, "Üretildi", üretim hattında "Bitir" ve fire kayıtları her filamentten kendi payı kadar düşer.
- Üretim hattı kartında tek filament yerine renkler ve destek malzemesi yazar.

### Sipariş durumu ve üretim hattı
Durum ile üretim hattı birbirini izler:

| Yaptığınız | Olan |
|---|---|
| Üretilmiş siparişi **Sipariş alındı**, **Tasarım**, **Üretim sırasında** veya **Baskıda** yapmak | Hangi ürünlerin yeniden üretileceği sorulur; seçilenler Üretim hattında **Atanmayı bekleyenler**e döner |
| Üretilmemiş siparişi **Üretim tamamlandı** veya sonrasına almak | Eksik adetler üretilmiş sayılır; filament stoktan (ya da ürün raftan) düşer, hattaki işleri kapanır |
| Ürün satırında **Geri al** | Yalnız o ürünün üretim kaydı geri alınır |
| Basan işte **Başlatmayı geri al** | İş sıraya döner, filament düşmez |

- Yeniden üretirken **Yanlış işaretlendi, basılmadı** filamenti stoğa, raftan verileni rafa döndürür. **Basıldı ama yeniden basılacak** harcanan filamenti fireye yazar.
- Eski sürümde durumu ile üretimi çelişen siparişler Üretim hattının üstünde bildirilir. Siparişi açıp tek düğmeyle düzeltin; program kendiliğinden değiştirmez.

### Otomatik sipariş durumu ve stok kodu
- Üretim hattına atanan sipariş **Üretim sırasında**, baskısı başlayan sipariş **Baskıda** durumuna geçer. Bütün ürünlerinin üretimi bitince (hatta "Bitir" veya siparişte "Üretildi") sipariş **Üretim tamamlandı** olur ve Üretim panosunda bu sütuna taşınır. Elle seçilmiş ileri durumlara ve "Beklemede"ye dokunulmaz; her otomatik değişiklik zaman çizelgesinde "(otomatik)" notuyla görünür.
- Yeni ürünün **Stok kodu (SKU)** otomatik dolar. Mevcut kodlarınız sayıysa (00001, 00002…) sıradaki numara verilir; değilse kategori adının ilk üç harfi + sıra no (ör. ANA-0001). İsterseniz değiştirebilirsiniz; aynı kod iki üründe kullanılamaz.

### Ürün barkodu
Her ürün ve her varyasyon kendine ait bir barkod alır; ürün formunda **Stok kodu**nun altında yazar. Eski ürünler yeni sürümün ilk açılışında barkod alır.

`LUME-DALGALIVAZ-00007-V01-SIY-271226-K7Q`

| Parça | Anlamı |
|---|---|
| `LUME` | Firma: işletme adının ilk kelimesi, en fazla 6 harf (**Ayarlar → İşletme → Barkoddaki firma adı** ile değişir) |
| `DALGALIVAZ` | Ürün adı, kalan yere sığdığı kadar. Dosyadaki tablaları ayrı satılan üründe satırın kendi adı |
| `00007` | Stok kodu |
| `V01` | Varyasyon sırası; `V00` ürünün kendisidir |
| `SIY` | Renk (Siyah). `CRK` çok renkli, `STD` renk seçilmemiş |
| `271226` | Giriş tarihi (27.12.2026): rafa ilk giriş, rafa girmediyse programa kaydedildiği gün |
| `K7Q` | Rastgele ek: aynı adı ve kodu kullanan başka bir satıcıyla çakışmayı önler |

- **Sitelere verme:** ürün listesinde veya formda kopyala düğmesine basın. Varyasyonlu üründe her varyasyonun kendi barkodunu verin; ürünün `V00` barkodu Trendyol'daki "Model Kodu" için kullanılabilir. Barkod Trendyol'un kuralına uyar: en fazla 40 karakter, özel karakter olarak yalnız tire.
- **Barkod sabittir:** ürünün adı, rengi veya stok kodu değişse de aynı kalır, çünkü siteler ürünü barkoduyla tanır. Yenisini almak için kutuyu boşaltıp kaydedin; program önce sorar.
- **Kendi barkodunuz varsa** (GS1/EAN-13 veya sitede kayıtlı eski barkod) kutuya onu yazın. Aynı barkod iki kayıtta kullanılamaz.
- **Etiket:** karekod ve çizgi barkod basar; A4 kâğıda veya 100 × 50 mm etikete uygundur.
- **Barkod okuyucu:** **Yeni sipariş** sayfasındaki arama kutusuna okutulan ürün veya varyasyon sepete girer.
- Programın verdiği kod **GS1 (EAN-13) numarası değildir**. GS1 numarası isteyen sitelerde (ör. Amazon) GS1'den aldığınız numarayı yazmanız gerekir.

### Modelde renklendirme (Renk ver)
Ürün formunda model parçasının yanındaki **Renk ver** ile dilimleyicideki gibi renk verilir: **Parçayı boya** (gövdeye tıkla), **Fırça**, **Akıllı doldur** (aynı yüzeydeki komşu üçgenler), **Silgi**. Her renk stoktaki bir filamente bağlanır ve tahmini gramı gösterilir. Bambu Studio / Orca / PrusaSlicer'da boyanmış veya parçalara filament atanmış 3MF dosyalarında bu bilgiler kendiliğinden gelir. Kaydedince gramlar "Ek renkler" listesine yazılır. Gram tahmini dilimleyici kadar kesin değildir; gerekirse elle düzeltin.

### Raf (hazır ürün) stoğu
Üretim hattında **Elle iş ekle → Stok için baskı** bitince ürün rafa girer. Siparişte ürün satırındaki **Raftan ver** ile sipariş raftan karşılanır (filament tekrar düşmez). İptal edilen siparişte raftan verilen ürünler rafa döner. Sayım farkı için ürün formu → **Raf stoğu** sekmesi.

### Tabla (birden çok iş tek baskıda)
Üretim hattında aynı yazıcıdaki sıradaki işlerin kutucuklarını işaretleyip **Seçilenlerden tabla yap**. Tabla birlikte başlar ve biter; "Tablayı bitir"de toplam gram ve süreyi girin, işlere tahmini paylarına göre bölünür.

### Teklif, stok uyarısı, filament alımı, güncelleme
- **Ürünler → Teklif hazırla**: müşteriye geçerlilik tarihli fiyat teklifi (PDF / yazdır); **Siparişe dönüştür** ile sepete aktarılır.
- Yeni siparişte sepetteki ürünler için filament yetmeyecekse uyarı çıkar.
- **Filament ve stok → Stok girişi**nde "Ödenen tutar" girilirse Finans'a "Filament alımı" gideri yazılır.
- Yeni kurulum dosyasını İndirilenler'e veya Masaüstü'ne koyun: program açılışta bulur, üst çubukta **Güncelleme var** düğmesi çıkar (Ayarlar → Veri ve yedekleme → Program güncelleme).
### Tablalar: dilimlenmiş dosyadan veya elle (isteğe bağlı)
Ürün formu → Dosyalar → **Dosya seç**. Dilimleyiciden (Anycubic Slicer Next, OrcaSlicer, Bambu Studio, PrusaSlicer, Cura) aldığınız **.gcode** veya **.gcode.3mf** dosyasını seçin. Dilimleyicinin kesin baskı süresi, her filamentin gramı, rengi / türü, destek filamenti, tabladaki adet ve önizleme resmi okunur. Her filament stoktaki en yakın filamente eşlenir (tür + renk); rolünü (ana / ek renk / destek) kontrol edip **Ürüne aktar** deyin. Süre ve gramlar adede bölünerek ürün başına yazılır.

**Birden çok tabla:** dosyadaki bütün tablalar seçili ve ayrı ürün olarak gelir. İstemediğiniz tablanın işaretini kaldırın. **Hepsi tek ürün** seçilirse süreler ve gramlar toplanır; aynı ürün birçok tablaya basılıyorsa toplam adedi yazın. Dosyayı alırken dilimleyicide bütün tablaları dilimleyip **Tüm dilimlenmiş plakaları dışa aktar** deyin; tek plaka dışa aktarılırsa dosyada yalnız o tabla bulunur.

**Tabla tabla gram, renk ve süre:** pencerede her satır bir tabla, her renk bir sütundur. Tablanın süresini ve her rengin gramını ayrı ayrı yazın; tablaya ad verebilirsiniz. En alttaki toplamı değiştirirseniz fark seçili tablalara oranlı dağıtılır. **Boş tabla ekle**, **Renk ekle** ve satır sonundaki kopyala / sil düğmeleri vardır; başka dosyanın tablaları ürün formundaki **Dosya ekle** ile gelir.

**Dosyasız giriş:** **Dosyasız, elle gir** (dosya varken **Tablaları elle gir**) aynı pencereyi dosya olmadan açar; formdaki filament, gram ve süre ilk tabla olarak gelir. Dosyasını saklamadığınız eski ürünlerde de bunu kullanın.

**Sonradan düzenleme:** tablalar ürünle birlikte saklanır ve ürün formunda tablo olarak görünür. Ürünü istediğiniz zaman açıp **Tablaları düzenle** deyin; değiştirin, **Ürüne aktar** ve **Kaydet** deyin. **Dilimleyici değerlerine dön** dosyadan okunan ilk değerleri geri getirir.

**Dosyayı geri indirme:** seçtiğiniz dosya programda saklanır. Ürün formunda tablaların üstündeki **Dosyayı indir** ile aynı dosyayı bilgisayarınıza kaydedin; birden çok dosya eklendiyse her birinin düğmesi vardır. Önceki sürümlerde aktarılan ürünlerde **Dosyayı ürünle sakla** ile dosyayı bir kez ekleyin. Model dosyaları (STL, 3MF, STEP), ürün görseli, baskı fotoğrafı, logo ve yazıcı kataloğu da bulundukları yerden indirilir; ürün ve müşteri listeleri **Raporlar**'dadır. Büyük dosyalar veri klasöründe ve yedekte yer kaplar.

**Üretim hattında:** birden çok tablalı ürünün iş kartında tablalar listelenir. Her tablayı ayrı başlatıp **Tablayı bitir** deyin; filament o tablanın renklerinden düşer, ürün son tablada "Üretildi" olur. **Fire** yalnız o tablayı yeniden bastırır. Hepsini bastıktan sonra kaydedecekseniz Bitir penceresindeki **Kalan … tablanın hepsi basıldı** kutusunu işaretleyin. Kalan tablalar başka yazıcıya taşınabilir.

Kullanmak zorunlu değildir; değerleri elle girmeye devam edebilirsiniz.

### Ürün görselleri siparişlerde ve üretim hattında
Sipariş listesinde, sipariş panosunda ve sipariş ayrıntısında siparişteki ürünlerin görselleri küçük resim olarak görünür (fazlası "+N"). Üretim hattında bekleyen ürün ve yazıcı sırasındaki iş kartlarında ürün görseli vardır. Görseli olmayan ya da dosyası bulunamayan üründe boş kutu simgesi çıkar.

### Yazıcı gücü (W) ve filament seçimi
Yazıcı kataloğundaki her modelin **Güç W** değeri, baskı sırasındaki **ortalama** çekiştir (adaptörün en yüksek değeri değil). Değerin üretici ortalaması mı, bağımsız ölçüm mü yoksa tahmin mi olduğu ve kaynağı **Not** sütununda yazar. Katalogdan eklenen yazıcı bu gücü alır; kendi girdiğiniz değerler değişmez. Stok hareketi ve elle iş ekleme pencerelerinde filament tür · marka · renk ve stokla listelenir; seçilen filamentin rengi altında görünür.

### Pazar yeri fiyatı (Trendyol ve Dolap)
Katalog → **Pazar yeri fiyatı** sayfası, ürünü Trendyol'a veya Dolap'a hangi fiyatla koymanız gerektiğini hesaplar. Pazar yerini sayfanın başındaki düğmelerden seçin (iki pazar yerinin fiyatı da düğmelerin üstünde görünür), sonra ürünü seçin; maliyet ve programdaki fiyat gelir. Komisyonu ve paket desisini yazın. Hedef olarak **programdaki kârı koru**, **kâr marjı**, **kâr tutarı** ya da **fiyatı ben yazayım** seçilir.

Hesaba girenler:
- **Trendyol**: kategori komisyonu (KDV dahil satış fiyatı üzerinden), kargo (barem veya desi tarifesi), platform hizmet bedeli.
- **Dolap**: satıcı komisyonu (profesyonel %18, bireysel %15; 100 ₺ altında sabit 20 ₺, 10.000 ₺ ve üstünde sabit 2.000 ₺), fiyata ve paket boyuna göre kargo payınız (250 ₺ altında alıcı, 250–399 ₺ arasında ortak, 400 ₺ ve üstünde siz ödersiniz), kargo firmasının ek ücreti. **Pazarlık payı** yazarsanız o kadar indirimli teklifi kabul etseniz de hedefiniz tutar.
- **İkisinde de**: %1 e-ticaret stopajı, satıştaki KDV ve giderlerde ödenen KDV'nin indirimi; isterseniz iade oranı, reklam / öne çıkarma payı ve gelir vergisi.

Sonuçta önerilen fiyat, başabaş fiyatı, kendi kanalınızla yan yana döküm, elinize geçecek tutar ve ödenecek KDV görünür. Kargo yükü belli fiyatlarda birden arttığı için **zarar ettiren fiyat aralıkları**, daha ucuza satıp daha çok kazandıran fiyat ve paketi küçültmenin kazancı da yazılır.

Trendyol tarifesi 05.10.2026, Dolap tarifesi 23.12.2026 tarihlidir ve değişir: oranları satıcı panelinden veya uygulamadan kontrol edip sayfadaki ayarlardan düzeltin. Dolap sözleşmesi komisyona ayrıca KDV eklenip eklenmediğini yazmaz; program komisyonun içinde kabul eder. **Bu ürüne kaydet** komisyon, desi ve fiyatı ürünle saklar. Yeni siparişte satış kanalı **Trendyol** veya **Dolap** seçilirse sipariş kârından o pazar yerinin kesintisi düşer. Program vergi danışmanlığı yerine geçmez; oranları muhasebecinizle doğrulayın.

### Rakamlar ne anlatıyor?

- **Ciro**: sipariş tutarları (sipariş tarihine göre). İptal ve iade edilen siparişler dahil değildir.
- **Tahsilat**: gerçekten elinize geçen para. 1.000 ₺'lik siparişe 400 ₺ kapora alındıysa ciro 1.000 ₺, tahsilat 400 ₺, bekleyen alacak 600 ₺ olur.
- **Brüt kâr**: ciro − ürünlerin sipariş anındaki tahmini maliyeti − kargoya ödenen tutar.
- **Vergi öncesi işletme kârı**: brüt kâr + diğer gelirler − giderler − gerçekleşen fire.
- Filament, ambalaj ve makine alımları nakit çıkışıdır ama kâra gider olarak yazılmaz. Tüketilen malzeme zaten ürün maliyetinde, makine ise saatlik amortismanda olduğu için iki kez sayılmaz. Bu kategori listesi Ayarlar → Listeler'den değiştirilebilir.
- **Kâr marjı** satış fiyatı üzerinden hesaplanır. 100 ₺ maliyete %30 eklemek (130 ₺) ile %30 marj (142,86 ₺) aynı şey değildir.
- Ürün fiyatı veya filament fiyatı sonradan değişse bile eski siparişlerin fiyatı ve maliyeti değişmez.

Program işletme içi takip içindir. Resmî muhasebe yerine geçmez; ürettiği belgeler fatura değildir.

## Telefondan kullanım (Android ve iPhone)

Telefon, bilgisayardaki programın kendisini kullanır: sipariş, üretim, stok ve ürün girilir, 3MF / STL / STEP / G-code ve fotoğraf yüklenir, dosya ve rapor indirilir. Kayıtlar tek yerde, bilgisayarınızda durur; iki tarafta da anında görünür.

1. Bilgisayarda **Ayarlar → Telefon → Telefon ekle** deyin. Windows güvenlik duvarı sorarsa **İzin ver**'e basın (özel ağ yeterlidir).
2. Telefonu bilgisayarla **aynı Wi-Fi**'a bağlayın (ev dışından bağlantı kuruluysa mobil veri de olur), kamerasıyla QR kodu okutun, açılan sayfadaki adımları izleyin.
   - **Android:** **Uygulamayı indir** ile kurun, sonra **Uygulamada aç**'a basın. Uygulama mağazadan gelmediği için telefon "bilinmeyen uygulama" izni ister. Android 10 veya üstü gerekir.
   - **iPhone:** Safari'de **Paylaş → Ana Ekrana Ekle**. Mağaza uygulaması yoktur; simge programı tam ekran, uygulama gibi açar.
3. Program bilgisayarda açık olmalı. Bilgisayara ulaşılamazsa telefon son kopyayı gösterir ve **yeni sipariş almaya devam eder**: sipariş telefonda bekler, uygulama açıkken bağlantı gelince bilgisayara bir kez kaydedilir. Diğer kayıtlar bağlantı ister.
   - **iPhone'da bunun için** önce [ev dışından bağlantıyı](#ev-dışından-mobil-veriyle-kullanma) kurun, sonra telefonu ekleyin (iOS 16.4 ve üstü). Daha önce evdeki Wi-Fi adresiyle eklediyseniz yeniden ekleyip eski simgeyi silin. Ekledikten sonra simgeden bir kez açıp birkaç saniye bekleyin; hazır olunca **Menü**'nün altında "Bağlantı yokken de açılır" yazar.
4. **Paylaş ile dosya ekleme (Android):** WhatsApp, Dosyalar veya Galeri'de model dosyasını ya da fotoğrafı **Paylaş** ile bu uygulamaya gönderin; yeni ürün mü, var olan ürün mü olduğu sorulur.
5. Sipariş ve müşteri ayrıntısındaki **Ara**, **WhatsApp**, **Instagram** ve **Harita** düğmeleri alıcıyla doğrudan iletişim açar. Android'de uygulama simgesine basılı tutunca Yeni sipariş, Siparişler ve Üretim kısayolları çıkar.

- Telefon kaybolursa **Ayarlar → Telefon → Kaldır**: o telefon bir daha bağlanamaz, telefondaki kopya ilk bağlanma denemesinde silinir.
- Konuşma her telefona özel anahtarla şifrelidir. Yalnız evde (aracı sunucusuz) bağlanan iPhone'a indirilen dosyalar yerel ağda şifresiz, tahmin edilemeyen adresle gider; bunu ortak (kafe vb.) Wi-Fi'da kullanmayın.
- Program güncellenince telefondaki ekranlar da kendiliğinden yenilenir. Uygulamanın kendisi yenilendiyse telefonda **Menü → Uygulamayı güncelle** çıkar; eskisinin üstüne kurulur, bağlantı korunur.
- Klasör değiştirme, yedekten geri yükleme ve program güncelleme yalnız bilgisayarda yapılır.

### Ev dışından (mobil veriyle) kullanma

Bilgisayarınız açık kalır, kayıtlar yine onda durur. Telefon ile bilgisayarı buluşturan küçük bir **aracı sunucu**, kendi ücretsiz Cloudflare hesabınıza kurulur. Telefona ek uygulama gerekmez, modem ayarı yapılmaz.

1. **Ayarlar → Telefon → Cloudflare hesabı aç**: hesabı açıp e-postanıza gelen bağlantıyla doğrulayın.
2. **Belge sayfasını aç**: açılan sayfada seçimler hazırdır. **Continue to summary**, sonra **Create Token** deyin ve çıkan kodu kopyalayın.
3. Kodu programa yapıştırıp **Kur**'a basın. Kod yalnız kurulumda kullanılır, saklanmaz.

- Aracıdan geçen her şey telefonun kendi anahtarıyla şifrelidir; aracı kayıtlarınızı, görsellerinizi ve dosyalarınızı okuyamaz ve saklamaz.
- Android uygulaması evdeyken doğrudan bilgisayara bağlanır, dışarıdayken aracıyı kullanır. Daha önce eklenen Android telefon yeni adresi evde bir kez bağlanınca öğrenir (0.27.0 uygulaması kurulmalı). Evdeki Wi-Fi adresiyle eklenmiş iPhone'u yeniden ekleyin.
- **Program arka planda hep açık kalsın** işaretliyse program Windows ile açılır, pencere kapatılınca saatin yanında çalışmayı sürdürür ve bilgisayar uykuya geçmez. Tamamen kapatmak için saatin yanındaki simgeye sağ tıklayıp **Tamamen kapat** deyin.
- Ücretsiz planın günlük sınırı (100.000 istek) bir atölye için fazlasıyla yeterlidir; dolarsa ev dışından bağlantı ertesi güne kadar durur, evdeki bağlantı sürer.

## Birden fazla bilgisayarda kullanım

Ayarlar → **Veri ve yedekleme → Veri klasörünü değiştir** ile verileri OneDrive veya Google Drive içindeki bir klasöre taşıyın. Diğer bilgisayarda programı kurup aynı klasörü seçin ve **O klasördeki verileri kullan** deyin.

- Aynı anda iki bilgisayarda kayıt yapmayın. Program, veriler başka bir bilgisayarda açıkken açılışta uyarır.
- Bir bilgisayarda yapılan değişiklik, bulut senkronizasyonu tamamlandıktan sonra diğer bilgisayarda pencereye tıklandığında otomatik yüklenir.

## Ürün dosyaları Google Drive'da

**Ayarlar → Veri ve yedekleme → Ürün dosyaları Google Drive'da** ile bir klasör seçin. Her ürünün STL, 3MF, STEP, dilimlenmiş dosyası ve görseli kategori ve ürün adıyla oraya kopyalanır:

```
Aksesuar\Araba\araba.3mf
Aksesuar\Araba\Ürün görseli.png
```

- Bilgisayarda **Masaüstü için Google Drive** kurulu ve hesabınız açık olmalı; dosyaları buluta o program gönderir. Klasör olarak **Drive'ım**'ı veya içindeki bir klasörü seçin. Başka bir klasör de (OneDrive, harici disk) seçilebilir.
- Kopyalama kendiliğindendir: ürün eklenince, değişince, adı veya kategorisi değişince klasör de güncellenir. Telefondan eklenenler dahildir.
- Drive'dan hiçbir şey silinmez. Değişen dosyanın eskisi **Eski sürümler** klasörüne alınır, silinen ürünün klasörü yerinde kalır.
- Bu tek yönlü bir yedektir: Drive klasöründe yaptığınız değişiklik programa gelmez. Kayıtların yedeği ayrıdır (aşağıda).

## Yedekleme

- Program her gün ilk açılışta **otomatik yedek** alır ve son 30 günü saklar.
- **Ayarlar → Veri ve yedekleme → Şimdi yedekle** ile istediğiniz an yedek alabilirsiniz.
- Her yedek, alındıktan sonra açılıp sipariş sayısı canlı veriyle karşılaştırılarak doğrulanır. Sonuç yedekleme geçmişinde görünür.
- Yedekleri harici diske almak için **Yedek klasörü seç**.
- **Yedekten geri yükle**: bir `lume-…` klasörü seçin. Program önce mevcut verinin güvenlik yedeğini alır, sonra geri yükler.

Varsayılan veri klasörü: `Belgeler\Katman Veri` (veritabanı `lume.db`, görseller `gorseller\`, STL dosyaları `modeller\`, yedekler `yedekler\`).

Programın yeni bir sürümü veritabanı yapısını güncellediğinde, güncellemeden önce eski verinin yedeği otomatik alınır (`lume-…-surum-1-guncelleme-oncesi`). STL dosyaları yedek klasöründeki ortak `modeller-arsivi` klasörüne bir kez kopyalanır; her yedekte tekrar kopyalanmaz.

## Program açılmıyorsa veya ekran beyazsa
- **Ekran beyaz kaldı veya kapandı:** 0.31.1 ve sonrası ekranı kendiliğinden yeniden açar. Olay sık yaşanıyorsa bilgisayarın belleği doluyordur: Görev Yöneticisi'nde (Ctrl+Shift+Esc) en çok bellek kullanan programı kaydedip kapatın. Bambu Studio büyük modellerde belleği doldurabilir; dilimlemeden önce modele sağ tıklayıp **Modeli Basitleştir** deyin.
- **"Kayıt dosyası açılamadı":** bulut eşitlemesi sürüyorsa biraz bekleyip **Yeniden dene** deyin. Düzelmezse **Yedekten aç** son sağlam yedeğe döner; açılamayan dosya silinmez.
- **"Kayıt dosyasına yazılamadı":** işlem kaydedilmemiştir. Diskte yer olduğuna bakıp yeniden deneyin.
- Ayrıntılar program ayar klasöründeki `hata-kaydi.log` dosyasına yazılır.

## Geliştirici notları

Gereken: [Node.js](https://nodejs.org/) 20 veya üstü, Windows.

```powershell
npm install
npm test
npm start
npm run dist
```

- `npm test` iş kurallarını test eder: maliyet formülleri, kısmi ödeme, stok, iptal/iade, çift kayıt, raporlar, Excel/CSV, yedek.
- `npm start` programı geliştirme modunda açar.
- `npm run apk` Android uygulamasını `dist\telefon\Katman.apk` olarak üretir (JDK 17, `JAVA_HOME` ve `ANDROID_HOME` gerekir; ayrıntı `telefon/android/yap.js` başında). İlk çalıştırmada imza dosyası `ozel\` içinde oluşur: kaybolursa yeni sürüm eskisinin üstüne kurulamaz.
- `npm run dist` Windows kurulum dosyasını `dist\` klasörüne üretir. Uygulama önceden üretildiyse kurulumun içine konur; telefon onu bilgisayardan indirir.
- Örnek veritabanı: `node scripts/seed-demo.js <boş-klasör>`. Gerçek veriye dokunmaz. Programı bu veriyle açmak için:

```powershell
$env:LUME_DATA_DIR = "C:\ornek-klasor"; npm start
```

Teknik ayrıntılar için [TEKNIK.md](TEKNIK.md), yapılanlar ve eksikler için [PROGRESS.md](PROGRESS.md).

## STL dosyasını geri indirme
Ürün formundaki 3D model kutusunda **STL indir** düğmesi, ürüne yüklediğiniz STL'yi orijinal adıyla istediğiniz klasöre kaydeder. Programdaki kopya silinmez. Dosya programın `modeller` klasöründe yoksa yedekteki `modeller-arsivi` klasöründen alınır; ikisinde de yoksa program bunu açıkça söyler.

## Deneme modu
`DENEME-BASLAT.cmd` programı örnek verilerle, gerçek verilerinizden tamamen ayrı bir klasörde açar (ekranda kırmızı "DENEME MODU" yazısı görünür). `DENEME-SIFIRLA.cmd` deneme verilerini ilk haline döndürür.
