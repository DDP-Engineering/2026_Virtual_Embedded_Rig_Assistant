# Workbenches

Ein Workbench ist ein Projektordner, in dem VERA arbeitet: Quellcode, Datenblätter, Schaltpläne, Protokolle und Notizen. VERA legt seine eigenen Daten für den Ordner in einem Unterordner `.vera/` ab und verschiebt oder konvertiert Ihre übrigen Dateien nicht. Jeder Workbench hat eigene Sitzungen, einen eigenen Dokumentindex, eigene Anweisungen und eigene aktivierte Plugins.

## Einen Workbench erstellen

1. Wählen Sie **Neuer Workbench** in der Seitenleiste.
2. Wählen Sie unter **Allgemein** die Option **Ordner auswählen** und wählen Sie den Ordner. **Name des Workbenchs** wird aus dem Ordnernamen übernommen; Sie können ihn bei Bedarf ändern.
3. Prüfen Sie unter **Dokumente & RAG** die Dokumentationsordner, die VERA gefunden hat, oder wählen Sie **Ordner hinzufügen…**. Die Vorschauzeile zeigt, wie viele Dokumente indiziert werden. Unter **Erweitert: Einschluss- und Ausschlussmuster** können Sie die Muster direkt bearbeiten.
4. Passen Sie bei Bedarf die anderen Abschnitte an (siehe Tabelle unten).
5. Wählen Sie oben rechts **Workbench erstellen**.

Ist der Ordner bereits ein Workbench, bietet VERA stattdessen **Diesen Workbench öffnen** an. Eine vorhandene `.vera/WORKBENCH.md` bleibt unverändert. Andernfalls füllt die erste vorhandene Datei aus `AGENTS.md`, `CLAUDE.md`, `QWEN.md`, `GEMINI.md` und `.github/copilot-instructions.md` im Stammordner, in dieser Reihenfolge, die **Anweisungen**; bearbeiten Sie den Text vor **Workbench erstellen**. Spätere Änderungen an dieser Datei werden nicht übernommen.

Verwenden Sie einen Ordner auf einem lokalen Laufwerk. Netzwerkfreigaben werden nicht unterstützt.

## Geöffnete, zuletzt verwendete und angeheftete Workbenches

- **Workbench öffnen** öffnet einen Ordner, der bereits `.vera/workbench.yaml` enthält. Bei jedem anderen Ordner geht es in **Neuer Workbench** mit diesem Ordner weiter.
- Die Seitenleiste listet Ihre zuletzt verwendeten Workbenches auf. Angeheftete Workbenches bleiben oben.
- Jede Zeile hat ein Menü **Workbench-Aktionen**: **Anheften** oder **Loslösen**, **Nach oben verschieben**, **Nach unten verschieben**, **Workbench bearbeiten**, **Im Explorer öffnen**, **Workbench schließen** und **Aus Liste entfernen**.
- **Aus Liste entfernen** entfernt nur den Eintrag; es wird keine Datei gelöscht.
- Wurde ein Ordner verschoben oder gelöscht, zeigt sein Eintrag **Ordner fehlt**. Entfernen Sie ihn aus der Liste oder öffnen Sie den Ordner an seinem neuen Ort.
- **Sitzungen anzeigen** und **Sitzungen ausblenden** klappen die Sitzungen eines Workbenchs in der Seitenleiste auf oder zu.
- Beim Start öffnet VERA den Workbench wieder, der beim letzten Beenden geöffnet war, mit seiner letzten Sitzung. Nach **Workbench schließen** startet VERA ohne Workbench.

Wählen Sie den Namen eines Workbenchs, um seine **Workbench-Übersicht** zu sehen: das Konversationsmodell, den Berechtigungsmodus, die indizierten und ausgeschlossenen Quellen und die Sitzungen.

## Einen Workbench bearbeiten

Wählen Sie **Workbench bearbeiten** in der Übersicht oder im Zeilenmenü. Ändern Sie die Abschnitte und wählen Sie dann oben rechts **Speichern**; **Abbrechen** verwirft Ihre Änderungen. Wenn Sie die Seite mit ungespeicherten Änderungen verlassen, fragt VERA zuerst nach.

