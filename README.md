# Katman

**Türkçe** · [English](README.en.md)

3D baskı işletmesi için sipariş, üretim, stok ve finans takip programı. Windows masaüstü uygulamasıdır, internet gerektirmez. Veriler sizin bilgisayarınızda (veya seçtiğiniz bulut klasöründe) durur; bu depoda hiçbir gerçek müşteri, sipariş veya maliyet verisi yoktur.

Lisans: [MIT](LICENSE) · Katkı: [CONTRIBUTING.md](CONTRIBUTING.md)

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
| Durum değiştirmek | Sipariş detayında üstteki durum düğmeleri veya **Üretim panosu**'nda kartı sürükleyip bırakma. Her değişiklik tarih ve saatiyle zaman çizelgesine yazılır. |
| Üretim kaydı | Sipariş detayında **Üretildi**. Kısmi üretim desteklenir (5 adetten 3'ü gibi). Gerçek gramı girerseniz filament stoğundan o kadar düşer. |
| Başarısız baskı | Sipariş detayında **Fire**. Harcanan filament stoktan düşer ve siparişin gerçek maliyetine eklenir. |
| Kargo | Durumu **Kargoya verildi** yapınca firma, takip numarası ve kargoya ödediğiniz tutar sorulur. **Kargo etiketi** 10×15 cm yazdırılır. |
| Ödeme | Sipariş detayında **Tahsilat ekle**. Bir siparişe birden fazla ödeme (kapora + kalan) girilebilir. İptalde parayı geri verirseniz **Para iadesi**. |
| Gider | **Finans → Gider** (reklam, elektrik, kira…). Hesaplar arası para aktarımı için **Transfer**. |
| Rapor | **Raporlar**: rapor türü ve tarih aralığı seçip **Excel**, **PDF** veya **CSV**. |
| Arama | Üstteki arama kutusu (Ctrl+K): sipariş no, isim, telefon, @instagram, ürün, takip no. |

### Üretim hattı (yazıcılar)
1. **Üretim → Yazıcı kataloğu**: hazır 52 model. Bilinmeyen değerler boş durur. **Model ekle** ile kendi modelinizi, **CSV'den içe aktar** ile yeni bir listeyi ekleyebilirsiniz (var olan modellerin üzerine yazılmaz).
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

**Montaj ürünleri (birden çok parça):** Parçaları ayrı ürün olarak açmanıza gerek yok. STL seçerken birden çok dosyayı birlikte seçin (veya hepsini birlikte sürükleyin) ya da sonradan **Parça ekle (STL)** ile tek tek ekleyin. Her parçanın **Adet** kutusu vardır (ör. 4 ayak). Ürünün ağırlığı, desteği ve baskı süresi bütün parçaların adetle çarpılmış toplamıdır; ölçüler en büyük parçadan alınır (yazıcıya sığma kontrolü için). Parça ekleyince, çıkarınca veya adedini değiştirince STL'den gelen alanlar kendiliğinden güncellenir; elle değiştirdiğiniz alanlara (Manuel) dokunulmaz. Filamenti değiştirdiyseniz **Tümünü yeniden hesapla** ile bütün parçaları yeni malzemeye göre hesaplatın. Her parçanın yönü **Yeniden hesapla**, dosyası **STL indir** ile ayrı ayrı yönetilir.

Açılan pencerede modeli fareyle döndürebilir, **baskı yönünü** değiştirebilirsiniz (destek ihtiyacı yöne göre değişir). Hangi değerlerin ürüne aktarılacağını işaretleyip **Ürüne aktar** deyin. Aktarılan alanların yanında **STL**, sonradan elle değiştirdiklerinizin yanında **Manuel** yazar. STL yüklemeden her şeyi elle girmeye devam edebilirsiniz.

Bu değerler **tahmindir**; dilimleyici (Cura, Bambu Studio, PrusaSlicer, Orca) yerine geçmez. Doğruluğu artırmak için:

1. **Ayarlar → Maliyet → STL analizi** bölümüne dilimleyicinizdeki katman yüksekliği, dolgu, duvar sayısını yazın. "Ortalama baskı akışı" yazıcınızın hızını temsil eder (hızlı yazıcılarda 12–20, klasiklerde 5–8 mm³/s).
2. Bir ürünü dilimleyicide dilimleyin, STL penceresinde **Dilimleyici sonucuyla kalibre et**'e tıklayıp dilimleyicinin verdiği gramı ve süreyi girin. Program bundan sonraki tüm tahminlerini bu orana göre düzeltir.

STL dosyaları veri klasöründeki `modeller` klasöründe saklanır ve yedeklere eklenir.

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
