# Einstellungen

**Einstellungen** unten in der Seitenleiste öffnet die Anwendungseinstellungen. Sie gelten für alle Workbenches; die Einstellungen eines einzelnen Workbenchs finden Sie unter **Workbench bearbeiten** (siehe [Workbenches](workbenches.md)). Änderungen auf einer Seite bleiben ein Entwurf, bis Sie oben rechts **Speichern** drücken; **Abbrechen** verwirft sie. Änderungen am Erscheinungsbild sehen Sie sofort auf dem Bildschirm, schon vor dem Speichern. Wenn Sie eine Seite mit nicht gespeicherten Änderungen verlassen, fragt VERA, ob Sie sie verwerfen oder bleiben möchten. **Zurück zu Workbenches** führt Sie zurück zu Ihrer Arbeit.

| Seite | Was sie festlegt |
|---|---|
| **Anbieter** | Zugang zu KI-Modellen; siehe [Anbieter und Modelle](providers.md) |
| **Webzugriff** | Websuche und Lesen von Webseiten für den Agenten |
| **Darstellung und Sprache** | Sprache, Design und Textgrößen |
| **Befehle** | Die Shell für Agentenbefehle und neue Terminals |
| **Rollen** | Ihre eigenen Rollen für den Agenten neben den gesperrten integrierten Rollen |
| **Tastenkombinationen** | Ihre eigenen Tastenkombinationen |
| **Aktualisierungen** | Wie VERA sich selbst aktualisiert |
| **Daten & Datenschutz** | Vollzugriff für delegierte Aufgaben, Gedächtnis, Desktop-Benachrichtigungen und Hintergrundbetrieb |
| **Über** | Version, Laufzeit, Lizenz und Komponenten von Drittanbietern |
| **Diktat** | Lokale Whisper-Modelle und gesprochene Sprache |

## Chats importieren

Öffne **Chats importieren**, um lokale Unterhaltungen aus Claude-Code-Projekten und Codex-Sitzungsordnern zu sehen. Für jede Quelle kannst du einen anderen Ordner auswählen. Markiere Unterhaltungen, wähle die Ziel-Workbench und klicke auf **Auswahl importieren**. VERA öffnet die Quelldateien nur zum Lesen.

VERA importiert sichtbare Nachrichten von Nutzer und Assistent in separate Sitzungen. Beim erneuten Import in dieselbe Workbench erscheint die Unterhaltung als bereits importiert. Wenn du in einer importierten Sitzung eine neue Nachricht sendest, kann der sichtbare Verlauf dem gewählten Anbieter als Kontext dienen.

Wähle bei der manuellen Quellenauswahl den Ordner `projects` von Claude Code oder den Profilordner von Codex. VERA liest unkomprimierte JSONL-Transkripte. Bei einer zurückgesetzten Claude-Unterhaltung importiert VERA den Zweig, mit dem Claude Code sie fortsetzt; ist dieser Zweig unvollständig, nennt die Zeile den Grund. Ein Chat, der noch geschrieben wird, schlägt mit diesem Grund fehl: Importiere ihn erneut, wenn er beendet ist.

## Daten & Datenschutz

### Benachrichtigungen

Der **Benachrichtigungston** ist standardmäßig aus. **Klassische Töne** umfasst 16 Signale wie Glocke und Ping. Über **Töne importieren** fügst du lokale PCM-WAV-Ausschnitte zu **Kino** hinzu. Jeder Ausschnitt muss 0,3–5 Sekunden lang und höchstens 4 MiB groß sein. VERA kopiert die Dateien in das aktuelle Profil.

Wähle einen Ton unter **Klassische Töne** oder **Kino** und verwende **Ton anhören**, um ihn vor dem Speichern zu hören. VERA spielt den gespeicherten Ton bei Desktop-Hinweisen ab, auch wenn das Fenster im Infobereich liegt.

Unter **Abschluss eines Durchlaufs** stehen **Nie**, **Im Hintergrund** (Standard) und **Immer** zur Wahl. VERA ist im Hintergrund, wenn sein Fenster minimiert, ausgeblendet oder nicht fokussiert ist.

Die Option **Freigabeanfragen im Hintergrund** ist standardmäßig aktiviert. Prüfe und beantworte Anfragen in VERA. Offene Anfragen erscheinen in der Seitenleiste und im Chatverlauf.

