# Katman

[Türkçe](README.md) · **English**

Order, production, stock and finance tracking desktop app for small 3D-printing workshops that sell online and on social media. Windows desktop app (Electron), works offline, data stays on your own computer (or a cloud-synced folder you choose). Also usable from Android phones and iPhones. The user interface is in Turkish.

## Features

- **Orders**: cart-style order entry, catalog and custom items, discounts, shipping and extra fees, deposits, customer recognition by phone, status board (drag and drop), timeline, order editing before production, safe deletion of orders opened by mistake.
- **Products and costs**: automatic or manual unit cost (filament, electricity, machine amortisation and maintenance, labour, extras, packaging, expected failure rate), margin, break-even and suggested price, variants, cost history.
- **STL analysis**: dimensions, volume, weight, support estimate, print time and a product image from an STL file; 3D preview; calibration against your slicer.
- **Product barcodes**: every product and variant gets its own fixed, unique code (company, product, stock code, variant, colour, entry date and a random suffix; at most 40 characters, following Trendyol's rules). Copy it for marketplaces, print it as a QR + Code 128 label, or scan it into a new order. These are not GS1/EAN-13 numbers; you can enter your own instead.
- **Open in Bambu Studio**: opens a product's stored file in the installed Bambu Studio without downloading it, from the product form or the production line. If you change and save the project there, the program asks whether to update the product and recalculates weight and time.
- **Filament stock**: physical, reserved and available stock, movements, waste records, low-stock warnings.
- **Production line**: printer catalog (CSV import), your printers with status, manual job assignment by drag and drop, split/move/reorder, start/finish/waste with single stock deduction, non-order jobs, printer detail, build-volume fit warning, printer power used for product electricity cost.
- **Finance**: multiple cash/bank accounts, income, expenses, transfers, commission, shipping paid from the selected account, profit and loss, cash flow, losses from returns/cancellations.
- **Reports**: 10 report types with Excel, PDF and CSV export.
- **Safety**: daily automatic backup with verification, backup before every database upgrade and before every permanent deletion, audit log, records in use are never deleted.
- **Phone access (Android app / iPhone home-screen page):** the phone uses the same program after scanning a QR code; records and model files live on the PC only. When the PC is unreachable the phone shows its last copy and still takes new orders; they wait on the phone and are saved once when the connection returns (on iPhone this needs iOS 16.4+ and a phone added through the relay below). On Android, model files and photos can also be sent to the app from other apps with **Share**. Away from home it connects through a small relay installed into your own free Cloudflare account; everything passing through it is end-to-end encrypted.
- **Product files in Google Drive:** STL / 3MF / STEP / sliced files and images are mirrored one way into `Category/Product/` in a folder you choose (for example the Google Drive for desktop folder). Nothing is ever deleted there.

## Install (end users)

Download the installer (`Katman.Setup.x.y.z.exe`) from the [**Releases**](https://github.com/omersari03/katman/releases/latest) page, or build it yourself (see below). The installer is not code-signed, so Windows may show an "unknown publisher" warning: choose **More info → Run anyway**. To update, run the new installer over the old version; your records are kept.

**Phone:** in the app open **Ayarlar → Telefon → Telefon ekle** and scan the QR code with the phone's camera. Android downloads the app from your PC (Android 10+; it is also attached to each release). On iPhone use Safari's **Share → Add to Home Screen**. The PC must be on with the app running.

**Away from home:** **Ayarlar → Telefon → Ev dışından kullanma**. Open a free Cloudflare account, create the pre-filled API token (**Continue to summary → Create Token**), paste it into the app and press **Kur**. The token is used only for the installation and is not stored. Phone traffic passes through your own relay end-to-end encrypted.

**Google Drive copy:** install Google Drive for desktop and sign in, then choose a folder in **Ayarlar → Veri ve yedekleme → Ürün dosyaları Google Drive'da**. Product files are copied into `Category/Product/`.

## Development

Requirements: [Node.js](https://nodejs.org/) 20 or newer, Windows.

```powershell
npm install
npm test          # business-rule tests (node:test)
npm start         # run the app in development mode
npm run apk       # optional: build the Android app (JDK 17 and the Android SDK) before the installer
npm run dist      # build the Windows installer into dist\
```

### Demo mode (no real data)

`DENEME-BASLAT.cmd` starts the app with fictitious sample data in a separate folder (`deneme\`, git-ignored) and shows a red "DENEME MODU" badge. `DENEME-SIFIRLA.cmd` resets it. You can also generate sample data yourself:

```powershell
node scripts/seed-demo.js C:\some-empty-folder
$env:LUME_DATA_DIR = "C:\some-empty-folder"; npm start
```

### Where is the data?

By default in `Documents\Katman Veri` (`lume.db` SQLite database via sql.js, `gorseller\` images, `modeller\` STL files, `yedekler\` backups). None of this is part of the repository; `.gitignore` excludes databases, backups, images, models and exports.

### Project layout

```
src/main/      Electron main process: database, schema migrations, business services, backup, IPC
src/renderer/  user interface (plain JavaScript, no framework)
src/phone/     phone bridge and layout (the phone runs the same screens)
src/kopru/     relay worker installed into the user's Cloudflare account
telefon/       Android shell and its build script
tests/         node:test test suites
scripts/       sample-data generator
assets/        logo, icon, bundled printer catalog (CSV)
```

Technical rules and formulas: [TEKNIK.md](TEKNIK.md) (Turkish). Progress log: [PROGRESS.md](PROGRESS.md) (Turkish).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Never commit real customer data, orders, costs, databases or secrets.

## License

[MIT](LICENSE) © 2026 omersari03
