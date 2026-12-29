# Mega Godzilla Racing Manager

Deutsche Testumgebung fuer die Organisation eines RC-Car-Renntags.

## Unter Windows 11 testen

Die Datei `index.html` im Browser oeffnen. Es gibt keinen Build-Schritt. Alle Daten werden lokal im Browser (`localStorage`) gespeichert. Fuer PDF-Import und Wetter wird eine Internetverbindung benoetigt (PDF.js vom CDN, Wetterdaten von Open-Meteo).

## Auf dem iPad nutzen

Die App ist unter https://coolzerox66.github.io/mg-racing/ veroeffentlicht (oeffentliches Repo `CoolzeroX66/mg-racing`, enthaelt nur den Programmstand ohne Historie; dieses Repo bleibt privat).

1. Die Adresse in Safari oeffnen, dann **Teilen > Zum Home-Bildschirm**. Die App startet danach ohne Safari-Leisten. Ab dann immer ueber dieses Symbol starten: Safari und das Symbol haben getrennte Speicher.
2. Einmal mit Internet oeffnen: App und PDF-Leser werden gespeichert, danach laeuft sie auch ohne Netz an der Strecke (Wetter braucht weiterhin Internet).
3. Nach dem Start einmal auf den Bildschirm tippen: Erst dann darf iOS den Alarmton abspielen. Solange die App offen ist, bleibt der Bildschirm an (ab iPadOS 16.4), sonst kaemen die Countdown-Alarme bei gesperrtem iPad nicht.
4. PDFs werden ueber **Mehr > PDFs einlesen** aus der Dateien-App, iCloud Drive oder einem Mail-Anhang (vorher in Dateien sichern) gewaehlt.

Nicht auf dem iPad: Automatischer Ergebnis-Import (Ordnerueberwachung gibt es nur in Edge/Chrome am PC) und der Reifen-Dienst (laeuft nur am PC). Daten liegen getrennt je Geraet bzw. Browser und werden mit **Mehr > Sichern & uebertragen** als Datei uebertragen.

**Neuen Stand veroeffentlichen**: Aenderungen hier committen, dann `tools\ipad-veroeffentlichen.ps1` ausfuehren. Das Skript uebertraegt den letzten Commit als neuen Stand ins oeffentliche Repo (mit anonymer GitHub-Adresse als Autor). Das iPad laedt den neuen Stand beim naechsten Oeffnen mit Internet.

## Android-Ziel

Die Anwendung ist als PWA vorbereitet, PDF.js fuer den PDF-Textimport ist bereits eingebunden. Der naechste technische Schritt ist das Verpacken mit Capacitor als Android-App. Die lokale Datenhaltung bleibt dabei erhalten.

## Aufbau

`app.js` enthaelt Import, Berechnung, Reifen und Analyse, `seiten.js` die uebrigen Seiten, Alarme und Bedienung, `app.css` das Design. Versionen stehen in `VERSIONEN.md`.

## Funktionen