**Benachrichtigungen zu Fragen** ist standardmäßig aktiviert. VERA benachrichtigt dich im Hintergrund, wenn eine Sitzung auf eine Antwort wartet. Die Frist für die empfohlene Antwort wird separat im Workbench eingestellt. Ein Klick auf einen aktuellen Hinweis öffnet die Sitzung und setzt den Fokus auf die offene Frage. Du kannst auch über Aktivität oder im Chat antworten.

Klicke auf das Banner eines Hinweises, während VERA läuft, um die zugehörige Sitzung zu öffnen. VERA fragt nach, bevor ungespeicherte Änderungen verworfen werden.

Unter Windows setzen Desktop-Hinweise eine installierte Version von VERA voraus. Die portable ZIP-Version nutzt die Sitzungsanzeigen, Freigabekarten und Fragekarten in VERA; dort sind die Benachrichtigungseinstellungen und Töne nicht verfügbar, und die Seite weist darauf hin. Unter Linux benötigen Desktop-Hinweise einen Benachrichtigungsdienst. In unterstützten Umgebungen entscheidet das Betriebssystem, ob es Hinweise anzeigt, während VERA läuft. Wenn Hinweise ausbleiben, prüfe die Systembenachrichtigungen für VERA und den Modus „Nicht stören“. Die Sitzungsanzeigen, Freigabekarten und Fragekarten bleiben in VERA verfügbar.

### Delegierte Aufgaben

Ändern Sie **Vollzugriff für delegierte Aufgaben erlauben** und klicken Sie auf **Speichern**. VERA bittet vor dem Aktivieren um Bestätigung. Die verfügbaren Modi stehen unter [Berechtigungen](permissions.md).

### Hintergrundbetrieb

**Computer wach halten** verhindert den automatischen Energiesparmodus, solange VERA läuft. Der Bildschirm kann sich weiterhin ausschalten. Beim Schließen eines Laptopdeckels gelten die Energieeinstellungen des Betriebssystems.

**Beim Schließen in den Infobereich minimieren** lässt VERA und laufende Sitzungen im Hintergrund weiterlaufen, wenn du das Fenster unter Windows oder Linux schließt. Wähle **VERA öffnen** im Infobereich oder starte VERA erneut, um dasselbe Fenster zu öffnen. Wähle **VERA beenden**, um die Anwendung zu beenden. Würde das Schließen des Fensters oder das Beenden von VERA einen laufenden Durchlauf, ein laufendes Programm oder eine wartende Freigabe stoppen, fragt VERA vorher nach. Ein Linux-Desktop ohne Symbole im Infobereich, zum Beispiel GNOME ohne passende Erweiterung, kann VERA nicht im Hintergrund halten; das Schließen des Fensters beendet VERA dann.

**VERA bei der Anmeldung starten** öffnet VERA ohne Fenster im Infobereich, wenn du dich am Computer anmeldest. So laufen [geplante Aufgaben](scheduled-tasks.md) auch nach einem Neustart. Beim Einschalten wird auch **Beim Schließen in den Infobereich minimieren** eingeschaltet; schaltest du jene Option aus, wird auch diese ausgeschaltet. Hat der Desktop keinen Infobereich, öffnet VERA sein Fenster. Schaltest du den Start in den Windows-Einstellungen aus, erscheint die Option als ausgeschaltet. Sie steht in der installierten VERA-Version und im AppImage zur Verfügung, nicht in der portablen ZIP-Version. Mit der Deinstallation von VERA endet der Start.

Diese Optionen sind standardmäßig deaktiviert und werden mit **Speichern** wirksam.

## Darstellung und Sprache

- **Sprache der Oberfläche**: **System**, **English**, **Română**, **Deutsch** oder **Français**. **System** verwendet die Sprache Ihres Betriebssystems, wenn es eine dieser vier ist, sonst Englisch. Datums- und Zahlenformate folgen der Sprache der Oberfläche, und auch die Hilfe wird in dieser Sprache angezeigt.
- **Design**: **Hell**, **Dunkel**, **Soft CRT**, **Ivory Terminal**, **Sage Terminal**, **DOS Classic**, **Cobalt ’89**, **Program Desk ’92**, **Field Console**, **Silverline Light**, **Silverline Dark**, **Glacier**, **Night Orbit** oder **System**. Soft CRT verwendet dezente Grüntöne für App und Terminal.
- Drei getrennte Textgrößen, jeweils von **Sehr klein** bis **Maximal**, mit Vorschau:
  - **Textgröße der Oberfläche**: Menüs, Beschriftungen, Schaltflächen und das Layout darum herum.
  - **Textgröße der Unterhaltung**: die Nachrichten einer Sitzung.
  - **Textgröße für Code und Ausgaben**: Codeblöcke, Werkzeugausgaben und Dateiinhalte.
