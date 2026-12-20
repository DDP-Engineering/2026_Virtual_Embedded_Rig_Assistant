# Erste Schritte

Diese Seite führt Sie vom ersten Start bis zu einer ersten Antwort mit Quellenverweisen. Das dauert einige Minuten, zuzüglich der Zeit, die VERA zum Indizieren Ihrer Dokumente benötigt.

## Was Sie benötigen

- VERA, installiert unter Windows x64 oder Linux x64. Ohne Netzwerk siehe [Offline-Installation](offline-install.md).
- Zugang zu einem KI-Modell: einen OpenAI-API-Schlüssel, ein ChatGPT-Abonnement oder einen lokalen Modellserver wie LM Studio oder Ollama.
- Einen Projektordner auf einem lokalen Laufwerk, idealerweise mit seiner Dokumentation (Datenblätter, Referenzhandbücher, Schaltpläne als PDF, Notizen in Markdown).

## Erster Start

VERA öffnet sich auf **Start**, wo Ihre **Workbenches** aufgelistet sind und **Workbench erstellen** angeboten wird. Die Seitenleiste enthält **Neuer Workbench**, **Workbench öffnen** und **Plugins**; **Einstellungen** befindet sich unten in der Seitenleiste.

Um zuerst die Sprache der Oberfläche zu ändern, öffnen Sie **Einstellungen** → **Darstellung und Sprache** und wählen Sie unter **Sprache der Oberfläche** eine Sprache.

## Schritt 1: einen Anbieter verbinden

1. Öffnen Sie **Einstellungen** → **Anbieter**.
2. Wählen Sie eine dieser Möglichkeiten:
   - ChatGPT-Abonnement: Wählen Sie **Anbieter hinzufügen**, als **Anbieter** das **ChatGPT-Abonnement** und dann **Mit ChatGPT anmelden** und schließen Sie die Anmeldung in Ihrem Browser ab.
   - API-Schlüssel oder lokaler Server: Wählen Sie **Anbieter hinzufügen**, wählen Sie den **Anbieter** (**OpenAI-API**, LM Studio, Ollama oder **Anderer kompatibler Anbieter**), füllen Sie die Felder aus und wählen Sie **Speichern**.
3. Wählen Sie **Testen** neben der Verbindung. Alle vier Schritte (**Erreichbarkeit**, **Authentifizierung und Modell**, **Werkzeugaufrufe**, **Streaming**) sollten **Bestanden** anzeigen.

Details finden Sie unter [Anbieter und Modelle](providers.md).

## Schritt 2: einen Workbench erstellen

1. Wählen Sie **Neuer Workbench**.
2. Wählen Sie **Ordner auswählen** und wählen Sie Ihren Projektordner. Der Name wird aus dem Ordnernamen übernommen.
3. Prüfen Sie unter **Dokumente & RAG** die Dokumentationsordner, die VERA gefunden hat, oder verwenden Sie **Ordner hinzufügen…**.
4. Wählen Sie **Workbench erstellen**.

VERA öffnet eine Sitzung mit Fokus auf dem Nachrichtenfeld und beginnt im Hintergrund mit der Indizierung. Sie können bereits chatten; die Symbolleiste in **Dateien** zeigt die Aktivität und die Workbench-Übersicht den detaillierten Fortschritt. Siehe [Workbenches](workbenches.md) und [Dokumente und Suche](documents-and-search.md).

## Schritt 3: eine erste Frage stellen

1. Verwenden Sie die beim Erstellen des Workbenchs geöffnete Sitzung. Wählen Sie **Neue Sitzung** für eine weitere Unterhaltung.
2. Wählen Sie in den Steuerelementen des Nachrichtenfelds ein **Modell**. Lassen Sie den Berechtigungsmodus vorerst auf **Nachfragen**.
3. Geben Sie eine Frage zu Ihrem Projekt ein, zum Beispiel „Wie hoch ist der maximale SPI-Takt des Sensors, und welche Pins verwendet er?“, und drücken Sie Enter.