- **Heute**: Naechster Lauf mit Countdown, Aufgaben bis zum Start, Reifenwahl und die weiteren Laeufe von bis zu drei Fahrern. Eine Zeitverschiebung gilt fuer alle folgenden Laeufe oder nur fuer einen. Alarme erscheinen auf jeder Seite und werden mit "Verstanden" oder Enter bestaetigt.
- **Zeitplan**: Eigene oder alle Laeufe, Verschiebungen eingerechnet.
- **Reifen**: Reifensaetze mit Nummer, Lauf-Zaehler, Reifenkante und Haendler-Bestand. "Heute dabei" macht einen Satz unter "Heute" waehlbar. Der gewaehlte Satz bleibt je Klasse montiert, bis ein anderer gewaehlt wird; jeder beendete Lauf wird genau einmal gezaehlt.
- **Analyse**: Pro Rennklasse der ausgewaehlten Fahrer werden alle Gruppen und Laeufe aus dem importierten Zeitplan angezeigt (Vorlaufgruppen und Finale A/B/C). Gruppen mit eigenen Fahrern sind aufgeklappt. Je Lauf kann das Ergebnis-PDF importiert werden; gehoert das PDF laut Kopfzeile zu einem anderen Lauf, wird es automatisch dort abgelegt. In der Analyse eines Laufs erscheinen alle Starter der Gruppe mit Position, Runden, Gesamtzeit, Bestzeit und Durchschnitt (DNS-Fahrer ausgegraut). Nach dem Import sind alle Fahrer im Vergleich; per Haekchen lassen sich einzelne Fahrer abwaehlen, "Nur meine Fahrer" zeigt nur die ausgewaehlten Fahrer. Das Diagramm zeigt die Rundenzeiten mit markierter Bestrunde, eigene Fahrer werden hervorgehoben. Die verkuerzte Startrunde (Weg bis zur Ziellinie) wird nicht als Runde gewertet.
- **Automatischer Ergebnis-Import** (in der Analyse, nur Microsoft Edge / Google Chrome am PC): Einmal den Ordner waehlen, in den die Zeitnahme die Laufergebnisse speichert. Die App prueft alle 30 Sekunden (einstellbar: 15/30/60/120 s) auf neue oder geaenderte PDFs direkt in diesem Ordner (Unterordner werden ignoriert). Laufergebnisse, die zu einem Lauf im Zeitplan passen, werden importiert; eine neuere Datei fuer denselben Lauf ersetzt das alte Ergebnis. Andere PDFs werden uebersprungen und im Protokoll vermerkt. Beim Start vorhandene Dateien werden ebenfalls importiert. Nach dem Neuladen der Seite muss der Ordner-Zugriff einmal per Klick auf "Ueberwachung fortsetzen" bestaetigt werden (Sicherheitsregel des Browsers).
- **Mehr**: PDFs einlesen, Fahrer, Renntag bearbeiten, neuer Renntag, Packliste, Setup-Notizen, Sichern & uebertragen, Einstellungen, Hilfe, Test-Uhrzeit.

Ein neuer Renntag oder das Loeschen der Renntag-Daten laesst Reifen, Notizen und Packliste bestehen. Der vorherige Stand laesst sich unter "Sichern & uebertragen" zurueckholen.

## Ablauf Vorlaeufe -> Finallaeufe

1. Vor dem Rennen: Gruppeneinteilung Vorlauf und Zeitplan einlesen.
2. Sind alle Vorlaeufe eines Fahrers beendet, bittet die App unter "Heute" um die Finaleinteilung.
3. Fehlen die Finallaeufe im Zeitplan, bittet sie danach um den neuen Zeitplan. Ein reiner Final-Zeitplan laesst die Vorlaeufe unveraendert.

## Reifen-Katalog

Der Katalog in `tyre-catalog.js` enthaelt alle Hohlkammer-Kompletträder fuer 1:10 Tourenwagen von rc-kleinkram.de (Sortiert nach Kategorien > Reifen & Felgen > 1:10 - Tourenwagen > Kompletträder > Hohlkammer). Je Reifen werden Hersteller, Hersteller-Artikelnummer, Bezeichnung (ohne Belag) und Belag gespeichert.

Unter "Meine Reifen" zeigt "Bestand Haendler" fuer jeden Katalog-Reifen den zuletzt bekannten Bestand mit Datum und Uhrzeit der Ermittlung; bei laufendem Reifen-Dienst wird er beim Oeffnen der Seite live nachgeladen (hoechstens alle 5 Minuten je Reifen). Selbst angelegte Modelle haben keinen Bestand. Beim Auswaehlen eines Modells zeigt das Formular den Bestand bei rc-kleinkram.de: sofort den Stand der letzten Katalog-Aktualisierung, danach den aktuellen Bestand live von der Produktseite (mit Link zum Haendler).