| Abschnitt | Was er festlegt |
|---|---|
| **Allgemein** | Name und Beschreibung |
| **Oberfläche** | Sichtbarkeit der **Tabs im rechten Bereich** |
| **Dokumente & RAG** | Welche Ordner und Dateien indiziert werden |
| **Agent und Chat** | Standardmodell, Standard-Berechtigungsmodus, **Detailgrad**, **Gedächtnis** |
| **Anweisungen** | Der Text von `.vera/WORKBENCH.md`, den der Agent in jeder Sitzung liest |
| **Werkzeuge** | Allgemeine VERA-Werkzeuge: Dateien, Suche, Dokumente, Planung, Skills/Hilfe, Terminal und allgemeine Ausführung |
| **Skills** | Skills des Workbenchs und des Benutzers: aktivieren, erstellen und bearbeiten |
| **Indizierung** | Embedding-Einstellungen und die Standardwerte der Dokumentsuche des Agenten |
| **Plugins** | Aktivierte Plugins, ihre spezialisierten Werkzeugfreigaben und Programme sowie gemeinsame Elektro- / Automatisierungswerkzeuge |

Halten Sie die Anweisungen kurz und sachlich: das Board, der Mikrocontroller, die Toolchain, Konventionen. Standardmäßig erhält der Agent die ersten 16 KiB der Datei. Ändern Sie das **Limit für Arbeitsbereichsanweisungen (KiB)** im Bereich **Erweitert** des Arbeitsbereichseditors. VERA speichert den vollständigen Text und warnt, wenn nur der Anfang übertragen wird.

Über dem Text legt die Zeile **Prompt** fest, was VERA Ihrer Anfrage hinzufügt. **Core** ist immer an: die Regeln, die Werkzeuge, Berechtigungen und Sicherheit brauchen, ohne Rolle oder Funktion. Danach folgen **Umgebungskontext** (siehe unten) und **Rolle**, eine Auswahlliste, in der Sie eine Rolle oder **Keine Rolle** wählen: **Systemarchitekt**, **Elektronik-Assistent**, **Bauteilbeschaffung**, **Simulation und Analyse**, **PCB-Layouter**, **Embedded-Entwickler**, **Softwareentwickler**, **Fehlersuche**, **Automatisierungsplaner**, **Tester**, **Compliance-Ingenieur**, **Fertigungsingenieur**, **Design-Reviewer** und **Technischer Redakteur**. Zeigen Sie auf eine Rolle, um zu lesen, was sie ergänzt. Die Rolle legt VERAs Funktion fest und ergänzt ihre eigenen Regeln; mit einer Rolle prüft der Agent außerdem Dateien vor dem Bearbeiten, verifiziert seine Änderungen und antwortet in Ihrer Sprache. Mit **Keine Rolle** folgt der Agent Ihrer Anfrage wie formuliert; Quellenangaben, die er dennoch macht, funktionieren weiterhin. Eine neue Workbench beginnt mit dem Elektronik-Assistenten. Die Wahl ist die Standardrolle neuer Sitzungen; jede Sitzung kann ihre Rolle mit **Rolle** neben dem Nachrichtenfeld ändern. Eine Sitzung behält ihre Rolle, auch nach einem Neustart, und Sitzungen, die schon vor den Rollen liefen, behalten ihre bisherigen Regeln. Öffnen Sie **Prompt-Vorschau**, um den System-Prompt Ihrer aktuellen Auswahl zu lesen und zu kopieren. Ihre eigenen Rollen aus Einstellungen → Rollen folgen nach den integrierten Rollen. Eine Workbench, deren Rolle auf diesem Computer nicht festgelegt ist, zum Beispiel eine auf einem anderen Computer erstellte, zeigt **Fehlende Rolle** und verwendet Elektronik-Assistent, bis Sie eine andere Rolle wählen oder diese Rolle festlegen.

