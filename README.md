# Heldenbogen

Charakterbögen für D&D nach den Regeln von 2024, gebaut für iPad und Handy. Die App rechnet Werte selbst, würfelt per Tipp, verwaltet Trefferpunkte, Zauberplätze, Ressourcen, Rasten und Stufenaufstiege und läuft auch offline.

## Nutzung

- **Aufrufen:** https://lasernoodlz.github.io/heldenbogen/
- **Auf den Home-Bildschirm:** in Safari auf Teilen, dann „Zum Home-Bildschirm“. Danach startet die App ohne Browserleiste und funktioniert offline.
- **Synchronisation:** Menü (Punkt oben rechts), dann „Mit Google anmelden“. Danach haben alle Geräte denselben Stand. Ohne Anmeldung liegen die Daten nur im Browser des Geräts.
- **Sicherung:** Menü, dann „Sicherung herunterladen“. Über „Datei laden“ kann man Sicherungen und einzelne Charakterdateien einspielen.

## Aufbau

Reines HTML, CSS und JavaScript ohne Build-Schritt.

| Datei | Inhalt |
|---|---|
| `js/rules.js` | Rechenkern: Modifikatoren, Fertigkeiten, RK, Zauberplätze, Ressourcen, Würfel, Rasten |
| `js/app.js` | Oberfläche |
| `js/character.js` | Charaktermodell |
| `js/store.js` | Speicher im Browser, Sicherung als Datei |
| `js/sync.js` | Firebase: Google-Anmeldung, Firestore unter `users/{uid}/…` |
| `data/spells.json` | 339 Zauber aus dem deutschen SRD 5.2.1 |
| `data/rules.json` | Klassen, SRD-Unterklassen, Zauberplatz- und EP-Tabellen |
| `sw.js` | Offline-Betrieb. Bei jeder Veröffentlichung `VERSION` erhöhen. |

Tests: `npm test`. Daten neu erzeugen: `node scripts/build-spells.mjs <SRD-HTML>`, `node scripts/build-features.mjs <SRD-Text>` und `node scripts/build-rules.mjs <Ordner mit Klassendaten>`.

Klassenmerkmale: Barde und Schule des Wissens kommen im Wortlaut aus dem SRD (`scripts/srd-features.json`), inklusive Spielmechanik (`AUTOMATION` in `build-rules.mjs`): Merkmale mit `uses` verbrauchen eine Anwendung einer Klassenressource, Merkmale mit `choice` speichern eine Auswahl. Charaktere verweisen per `key` auf diese Merkmale, die Migration in `js/character.js` ordnet ältere Spielstände zu.

## Eigene Inhalte

Im Code liegen nur Inhalte aus dem SRD. Zauber, Talente und Gegenstände aus anderen Büchern trägt man in der App selbst ein. Sie liegen dann nur im eigenen Konto bzw. auf dem eigenen Gerät und nicht in diesem Repository.

## Lizenz der Regeldaten

Diese App verwendet Inhalte aus dem System Reference Document 5.2.1 („SRD 5.2.1“) von Wizards of the Coast LLC, verfügbar unter https://www.dndbeyond.com/srd. Das SRD 5.2.1 ist unter der Creative Commons Attribution 4.0 International License lizenziert, verfügbar unter https://creativecommons.org/licenses/by/4.0/legalcode. Die Texte wurden für die App aufbereitet (Zerlegung in Felder, Silbentrennung korrigiert).

Heldenbogen ist eine inoffizielle Fan-App und wird nicht von Wizards of the Coast unterstützt.