**Mengen aktualisieren**: Der Knopf auf der Seite "Reifen" holt alle Mengen auf einmal aus der Haendler-Liste und startet den Reifen-Dienst bei Bedarf selbst. Dafuer auf jedem PC einmal `bestand-knopf-einrichten.cmd` per Doppelklick ausfuehren (meldet den Startbefehl `mg-reifen:` fuer den angemeldeten Windows-Benutzer an; nach dem Verschieben des Ordners wiederholen). Auf dem iPad geht das nicht; dorthin kommen die Mengen ueber "Sichern & uebertragen".

**Reifen-Dienst**: Der Browser darf rc-kleinkram.de nicht direkt abrufen. Dafuer gibt es einen kleinen lokalen Dienst (`tools/reifen-dienst.mjs`, nur von diesem PC erreichbar). Er benoetigt Node.js und startet nach dem einmaligen Einrichten (siehe oben) von selbst; von Hand geht es weiterhin per Doppelklick auf `reifen-dienst-starten.cmd`. Das Fenster offen lassen, solange abgefragt wird. Neue Reifen des Haendlers kommen ueber **+ Reifen anlegen > Katalog aktualisieren** dazu (dauert ca. 30 Sekunden): Der Dienst liest die Kategorie neu ein, schreibt `tyre-catalog.js` und die App uebernimmt den neuen Stand sofort. Laeuft der Dienst nicht, bleibt der letzte Katalog nutzbar und die App zeigt einen Hinweis. Die Hersteller kommen aus dem Hersteller-Filter des Shops; steht Asphalt/Teppich nicht im Titel, wird die Produktbeschreibung ausgewertet. Selbst angelegte Hersteller und Modelle sowie bereits erfasste Reifen bleiben beim Aktualisieren erhalten.

## PDF-Import

Beim Import werden Name, Rennklasse, Gruppe und Rang gespeichert. Namen werden einheitlich als `Nachname, Vorname` abgelegt, Lizenz- und Fahrernummern werden nicht als Teil des Namens uebernommen.

Vertauschte Namen (z. B. `Christian, Kohrn`) werden nach jedem Fahrer- oder Ergebnis-Import erkannt: entweder weil die umgekehrte Schreibweise bereits bekannt ist oder weil vor dem Komma ein gaengiger Vorname steht. Ein Hinweis zeigt die gefundene Schreibweise und den Vorschlag; per Auswahl wird korrigiert. Bestaetigte Korrekturen werden gespeichert und bei spaeteren Importen automatisch angewendet, abgelehnte Namen werden nicht erneut abgefragt. Unterstuetzt werden zwei Zeitnahme-Programme:

- **RC-Timing / RCM** (z. B. Rheda): Einteilungen mit Ueberschriften wie `Fronti [PW Cup Fronti] - Qualifikation - Gruppe 1` bzw. `Fronti [PW Cup Fronti] - Finale B` (Rennklasse = Name in eckigen Klammern) sowie der Zeitplan mit Start- und Endzeiten.
- **Race-Control 2004** (z. B. Buende, Wagenfeld): Gruppeneinteilung (`Gruppe 1 • Fun`), Finallaufeinteilung (`A-Finale Fun`), Zeitplan Vorlaeufe (`Gruppe 1 - Fun 5:00 08:30 09:50 11:10`) und Zeitplan Finallaeufe (`13:00 1. C-Finale Touring 5:00`). Die Endzeit wird aus Startzeit und Dauer berechnet.

## Vergleichbare Loesungen

- **RC-Timing**: Rennsteuerung fuer verschiedene Klassen, Sprachautomatisierung, Live-Ergebnisse und AMB/MYLAPS-Transponder.
- **MYLAPS Speedhive**: Mobile Anzeige offizieller Ergebnisse, Live-Renndaten und Vergleich von Rundenzeiten.
- **RC Scoring Pro**: Bekanntes Rennmanagement-System fuer RC-Rennen; die konkrete Funktionsabdeckung sollte vor einer Produktentscheidung direkt geprueft werden.