**Umgebungskontext** zwischen Core und Rolle teilt neuen Sitzungen mit, auf welchem Rechner sie arbeiten. Bei ihrer ersten Anfrage zeichnet eine Sitzung Name, Version und Build des Betriebssystems, CPU-Modell und Kernzahl, den gesamten Arbeitsspeicher, den Arbeitsbereichsordner und weitere Ordner, Git-Branch und -Commit und ob verfolgte Dateien nicht übernommene Änderungen haben, sowie die seriellen Schnittstellen mit Beschreibung, Hersteller und USB-IDs auf. Der Agent erhält diesen Block bei jeder Anfrage dieser Sitzung unverändert, auch nach einem Neustart; eine neue Sitzung zeichnet ihn neu auf. Ein Teil, der nicht innerhalb von 5 Sekunden gelesen werden kann, wird als nicht verfügbar angezeigt. Jede gesendete Nachricht enthält für den Agenten zusätzlich Ihr lokales Datum, die Uhrzeit und die Zeitzone; der Chat zeigt nur Ihren Text. All das geht an den gewählten Modellanbieter. Sie ist standardmäßig an; schalten Sie sie für eine Workbench aus, deren Rechnerdaten nicht an den Modellanbieter gehen sollen. Die Einstellung gilt für neue Sitzungen; bei geöffneter **Prompt-Vorschau** fügt das Einschalten den Block mit den aktuellen Werten dieses Rechners hinzu.

## Skills

Skills sind wiederverwendbare Agentenanweisungen. Öffnen Sie **Workbench bearbeiten > Skills** oder **Skills** im Sitzungstab **Anweisungen und Skills**. Wählen Sie die verfügbaren Skills und klicken Sie auf **Speichern**. **Abbrechen** verwirft Änderungen an der Aktivierung.

Wählen Sie **Skill erstellen**, geben Sie einen Namen aus Kleinbuchstaben (a–z), Ziffern und Bindestrichen ein (1–64 Zeichen) und wählen Sie **Diese Workbench** oder **Alle meine Workbenches**. Letzteres speichert den Skill im aktuellen VERA-Benutzerprofil, ohne ihn automatisch mit anderen Benutzern oder Installationen zu teilen. **Erstellen und bearbeiten** öffnet eine Vorlage: Beschreibung und Ablauf ergänzen, dann speichern. **Abbrechen** verwirft unfertige Änderungen, nicht den bereits erstellten Skill.

Workbench- und Benutzer-Skills bieten **Anweisungen bearbeiten**. Offizielle und Plugin-Skills bieten schreibgeschütztes **Anweisungen anzeigen**. **Liste aktualisieren** liest die Liste neu; **Erneut versuchen** erscheint nur nach einem Fehler und wiederholt diese Operation. Schreibgeschützte Workbenches erlauben Aktualisieren und Anzeigen, aber keine Änderungen. **Schließen** oder Escape schließt den Dialog; Escape verwirft zuerst ein geöffnetes Erstellungs- oder Bearbeitungsformular.

## Tabs im rechten Bereich

Öffnen Sie **Workbench bearbeiten > Oberfläche > Tabs im rechten Bereich**. Die Tabs erscheinen in dieser Reihenfolge. Ein Häkchen kennzeichnet Tabs, die in einer neuen Workbench aktiviert sind.

1. **Dateien** ✓
2. **Änderungen und Artefakte** ✓
3. **Plan** ✓
4. **Lesezeichen**
5. **Läufe**
6. **Terminal** ✓
7. **Anweisungen und Skills**

**Standard wiederherstellen** setzt den Entwurf auf die Standardauswahl zurück. **Speichern** übernimmt den Entwurf und **Abbrechen** verwirft ihn.

Beim Wechsel des Workbenchs wird **Dateien** ausgewählt, falls der Tab sichtbar ist, sonst der erste verfügbare Tab.

Speichern aktualisiert sofort alle Sitzungen dieses Workbenchs, auch nach erneutem Öffnen oder einem Neustart von VERA. Andere Workbenches behalten ihre eigene Auswahl. Wird der aktive Tab ausgeblendet, wird der erste verbleibende Tab in der üblichen Reihenfolge ausgewählt. Sind alle ausgeblendet, schließt sich der rechte Bereich und die übliche Öffnen-Schaltfläche entfällt. **Tabs im rechten Bereich** bleibt auf der Hauptseite erreichbar; der Editor ist auch über Übersicht und Seitenleistenmenü zugänglich.

