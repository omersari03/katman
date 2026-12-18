# Katman

**Türkçe** · [English](README.en.md)

3D baskı işletmesi için sipariş, üretim, stok ve finans takip programı. Windows masaüstü uygulamasıdır, internet gerektirmez. Veriler sizin bilgisayarınızda (veya seçtiğiniz bulut klasöründe) durur; bu depoda hiçbir gerçek müşteri, sipariş veya maliyet verisi yoktur.

Lisans: [MIT](LICENSE) (başlık yazı tipi Nunito: [SIL OFL 1.1](src/renderer/fonts/OFL-Nunito.txt)) · Katkı: [CONTRIBUTING.md](CONTRIBUTING.md)

## Kurulum

1. Kurulum dosyasını (`Katman Setup x.y.z.exe`) yayımlandıysa GitHub **Releases** sayfasından indirin ya da kendiniz üretin (`npm run dist`, aşağıda). Dosyayı çalıştırın.
2. Kurulum klasörünü seçin ve **Kur**'a tıklayın. Masaüstüne ve Başlat menüsüne kısayol eklenir.
3. Windows "bilinmeyen yayımcı" uyarısı verirse **Ek bilgi → Yine de çalıştır** deyin. Program dijital imzalı olmadığı için bu uyarı normaldir.

Programı başka bir bilgisayara kurmak için aynı kurulum dosyasını orada da çalıştırmanız yeterlidir.

## İlk açılışta yapılacaklar

