@echo off
chcp 65001 >nul
title Mengen-Knopf einrichten - Mega Godzilla Racing Manager
where node >nul 2>nul || (echo Node.js ist nicht installiert: https://nodejs.org & pause & exit /b 1)
rem Meldet fuer den angemeldeten Benutzer den Startbefehl mg-reifen: an. Er startet immer nur den Reifen-Dienst.
set "MG_STARTER=%~dp0reifen-dienst-starten.cmd"
set "MG_SCHEMA=mg-reifen"
if not "%~1"=="" set "MG_SCHEMA=%~1"
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; $k='HKCU:\Software\Classes\'+$env:MG_SCHEMA; New-Item -Path ($k+'\shell\open\command') -Force | Out-Null; Set-Item -Path $k -Value 'URL:Mega Godzilla Reifen-Dienst'; New-ItemProperty -Path $k -Name 'URL Protocol' -Value '' -Force | Out-Null; $q=[char]34; Set-Item -Path ($k+'\shell\open\command') -Value ('cmd.exe /c start '+$q+'Reifen-Dienst'+$q+' /min '+$q+$env:MG_STARTER+$q)"
if errorlevel 1 (echo Das Einrichten hat leider nicht geklappt. & pause & exit /b 1)
echo.
echo Fertig. Der Knopf "Mengen aktualisieren" ist jetzt eingerichtet.
echo Dieses Fenster kann geschlossen werden.
pause