- **Standardtextgrößen wiederherstellen** setzt alle drei auf ihre Standardwerte zurück.

## Tastenkombinationen

Die Seite listet jeden Befehl mit seiner Tastenkombination auf. Sie können Kombinationen hinzufügen, ändern oder entfernen; **Standard wiederherstellen** und **Alle Standards wiederherstellen** machen Ihre Änderungen rückgängig. Kombinationen verwenden Ctrl, optional mit Alt oder Shift, und einen Buchstaben, eine Ziffer, ein Komma oder einen Schrägstrich; VERA lehnt reservierte oder bereits belegte Kombinationen ab. Die Standardliste finden Sie unter [Tastenkombinationen](shortcuts.md).

## Aktualisierungen

- **Aktualisierungsmodus**: **Aus**, **Benachrichtigen** oder **Automatisch herunterladen**. Mit **Benachrichtigen** informiert VERA Sie über eine neue Version und lädt sie erst herunter, wenn Sie **Aktualisierung herunterladen** wählen.
- **Kanal**: **Stabil** oder **Beta (einschließlich stabil)**.
- **Jetzt prüfen** prüft sofort, auch wenn der Modus **Aus** ist. Andernfalls prüft VERA beim Start und alle sechs Stunden oder im **Intervall der Updateprüfung** aus den [erweiterten Einstellungen](advanced-settings.md).

Wenn ein Update heruntergeladen wurde, wählen Sie **Zum Aktualisieren neu starten**. VERA wartet, bis alle laufenden Durchläufe und ausstehenden Freigaben abgeschlossen sind. Jedes Update wird vor der Installation überprüft, und VERA installiert nie eine ältere Version.

Die portable Version kündigt Updates nur an: Öffnen Sie den Download-Link und ersetzen Sie dann den Anwendungsordner. Eine Linux-Installation per `.deb` wird mit apt aktualisiert. Fügen Sie das VERA-Repository einmal hinzu:

1. Installieren Sie seinen Signaturschlüssel: `wget -qO- https://github.com/DDP-Engineering/2026_Virtual_Embedded_Rig_Assistant/releases/latest/download/vera-archive-keyring.gpg | sudo tee /usr/share/keyrings/vera-archive-keyring.gpg > /dev/null`
2. Fügen Sie das Repository hinzu: `echo "deb [signed-by=/usr/share/keyrings/vera-archive-keyring.gpg] https://github.com/DDP-Engineering/2026_Virtual_Embedded_Rig_Assistant/releases/latest/download/ /" | sudo tee /etc/apt/sources.list.d/vera.list`
3. Aktualisieren Sie VERA mit dem System: `sudo apt update && sudo apt upgrade`

Ohne das Repository wählen Sie auf der Seite **Aktualisierungen** **Download-Link öffnen** und installieren die heruntergeladene Datei mit `sudo apt install ./VERA-<v>-linux-amd64.deb`.

**Aus** stoppt auch die tägliche Prüfung des Plugin-Katalogs; **Nach Updates suchen** auf der Seite **Plugins** funktioniert weiterhin.

## Webzugriff

Der Webzugriff erlaubt dem Agenten, das öffentliche Web zu durchsuchen, öffentliche Seiten zu lesen und Dateien aus dem Internet oder Ihrem lokalen Netzwerk herunterzuladen, etwa vom Webserver eines Geräts. Das Lesen einer Seite läuft über den Suchanbieter und erreicht daher nur öffentliche Seiten; Downloads und der interaktive Browser verbinden sich von Ihrem Computer aus und erreichen auch die Geräte in Ihrem Netzwerk. Er ist standardmäßig aktiviert, mit Exa im anonymen Modus.