1. **Ayarlar → İşletme**: telefon, Instagram ve adres. Adres kargo etiketinde gönderen olarak çıkar.
2. **Ayarlar → Maliyet**: elektrik birim fiyatı, saatlik işçilik ücreti ve makine saatlik maliyeti. Makine maliyeti için **Hesapla** düğmesine yazıcının alış fiyatını ve tahmini ömrünü girebilirsiniz.
3. **Filament ve stok → Yeni filament**: her makara için malzeme (PLA+, PETG…), marka, özellik (Mat, Silk, Parlak…; boş bırakılabilir), renk adı ve rengi, kg fiyatı ve mevcut gram.
4. **Ürünler → Yeni ürün**: ad, satış fiyatı, filament, gramaj ve baskı süresi. Maliyet, kâr marjı ve önerilen fiyat sağda anında hesaplanır.
   Filament seçimi: önce **Filament türü** (ör. PLA+ seçince bütün PLA+'lar listelenir), isterseniz **Marka** ve **Özellik** ile daraltın, sonra **Renk** kutucuklarından birine tıklayın. Her kutucukta renk, marka/özellik ve kalan stok görünür. Yalnızca stokta olan filamentler listelenir; ürüne daha önce bağlanmış bir filament bitmişse "stokta yok" olarak görünmeye devam eder. Seçili renge tekrar tıklamak seçimi kaldırır.
5. **Yeni sipariş**: ürün kartına tıklayın, alıcıyı yazın, varsa kaporayı girin ve **Siparişi oluştur** deyin.

## Günlük kullanım

| İş | Nerede |
|---|---|
| Sipariş almak | **Yeni sipariş** (Ctrl+N). Ürüne tıklayınca sepete eklenir; fiyat, indirim ve not satırda değiştirilebilir. Katalogda olmayan işler için **Katalog dışı ürün**. |
| Kayıtlı müşteri | Telefonu yazınca program müşteriyi tanır ve bilgileri doldurmayı önerir. **Kayıtlı müşteri seç** ile listeden de seçebilirsiniz. |
| Durum değiştirmek | Sipariş detayında üstteki durum düğmeleri veya Siparişler'de **Pano** görünümünde kartı sürükleyip bırakma. Her değişiklik tarih ve saatiyle zaman çizelgesine yazılır. |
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
3. **Üretim → Üretim hattı**: soldaki bekleyen ürünü bir yazıcıya sürükleyin ya da **Ata**'ya basın; adet bölünebilir. İş kartında **Başlat**, **Bitir** (gerçek gram/süre), **Fire**, **Böl**, **Taşı**, ↑/↓ sıra, × sıradan çıkar.
4. **Elle iş ekle**: siparişe bağlı olmayan stok veya deneme baskısı.
5. Yazıcı başlığına tıklayınca o yazıcının şu anki işi, sırası ve geçmişi açılır.
Bitir, siparişe "Üretildi" yazar ve filamenti stoktan bir kez düşer. Ürün yazıcıya sığmıyorsa kartta kırmızı uyarı çıkar (engellemez).

### Yanlış kaydı silme
Filament, müşteri, sipariş, ürün, yazıcı ve katalog modelinin penceresinde **Kalıcı sil** vardır. Kayıt hiç kullanılmadıysa onaydan sonra silinir; silmeden önce otomatik yedek alınır. Kullanıldıysa (sipariş, ödeme, stok hareketi, üretim) program silmez, nedenini ve yerine yapılabilecek işlemi (Pasife al, İptal + Arşivle) gösterir. Finans kayıtları silinmez, **İptal** edilir.

### Yazıcı gücü
Yazıcılarım'da her yazıcıya **Ortalama güç (W)** girin (baskı sırasındaki ortalama çekiş). Ürün formunda **Yazıcı** seçince "Yazıcı gücü" kendiliğinden dolar.

### STL dosyasından otomatik hesap

Ürün formunda **3D model (STL)** kutusuna STL dosyasını sürükleyin veya **STL seç**'e tıklayın. Program modeli okur ve şunları hesaplar:

- **Ölçüler**: genişlik × derinlik × yükseklik (mm).
- **Ürün ağırlığı**: modelin hacmi ve yüzeyinden; duvar, üst/alt katman ve dolgu oranı hesaba katılır. Filamentin malzemesine göre yoğunluk kullanılır (PLA 1,24, PETG 1,27, ABS 1,04 g/cm³…).
- **Destek**: aşağı bakan, 45°'den yatık yüzeyler bulunur. Altlarında model varsa oraya, yoksa tablaya kadar destek hesaplanır. Önizlemede bu yüzeyler kırmızı görünür.
- **Baskı süresi**: basılacak malzeme miktarından ve katman sayısından.
- **Ürün görseli**: modelin görüntüsü oluşturulup ürün görseli yapılır.

**3MF dosyaları:** STL'nin yanında `.3mf` dosyası da eklenebilir (Bambu Studio, Orca, PrusaSlicer, Cura, Fusion 360 çıktıları). 3MF'teki bütün nesneler plakadaki yerleşimleriyle tek parça olarak okunur; aynı nesne plakada birden çok kez varsa her biri sayılır. Dosya olduğu gibi saklanır ve **3MF indir** ile geri alınabilir. Dilimleyici ayarları (dolgu, hız vb.) 3MF'ten okunmaz; hesap Ayarlar → Maliyet → STL analizi değerleriyle yapılır.

**STEP dosyaları:** `.step` / `.stp` (SolidWorks, Fusion 360, Inventor, CATIA, FreeCAD vb. CAD çıktıları) da eklenebilir. STEP katı modeli OpenCascade (occt-import-js) ile üçgenlere çevrilir; birim (mm, cm, inç) otomatik milimetreye dönüştürülür. Okuma arka planda yapılır, program donmaz; çok büyük montajlarda ilk okuma bir dakikayı bulabilir, sonraki açılışlar kayıtlı ağ sayesinde hızlıdır. Dosya olduğu gibi saklanır ve **STEP indir** ile geri alınabilir. İçinde katı model bulunmayan (yalnızca dış dosyalara başvuran) montaj STEP'leri okunamaz; parçaları ayrı ayrı ekleyin.

**Montaj ürünleri (birden çok parça):** Parçaları ayrı ürün olarak açmanıza gerek yok. STL seçerken birden çok dosyayı birlikte seçin (veya hepsini birlikte sürükleyin) ya da sonradan **Parça ekle (STL)** ile tek tek ekleyin. Her parçanın **Adet** kutusu vardır (ör. 4 ayak). Ürünün ağırlığı, desteği ve baskı süresi bütün parçaların adetle çarpılmış toplamıdır; ölçüler en büyük parçadan alınır (yazıcıya sığma kontrolü için). Parça ekleyince, çıkarınca veya adedini değiştirince STL'den gelen alanlar kendiliğinden güncellenir; elle değiştirdiğiniz alanlara (Manuel) dokunulmaz. Filamenti değiştirdiyseniz **Tümünü yeniden hesapla** ile bütün parçaları yeni malzemeye göre hesaplatın. Her parçanın yönü **Yeniden hesapla**, dosyası **STL indir** ile ayrı ayrı yönetilir.

Açılan pencerede modeli fareyle döndürebilir, **baskı yönünü** değiştirebilirsiniz (destek ihtiyacı yöne göre değişir). Hangi değerlerin ürüne aktarılacağını işaretleyip **Ürüne aktar** deyin. Aktarılan alanların yanında **STL**, sonradan elle değiştirdiklerinizin yanında **Manuel** yazar. STL yüklemeden her şeyi elle girmeye devam edebilirsiniz.

Bu değerler **tahmindir**; dilimleyici (Cura, Bambu Studio, PrusaSlicer, Orca) yerine geçmez. Doğruluğu artırmak için:

1. **Ayarlar → Maliyet → STL analizi** bölümüne dilimleyicinizdeki katman yüksekliği, dolgu, duvar sayısını yazın. "Ortalama baskı akışı" yazıcınızın hızını temsil eder (hızlı yazıcılarda 12–20, klasiklerde 5–8 mm³/s).
2. Bir ürünü dilimleyicide dilimleyin, STL penceresinde **Dilimleyici sonucuyla kalibre et**'e tıklayıp dilimleyicinin verdiği gramı ve süreyi girin. Program bundan sonraki tüm tahminlerini bu orana göre düzeltir.

STL dosyaları veri klasöründeki `modeller` klasöründe saklanır ve yedeklere eklenir.

### Çok renkli / çok malzemeli ürünler
Tek baskıda birden çok renk çıkan ürünler (ör. kahve, beyaz ve sarıdan oluşan bir takım) tek ürün olarak girilir. Ürün formunda **Üretim bilgileri → Ek renkler ve destek malzemesi** bölümünden **Renk / malzeme ekle** ile her ek renk için filamenti ve gramını girin. Farklı malzemeden destek (ör. PVA) için satırın türünü **Destek malzemesi** yapın.

- **Ürün ağırlığı** bütün renklerin toplamıdır; yukarıda seçilen **ana filament** kalan gramı alır (ağırlık − ek renkler + destek − destek malzemesi + purge). Formdaki özet satırı bu dağılımı gösterir.
- Maliyet her filamentin kendi kilogram fiyatıyla hesaplanır ve maliyet kutusunda renk renk listelenir.
- Sipariş verildiğinde dağılım siparişe kaydedilir; rezerv stok, "Üretildi", üretim hattında "Bitir" ve fire kayıtları her filamentten kendi payı kadar düşer.
- Üretim hattı kartında tek filament yerine renkler ve destek malzemesi yazar.

### Otomatik sipariş durumu ve stok kodu
- Üretim hattına atanan sipariş **Üretim sırasında**, baskısı başlayan sipariş **Baskıda** durumuna geçer. Bütün ürünlerinin üretimi bitince (hatta "Bitir" veya siparişte "Üretildi") sipariş **Üretim tamamlandı** olur ve Üretim panosunda bu sütuna taşınır. Elle seçilmiş ileri durumlara ve "Beklemede"ye dokunulmaz; her otomatik değişiklik zaman çizelgesinde "(otomatik)" notuyla görünür.
- Yeni ürünün **Stok kodu (SKU)** otomatik dolar. Mevcut kodlarınız sayıysa (00001, 00002…) sıradaki numara verilir; değilse kategori adının ilk üç harfi + sıra no (ör. ANA-0001). İsterseniz değiştirebilirsiniz; aynı kod iki üründe kullanılamaz.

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
### Dilimlenmiş dosyadan doldurma (G-code, isteğe bağlı)
Ürün formu → Üretim bilgileri → **Dilimlenmiş dosyadan doldur (G-code)**. Dilimleyiciden (Anycubic Slicer Next, OrcaSlicer, Bambu Studio, PrusaSlicer, Cura) aldığınız **.gcode** veya **.gcode.3mf** dosyasını seçin. Dilimleyicinin kesin baskı süresi, her filamentin gramı, rengi / türü, destek filamenti, tabladaki adet ve önizleme resmi okunur. Her filament stoktaki en yakın filamente eşlenir (tür + renk); rolünü (ana / ek renk / destek) kontrol edip **Ürüne aktar** deyin. Süre ve gramlar tabladaki adede bölünerek ürün başına yazılır. Kullanmak zorunlu değildir; değerleri elle girmeye devam edebilirsiniz.

### Ürün görselleri siparişlerde ve üretim hattında
Sipariş listesinde, sipariş panosunda ve sipariş ayrıntısında siparişteki ürünlerin görselleri küçük resim olarak görünür (fazlası "+N"). Üretim hattında bekleyen ürün ve yazıcı sırasındaki iş kartlarında ürün görseli vardır. Görseli olmayan ya da dosyası bulunamayan üründe boş kutu simgesi çıkar.

### Yazıcı gücü (W) ve filament seçimi
Yazıcı kataloğundaki her modelin **Güç W** değeri, baskı sırasındaki **ortalama** çekiştir (adaptörün en yüksek değeri değil). Değerin üretici ortalaması mı, bağımsız ölçüm mü yoksa tahmin mi olduğu ve kaynağı **Not** sütununda yazar. Katalogdan eklenen yazıcı bu gücü alır; kendi girdiğiniz değerler değişmez. Stok hareketi ve elle iş ekleme pencerelerinde filament tür · marka · renk ve stokla listelenir; seçilen filamentin rengi altında görünür.

### Rakamlar ne anlatıyor?

- **Ciro**: sipariş tutarları (sipariş tarihine göre). İptal ve iade edilen siparişler dahil değildir.
- **Tahsilat**: gerçekten elinize geçen para. 1.000 ₺'lik siparişe 400 ₺ kapora alındıysa ciro 1.000 ₺, tahsilat 400 ₺, bekleyen alacak 600 ₺ olur.
- **Brüt kâr**: ciro − ürünlerin sipariş anındaki tahmini maliyeti − kargoya ödenen tutar.
- **Vergi öncesi işletme kârı**: brüt kâr + diğer gelirler − giderler − gerçekleşen fire.
- Filament, ambalaj ve makine alımları nakit çıkışıdır ama kâra gider olarak yazılmaz. Tüketilen malzeme zaten ürün maliyetinde, makine ise saatlik amortismanda olduğu için iki kez sayılmaz. Bu kategori listesi Ayarlar → Listeler'den değiştirilebilir.
- **Kâr marjı** satış fiyatı üzerinden hesaplanır. 100 ₺ maliyete %30 eklemek (130 ₺) ile %30 marj (142,86 ₺) aynı şey değildir.
- Ürün fiyatı veya filament fiyatı sonradan değişse bile eski siparişlerin fiyatı ve maliyeti değişmez.

Program işletme içi takip içindir. Resmî muhasebe yerine geçmez; ürettiği belgeler fatura değildir.

## Birden fazla bilgisayarda kullanım

Ayarlar → **Veri ve yedekleme → Veri klasörünü değiştir** ile verileri OneDrive veya Google Drive içindeki bir klasöre taşıyın. Diğer bilgisayarda programı kurup aynı klasörü seçin ve **O klasördeki verileri kullan** deyin.

- Aynı anda iki bilgisayarda kayıt yapmayın. Program, veriler başka bir bilgisayarda açıkken açılışta uyarır.
- Bir bilgisayarda yapılan değişiklik, bulut senkronizasyonu tamamlandıktan sonra diğer bilgisayarda pencereye tıklandığında otomatik yüklenir.

## Yedekleme

- Program her gün ilk açılışta **otomatik yedek** alır ve son 30 günü saklar.
- **Ayarlar → Veri ve yedekleme → Şimdi yedekle** ile istediğiniz an yedek alabilirsiniz.
- Her yedek, alındıktan sonra açılıp sipariş sayısı canlı veriyle karşılaştırılarak doğrulanır. Sonuç yedekleme geçmişinde görünür.
- Yedekleri harici diske almak için **Yedek klasörü seç**.
- **Yedekten geri yükle**: bir `lume-…` klasörü seçin. Program önce mevcut verinin güvenlik yedeğini alır, sonra geri yükler.

Varsayılan veri klasörü: `Belgeler\Katman Veri` (veritabanı `lume.db`, görseller `gorseller\`, STL dosyaları `modeller\`, yedekler `yedekler\`).

Programın yeni bir sürümü veritabanı yapısını güncellediğinde, güncellemeden önce eski verinin yedeği otomatik alınır (`lume-…-surum-1-guncelleme-oncesi`). STL dosyaları yedek klasöründeki ortak `modeller-arsivi` klasörüne bir kez kopyalanır; her yedekte tekrar kopyalanmaz.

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
- `npm run dist` Windows kurulum dosyasını `dist\` klasörüne üretir.
- Örnek veritabanı: `node scripts/seed-demo.js <boş-klasör>`. Gerçek veriye dokunmaz. Programı bu veriyle açmak için:

```powershell
$env:LUME_DATA_DIR = "C:\ornek-klasor"; npm start
```

Teknik ayrıntılar için [TEKNIK.md](TEKNIK.md), yapılanlar ve eksikler için [PROGRESS.md](PROGRESS.md).

## STL dosyasını geri indirme
Ürün formundaki 3D model kutusunda **STL indir** düğmesi, ürüne yüklediğiniz STL'yi orijinal adıyla istediğiniz klasöre kaydeder. Programdaki kopya silinmez. Dosya programın `modeller` klasöründe yoksa yedekteki `modeller-arsivi` klasöründen alınır; ikisinde de yoksa program bunu açıkça söyler.

## Deneme modu
`DENEME-BASLAT.cmd` programı örnek verilerle, gerçek verilerinizden tamamen ayrı bir klasörde açar (ekranda kırmızı "DENEME MODU" yazısı görünür). `DENEME-SIFIRLA.cmd` deneme verilerini ilk haline döndürür.
