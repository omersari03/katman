# Katman (Lumé Studio Sipariş) — Baskı Danışmanı Proje Analizi

Dec 10, 2026 · @FILAX

## Kapsam

Katman'ın ölçen ve hesaplayan kısmı hazır; eksik olan, "bu modeli nasıl basmalıyım?" sorusunu cevaplayan öneri beyni. Bu analiz, programa bir Baskı Danışmanı eklemek için yapıldı.

İncelenenler: README, PROGRESS.md ve STL analiz kodu (`src/main/stl.js`) baştan sona okundu. Maliyet (`cost.js`), G-code okuyucu (`gcode.js`) ve yazıcı kataloğu (`yazici-katalogu.csv`) kısmen incelendi. Büyük arayüz dosyaları okunmadı.

Proje klasörü: `C:\Users\omers\OneDrive\Masaüstü\CLAUDE\PROGRAMLAR\3D YAZICI İŞLETME SİPARİŞ ÜRETİM TAKİP`

## Programda zaten olanlar

Programın adı artık Katman (sizdeki kurulum Lumé Studio Sipariş markalı). Sürüm 0.14.0, Windows için Electron programı, MIT lisanslı; 92 otomatik testin tamamı geçiyor.

Baskı danışmanı için hazır olan parçalar:

- **STL, 3MF ve STEP okuma.**
- **STL'den otomatik hesap:** ölçüler, hacim, ağırlık (malzeme yoğunluğuna göre), 45° kuralıyla destek, baskı süresi, katman sayısı. Açık model, ters yüzey ve yanlış birim uyarıları var.
- **Elle yön seçimi:** 6 sabit yön; destek hesabı seçilen yöne göre değişiyor.
- **Dilimleyici dosyasından okuma:** Anycubic Slicer Next'in G-code ve .gcode.3mf dosyasından gerçek süre, gram, renkler, katman, dolgu ve nozzle bilgisi.
- **Kalibrasyon:** dilimleyici sonucu girilince sonraki tahminler düzeltiliyor.
- **Diğer altyapı:** maliyet motoru (filament, elektrik, makine, işçilik, fire payı), filament stoğu, üretim hattı, tabla, fire kaydı ve yazıcı kataloğu. Katalogda Kobra S1 Combo'nun ölçüleri, en yüksek sıcaklıkları ve gücü kayıtlı.

## Gerçek eksikler

Dokuz eksik var; en önemlisi ayar önerisinin hiç olmaması.

| # | Eksik | Bugünkü durum |
| --- | --- | --- |
| 1 | Ayar önerisi yok | STL hesabı her ürün için aynı sabit ayarları kullanıyor (Ayarlar → STL analizi). "Destek gerekli" diyor ama "şu ayarlarla bas" demiyor. |
| 2 | Bazı geometri analizleri yok | İnce duvar, köprü, küçük taban ve devrilme riski, ince detay (katman kalınlığı için) ve ilk katman temas alanı (brim kararı için) ölçülmüyor. |
| 3 | Otomatik yön önerisi yok | Notlarda da yazıyor: "Model otomatik yatırılmaz; yön elle seçilir." |
| 4 | Ağaç destek hesaplanmıyor | Yalnızca normal destek varsayılıyor; destek gramı fazla çıkabilir. |
| 5 | Dilimleme elle yapılıyor | G-code okuma var, ama dilimlemeyi kullanıcı yapıp dosyayı veriyor. |
| 6 | Kalibrasyon tek genel katsayı | Yazıcıya ve filamente göre ayrı düzeltme yok; PETG ile PLA aynı katsayıyı kullanıyor. |
| 7 | Filament kartında baskı bilgisi yok | Malzeme, marka, renk ve fiyat var; nozzle ve tabla sıcaklığı, fan, akış ve basınç kalibrasyonu yok. |
| 8 | Fire nedeni ile ayar arasında bağ yok | Fire nedenleri kaydediliyor ama o baskının ayarları kayıtlı değil; program hatalardan öğrenemiyor. |
| 9 | Ürünün baskı reçetesi yok | Onaylı ayarlar ve 3MF dosyası düzenli saklanmıyor. |