Der Agent durchsucht Ihre Dokumente, liest die relevanten Seiten und antwortet. Quellen-Chips in der Antwort nennen die Quelle; wählen Sie einen aus, um das Dokument an der zitierten Seite, Überschrift oder Zeile zu öffnen.

Möchte der Agent eine Datei ändern oder ein Programm ausführen, fragt er zuerst mit einer Freigabekarte nach. Siehe [Berechtigungen](permissions.md).

## Nächste Schritte

- Verwenden Sie die VERA-Kommandozeile im Terminal. Öffnen Sie unter Windows den Installationsordner oder den entpackten ZIP-Ordner und führen Sie `./vera-cli.cmd --help` aus. Mit dem Linux-deb-Paket verwenden Sie `vera-cli --help`. Entpacken Sie das AppImage mit `--appimage-extract` und führen Sie `./squashfs-root/vera-cli --help` aus.
- Lassen Sie den Agenten mit den Werkzeugen an Ihrem Laborplatz arbeiten: [Plugins](plugins.md).
- Erfahren Sie, wie Sitzungen, das Steuern laufender Durchläufe und der Export funktionieren: [Chat und Sitzungen](chat-and-sessions.md).
- Passen Sie Textgrößen, Design und Aktualisierungen an: [Einstellungen](settings.md).

## Offline-Terminalvorschau ausprobieren

Starte im Terminal unter Windows `.\vera-cli.cmd chat --lang de` aus dem VERA-Ordner. Unter Linux verwende nach der Installation `vera-cli chat --lang de` (im entpackten Paket `./vera-cli`). Eingabe sendet deinen Text und startet eine feste Beispielantwort. Während der Wiedergabe kannst du weiterschreiben oder die Fenstergröße ändern. Umschalt+Eingabe oder Strg+J fügt eine Zeile ein, Esc stoppt die Wiedergabe und Strg+C beendet die Vorschau. Die Texte bleiben nur für die Dauer der Vorschau im Speicher.

## Im Terminal mit einem Modell chatten

Öffne eine vorhandene VERA-Workbench mit dem installierten Starter. Ersetze den Ordner, die Serveradresse und die Modell-ID im Beispiel.

```text
vera-cli chat --workbench "./board" --provider custom --base-url http://localhost:1234/v1 --model MODEL_ID --lang de
```

Eingabe sendet jede Nachricht in derselben Sitzung. Esc bricht die aktuelle Runde ab, auch wenn sie auf eine Entscheidung wartet. Strg+C schließt den Chat. Zum Fortsetzen verwende die angezeigte ID mit `--session` und dieselbe Workbench.

Starte `vera-cli chat --workbench "./board"`, um Profil, Modell, Werkzeuge, Plugins und Skills von VERA Desktop zu verwenden. Mit `--model <provider/model>` wählst du ein Modell für diese Sitzung. Für dein ChatGPT-Abonnement füge `--provider chatgpt` hinzu. VERA verwendet die gespeicherte Anmeldung oder öffnet bei Bedarf den Browser. Falls die Rückleitung fehlschlägt, füge die letzte Weiterleitungs-URL im wartenden Terminal ein und drücke die Eingabetaste. Die Eingabe bleibt verborgen. Esc oder Strg+C bricht die Anmeldung ab.

Mit `/` öffnest du die Befehlsliste. Die ersten Buchstaben filtern sie. Mit ↑/↓ wählst du einen Befehl, Tab ergänzt seinen Namen, Enter führt ihn aus und Esc kehrt zur Eingabe zurück.

Starte `vera-cli` in einer Workbench oder einem ihrer Unterordner, um eine Sitzung zu öffnen. `/help` zeigt die Befehle und `/status` die Workbench, die Sitzung und das Modell. Wähle mit `/model` oder `/reasoning`, den Pfeiltasten und Enter.

