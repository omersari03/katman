# 3D Baskı Bilgi Bankası

Dec 10, 2026 · @FILAX

## Kural biçimi

Bilgi bankası tek bir yazıcıya veya filament markasına bağlı değildir. Danışman, seçilen yazıcının üreticisinin resmi profilinden ve seçilen filamentin üretici değerlerinden başlar; yalnızca modelin gerektirdiği ayarları değiştirir. Hız, ivme ve sıcaklık gibi üreticinin ayarladığı değerlere güçlü bir sebep olmadan dokunmaz.

Her kural beş parçadan oluşur: **ölçüm → eşik → ayar → gerekçe → kaynak**. Her kuralın bir güven seviyesi vardır:

| Güven | Anlamı |
| --- | --- |
| Yüksek | Üretici belgesi veya geometrik kesinlik; doğrudan uygulanır |
| Orta | Yaygın kabul gören uygulama; öneri olarak gösterilir |
| Düşük | Başlangıç tahmini; ilk baskı sonrası doğrulanmalı |

Eşikler başlangıç değeridir. Baskı sonuçları kaydedildikçe Katman bunları yazıcı ve filament bazında düzeltecek (Aşama 5).

## Yazıcı örneği: Anycubic Kobra S1 Combo (şu an kullanılan)

Kobra S1 Combo, 250 mm küp hacimli, kapalı kasalı CoreXY bir yazıcıdır. Anycubic'in önerdiği çalışma noktası 300 mm/s hız ve 10.000 mm/s² ivmedir. Danışman bu sınırları aşan bir ayar önermez.

| Özellik | Değer | Danışman için anlamı |
| --- | --- | --- |
| Baskı hacmi | 250 × 250 × 250 mm | Sığma kontrolü ve tabla doldurma sınırı |
| Hız | Önerilen 300 mm/s, en çok 600 mm/s | Varsayılan profil 300 mm/s'nin üstüne çıkmaz |
| İvme | Önerilen 10.000 mm/s², en çok 20.000 mm/s² | Uzun ve ince parçalarda düşürülmesi önerilebilir |
| Nozzle | En çok 320 °C; standart 0,4 mm (0,6 / 0,8 mm takılabilir) | Sıcaklık önerisinin üst sınırı; çizgi genişliği nozzle'a göre |
| Tabla | En çok 120 °C, PEI kaplı yaylı çelik | ABS/ASA için yeterli |
| Yapı | CoreXY, direkt besleme ekstrüder, kapalı kasa | Kapalı kasa ABS/ASA'da çekmeyi azaltır; PLA'da kapak/kasa sıcaklığına dikkat |
| Seviye | LeviQ 3.0 otomatik seviye, Z-offset | İlk katman ayarı yazıcıya bırakılır |
| Desteklenen filament | PLA, PETG, TPU, ABS, ASA | Bu liste dışı malzemelerde danışman uyarır |
| Kalibrasyon | Basınç (pressure advance) ve akış kalibrasyonu var | Filament kartına kalibrasyon değerleri yazılabilir |

**ACE Pro (çok renk ve kurutma):** Kobra S1 Combo ile gelen ACE Pro 4 renk (iki ünite ile 8 renk) basar ve en çok 55 °C'de kurutur. **TPU 95A, ACE Pro ile uyumlu değildir**; TPU dışarıdan beslenmelidir. Yeni ACE 2 Pro 65 °C'ye kadar kurutur ve Kobra S1 ile uyumludur, ama iki ACE sürümü birlikte kullanılamaz.

**Kural:** Model TPU ve renk sayısı > 1 ise danışman "TPU ACE Pro'dan beslenemez" uyarısı verir (güven: yüksek, kaynak: Anycubic).

## Global yazıcı markaları

Danışman yazıcı markasından bağımsız çalışır: yazıcının sınırlarını Katman'ın 52 modelli yazıcı kataloğundan (baskı alanı, kasa, en yüksek nozzle/tabla sıcaklığı, güç) alır. Marka yalnızca üç şeyi değiştirir: temel profil, dilimleyici ve çok renk biriminin kısıtları.

Pazar: 2025'te giriş seviyesi yazıcılarda Bambu Lab %37 payla ilk sıraya geçti; Creality, Elegoo ve Anycubic onu izliyor. Bu dört marka 2026'nın bir çeyreğinde giriş seviyesi sevkiyatın %88'ini yaptı.

| Marka | Dilimleyici (aile) | Çok renk birimi | Danışman için önemli kısıt |
| --- | --- | --- | --- |
| Bambu Lab | Bambu Studio (PrusaSlicer → Bambu ailesi) | AMS, AMS lite, AMS 2 Pro, AMS HT | AMS lite yumuşak TPU'yu (95A ve altı) beslemez; 77D/55D ve üstü beslenebilir. Bambu'nun kendi TPU 95A HF'si AMS uyumsuzdur; dış makaradan beslenir. Karton makarada adaptör önerilir. |
| Creality | Creality Print 6+ (OrcaSlicer kopyası) | CFS, CFS-C, CFS Lite, CFS 2 | CFS: tüm TPU'lar ve nem çekip yumuşamış PVA/BVOH desteklenmez. CFS 2: 85 °C kurutma nedeniyle karton makara desteklenmez. CFS Lite yalnız 64D ve üstü TPU. |
| Anycubic | Anycubic Slicer Next (OrcaSlicer kopyası) | ACE Pro, ACE 2 Pro | ACE Pro TPU 95A beslemez (bkz. yazıcı örneği). |
| Elegoo | ElegooSlicer (OrcaSlicer kopyası) | CANVAS | Kısıtları henüz doğrulanmadı. |
| Prusa | PrusaSlicer | MMU3, INDX (takım değiştirici) | MMU3 TPU'yu resmi olarak desteklemez; TPU MMU atlanıp doğrudan beslenir. |
| Snapmaker | Snapmaker Orca | U1: 4 kafalı takım değiştirici | Her renk ayrı kafada; TPU çok malzemeli baskıda kullanılabilir, her renk ayrı nozzle'da olduğu için tek nozzle'lı sistemlere göre daha az purge beklenir (tasarım gereği; ölçülmedi). |
| QIDI | QIDI Studio (Bambu Studio kopyası) | QIDI Box | Kısıtları henüz doğrulanmadı. |
| Flashforge | Orca-Flashforge (OrcaSlicer kopyası) | Marka birimi | Kısıtları henüz doğrulanmadı. |

**Yazıcıdan bağımsız kurallar:**

| Kod | Kural | Güven |
| --- | --- | --- |
| Y1 | Temel profil her zaman seçilen yazıcının üreticisinin resmi profilidir; danışman yalnız farkı önerir. | Yüksek |
| Y2 | Malzeme TPU ise ve baskı çok renkliyse: birimin TPU sertlik sınırı kontrol edilir; sınır bilinmiyorsa "TPU'yu dış makaradan besle" uyarısı verilir. | Yüksek |
| Y3 | Kurutmalı çok renk biriminde karton makara: adaptör veya plastik makara uyarısı. | Orta |
| Y4 | Bambu Studio, OrcaSlicer ve Orca kopyaları (Anycubic, Creality, Elegoo, Flashforge, Snapmaker, QIDI) aynı ayar adlarını kullanır; danışman bunlar için tek bir ayar eşleme tablosu kullanır. PrusaSlicer ve Cura için ayrı eşleme gerekir. | Orta |
| Y5 | Destek açısı dilimleyiciye göre farklı ölçülür (tabladan veya dikeyden). Katman kendi içinde dikeyden saklar, dilimleyiciye yazarken dönüştürür. | Yüksek |
| Y6 | Kapalı kasalı her yazıcıda PLA için T1 (kapak aralığı) kuralı uygulanır; açık kasalı yazıcıda ABS/ASA için M1 (çekme) uyarısı güçlenir. | Orta |