**Python gerekmiyor.** Program JavaScript ile yazılmış; yeni analizler mevcut STL koduna aynı dilde eklenir, ek kurulum gerekmez.

**Lisans:** Program MIT lisanslı. OrcaSlicer ailesi ve JusPrin AGPL lisanslı; onların kodu alınırsa programın lisansı değişmek zorunda kalır. Anycubic Slicer Next'i ayrı program olarak arka planda çalıştırmak sorun değil. Anycubic Slicer MCP'nin lisansı henüz görülmedi; yalnızca örnek olarak incelenecek.

## Geliştirme fikirleri

En yüksek değer, STL analiz penceresine eklenecek Baskı Danışmanı panelinde. Fikirler değer/emek oranına göre sıralı:

1. **Baskı Danışmanı paneli:** STL analiz penceresinde yeni sekme; risk raporu, ayar önerileri, her ayarın gerekçesi ve güven seviyesi (yüksek/orta/düşük).
2. **Otomatik yön önerisi:** Döndürme ve destek kodu zaten var. Yönleri puanlayıp en iyisini önermek az emekle büyük fayda sağlar.
3. **Program içinde bilgi bankası:** Kurallar kaynaklarıyla ayrı bir dosyada durur; GitHub kullanıcıları da kural ekleyebilir.
4. **Yazıcı ve filament bazında kalibrasyon:** Örneğin "Kobra S1 + PETG" için ayrı düzeltme katsayısı.
5. **Filament baskı kartı:** Üreticinin önerdiği sıcaklıklar ve test edilen değerler; FILAX filamentleri için de altyapı.
6. **Baskı reçetesi:** Onaylı ayarlar ve 3MF dosyası ürüne bağlanır; üretim hattı iş kartında "bu ayarlarla bas" yazar.
7. **Öğrenen fire sistemi:** Örneğin "Bu ürün 3 kez çekme yaptı, brim ekle" önerisi.
8. **Anycubic ile otomatik dilimleme (deneysel):** Mevcut G-code okuyucu aynen kullanılır, yalnızca dilimleme otomatikleşir. Arka plan modu resmi olarak belgelenmediği için sona bırakıldı.
9. **Tabla doldurma:** Tabla ölçüsü katalogda var; plakaya kaç adet sığdığı ve adet başı süre hesaplanır.

## Yol haritası

Altı aşama var; ilk aşama bilgi bankası, sonrakiler Claude Code görevleri.

| Aşama | İş | Kim yapar |
| --- | --- | --- |
| 1 | Bilgi bankası araştırması ve dokümanı | Claude araştırır, Ömer kontrol eder |
| 2 | Yeni geometri analizleri ve otomatik yön — tamamlandı (0.15.0, düzeltme 0.15.1) | Claude Code |
| 3 | Danışman paneli (öneri + gerekçe + güven) — tamamlandı (0.16.0, düzeltmeler 0.16.1–0.16.2) | Claude Code |
| 4 | Filament kartı, yazıcı/filament kalibrasyonu, baskı reçetesi | Claude Code |
| 5 | Fire ile ayar bağı (öğrenme) | Claude Code |
| 6 | Anycubic otomatik dilimleme, tabla doldurma | Claude Code |

Aşama 2'den itibaren her aşama için Claude Code'a yapıştırılacak tek bir görev metni hazırlanır. Her görevin sonunda testler çalışır ve deneme modunda kontrol edilir; gerçek verilere dokunulmaz.

## Başlangıç: Aşama 1

İlk iş bilgi bankası dokümanı. Kaynaklar:

- OrcaSlicer, Prusa ve Anycubic belgeleri,
- filament üreticilerinin teknik föyleri,
- açık kaynak projelerin kuralları.

Her kural **ölçüm → eşik → ayar → gerekçe → kaynak** biçiminde yazılır. Örnek: "Taban alanı / yükseklik oranı X'in altındaysa 5 mm brim, çünkü devrilme riski var." Doküman Kobra S1 Combo'ya ve programın mevcut ölçümlerine göre düzenlenir.

- [x] Yol haritasının onaylanması
- [ ] Bilgi bankası araştırması ve dokümanı
- [ ] Kuralların üretim tecrübesiyle kontrolü