Mit `/providers` verbindest du ChatGPT, OpenAI, einen gehosteten Anbieter, LM Studio oder einen OpenAI-kompatiblen Server. Wähle eine Verbindung zum Bearbeiten, Testen, Auswählen der Modelle oder Trennen. Der Test sendet Anfragen an den Anbieter. Mit der Leertaste wählst du Modelle aus, mit Enter speicherst du die Auswahl im Profil. Für die erste lokale Verbindung gib unter `/providers add lmstudio` den Namen und die Server-URL ein, wähle ein Modell und prüfe die Tokenlimits. Strg+U leert ein Feld. Gib API-Schlüssel und Weiterleitungs-URLs nur im verdeckten Feld ein. Ohne geschützte Speicherung zeigt das Feld Unverschlüsselt, und der Schlüssel wird unverschlüsselt gespeichert.

Wähle mit `/workbench` eine der letzten Workbenches oder gib den Ordner ein. `/new` startet eine Sitzung und `/resume` listet aktive Gespräche in der Workbench auf. Auch `/resume <id>` ist möglich. Ändere den Titel mit `/rename` und bestätige `/archive` mit Enter. Esc bricht ab. Schließe vor einem Wechsel den aktuellen Durchgang und alle offenen Entscheidungen ab.

Verwalte Plugins, Werkzeuge und Skills der aktuellen Workbench mit `/plugins`, `/tools` und `/skills`. Tippe zum Filtern, wähle mit ↑/↓ und öffne mit Enter die Details und Aktionen. Enter führt die Aktion aus, F5 aktualisiert die Liste und Esc geht zurück. Änderungen gelten ab der nächsten Runde. Jeder Befehl unterstützt auch `list`, `info <id>`, `enable <id>` und `disable <id>`. `/skills show <name>` zeigt den Skill-Text lokal an.

Drücke in `/tools` die Leertaste, um das markierte Werkzeug ein- oder auszuschalten. VERA speichert die Änderung sofort in der Workbench.

In `/plugins` öffnet F3 den Katalog und F4 die Eingabe für Ordner oder ZIP-Dateien. Mit `/plugins review <absoluter Pfad>` prüfst du ein Paket, mit `/plugins install <absoluter Pfad>` installierst du es im Profil. `/plugins install catalog <id>` wählt ein Katalogpaket. `/plugins trust <id>` vertraut der geprüften Workbench-Kopie auf diesem Rechner. Prüfe SHA-256, Quelle, Programmdefinitionen und Regeln mit ↑/↓. Bestätige mit `ja` und Enter oder brich mit Esc ab. Aktiviere Plugins separat. `/plugins provision <id>` richtet die Programme ein. `/plugins configure <id>` zeigt die Einstellungen. Wähle einen geheimen Wert und drücke Enter, um Zugangsdaten im Profil zu speichern oder zu ersetzen. Gib Geheimnisse nur im verdeckten Feld ein. Ohne geschützte Speicherung werden sie unverschlüsselt gespeichert.

`/settings` öffnet die gemeinsamen Profileinstellungen. Wähle Sprache, drücke Enter, wähle eine Sprache und bestätige mit Enter. Starte das Terminal neu. Die Option `--lang` hat Vorrang.

`/logins` öffnet die Anmeldungen, die der Agent lesen kann, wie **Einstellungen → Anmeldungen**. Wähle eine Anmeldung zum Bearbeiten oder **Anmeldung hinzufügen**. Das Passwortfeld ist verborgen; lass es leer, um das gespeicherte Passwort zu behalten. **Anmeldung entfernen** fragt vor dem Löschen nach. `/settings` führt sie als **Anmeldungen**.

Öffne Webzugriff und wähle Anbieter und Anmeldung. Gib den Schlüssel im maskierten Feld ein. Der Verbindungstest berücksichtigt den gespeicherten Webzugriff. Esc stoppt den Test oder geht zurück. Stelle den interaktiven Browser für Profil und Workbench getrennt ein. Installiere den Browser in Desktop. Speichern übernimmt die Änderungen und ersetzt einen gespeicherten Schlüssel, Abbrechen verwirft sie. Bestätigtes Löschen eines Schlüssels wirkt sofort. Falls sicherer Speicher fehlt, wird der Schlüssel unverschlüsselt gespeichert.