Kaynaklar: [Context verisi (Tom's Hardware)](https://www.tomshardware.com/3d-printing/bambu-lab-overtakes-creality-as-the-worlds-top-selling-budget-3d-printer-brand), [All3DP — giriş seviyesi pazar](https://all3dp.com/4/the-squeezed-middle-are-entry-level-industrial-3d-printers-killing-the-3k-20k-segment/), [SimplyPrint — OrcaSlicer kopyaları](https://simplyprint.io/articles/orcaslicer-forks-compared), [Bambu Lab — AMS lite TPU](https://wiki.bambulab.com/i/1092), [Bambu forum — TPU 95A HF](https://forum.bambulab.com/t/ams-ams-lite-not-compatible/114843), [Bambu Lab — AMS notları](https://wiki.bambulab.com/en/knowledge-sharing/notes-ams), [Creality — CFS uyumluluğu](https://wiki.creality.com/en/cfs/cfs-filament-compatibility), [Creality — CFS 2](https://wiki.creality.com/en/cfs-2/supported-filaments-precautions), [Creality — CFS Lite](https://wiki.creality.com/en/sparkx/cfs-lite/filament-compatibility-guide), [Prusa forum — MMU3'te TPU](https://forum.prusa3d.com/forum/original-prusa-i3-mmu3-hardware-firmware-and-software-help/tpu-on-mmu3), [Snapmaker — U1 ile TPU](https://blog.snapmaker.com/blog/tpu-3d-print-ideas/)

## Global filament markaları

Aynı malzeme markadan markaya belirgin fark gösterir: örneğin PETG için tabla sıcaklığı Polymaker'da 70–80 °C, Overture'da 80–90 °C, Anycubic'te 60–70 °C. Bu yüzden danışman önce makara üzerindeki üretici değerini kullanır; yoksa aşağıdaki tablodan, o da yoksa Malzeme kurallarındaki genel aralıktan gider.

Pazar: Amazon'un ilk büyük markalarından Hatchbox'ın yerini Elegoo, SUNLU ve Overture aldı; eSUN dayanıklılığını koruyor. Bambu Lab kendi filamentiyle pazarın büyük bir kısmını tutuyor; Elegoo ve Creality filamentte hızla büyüdü. Prusament, parti bazında veri yayınlayan üst segment markadır.

| Marka | Ürün | Nozzle (°C) | Tabla (°C) | Not |
| --- | --- | --- | --- | --- |
| Polymaker | PolyLite PETG | 230–260 | 70–80 | Fan %20; direkt beslemede geri çekme 1 mm / 20 mm/s; kurutma 65 °C, 6 sa |
| Polymaker | PolyLite ABS | 245–265 | 90–100 | Kapalı kasa gerekli |
| Polymaker | PolyLite ASA | 240–260 | 75–95 | Kapalı kasa gerekli |
| eSUN | ABS+ | 230–270 | 95–111 | Kapalı kasa gerekli |
| Overture | PETG | 230–250 | 80–90 |  |
| Prusament | PETG | PrusaSlicer varsayılanı 250 | 85 | Prusa'nın PETG için tabla değeri |
| Creality | Hyper PLA | 190–230 | 25–60 | Yüksek hız serisi: 30–600 mm/s, fan %100 |
| Anycubic | PLA / PETG / ABS / ASA | 190–230 / 230–250 / 240–280 / 255–275 | 55–65 / 60–70 / 80–100 / 80–100 | Seriye göre değişir |
| Bambu Lab, SUNLU, Elegoo, Jayo | — | — | — | Değerler Open Filament Database'ten seri bazında alınacak |

**Filament kuralları:**

| Kod | Kural | Güven |
| --- | --- | --- |
| F1 | Öncelik sırası: makara etiketi → marka/seri tablosu → malzeme genel aralığı. Danışman hangi kaynağı kullandığını öneride yazar. | Yüksek |
| F2 | "Hyper / High Speed / HS" serileri ayrı filament sayılır: daha yüksek akış ve fan, daha yüksek hız sınırı. Normal seriyle aynı profil kullanılmaz. | Orta |
| F3 | Marka/seri değişince filament kartı "kalibre edilmemiş" olur (T5) ve ilk baskı sonucu kaydedilene kadar sıcaklık önerisi düşük güvenle gösterilir. | Yüksek |
| F4 | Marka bilgisi (renk, seri, makara) Open Filament Database'ten çekilir; Türk markaları gibi veritabanında olmayanlar elle girilir. | Orta |

Kaynaklar: [3DPrint.com — 2026 filament pazarı, bölüm 1](https://3dprint.com/328704/the-state-of-the-desktop-filament-market-2026-part-1-facehugging-ai/amp/), [bölüm 3](https://3dprint.com/328788/the-state-of-the-desktop-filament-market-2026-part-3-special-hamburger-meat/amp/), [Polymaker — PolyLite PETG](https://www.polymaker.com/store/polylite-petg), [MatterHackers — PolyLite PETG kurutma](https://www.matterhackers.com/store/l/polymaker-polylite-petg-3d-printer-filament/sk/MQN2KWDG), [üretici ayarları derlemesi](https://filamentsettings.pages.dev/), [Prusa — PETG](https://help.prusa3d.com/en/article/petg_2059), [Prusa yardım sayfası yorumu — PrusaSlicer PETG varsayılanı](https://help.prusa3d.com/article/petg_2059?product=xl), [MediaMarkt — Creality Hyper PLA](https://www.mediamarkt.com.tr/tr/product/_creality-hyper-pla-175-mm-1-kg-standart-filament-beyaz-173574174.html), [SimplyPrint — Anycubic filamentleri](https://simplyprint.io/filaments/anycubic), [3DPrinting.com — mühendislik filamentleri](https://3dprinting.com/filament/engineering-filaments/)

## Türk filament üreticileri

Türk markaları global veritabanlarında bulunmadığı için Katman'a elle girilecek. Teknik değerler satıcı sayfalarından alındı ve bazıları birbiriyle çelişiyor; bu yüzden makara etiketi her zaman önceliklidir (F1).

| Marka | Ürün | Nozzle (°C) | Tabla (°C) | Not |
| --- | --- | --- | --- | --- |
| Filamix | Hyper PLA+ | 190–230 | 45–60 | 300–600 mm/s yüksek hız için; baskı hızı 50–600 mm/s; yüksek hızda fan %100; baskı öncesi kurutma önerilir |
| Filamix | PLA+, Hyper PETG, TPU 95A, metalik PLA | — | — | Değerler makara etiketinden girilecek |
| Porima | PLA | 190–230 (bir satıcı) / 205–225 (başka satıcı) | 0–60 / 60–80 | Çelişkili; makara etiketi esas alınmalı |
| Porima | PETG | 230–260 | 70–100 | Endüstriyel nihai ürün için tanıtılıyor |
| Porima | ABS, PLA Wood, granit PLA | — | — | Granit/dolgulu PLA için üretici 0,6 mm nozzle öneriyor (kullanıcı aktarımı) |
| FILAX | Kendi filamentleri | — | — | Üretim testleri bittikçe girilecek; Open Filament Database'e de eklenebilir |

**Diğer yerli markalar:** Zaxe (aynı zamanda yerli yazıcı üreticisi), Filetto, Valment, Elas, R3D, İstanbul Filament ve Microzey. Porima 2017'de kuruldu ve Zaxe'nin filament tedarikçisi olarak anlaşmıştı.

**Kalite hakkında:** Technopat'ta tek bir kullanıcının yaptığı sıralamada Porima ve Elas B grubunda, Filamix C grubunda, Microzey D grubunda yer alıyor. Porima ile ilgili hem olumlu (Bambu yazıcılarda eSUN'a yakın sonuç) hem de çok olumsuz (sürekli tıkanma) tekil yorumlar var. Bunlar bireysel deneyimdir; danışman marka hakkında hüküm vermez, yalnızca sizin kendi baskı sonuçlarınızdan (Aşama 5) marka/seri başarı oranı çıkarır.

**FILAX için fırsat:** FILAX filamentlerinin teknik föyleri (sıcaklık, kurutma, hız sınırı) Open Filament Database'e eklenirse, bu veritabanını kullanan tüm araçlarda FILAX hazır profil olarak görünür. Katman'da da "FILAX → kalibre edilmiş" profiller referans olarak kullanılabilir.

Kaynaklar: [idefix — Filamix Hyper PLA+](https://www.idefix.com/filamix-bej-hyper-pla-filament-175mm-1-kg-p-28778973), [idefix — Filamix ürünleri](https://www.idefix.com/marka/filamix-20017315), [Robotistan — Porima PLA](https://www.robotistan.com/porima-3d-175-mm-pla-filament-sari), [Robotistan — Porima PLA (kahverengi)](https://www.robotistan.com/porima-3d-175-mm-pla-filament-brown), [Robotistan — Porima PETG](https://www.robotistan.com/porima-3d-175mm-petg-naturel), [Webrazzi — Porima](https://webrazzi.com/2018/02/12/porima-3d-filament/), [Technopat — filament sıralaması](https://www.technopat.net/sosyal/mesaj/31199305/), [Technopat — Porima deneyimi](https://www.technopat.net/sosyal/konu/filament-onerisi.3611600/post-27290449), [Technopat — Porima şikayeti](https://www.technopat.net/sosyal/konu/filament-onerisi.3720247/post-27842764), [Technopat — Porima etiketi](https://www.technopat.net/sosyal/etiket/porima)

## Atölyede kullanılan filamentler

Atölyede üç marka kullanılıyor: Filamix, eSUN ve Porima; malzemeler PLA, PETG, TPU, ABS ve ASA. Yazıcı Kobra S1 Combo, çok renk birimi ACE Pro. Bu üç marka Katman'ın filament listesine ilk girilecek markalardır.

| Marka | Seri | Nozzle (°C) | Tabla (°C) | Not |
| --- | --- | --- | --- | --- |
| eSUN | PLA serileri | 190–230 (çoğu seri) | 45–61 | Bazı özel serilerde 270 °C'ye kadar; seri etiketine bakılmalı |
| eSUN | PETG | 230–260 | 75–91 | Kobra S1 Anycubic genel değerinden (60–70) daha sıcak tabla ister |
| eSUN | ABS+ | 230–270 | 95–111 | Fan %0, kapalı kasa, 200 mm/s altı |
| eSUN | ASA+ | 250–280 | 100–110 | Kobra S1 sınırlarının (320 / 120 °C) içinde |
| Filamix | PLA+ | 210–230 | 60 | Makara etiketi (Ömer, 11.12.2026); vazo kanıtı bu filamentle |
| Filamix | Hyper PLA+ | 190–230 | 45–60 | Yüksek hız serisi; fan %100 |
| Filamix | Hyper PETG, TPU 95A | — | — | Makara etiketinden girilecek |
| Porima | PLA | Etikete göre (satıcı bilgisi çelişkili) | Etikete göre | Bkz. Türk filament üreticileri |
| Porima | PETG | 230–260 | 70–100 |  |
| Porima | ABS | — | — | Makara etiketinden girilecek |

**Atölyeye özel kurallar:**

| Kod | Durum | Danışmanın yaptığı | Güven |
| --- | --- | --- | --- |
| A1 | ABS veya ASA'nın kurutulması gerekiyor | "ACE Pro en çok 55 °C'de kurutur; ABS/ASA için 65–80 °C gerekir, ayrı kurutucu kullan" uyarısı | Yüksek |
| A2 | TPU 95A (örneğin Filamix TPU 95A) | ACE Pro'dan beslenmez; dış makaradan beslenir | Yüksek |
| A3 | ABS/ASA baskısından sonra PLA'ya geçiş | Nozzle'ı önce ABS/ASA sıcaklığında temizleme hatırlatması | Orta |
| A4 | Aynı malzemede marka değişimi (örneğin eSUN PETG → Porima PETG) | Tabla ve nozzle sıcaklığını yeni markanın değerine göre güncelle; kalibrasyon etiketi sıfırlanır (F3) | Yüksek |

Kaynaklar: [SimplyPrint — eSUN filamentleri](https://simplyprint.io/filaments/esun-3d), [SimplyPrint — eSUN ABS+](https://simplyprint.io/filaments/esun-3d/abs-plus), [SimplyPrint — eSUN ASA+](https://simplyprint.io/filaments/esun-3d/asa-plus), [MatterHackers — eSUN ABS+](https://www.matterhackers.com/store/l/esun-abs-filament/sk/MHJ4RV7W), [Anycubic — Kobra S1 Combo ve ACE Pro](https://store.anycubic.com/collections/3d-printers/products/kobra-s1-combo), [Flashforge — ABS/ASA kullanım kılavuzu](https://wiki.flashforge.com/resource/pictures/filament/print_defect_and_solution/abs_and_asa_usage_guide-en.pdf)

## Geometri kuralları

Geometri kuralları modelin şeklinden çıkar ve en güvenilir kısımdır. Katman bunların yarısını bugün zaten ölçüyor (sınır kutusu, sarkma, destek); diğerleri Aşama 2'de eklenecek.

| Kod | Ölçüm | Eşik | Ayar | Gerekçe | Güven |
| --- | --- | --- | --- | --- | --- |
| G1 | Sarkma açısı (dikeyden) | > 45° | Destek aç | 45°'de her katman altındakine yaklaşık %50 oturur; temkinli eşik budur; yalnızca malzeme bilinmiyorsa kullanılır (biliniyorsa G2). Yazıcılar ayara göre 45–60° basabilir. | Yüksek |
| G2 | Sarkma açısı + malzeme | PLA/PLA+ 55° (kanıt: Filamix PLA+ vazo), ABS/ASA 45° | Eşiği malzemeye göre ayarla; malzeme biliniyorsa G1'in yerine geçer | PLA iyi soğutmayla daha dik sarkmayı kaldırır; ABS/ASA daha az soğutulduğu için daha düşük eşik ister. | Orta |
| G3 | Sarkma bölgelerinin dağılımı | Çok sayıda küçük, dağınık bölge (figür, hayvan) | Ağaç (organic) destek | Dallar yalnız uçlardan değer; daha az iz ve malzeme. | Orta |
| G4 | Sarkma bölgelerinin şekli | Büyük ve düz alt yüzey (mekanik parça) | Normal (grid) destek | Düz alt yüzeyi daha düzgün taşır. | Orta |
| G5 | Desteksiz yatay açıklık (köprü) | ≤ 5 mm | Destek yok | 5 mm altı köprülerde sarkma çok azdır. | Orta |
| G6 | Desteksiz yatay açıklık | > 5 mm | Destek veya köprü ayarları; mümkünse yön değiştir | Uzun köprüde sarkma ve iz kalır. | Orta |
| G7 | En ince duvar | < nozzle çapı: kırmızı; nozzle çapı – 2 × çizgi genişliği (0,4 nozzle'da 0,4–0,84 mm): sarı | Kırmızı: "basılmayabilir"; sarı: "dilimleyici önizlemesinde kontrol edin" (0.15.1; vazo kanıtı: 0,67 mm sorunsuz basıldı) | İki filament kalınlığından ince duvarlar genelde başarısız olur; tek sıra duvar zayıftır. | Yüksek |
| G8 | Taşıyıcı duvar kalınlığı | < 1,2 mm | Uyarı + duvar sayısını artırmayı değerlendir | Taşıyıcı duvarlar için 1,2–1,5 mm önerilir. | Orta |
| G9 | En küçük dikey detay boyu | < 1 mm detay var | Katman 0,12 mm | İnce katman Z yönündeki detayı korur; XY detayını değiştirmez. | Orta |
| G10 | Model boyu ve detay | Büyük, basit gövde | Katman 0,24–0,28 mm | 0,4 nozzle için güvenli aralık 0,08–0,32 mm; kalın katman süreyi kısaltır. | Yüksek |
| G11 | Taban temas alanı, yükseklik / taban oranı | Taban < 100 mm² veya yükseklik / tabanın kısa kenarı > 3 | Brim 5 mm | Küçük tabanlı uzun parçalar devrilir veya kalkar. Eşik sayıları bizim başlangıç varsayımımızdır. | Düşük |
| G12 | Tabladaki parça sayısı | Çok sayıda küçük parça | Brim 3 mm | Prusa, küçük parçaları birlikte basarken brim önerir. | Orta |
| G13 | Hassas dikey delik | Çapı kritik delik var | Uyarı: "baskıdan sonra matkapla aç" | FDM delik çapında en az hassas yöntemdir. | Orta |

**Yön seçimi (G0):** OrcaSlicer'ın otomatik yön özelliği aday yönleri üretir ve her birini sarkma alanı, tabla teması, destek ara yüzeyi ve kontur karmaşıklığına göre puanlar; en düşük puanı seçer. Katman'ın yön önerisi aynı ölçütleri kullanacak. Dayanım önemliyse yön, yükün katmanları ayırmayacağı şekilde seçilmeli (bkz. Dayanım kuralları).

**Açı birimi tuzağı:** Katman açıyı dikeyden ölçüyor (45°). Bambu Studio ve OrcaSlicer ailesi (Anycubic Slicer Next dahil) destek eşiğini tabladan ölçer; varsayılanı 30°'dir. Ayar önerisi Anycubic'e yazılırken bu dönüşüm doğru yapılmalı.

**Sınırdaki sarkma (G15, güven: Orta):** Yalnız PLA ve PLA+ için geçerlidir (kanıt yalnız Filamix PLA+); PETG, ABS, ASA ve TPU'da uygulanmaz. Malzeme eşiğini aşan sarkmanın tamamı eşik ile 70° arasındaysa, 70°'nin üstü 1 cm²'den azsa, yüzen ada ve büyük düz alt yüzey yoksa danışman "destek gerekli" demez. Bunun yerine "desteksiz denenebilir" der ve destekli seçeneği ikinci seçenek olarak gösterir. Dayanak: Filamix PLA+ ile Kobra S1'de basılan vazoda 45–70° arası ≈ 72 cm² sarkma desteksiz ve sorunsuz basıldı (tek kanıt). Yazıcı + malzeme için sarkma testi yapıldığında test sonucu bu kuralın ve G2'nin yerine geçer.

Kaynaklar: [Prusa — 3D baskı için modelleme](https://help.prusa3d.com/en/article/modeling-with-3d-printing-in-mind_164135/), [UMD — 45° kuralı](https://dozuki.umd.edu/Guide/PrusaSlicer:+Generating+Supports+II/907), [Polymaker — destek yapıları](https://wiki.polymaker.com/the-basics/3d-slicers/support-structures), [PrintPal — ağaç ve normal destek](https://printpal.io/wiki/supports-guide), [Hubs — FDM tasarımı](https://3dhubs.com/knowledge-base/how-design-parts-fdm-3d-printing?action/), [Xometry — FDM rehberi](https://www.xometry.com/blog/fdm-mini-guide), [OrcaSlicer — katman yüksekliği](https://www.orcaslicer.com/wiki/print_settings/quality/quality_settings_layer_height), [Prusa — brim](https://help.prusa3d.com/article/skirt-and-brim_133969), [OrcaSlicer — otomatik yön](https://www.orcaslicer.com/wiki/print_prepare/prepare_auto_orient)

## Dayanım kuralları

Dayanım için ilk adres duvar sayısıdır, doluluk oranı ikinci sıradadır. Danışman bir parçayı güçlendirmek gerektiğinde önce duvarı artırır, doluluğu sonra.

| Kod | Kullanım amacı (ürün kartında seçilir) | Duvar | Doluluk | Desen | Güven |
| --- | --- | --- | --- | --- | --- |
| D1 | Dekoratif / prototip | 2 | %8–15 | Grid veya lightning (hız) | Orta |
| D2 | Standart kullanım | 2–3 | %15–20 | Grid veya cubic | Orta |
| D3 | Fonksiyonel (braket, tutucu, aparat) | 3–4 | %20–30 | Gyroid veya cubic | Orta |
| D4 | Yük taşıyan, sıkıştırılan | 4–6 | %30–50 | Gyroid veya cubic | Orta |
| D5 | Esnek (TPU) | 2–3 | %10–20 | Gyroid | Orta |

**Neden duvar önce:** Parça zorlandığında yükü dış kabuk taşır; dolgunun asıl görevi üst katmanları desteklemek ve duvarları bir arada tutmaktır. %50'nin üzerindeki doluluk yalnızca sıkıştırma direnci gereken parçalarda anlamlıdır.

**Katman yönü (D6, güven: yüksek):** FDM parçaları her yönde eşit güçlü değildir; katmanlar arası bağ, katman içindeki bağtan zayıftır. ORNL'ye göre Z yönündeki bağ %10–25 daha zayıf olabilir. Kural: yük katmanları birbirinden ayıracak yönde gelmemeli. Örneğin bir kanca ayakta değil, yatay basılır.

**Üst/alt katman (D7, güven: yüksek):** Üst kabuk kalınlığı katman yüksekliğinden bağımsız sabit tutulur. Prusa örneği: 0,3 mm katmanda 3 üst katman, 0,1 mm katmanda 9 üst katman. Danışman katman yüksekliğini değiştirdiğinde üst/alt katman sayısını da yeniden hesaplar (hedef ≈ 0,8–1,0 mm kabuk).

**Yerel güçlendirme (D8, güven: orta):** Tüm parçanın doluluğunu artırmak yerine vida deliği ve bağlantı noktalarının çevresinde yoğunluğu artıran özel bölge (modifier) kullanılabilir. Bu ayarı kullanıcı dilimleyicide elle yapar; danışman yalnızca önerir.

Kaynaklar: [Snapmaker — dolgu rehberi](https://www.snapmaker.com/blog/guide-to-3d-printing-infill/), [PrintPal — dolgu desen ve yoğunluk](https://printpal.io/wiki/infill-patterns-and-density), [Polymaker — dolgu](https://wiki.polymaker.com/the-basics/3d-slicers/infill), [ORNL — anizotropi](https://www.ornl.gov/publications/reducing-mechanical-anisotropy-in-extrusion-based-printed-parts/), [Prusa — katmanlar ve duvarlar](https://help.prusa3d.com/article/layers-and-perimeters_1748?product=sl1), [DigiKey — daha güçlü baskılar](https://www.digikey.com/en/maker/blogs/2025/how-to-make-3d-prints-stronger)

## Malzeme kuralları

Malzeme sıcaklıkları için birinci kaynak her zaman makaranın üzerindeki üretici değeridir. Aşağıdaki aralıklar, filament kartında değer yoksa kullanılacak başlangıç değerleridir ve Kobra S1 sınırlarının (nozzle 320 °C, tabla 120 °C) içindedir.

| Malzeme | Nozzle (°C) | Tabla (°C) | Fan | Kapalı kasa | Kurutma | En çok akış (mm³/s) |
| --- | --- | --- | --- | --- | --- | --- |
| PLA | 190–230 | 55–65 | Yüksek | Gerekmez; sıcak kasa soğutmayı zayıflatır | 40–55 °C, 4–8 sa | ≈ 15 |
| PETG | 230–250 | 60–80 | Orta | İsteğe bağlı; katman bağını iyileştirir | 60–70 °C, 4–8 sa | ≈ 8 |
| ABS | 240–280 | 90–100 | Düşük (%0–20) | Gerekli | 65–80 °C, 4–8 sa | ≈ 11 |
| ASA | 255–275 | 90–100 | Düşük (%10–25) | Gerekli | 65–80 °C, 4–8 sa | ≈ 11 |
| TPU 95A | Üretici değeri | 30–45 | Orta | Gerekmez | 50–60 °C, 4–6 sa | Düşük; yavaş basılır |

**Fan başlangıç değerleri (kaynaklı):** PLA yüksek hız (Hyper) serileri %100 (Filamix, Creality üretici değeri); PETG %20 (Polymaker PolyLite PETG); ABS %0–20; ASA %10–25. Normal PLA ve TPU için sayısal kaynak yok: "üretici profili" gösterilir.

**Sıcaklık güveni (F1 ile birlikte):** kartta kalibre edilmiş değer → Yüksek; kartta makara etiketi değeri var ama kalibre edilmemiş → Orta; marka/seri tablosu → Orta; malzeme genel aralığı → Düşük. TPU için genel aralık yok: kartta değer yoksa sıcaklık önerilmez, "makara etiketinden girin" uyarısı verilir.

Sıcaklık aralıkları Anycubic'in kendi filamentlerinden (SimplyPrint veritabanı) ve Anycubic wiki'deki Kobra S1 tabla tablosundan alındı. En çok akış değerleri Prusa'nın yaklaşık rakamlarıdır; Kobra S1'in sıcak ucunda farklı olabilir.

**Malzeme kuralları:**

| Kod | Durum | Danışmanın yaptığı | Güven |
| --- | --- | --- | --- |
| M1 | Malzeme ABS veya ASA | Kasa kapalı uyarısı, fan düşük, brim önerisi; büyük parçada çekme uyarısı; havalandırma uyarısı (zararlı duman) | Yüksek |
| M2 | Malzeme PLA ve tabla > 45 °C, kapalı kasa | "Kapak/üst kapağı açık tut" uyarısı (PLA camsala geçiş sıcaklığı düşüktür, sıcak kasa tıkanmaya yol açabilir) | Orta |
| M3 | Malzeme PETG ve çok sarkma/köprü var | Destek eşiğini düşür; ipçiklenme (stringing) uyarısı. PETG'nin köprü ve sarkma davranışı PLA'dan kötüdür. | Orta |
| M4 | Malzeme TPU | ACE Pro kullanılmaz (bkz. Yazıcı); hız düşük; geri çekme az | Yüksek |
| M5 | Baskıda çıtırtı/cızırtı sesi, ipçiklenme veya fire nedeni "nem" | Kurutma öner (tablodaki sıcaklık ve süre) | Orta |
| M6 | ABS/ASA ile hassas ölçülü parça | %1–2 çekme payı uyarısı; deneme baskısı öner | Orta |
| M7 | Malzeme Kobra S1 listesinde yok (PC, PA, karbon/cam elyaf) | "Sertleştirilmiş çelik nozzle gerekir" uyarısı | Yüksek |

Kaynaklar: [SimplyPrint — Anycubic filamentleri](https://simplyprint.io/filaments/anycubic), [Anycubic wiki — filament uyumluluğu](https://wiki.anycubic.com/de/fdm-3d-printer/kobra-s1-max-combo/filament-compatibility-guide), [Anycubic wiki — Kobra S1 Combo SSS](https://wiki.anycubic.com/zh/fdm-3d-printer/kobra-s1-combo/faq), [Prusa — ABS](https://help.prusa3d.com/en/article/abs_2058), [Prusa — ASA](https://cdn.help.prusa3d.com/article/asa_1809), [Prusa — PETG](https://help.prusa3d.com/article/2059), [Prusa — çarpılma](https://cdn.help.prusa3d.com/article/warping_2011?product=xl), [Polymaker — malzemeye göre ipuçları](https://wiki.polymaker.com/printing-tips/by-material-type), [Bambu Lab — malzeme tablosu](https://wiki.bambulab.com/en/general/filament-guide-material-table), [PrintPal — kurutma tablosu](https://printpal.io/wiki/filament-drying-guide)

## Hedef profilleri

Kullanıcı bir hedef seçer; danışman bu tablodan başlar, sonra geometri, dayanım ve malzeme kurallarıyla düzeltir. Anycubic, Kobra S1'in standart 0,4 mm nozzle'ı için 0,05–0,28 mm katman aralığı veriyor; profiller bu aralığın içinde kalır.

| Hedef | Katman (mm) | Duvar | Doluluk | Destek | Ek ayar |
| --- | --- | --- | --- | --- | --- |
| Kalite (vitrin, figür) | 0,12 | 3 | %10–15 | Ağaç | Dikiş (seam) gizli/arka; düz üst yüzeyde ütüleme (ironing) isteğe bağlı |
| Dengeli (varsayılan) | 0,20 | 2–3 | %15 | Gerekirse | Anycubic standart profili |
| Hız | 0,24–0,28 | 2 | %10–15 | Gerekirse | Hız ve ivme Anycubic önerisinde (300 mm/s, 10.000 mm/s²) kalır |
| Dayanım | 0,20 | 4–6 | %30–40 gyroid | Gerekirse | Nozzle sıcaklığı aralığın üst yarısı; yük yönüne göre yönlendirme |
| Ekonomi / seri üretim | 0,24 | 2 | %10–15 | En az; ağaç | Tabla doldurma; adet başı süre ve gram karşılaştırması |

Hedefler birleşebilir. Örneğin "seri üretim + fonksiyonel" seçilirse duvar sayısı Dayanım kurallarındaki D3'ten (3–4), katman Ekonomi profilinden alınır. Çatışmada sıra: güvenlik uyarıları → geometri → dayanım → hedef.

Kaynaklar: [Anycubic wiki — Kobra S1 Combo SSS](https://wiki.anycubic.com/zh/fdm-3d-printer/kobra-s1-combo/faq), [OrcaSlicer — katman yüksekliği](https://www.orcaslicer.com/wiki/print_settings/quality/quality_settings_layer_height), [Polymaker — dolgu](https://wiki.polymaker.com/the-basics/3d-slicers/infill)

## Programın ölçmesi gerekenler

Kuralların çalışması için 15 ölçüm gerekiyor: 7'si `src/main/stl.js` içinde zaten var, 8'i Aşama 2'de eklenecek. Hepsi mevcut üçgen verisinden JavaScript ile hesaplanır; ek program gerekmez.

| Ölçüm | Durum | Kullanan kural | Nasıl hesaplanır |
| --- | --- | --- | --- |
| Ölçüler (G × D × Y) | Var | Sığma, G10, G11 | Sınır kutusu |
| Hacim ve yüzey alanı | Var | Gram, süre | İşaretli dörtyüzlü toplamı |
| Sarkma alanı (açı eşiği ayarlanabilir) | Var | G1, G2 | Aşağı bakan yüzey normalleri |
| Normal destek hacmi | Var | Gram, maliyet | Altındaki yüzeye kadar dikey ızgara |
| Kapalı model / ters normal / birim | Var | Uyarılar | Kenar sayacı, hacim işareti, boyut |
| Gövde (parça) sayısı | Var | G12 | Bağlı bileşenler |
| Katman sayısı | Var | Süre | Yükseklik / katman |
| Taban temas alanı | Yok | G11 | Tablaya değen, aşağı bakan üçgenlerin alanı |
| Yükseklik / taban oranı, ağırlık merkezi yüksekliği | Yok | G11 | Tabanın kısa kenarı ve hacim merkezi |
| En ince duvar | Yok | G7, G8 | Her yüzeyden içeri doğru ışın gönderip karşı yüze uzaklık |
| Köprü açıklığı | Yok | G5, G6 | Yatay alt yüzeylerin, iki ucu desteklenen en uzun doğrultusu |
| Sarkma bölgesi sayısı ve dağılımı | Yok | G3, G4 | Sarkan üçgenleri komşuluk ile gruplama |
| Büyük düz alt yüzey | Yok | G4 | Grupların alanı ve düzlüğü |
| En küçük dikey detay | Yok | G9 | Yatay yüzeyler arasındaki en kısa Z mesafesi |
| Yön puanı | Yok | G0 | Mevcut 6 yön + ek adaylar; sarkma, taban, destek ve yükseklikten puan |

Aşama 2'de her yeni ölçüm için bilinen sonuçlu bir test modeli yazılır (örneğin 1 mm duvarlı kutu, 20 mm köprü). Mevcut 92 test gibi elle hesaplanmış değerle karşılaştırılır.

**Durum (11.12.2026):** Tablodaki "Yok" ölçümlerinin tamamı Katman 0.15.0'da `src/main/printrisk.js` ile eklendi (taban, oran ve ağırlık merkezi, en ince duvar, köprü/konsol, sarkma bölgeleri, yüzen ada, en küçük dikey detay, 6 yönlü yön puanı). 11 yeni test geçiyor; testler bağımsız olarak da çalıştırılıp doğrulandı. Yön puanı ağırlıkları: destek %40, sarkma %20, yükseklik %15, taban %15, devrilme %10. Bilinen sınır: sarkan ucu olan bir kolun altı "köprü" sayılıyor.

**Durum (0.15.1):** Yön karşılaştırması artık tam model üzerinde yapılıyor; gerçek vazoda "Dosyadaki gibi" destek 9,2 g (önce 178,7 g yanlış gösteriliyordu). İnce duvar uyarısı üç kademe: nozzle çapı altı kırmızı, nozzle çapı – 2 × çizgi genişliği arası sarı, 1,2 mm altı "taşıyıcı duvar" sarı. Destek eşiği ve nozzle çapı Ayarlar → STL analizi'nden okunuyor. 13 risk testi bağımsız olarak da geçti.

## Doğrulanacaklar ve açık sorular

Düşük güvenli kurallar, kendi yazıcınızda yapılacak dört kısa test baskısıyla doğrulanır. Sonuçlar bilgi bankasındaki eşiklerin yerine yazılır.

**Test baskıları (Kobra S1 Combo, PLA ve PETG):**

- [ ] Sarkma testi: 40°, 45°, 50°, 55°, 60° → G1/G2 eşiği
- [ ] Köprü testi: 5, 10, 20, 30 mm → G5/G6 eşiği
- [ ] İnce duvar testi: 0,4 / 0,6 / 0,8 / 1,2 mm → G7/G8 eşiği
- [ ] Küçük tabanlı uzun parça testi (brimsüz ve 5 mm brimli) → G11 eşiği

**İlk gerçek kanıt (11.12.2026): Kanallı Fırfır Vazo, 178 mm, Kobra S1 Combo, Filamix PLA+, desteksiz, sorunsuz.** Modelin aşağı bakan yüzeylerinin dikeyden 45°'yi aşan kısmı ≈ 73 cm²; bunun ≈ 72 cm²'si 45–70° arasında, 70°'nin üzerinde yalnız 0,5 cm² var. En ince duvar 0,67 mm ölçüldü ve bu bölgeler de sorunsuz basıldı. Sonuç: bu yazıcıda G1 (45°) ve G7 (0,84 mm) eşikleri fazla temkinli; sarkma ve ince duvar testleriyle yeniden belirlenecek.

**İkinci kanıt grubu (11.12.2026): "çağla" klasörü, 3 model, Kobra S1 Combo, Filamix PLA+.** Hepsi desteksiz, 3 duvar, 3 üst / 3 alt katman, %10 dolgu, nozzle 210 °C, tabla 55 °C, fan %100 ile basıldı; hepsi sorunsuz çıktı. Danışmanın (0.16.2) önerisiyle karşılaştırma:

| Model | Ölçü | Danışman | Gerçek | Sonuç |
| --- | --- | --- | --- | --- |
| CandleHolder v3 (spiral mumluk) | 100 × 100 × 185 mm | Desteksiz denenebilir (G15) | Desteksiz, sorunsuz | Doğru |
| BEAN buddy (eklemli figür plakası, 3MF) | 235 × 92 × 75 mm, 27 parça | Ağaç destek, güven Yüksek (G14: 10 yüzen ada) | Desteksiz, sorunsuz | Yanlış |
| obj\_1 (iki gövdeyi bağlayan düz alt yüzeyli model) | 161 × 66 × 84 mm | Normal destek (G4: 5,8 cm² düz alt yüzey) | Desteksiz, sorunsuz | Yanlış |

Yanlış alarmların nedeni (ölçümle doğrulandı):

- BEAN buddy, 4 ada: eklemli (print-in-place) bacak halkalarının kancaları. Altlarındaki yüzeyle aralarında yalnız 0,39 mm (yaklaşık 2 katman) boşluk var. Bu gerçek bir ada değil, eklem boşluğu; dilimleyici kancayı alttaki yüzeyin hemen üstüne basar.
- BEAN buddy, 6 ada: el parmak uçları gibi çok küçük yerel en alçak noktalar (tabladan 1,2–7,3 mm yukarıda). En alçak noktanın 1 mm çevresinde aşağı bakan alan yalnız 1,5–3 mm², 3 mm çevresinde 5–10 mm². Bu kadar küçük adalar birkaç katmanda gövdeye bağlanır ve PLA+ ile desteksiz basılabiliyor.
- obj\_1: 5,8 cm²'lik düz alt yüzey (z = 21,5 mm) iki gövde arasında, iki ucu da dayalı ≈ 27 mm'lik bir köprü. Fan %100 ile PLA+ bu köprüyü desteksiz bastı. G4 bu yüzeyi "desteksiz sarkma" saydı; G6'nın 5 mm eşiği de PLA+ için fazla temkinli.

Çıkan kural önerileri (güven: Orta, kanıt yalnız Filamix PLA+):

- **G14a (eklem boşluğu):** Altındaki yüzeye uzaklığı ≤ 2 katman (0,2 mm katmanda ≤ 0,4 mm) olan ada yüzen ada sayılmaz; "baskı içi eklem / dar boşluk" bilgisi verilir.
- **G14b (küçük ada):** Adanın en alçak noktasından 1 mm yukarıya kadar kesintisiz devam eden aşağı bakan alanı < 150 mm² olan ada destek gerektirmez (0.16.3'te uygulandı; BEAN buddy'nin desteksiz basılan 6 adası 58–108 mm², 20×20 mm'lik gerçek ada 400 mm²; ilk önerilen "1 mm çevresinde < 5 mm²" ölçüsü her adayı küçük saydığı için bırakıldı); sarı uyarı "küçük ada, desteksiz denenebilir" gösterilir. Yalnız PLA/PLA+ için.
- **G6 (PLA/PLA+):** İki ucu dayalı köprü ≤ 30 mm ise destek yerine köprü ayarı önerilir (fan %100). 30 mm üstü veya diğer malzemelerde eski kural geçerli. Köprü testi (5/10/20/30/40 mm) eşiği kesinleştirecek.
- **G4:** Düz alt yüzey iki ucu dayalı bir köprüyse ve köprü G6 sınırı içindeyse büyük düz yüzey sayılmaz.

Diğer ayarlar: 3 duvar, 3/3 üst-alt katman ve %10 dolgu dekoratif parçalarda yeterli oldu. Danışman 2 duvar ve 4/4 (0,24 mm) ya da 7/7 (0,12 mm) önerdi; bu öneriler daha temkinli ama yanlış değil. Filamix PLA+ etiket aralığı 210–230 °C / 60 °C; 210 °C nozzle ve 55 °C tabla da bu yazıcıda sorunsuz çalıştı.

**Ömer'den gereken bilgiler:**

- [x] Kullanılan filament markaları: Filamix, eSUN, Porima
- [x] Çok renk birimi: ACE Pro (kurutma en çok 55 °C)
- [x] ABS ve ASA kullanılıyor (PLA, PETG, TPU'ya ek olarak)
- [x] Anycubic Slicer Next: en güncel sürüm (sürüm numarası Aşama 6'da Anycubic bağlantısı kurulurken kaydedilecek)

**Teknik açık sorular:**

- [ ] Kobra S1 sıcak ucunun gerçek en çok akışı (mm³/s) — Anycubic Slicer Next filament profillerinden okunacak
- [ ] Anycubic Slicer Next profil dosyalarının bilgisayardaki yeri ve biçimi — temel profilin varsayılanlarını doğrudan okumak için
- [ ] Anycubic Slicer MCP projesinin lisansı — Katman MIT lisanslı kalacak

## Topluluk bilgisi (Reddit ve forumlar)

Kullanıcı deneyimleri yedi yeni kural ekliyor. En önemlileri: kapalı kasada PLA'nın tıkanma riski ve çok renkli baskıdaki yüksek temizleme (purge) fire'si. Forum bilgisi tek başına kanıt sayılmadı; resmi bir kaynakla desteklenmeyen kurallar düşük güvenle işaretlendi.

| Kod | Durum | Danışmanın yaptığı | Dayanağı | Güven |
| --- | --- | --- | --- | --- |
| T1 | PLA, uzun baskı veya sıcak oda | "Üst kapağı biraz aralık bırak" uyarısı; tıkanma görülürse nozzle'ı 5–10 °C düşür. "Uzun" eşiği (3 saat) bizim başlangıç varsayımımızdır. | Bambu Lab wiki: kapalı kasada en yaygın tıkanma nedeni kasa içi ısı birikimi. Bambu ve Prusa forumlarında aynı deneyim. | Orta |
| T2 | PETG, Kobra S1 | Geri çekme hızı ve mesafesini biraz düşür; kurutma hatırlat; yazıcı yazılımının güncel olmasını öner | Kobra S1'e özgü sorun derlemesi: kırılgan/eski PETG geri çekmede kırılıp tıkanıyor | Orta |
| T3 | Çok renkli baskı (ACE Pro) | Purge gramını maliyete ekle; renk sayısını azaltmayı, purge'ü dolguya veya silme kulesine yönlendirmeyi, renkleri katmanlara göre gruplamayı öner | VoxelMatters ölçümü: 10,9 g'lık Benchy için 183 g purge, renk değişimi başına ≈ 2 dk | Yüksek |
| T4 | ACE Pro ile kurutma | "Kurutma sırasında ACE Pro kapağını hafif aralık bırak" uyarısı (nemli hava çıksın); karışmış sarımlı veya kırılgan makarada uyarı | Fabbaloo incelemesi; ACE Pro sıkışma nedenleri: yanlış yükleme, nemli/kırılgan filament, çapraz sarım | Orta |
| T5 | Yeni filament markası | Sıcaklık ve akış kalibrasyonu yapılmadan "kalibre edilmemiş" etiketi göster | Anycubic hızlı başlangıç kılavuzu: marka değişiminde sıcaklık ve ekstrüzyon akışı kalibre edilmeli | Yüksek |
| T6 | Filament kartı | Ekstrüzyon çarpanı (EM) ve basınç (PA) değerleri marka/tür başına saklanır; önce PA, sonra EM | Ellis' Print Tuning Guide | Yüksek |
| T7 | Büyük, düz parça | Tablanın arka köşelerinde ilk katman sorunu uyarısı | Tek kullanıcı forum yorumu (tabla eğriliği en yaygın şikayet) | Düşük |

**Topluluk profilleri:** r/AnycubicKobraS1'de bir kullanıcının paylaştığı "Kobra S1 0,4 mm optimize profiller sürüm 2" var (PLA, PLA+, PETG normal ve yüksek hız). Bu profiller yalnızca karşılaştırma için referanstır; danışmanın temel profili Anycubic'in resmi profili olarak kalır. Aynı toplulukta Califlower ile X/Y çarpıklık ve çekme kalibrasyonu da önerilmiş.

Kaynaklar: [Bambu Lab wiki — heat creep](https://wiki.bambulab.com/en/filament-acc/filament/heat-creep), [Bambu forum — X1C'de PLA](https://forum.bambulab.com/t/pla-in-x1c/144237), [Prusa forum — Core One sorunları](https://forum.prusa3d.com/forum/prusa-core-one-general-discussion-announcements-and-releases/core-one-continuous-issues/), [Printer Hub — Kobra S1 bilinen sorunlar](https://printer-hub.com/posts/anycubic-kobra-s1-known-issues), [Fabbaloo — Kobra S1 Combo incelemesi, bölüm 2](https://fabbaloo.com/news/hands-on-with-the-anycubic-kobra-s1-combo-part-2), [Anycubic wiki — hızlı başlangıç](https://wiki.anycubic.com/en/fdm-3d-printer/kobra-s1-combo/quick-start-guide), [Ellis — ekstrüzyon çarpanı](https://ellis3dp.com/Print-Tuning-Guide/articles/extrusion_multiplier.html), [3DWithUs forumu](https://3dwithus.com/forum/topic/65-anycubic-kobra-s1-combo-first-prints-setup-showcase/), [r/AnycubicKobraS1](https://reddit.sudovanilla.org/r/AnycubicKobraS1/hot)

## GitHub ve açık veri kaynakları

En faydalı iki kaynak: filament kartı için Open Filament Database, geometri analizi için augura. Katman MIT lisanslı olduğu için yalnızca MIT veya Apache-2.0 lisanslı projelerden kod/veri alınabilir; GPL ve AGPL projelerinden yalnızca fikir alınır.

| Proje | Ne işe yarar | Lisans | Katman'da kullanım |
| --- | --- | --- | --- |
| [Open Filament Database](https://github-users.yhajoa.workers.dev/OpenFilamentCollective/open-filament-database) | Marka, malzeme, renk, makara boyu ve mağazalardan oluşan topluluk filament kataloğu; JSON API | MIT (veri) | Filament kartında marka/renk seçimi ve üretici bilgisi. Eski bir yansımada AGPL yazıyor; kullanmadan önce depodaki LICENSE dosyası kontrol edilecek. |
| [augura](https://pypi.org/project/augura/) | Dilimlemeden önce basılabilirlik raporu: sarkma, ince duvar (en az duvar × nozzle), devrilme, brim/raft ihtiyacı, en küçük dikey detaydan en büyük katman, yön puanları | Apache-2.0 | Aşama 2 için en iyi tasarım örneği. Python olduğu için kodu değil, kural ve ölçüm yapısı JavaScript'e aktarılır (kaynak gösterilerek). Henüz erken sürüm. |
| [brepy](https://pypi.org/project/brepy/) | Desteksiz alan (dikeyden 42° üzeri) ve **ada** ölçümü: bir katmanda altında hiçbir şey olmayan alan | MIT | "Havada başlayan ada" ölçümü yeni kural G14 olarak eklenecek (aşağıda). |
| [Tweaker-3](https://science.ecosyste.ms/projects/21343) | STL/3MF için otomatik yön; Cura eklentisi olarak da var | GPL-3.0 | Kod alınamaz. Yöntem fikri (yüzey alanıyla ağırlıklandırılmış yüzey yönleri) G0 için referans. |
| [nurb](https://pypi.org/project/nurb/) | 13 basılabilirlik kuralı; köprüyü tek tarafı boşta çıkıntıdan ayırır | FSL-1.1-MIT (rakip üründe kullanılamaz) | Kod alınamaz. Köprü / konsol ayrımı fikri G5–G6 için. |
| [PrusaMCP](https://glama.ai/mcp/servers/Noosbai/PrusaMCP) | Gerekçeli profil önerisi; 9 baskı hatası için baskı sonrası teşhis ağacı | Doğrulanmadı | Teşhis ağacı fikri Aşama 5 (fire → ayar) için. |
| [AnycubicSlicer kaynak kodu](https://wiki.anycubic.com/en/fdm-3d-printer/kobra-s1-combo) | Anycubic Slicer Next'in kaynağı ve Kobra S1 profilleri | AGPL | Kod ve profil dosyası kopyalanmaz. Katman, kullanıcının bilgisayarında kurulu Anycubic Slicer Next'in profillerini çalışırken okuyabilir. |
| [OrcaSlicer profil yapısı](https://www.orcaslicer.com/wiki/guides/how_to_create_profiles) | Yazıcı / filament / işlem profillerinin JSON yapısı ve kalıtımı | AGPL (belge) | Anycubic profillerini okumak için dosya biçimi rehberi. |
| [Ellis' Print Tuning Guide](https://ellis3dp.com/Print-Tuning-Guide/articles/index_tuning.html) | Kalibrasyon sırası: ilk katman, basınç (PA), ekstrüzyon çarpanı (EM), soğutma, geri çekme | — (rehber) | Filament kartındaki kalibrasyon adımlarının sırası (T6). |

**Yeni geometri kuralı G14 (güven: yüksek):** Bir katmanda altında model veya tabla olmayan bir ada başlıyorsa (örneğin aşağı sarkan bir uç), sarkma açısı ne olursa olsun o noktaya destek gerekir. Katman'ın bugünkü 45° analizi bu durumu her zaman yakalamaz; Aşama 2'de ayrı ölçüm olarak eklenecek.

**Lisans kuralı:** Bir projeden kod veya veri alınmadan önce depodaki LICENSE dosyası açılıp okunur ve Katman'ın README'sine kaynak olarak yazılır.

## Kaynaklar

**Yazıcı ve Anycubic:**

- [Anycubic — Kobra S1 Combo ürün sayfası](https://store.anycubic.com/collections/fdm-printer/products/kobra-s1-combo)
- [Anycubic — Kobra S1 teknik özellikleri](https://store.anycubic.com/products/kobra-s1)
- [Anycubic — Kobra S1 Combo (ACE Pro, desteklenen filament)](https://store.anycubic.com/collections/3d-printers/products/kobra-s1-combo)
- [Anycubic — ACE 2 Pro](https://uk.anycubic.com/products/ace-2-pro)
- [Anycubic wiki — Kobra S1 Combo SSS](https://wiki.anycubic.com/zh/fdm-3d-printer/kobra-s1-combo/faq)
- [Anycubic wiki — filament uyumluluğu](https://wiki.anycubic.com/de/fdm-3d-printer/kobra-s1-max-combo/filament-compatibility-guide)
- [Notebookcheck — Kobra S1 Combo incelemesi](https://www.notebookcheck.net/A-splash-of-color-on-your-desk-Reviewing-the-Anycubic-Kobra-S1-Combo-Ace-Pro.1010199.0.html)

**Dilimleyici belgeleri:**

- [OrcaSlicer — otomatik yön](https://www.orcaslicer.com/wiki/print_prepare/prepare_auto_orient)
- [OrcaSlicer — katman yüksekliği](https://www.orcaslicer.com/wiki/print_settings/quality/quality_settings_layer_height)
- [OrcaSlicer — destek ayarları](https://www.orcaslicer.com/wiki/print_settings/support/support_settings_support)
- [Prusa — 3D baskı için modelleme](https://help.prusa3d.com/en/article/modeling-with-3d-printing-in-mind_164135/)
- [Prusa — katmanlar ve duvarlar](https://help.prusa3d.com/article/layers-and-perimeters_1748?product=sl1)
- [Prusa — skirt ve brim](https://help.prusa3d.com/article/skirt-and-brim_133969)

**Malzeme:**

- [SimplyPrint — Anycubic filament ayarları](https://simplyprint.io/filaments/anycubic)
- [Prusa — ABS](https://help.prusa3d.com/en/article/abs_2058), [ASA](https://cdn.help.prusa3d.com/article/asa_1809), [PETG](https://help.prusa3d.com/article/2059), [çarpılma](https://cdn.help.prusa3d.com/article/warping_2011?product=xl)
- [Polymaker — malzemeye göre ipuçları](https://wiki.polymaker.com/printing-tips/by-material-type)
- [Bambu Lab — malzeme tablosu](https://wiki.bambulab.com/en/general/filament-guide-material-table)
- [PrintPal — kurutma tablosu](https://printpal.io/wiki/filament-drying-guide)

**Tasarım ve dayanım:**

- [UMD — 45° kuralı](https://dozuki.umd.edu/Guide/PrusaSlicer:+Generating+Supports+II/907)
- [Polymaker — destek yapıları](https://wiki.polymaker.com/the-basics/3d-slicers/support-structures)
- [PrintPal — ağaç ve normal destek](https://printpal.io/wiki/supports-guide)
- [Hubs — FDM parça tasarımı](https://3dhubs.com/knowledge-base/how-design-parts-fdm-3d-printing?action/)
- [Xometry — FDM rehberi](https://www.xometry.com/blog/fdm-mini-guide)
- [Snapmaker — dolgu rehberi](https://www.snapmaker.com/blog/guide-to-3d-printing-infill/)
- [PrintPal — dolgu desen ve yoğunluk](https://printpal.io/wiki/infill-patterns-and-density)
- [Polymaker — dolgu](https://wiki.polymaker.com/the-basics/3d-slicers/infill)
- [ORNL — baskı parçalarında anizotropi](https://www.ornl.gov/publications/reducing-mechanical-anisotropy-in-extrusion-based-printed-parts/)
- [DigiKey — daha güçlü baskılar](https://www.digikey.com/en/maker/blogs/2025/how-to-make-3d-prints-stronger)

Anycubic wiki filament uyumluluğu sayfasının tamamı açılamadı; tabla sıcaklıkları arama özetinden alındı ve test baskılarında doğrulanmalı.