1. Aktivieren oder deaktivieren Sie **Webzugriff aktivieren**.
2. Wählen Sie den **Suchanbieter**: Exa, Tavily oder Brave.
3. Wählen Sie den **Zugriffsmodus**: **Anonym — kein Konto erforderlich** oder **Meinen API-Schlüssel verwenden**, und geben Sie dann den Schlüssel ein. Brave benötigt immer einen Schlüssel und kann nur suchen, keine Seiten lesen.
4. Wählen Sie **Speichern** und dann **Verbindung testen**.

Nur der Suchtext und die Adressen, die der Agent anfordert, verlassen Ihren Computer; VERA lädt für eine Suche keine Projektdateien hoch. Die anonyme Nutzung unterliegt den Limits des Anbieters. Webergebnisse werden als nicht vertrauenswürdige Inhalte behandelt, und der Agent zitiert sie mit ihren öffentlichen Links. Wählen Sie einen Quellenverweis, um dessen öffentlichen Link im Browser zu öffnen.

Das Ausschalten des Webzugriffs stoppt auch laufende Suchen und Downloads. Einzelne Workbenches können die Webwerkzeuge unter **Workbench bearbeiten** → **Werkzeuge** deaktivieren.

### Interaktiver Browser

Wählen Sie unter **Einstellungen → Webzugriff** die Aktion **Browser-Laufzeit installieren**, um Chromium herunterzuladen und zu prüfen. Ein unterbrochener Download wird fortgesetzt. Sie können die Installation abbrechen oder die Laufzeit entfernen. Wählen Sie **Interaktiven Browser in VERA aktivieren** und **Interaktiven Browser in dieser Workbench erlauben**. Beide Schalter sind anfangs aus. Ohne Netzwerk wählen Sie **Aus Datei installieren…** und das Archiv der Browser-Laufzeit aus einer VERA-Lieferung (siehe [Offline-Installation](offline-install.md)).

Geben Sie im Chat unter **Ursprung** den genauen Ursprung ein, etwa `https://example.com` oder ein Gerät in Ihrem Netzwerk wie `http://192.168.1.20:8080`, und wählen Sie **Zugriff gewähren**. Geben Sie das Protokoll und gegebenenfalls einen abweichenden Port an. Jeder Chat hat eigene Freigaben und ein eigenes Fenster. Geben Sie weitere Ursprünge für Weiterleitungen oder Ressourcen einzeln frei.

Bitten Sie den Agenten, eine Seite zu lesen oder einem Link zu folgen. Der Chat zeigt die Aktivität und die freigegebene Seite. **Browser anzeigen** bringt den Tab nach vorn. **Surfen stoppen** beendet den laufenden Agentenvorgang und bricht den Browser-Vorgang ab. **Zugriff widerrufen** und **Browser schließen** beenden die temporäre Sitzung und löschen die Freigaben. Das Schließen des Fensters, das Ausschalten eines Schalters oder das Entfernen der Laufzeit widerruft den Zugriff. Verwenden Sie den verwalteten Download für unterstützte Dateien.

Wenn der Browser nach einem Ladefehler geschlossen wird, geben Sie den Zugriff vor dem nächsten Versuch erneut frei.

## Über

**Über** zeigt die Anwendungsversion, Plattform, Architektur, ob VERA als portable Version läuft, das Gebietsschema des Systems, die Laufzeitversionen, die Lizenz und die Liste der Drittanbieterkomponenten mit ihren Lizenzen.

## Rollen

Einstellungen → Rollen funktioniert wie eine Theme-Auswahl. Wählen Sie unter **Rolle** eine Rolle, um ihren Inhalt zu sehen:

- **Name**
- **Beschreibung**, die als Tooltip erscheint und dem Agenten gezeigt wird, wenn er eine Rolle für delegierte Arbeit wählt
- **Identität**, die „You are VERA, …“ ergänzt, zum Beispiel „a firmware auditor“
- **Anweisungen**, eine pro Zeile, höchstens 30

Integrierte Rollen tragen ein Schloss: Sie können nicht geändert oder gelöscht werden, daher bleiben **Bearbeiten** und **Löschen** für sie deaktiviert.

