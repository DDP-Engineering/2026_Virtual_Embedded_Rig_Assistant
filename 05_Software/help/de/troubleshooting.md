# Fehlerbehebung

## Der Agent antwortet nicht

- Öffnen Sie **Einstellungen** → **Anbieter** und wählen Sie **Testen** an der Verbindung, die die Sitzung verwendet. Der fehlgeschlagene Schritt zeigt Ihnen, wo Sie suchen müssen; siehe [Anbieter und Modelle](providers.md).
- **… ist nicht erreichbar**: Der lokale Server läuft nicht, oder die Adresse oder das Netzwerk ist falsch.
- **Authentifizierung fehlgeschlagen**: Geben Sie den Schlüssel erneut ein oder melden Sie sich erneut mit ChatGPT an.
- **Das Kontextlimit wurde erreicht**: Kürzen Sie die Eingabe, starten Sie eine neue Sitzung oder korrigieren Sie das Kontextfenster einer benutzerdefinierten Verbindung.
- Ein hängender Durchlauf lässt sich jederzeit mit **Stoppen** beenden.

## VERA hinter einem Proxy

VERA hat keine eigene Proxy-Einstellung.

- Die Desktop-App verwendet die Proxy-Einstellungen und den Zertifikatsspeicher des Betriebssystems für Modellverbindungen, Websuche und Web-Lesen sowie Downloads über HTTPS. Ein Proxy, der Benutzername und Passwort verlangt, wird nicht unterstützt. Downloads über unverschlüsseltes HTTP und der interaktive Browser verbinden sich direkt.
- `vera-cli` verwendet die Umgebungsvariablen `HTTP_PROXY`, `HTTPS_PROXY` und `NO_PROXY` und vertraut zusätzlich dem Zertifikatsspeicher des Betriebssystems. Tragen Sie lokale Modellserver in `NO_PROXY` ein, zum Beispiel `localhost,127.0.0.1`.
- Python-Pakete von Plugins vertrauen auch dem Zertifikatsspeicher des Betriebssystems, verwenden aber nicht dessen Proxy-Einstellungen. Sie verwenden die Adresse unter `plugins.proxy` in `settings.json` oder, wenn diese fehlt, die Proxy-Umgebungsvariablen. Um sie aus dem Paketindex Ihrer Firma zu installieren, tragen Sie dessen Adresse unter `plugins.index` ein.

## Der Workbench ist schreibgeschützt

Die Meldung **Dieser Workbench ist schreibgeschützt, da ein anderer Prozess oder eine Sperre ihn besitzt.** bedeutet, dass ein anderer VERA-Prozess den Workbench geöffnet hat. Schließen Sie diesen und öffnen Sie den Workbench erneut. Ein Workbench auf einer Netzwerkfreigabe wird nicht unterstützt; verschieben Sie ihn auf ein lokales Laufwerk.

## Der Agent findet etwas in den Dokumenten nicht

1. Öffnen Sie den Tab **Dateien** und sehen Sie sich den Status des Dokuments an.
2. **OCR erforderlich**: Das PDF ist ein Scan ohne Text. Verwenden Sie ein PDF mit Textebene.
3. **Fehlgeschlagen** oder **Nicht unterstützt**: Der Grund wird am Dokument und unter **Eigenschaften** angezeigt. Ältere `.doc`-, `.ppt`- und `.xls`-Dateien werden nicht indiziert.
4. Das Dokument ist gar nicht gekennzeichnet: Es liegt außerhalb der indizierten Ordner. Fügen Sie seinen Ordner unter **Workbench bearbeiten** → **Dokumente & RAG** hinzu und prüfen Sie, dass weder `.vera/.veraignore` noch, wenn **.gitignore verwenden** aktiviert ist, eine `.gitignore`-Datei es ausschließt.
5. Wählen Sie **Neu indizieren**. Wurde die Indizierung angehalten, wählen Sie **Indexierung neu starten**.

Siehe [Dokumente und Suche](documents-and-search.md).

