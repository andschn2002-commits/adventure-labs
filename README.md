# Adventure Labs Helfer

Eine einfache Web App (PWA) für Geocaching Adventure Labs.
Du siehst mehrere Adventure Labs auf einer Karte, findest alle Stationen und beantwortest die Fragen selbst.
Auf Deutsch, mit großer Schrift und ruhigem Design.

## Herkunft und Lizenz

Diese App ist eine verbesserte Version der freien App
[Power Walk Adventure](https://github.com/friendsoftheheron/pwa) (Version v0.7.0.5)
von **Friends of the Heron**. Vielen Dank an die ursprünglichen Autoren.

Lizenz: **EUPL 1.2** (siehe Datei `LICENCE`), wie beim Original.

Die Daten kommen von derselben Quelle wie beim Original: `https://heron.alwaysdata.net/data.json`.
Es gibt keine Anmeldung bei Geocaching und keinen Zugriff auf private Schnittstellen.

## Funktionen

* Liste aller Stationen in der Nähe, sortiert nach Entfernung
* Karte mit allen Stationen
* Große Frage, großes Antwortfeld oder große Auswahlknöpfe
* „Antwort prüfen“ nutzt die Prüfung des Originals und zeigt deutlich „Richtig“ oder „Leider falsch“
* Fortschritt pro Adventure Lab wird lokal gespeichert (auch ohne Internet)
* „In Adventure Lab öffnen“ kopiert deine Antwort und öffnet das Adventure Lab über den öffentlichen Link `https://labs.geocaching.com/goto/...`
* Installierbar auf dem Home Bildschirm (Manifest und Service Worker)
* Kartenbibliothek Leaflet und QR Bibliothek liegen lokal im Ordner `vendor`

## Lokal starten

    cd adventurelab-app
    python3 -m http.server 8080

Dann im Browser öffnen: http://localhost:8080/

Für das iPhone muss die App über HTTPS erreichbar sein, zum Beispiel mit GitHub Pages oder Netlify.

## Auf dem iPhone installieren

Lade den Inhalt dieses Ordners auf einen HTTPS Webhoster hoch, zum Beispiel GitHub Pages oder Netlify.
Die Datei index.html muss direkt im veröffentlichten Ordner liegen.
Öffne die Adresse auf dem iPhone in Safari und wähle Teilen und dann „Zum Home Bildschirm“.
Bei späteren Änderungen an den App Dateien bitte die Versionsnummer in js/config.js erhöhen,
damit gespeicherte Offline Dateien erneuert werden.