- **Klonen** kopiert die gewählte Rolle samt Anweisungen in eine neue Rolle, die Sie ändern können; Sie können bis zu 50 Rollen festlegen. Eine unveränderte Kopie einer integrierten Rolle verhält sich genau wie das Original.
- **Basiert auf** gibt Ihrer Rolle die Regeln, die eine integrierte Rolle außerhalb ihrer Anweisungen hinzufügt; der Elektronik-Assistent fügt seine Regeln zum Zitieren von Quellen und zum Nicht-Raten von Werten hinzu.
- Öffnen Sie **Prompt-Vorschau**, um den System-Prompt der gewählten Rolle oder beim Bearbeiten der ungespeicherten Rolle mit der aktiven Workbench zu lesen.
- **Speichern** oben rechts legt sie in den VERA-Einstellungen auf diesem Computer ab, für alle Workbenches. Ihre Rollen erscheinen nach den integrierten Rollen in **Rolle** neben dem Nachrichtenfeld und in den Workbench-Einstellungen.
- **Bearbeiten** ändert eine Ihrer Rollen, auch ihren Namen, ab der nächsten Anfrage jeder Sitzung, die sie verwendet.
- **Löschen** fragt zuerst nach; Workbenches mit dieser Rolle wechseln zu Elektronik-Assistent, und Sitzungen mit dieser Rolle wechseln zur Rolle ihrer Workbench.

## Shell-Befehle

Unter Einstellungen → Befehle Automatisch, PowerShell 7, Windows PowerShell, Cmd, Bash oder Benutzerdefiniert wählen und speichern. Installierte Varianten werden in Suchpfaden und Standardordnern erkannt; fehlende Varianten sind deaktiviert. Benutzerdefiniert akzeptiert einen Programmnamen oder absoluten Pfad. Automatisch bevorzugt unter Windows PowerShell 7, Windows PowerShell und dann Cmd; Linux bevorzugt Bash und dann sh. PowerShell nutzt nicht interaktive UTF-8-Befehle ohne Profil. Bash verwendet `-lc`; Anmeldeprofile können die Umgebung ändern. Unter Windows ist Bash eine native Shell wie Git Bash; der alte WSL-Launcher wird nicht gewählt. Cmd nutzt `/d /s /c` und eine Befehlszeile mit `&` oder `&&`; interne Befehle geben in der Windows-Codepage aus. Für UTF-8-Ausgabe PowerShell oder Bash verwenden. Die Wahl gilt für künftige Agentenbefehle und neue Terminals; vorhandene Terminals behalten ihre Shell. Eine ausdrücklich gewählte, fehlende Shell meldet einen Fehler.

## Diktat

Wählen Sie **Whisper Small** (empfohlen) oder **Whisper Base** (kompakt). Für jedes Modell sehen Sie die Downloadgröße und den Installationsstatus. Klicken Sie auf **Herunterladen** und verfolgen Sie den Fortschritt. **Abbrechen** verwirft den begonnenen Download; ein vom Netzwerk unterbrochener wird fortgesetzt. Meldet VERA einen fehlgeschlagenen Download oder beschädigte Dateien, wählen Sie **Erneut versuchen**. Geben Sie bei Bedarf Speicherplatz frei. Ohne Netzwerk wählen Sie beim Modell **Aus Datei installieren…** und dessen Archiv aus einer VERA-Lieferung.

Wählen Sie nach der Installation **Modell verwenden**. VERA speichert die Auswahl über Neustarts hinweg. **Entfernen** löscht die Dateien des Modells und hebt die Auswahl auf, wenn dieses Modell aktiv war. Falls das Entfernen fehlschlägt, schließen Sie Apps, die die Modelldateien nutzen, und wählen Sie **Erneut versuchen**. Die Modelle liegen in den VERA-Anwendungsdaten und stehen allen Workbenches zur Verfügung.

Unter **Gesprochene Sprache** wählen Sie **Automatische Erkennung** oder die Sprache, die Sie sprechen möchten.

Wählen Sie **Zum Sprechen gedrückt halten** (Standard) und halten Sie beim Sprechen die Mikrofontaste oder deren Tastenkombination gedrückt. Im Modus **Zum Starten oder Stoppen drücken** beenden Sie die Aufnahme durch erneutes Drücken. Über **Tastenkombination hinzufügen** im Tab Diktat weisen Sie eine Kombination für VERA zu. Reservierte und bereits belegte Kombinationen werden abgelehnt. Die Mikrofontaste funktioniert auch ohne Tastenkombination.