## Ein Quellenverweis konnte nicht überprüft werden

Die zitierte Datei wurde nach der Antwort geändert oder entfernt, oder der Agent hat etwas zitiert, das er nicht gelesen hat. Bitten Sie den Agenten, erneut nachzusehen.

## Der Agent verwendet ein Plugin nicht

- Ist das Plugin für diesen Workbench aktiviert? Prüfen Sie **Workbench bearbeiten** → **Plugins**.
- Zeigt sein **Status** **Bereit** an? Andernfalls wählen Sie **Abhängigkeiten prüfen**, installieren Sie, was fehlt, und vervollständigen Sie seine **Konfiguration**.
- Im Modus **Nur lesen** laufen nur sichere Befehle; Befehle mit der Einstufung **Gesperrt** laufen nie. Siehe [Berechtigungen](permissions.md).
- **Auf diesem Computer nicht vertrauenswürdig** oder **Die Dateien des Plugins haben sich seit der Prüfung geändert; installieren Sie es erneut.**: Prüfen Sie das Plugin und installieren Sie es erneut.
- Ein Programm verhält sich nicht wie erwartet: Öffnen Sie den Tab **Läufe** und wählen Sie **Protokoll öffnen**.

Siehe [Plugins](plugins.md).

## Der Plugin-Katalog wird nicht angezeigt

Ist der Katalog nicht erreichbar oder stimmt seine Signatur nicht überein, zeigt die Seite **Plugins** stattdessen die mit VERA ausgelieferten Plugins. Prüfen Sie das Netzwerk und die **Katalog-URL** unter **Katalogeinstellungen**, oder verwenden Sie **Standard verwenden**.

## Aktualisierungen

- **Aktualisierung wartet auf das Ende aller Durchläufe und Freigaben.**: Schließen Sie die laufenden Sitzungen ab oder stoppen Sie sie.
- **Der Update-Feed ist nicht erreichbar.**: Prüfen Sie das Netzwerk und wählen Sie dann **Jetzt prüfen**.
- Portable und Linux-`.deb`-Installationen installieren Updates nicht selbst; siehe [Einstellungen](settings.md).

## VERA schließt sich direkt nach dem Start

Ist die Datei `settings.json` ungültig, zeigt VERA beim Start ihren Pfad und die betroffenen Einstellungen an. Korrigieren oder verschieben Sie die Datei, um die Standardeinstellungen neu anzulegen. Richten Sie anschließend Ihre Anbieter und Einstellungen erneut ein.

## Protokolle

VERA schreibt eine Protokolldatei pro Tag, `vera-YYYY-MM-DD.log`, in den Ordner `logs` seines Datenordners und behält die neuesten sieben oder die unter **Aufbewahrung der Logs** in den [erweiterten Einstellungen](advanced-settings.md) gesetzte Zahl. Die Programmausgabe von Plugins steht nicht in diesen Protokollen, sondern in `.vera/runs/` des Workbenchs.

Das Tagesprotokoll hat immer eine Zeile, wenn ein Agentenzug oder ein Programm- oder Befehlslauf beginnt und endet, mit Kennungen, Ergebnis, Dauer und Exitcode, und **Erweiterte Protokollierung** in den [erweiterten Einstellungen](advanced-settings.md) fügt ausführliche `diag.`-Zeilen hinzu. Keine davon enthält Nachrichten oder Programmausgaben. Eine Fehlerzeile gibt die erste Zeile des Fehlers so wieder, wie er auftrat, mit jeder Adresse, jedem Token oder Passwort darin; um jemand anderem zu zeigen, was geschah, exportieren Sie eine Diagnoseaufzeichnung (unten), die Geheimnisse und Zugangsdaten ersetzt.

## Diagnoseaufzeichnung

Eine Diagnoseaufzeichnung sammelt für kurze Zeit die Belege, um zu verstehen, was in einer Workbench geschah: welche Modellanfragen, Werkzeugaufrufe, Freigaben und Läufe in ihren direkten und delegierten Sitzungen stattfanden und wie jeder endete.

