# Katman

[Türkçe](README.md) · **English**

Order, production, stock and finance tracking desktop app for small 3D-printing workshops that sell online and on social media. Windows desktop app (Electron), works offline, data stays on your own computer (or a cloud-synced folder you choose). The user interface is in Turkish.

## Features

- **Orders**: cart-style order entry, catalog and custom items, discounts, shipping and extra fees, deposits, customer recognition by phone, status board (drag and drop), timeline, order editing before production, safe deletion of orders opened by mistake.
- **Products and costs**: automatic or manual unit cost (filament, electricity, machine amortisation and maintenance, labour, extras, packaging, expected failure rate), margin, break-even and suggested price, variants, cost history.
- **STL analysis**: dimensions, volume, weight, support estimate, print time and a product image from an STL file; 3D preview; calibration against your slicer.
- **Filament stock**: physical, reserved and available stock, movements, waste records, low-stock warnings.
- **Production line**: printer catalog (CSV import), your printers with status, manual job assignment by drag and drop, split/move/reorder, start/finish/waste with single stock deduction, non-order jobs, printer detail, build-volume fit warning, printer power used for product electricity cost.
- **Finance**: multiple cash/bank accounts, income, expenses, transfers, commission, shipping paid from the selected account, profit and loss, cash flow, losses from returns/cancellations.
- **Reports**: 10 report types with Excel, PDF and CSV export.
- **Safety**: daily automatic backup with verification, backup before every database upgrade and before every permanent deletion, audit log, records in use are never deleted.

## Install (end users)

Download the installer (`Katman Setup x.y.z.exe`) from the **Releases** page if one is published, or build it yourself (see below). The installer is not code-signed, so Windows may show an "unknown publisher" warning: choose **More info → Run anyway**.

## Development

Requirements: [Node.js](https://nodejs.org/) 20 or newer, Windows.

```powershell
npm install
npm test          # business-rule tests (node:test)
npm start         # run the app in development mode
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
tests/         node:test test suites
scripts/       sample-data generator
assets/        logo, icon, bundled printer catalog (CSV)
```

Technical rules and formulas: [TEKNIK.md](TEKNIK.md) (Turkish). Progress log: [PROGRESS.md](PROGRESS.md) (Turkish).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Never commit real customer data, orders, costs, databases or secrets.

## License

[MIT](LICENSE) © 2026 omersari03
