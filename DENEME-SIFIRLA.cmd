@echo off
chcp 65001 >nul
rem Deneme verilerini ilk haline dondurur. Yalnizca deneme\veri klasorunu siler; gercek verilerinize dokunmaz.
cd /d "%~dp0"
if exist "deneme\veri" rmdir /S /Q "deneme\veri"
echo Deneme verileri sifirlandi. DENEME-BASLAT ile yeniden acabilirsiniz.
pause