1. Schalten Sie **Erweiterte Einstellungen anzeigen** unter **Einstellungen** → **Erweitert** ein.
2. Öffnen Sie **Workbench bearbeiten** → **Erweitert**, wählen Sie eine **Dauer** von 15 Minuten bis 4 Stunden und wählen Sie **Aufzeichnung starten**. Der Editor und ein Punkt neben der Workbench in der Seitenleiste zeigen, dass sie läuft und bis wann.
3. Reproduzieren Sie das Problem.
4. Wählen Sie **Aufzeichnung stoppen**, dann **Exportieren…**. Markieren Sie die Läufe, deren Ausgabeende Sie einschließen möchten: Jeder wird zuerst genau so gezeigt, wie der Export ihn enthält, mit ersetzten Geheimnissen. Mit **Alle auswählen** oder **Auswahl aufheben** ändern Sie die gesamte Auswahl auf einmal. Wählen Sie **ZIP exportieren** und den Speicherort.

Eine Aufzeichnung ändert keine Einstellung, keinen Berechtigungsmodus und keine **Detailgrad**. Sie erfasst nur die gewählte Workbench; Ausfälle der ganzen Anwendung, etwa ein Fenster, das nicht mehr reagiert, werden hinzugefügt und als global markiert. Sie stoppt von selbst am Ende ihrer Dauer, beim Erreichen ihres Limits von 32 MiB oder wenn VERA beendet wird; eine durch einen Absturz abgebrochene Aufzeichnung erscheint als unterbrochen. Der Editor markiert eine Aufzeichnung als unvollständig, wenn etwas verloren ging.

Das ZIP enthält `manifest.json` (Zeitraum, VERA-Version, die Quellen und was ausgelassen, gekürzt, maskiert oder verloren wurde), `summary.md` und `timeline.jsonl`. `summary.md` führt Werkzeugfehler, Exitcodes ungleich null, Zeitüberschreitungen, globale Fehler und Freigabeentscheidungen getrennt auf. Für jeden Werkzeugaufruf zeigt es getrennt, was das Programm tat, was VERA aufzeichnete und was das Modell erhielt; was VERA nicht beobachten konnte, steht als `unknown`. Es enthält Kennungen, Zeiten und Ergebnisse, nie Prompts, Nachrichten, Dokumente, Schlüssel oder Programmausgaben, außer den markierten Ausgabeenden. Gespeicherte Geheimnisse, Tokens, Schlüssel und Passwörter werden ersetzt, und der Workbench-, der VERA-Daten- und der Benutzerordner werden zu `<workbench>`, `<userData>` und `~`. Der Export bleibt auf Ihrem Computer; VERA sendet nichts. Logdateien, die Plugins selbst schreiben, werden nicht erfasst.

## Wo VERA seine Daten ablegt

Die Anwendungsdaten liegen in einem Ordner:

| Installation | Ordner |
|---|---|
| Windows | `%APPDATA%\VERA\` |
| Linux | `~/.config/VERA/` |
| Portabel | `data` neben `vera.exe` |

| Element | Inhalt |
|---|---|
| `settings.json` | Einstellungen, Anbieterverbindungen ohne Schlüssel, zuletzt verwendete Workbenches |
| `credentials.json` | Schlüssel und Anmeldetokens, verschlüsselt, soweit das System es erlaubt |
| `scheduled-tasks.json` | [Geplante Aufgaben](scheduled-tasks.md) und der Verlauf ihrer Läufe |
| `logs/` | Tägliche Protokolldateien |
| `plugins/` | Installierte Plugins und die Programme, die VERA für sie installiert hat |
| `window-state.json` | Fenstergröße und -position |

Alles, was zu einem Projekt gehört, etwa Sitzungen, der Dokumentindex, Artefakte, Downloads und Laufprotokolle, liegt im eigenen Ordner `.vera/` des Workbenchs; siehe [Workbenches](workbenches.md).
