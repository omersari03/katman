@echo off
chcp 65001 >nul
rem Katman - DENEME MODU: ornek verilerle acilir, gercek verilerinize dokunmaz.
cd /d "%~dp0"
if not exist "deneme\ornek-veri\lume.db" (
  echo Ornek veritabani olusturuluyor...
  call node scripts\seed-demo.js "deneme\ornek-veri"
)
if not exist "deneme\veri\lume.db" (
  echo Ornek veriler hazirlaniyor...
  xcopy /E /I /Q /Y "deneme\ornek-veri" "deneme\veri" >nul
)
set "LUME_DATA_DIR=%~dp0deneme\veri"
echo DENEME MODU aciliyor. Veriler: %LUME_DATA_DIR%
call "node_modules\.bin\electron.cmd" .