`/advanced` öffnet Limits und erweiterte Einstellungen der Workbench. Beide Befehle akzeptieren `profile`, `workbench` oder `session`. Nutze ←/→ oder starte mit `/settings profile`, `/settings workbench` oder `/settings session`. Tippe zum Filtern, wähle mit ↑/↓ und drücke Enter zum Bearbeiten und erneut zum Speichern. Entf entfernt einen eigenen Wert, F5 aktualisiert und Esc geht zurück. Standardmodell und Standardberechtigungen gelten für neue Sitzungen. Nutze `/permissions` für diese Sitzung. Lies die Warnung vor dem Aktivieren von Bypass.

Die Zeile unter dem Entwurf zeigt Modell, verfügbare Denkstufe, Kontextauslastung und Berechtigungen. `/status` zeigt Details. `~` bedeutet geschätzt und `—` unbekannt. Die Prozentsätze beziehen die Anfragegröße auf das gesamte Kontextfenster oder das Eingabebudget.

Öffne `/statusline` oder wähle `statusline` in `/settings`. Mit ←/→ wählst du den Bereich, mit 1/2/3 das Layout und mit ↑/↓ das Feld. Leertaste schaltet es um, +/− verschiebt es. Enter speichert, Esc verwirft und Entf zeigt das Zurücksetzen als Vorschau. VERA prüft die lokalen Einstellungen für Sitzung, Workbench und Profil in dieser Reihenfolge, dann gilt Kompakt.

Mit `/context` siehst du die Nutzung von Kontextfenster und Eingabebudget. `~` kennzeichnet Schätzwerte. Bestätige `/compact`, um frühere Nachrichten zusammenzufassen. Der Verlauf bleibt erhalten. Ist keine Zusammenfassung möglich, zeigt VERA den bekannten Grund an.

Wähle mit `/export` Markdown oder JSON und gib den absoluten Pfad einer neuen `.md`- oder `.json`-Datei außerhalb von `.vera` und des VERA-Profils ein. Prüfe das Ziel; der Export enthält die Sitzung so, wie sie gespeichert ist. Mit Enter bestätigst du den Export oder die Zusammenfassung, mit Esc brichst du vor dem Start ab.

In der Kopfzeile stehen die installierte Version und Neuerungen. `/changelog` öffnet die Versionshinweise und `/hotkeys` die Tastenkürzel. Bei aktivierter Update-Prüfung erscheinen verfügbare Updates. Mit Bild auf und Bild ab blätterst du im Gespräch, auch in den letzten Nachrichten einer fortgesetzten Sitzung. Strg+Ende folgt wieder der Ausgabe. `/reload` lädt Einstellungen, Plugins und Skills der Workbench neu. `/login` und `/logout` öffnen die ChatGPT-Bestätigung im gemeinsamen Profil. Auch `/quit` beendet die Sitzung im Terminal.

Gib bei `/import` den absoluten Pfad eines lokalen VERA-JSON-Exports außerhalb des Profils und von `.vera` an (bis 8 MiB und 20.000 Ereignisse). Prüfe Datei, Prüfsumme, Nachrichtenanzahl und Ziel-Workbench. Esc bricht ab. Enter erstellt eine eigene Sitzung aus Nutzer- und Assistententext. VERA ignoriert Anhänge, Aktionen und Berechtigungen. Spätere Anfragen können diesen Verlauf an den gewählten Anbieter senden. Importiere nur vertrauenswürdige Gespräche.

Drücke F2, um eine Anfrage zu prüfen. Gib `approve` oder `deny` ein. Bei einem Bestätigungswort gib `approve` gefolgt von diesem Wort ein. Beantworte Fragen mit der Nummer einer Option oder mit Freitext, oder brich mit `/cancel` ab. Esc führt zum Entwurf zurück. Mit `/exit` oder Strg+C schließt du das Terminal. Mit `/text 2` sendest du den wörtlichen Text `2`.