Pfeiltasten, Pos1 und Ende besuchen nur sichtbare Tabs. Die Terminal-Tastenkombination blendet keinen versteckten Tab ein, sondern bietet einen Link zu diesen Einstellungen. Ausblenden ändert nur die Darstellung: Anweisungen, Dateien, Änderungen, Artefakte, Pläne und Verlauf bleiben erhalten, Agentenwerkzeuge arbeiten weiter und laufende Terminals und Programme werden nicht beendet. Schließen bleibt im angezeigten Bereich verfügbar und ist kein konfigurierbarer Tab.

## Schreibgeschützte Workbenches

Ein Workbench wird schreibgeschützt geöffnet, wenn ein anderer VERA-Prozess ihn bereits geöffnet hat, zum Beispiel eine zweite VERA-Installation. Sie können Sitzungen lesen, Dateien durchsuchen und öffnen sowie Sitzungen exportieren, aber keine Nachrichten senden und keine Einstellungen speichern. Schließen Sie die andere Instanz und öffnen Sie den Workbench erneut, um darin zu arbeiten.

## Der Ordner .vera

| Element | Inhalt |
|---|---|
| `workbench.yaml` | Die Konfiguration des Workbenchs; bearbeiten Sie sie über **Workbench bearbeiten** |
| `WORKBENCH.md` | Die Anweisungen für den Agenten |
| `.veraignore` | Optionale Regeln für Dateien, die der Agent und der Index nicht sehen dürfen |
| `skills/` | Skills dieses Workbenchs |
| `plugins/` | Plugin-Pakete, die mit dem Projekt geteilt werden |
| `vera.db` | Sitzungen, Freigaben, Änderungen und der Dokumentindex |
| `artifacts/`, `downloads/`, `runs/` | Sitzungsartefakte, heruntergeladene Dateien, Protokolle von Programmläufen |

`.vera/` enthält eine `.gitignore`, die nur die Konfiguration, die Anweisungen, `.veraignore` und die Skills unter Versionskontrolle hält. Der Agent kann `workbench.yaml` und `.vera/plugins` in keinem Berechtigungsmodus ändern.

`.veraignore` verwendet dieselbe Mustersyntax wie `.gitignore`. Die Ordner `.vera`, `.git` und `node_modules` werden immer ignoriert.

## Zusätzliche Ordner

Unter **Workbench bearbeiten > Allgemein > Zusätzliche Ordner** wählen Sie **Ordner hinzufügen** und einen absoluten Ordner, etwa ein benachbartes Repository. **Speichern** erteilt Zugriff; **Abbrechen** verwirft die Auswahl. Die Übersicht zeigt gespeicherte Ordner. Entfernen und Speichern widerruft den Zugriff sofort, auch für wartende Vorgänge. Schreibgeschützte Workbenches können diese Freigaben nicht ändern.

Die normalen Werkzeuge read, list, glob, grep, write und edit sowie Shell-Arbeitsordner nutzen diese Ordner mit denselben Freigaben für Fragen oder Automatisch bearbeiten wie der Workbench. Externe Pfade müssen absolut sein; relative Pfade beginnen weiter im Haupt-Workbench. Externe Quellen haben absolute Identitäten ohne lokale Dokumentzitate. Ignorierregeln bleiben aktiv; VERA-Anwendungsdaten sind auch über Verknüpfungen gesperrt. Hinzufügen indiziert die Ordner nicht: Index, Protokolle, Artefakte und erzeugte Daten bleiben im Haupt-Workbench. Befehle behalten die Rechte des Systemkontos und laufen ohne Sandbox.

## Gedächtnis

Wählen Sie am Ende von **Workbench bearbeiten > Agent und Chat** unter **Gedächtnis**, ob der Agent in diesem Workbench das Gedächtnis nutzt, und dann oben rechts Speichern oder Abbrechen. Mehr zum Agentengedächtnis steht unter [Chat und Sitzungen](chat-and-sessions.md).
