# Geplante Aufgaben

Eine geplante Aufgabe ist ein Prompt, den VERA zu den von Ihnen gewählten Zeiten selbst sendet, in dem Workbench Ihrer Wahl. Lassen Sie damit zum Beispiel jede Nacht einen Build laufen oder jeden Freitag die neuesten Protokolle zusammenfassen. Öffnen Sie die Seite mit **Geplante Aufgaben** in der Seitenleiste.

## Eine Aufgabe erstellen

Wählen Sie **Neue Aufgabe**, füllen Sie die Felder aus und wählen Sie **Speichern**. Vor dem Speichern ändert sich nichts.

| Feld | Bedeutung |
|---|---|
| **Name** | Benennt die Aufgabe und die Sitzungen ihrer Läufe |
| **Workbench** | Wo die Aufgabe läuft. Er muss nicht geöffnet sein |
| **Prompt** | Was der Agent erhält, als hätten Sie es in einer neuen Sitzung eingegeben |
| **Wann** | Die Zeiten der Aufgabe, siehe unten |
| **Rolle**, **Modell**, **Reasoning-Stufe** | Belassen Sie den Standard des Workbenchs, oder wählen Sie für diese Aufgabe andere Werte |
| **Berechtigungsmodus** | Was die Aufgabe ohne Nachfrage tun darf, siehe unten |
| **Verpassten Termin nachholen, wenn VERA wieder läuft** | Was mit einem Termin geschieht, zu dem VERA nicht lief |

Der Schalter in der Liste schaltet eine Aufgabe ein oder aus. **Jetzt ausführen** startet sie sofort, auch wenn sie ausgeschaltet ist. **Löschen** entfernt die Aufgabe und ihren Verlauf; die Sitzungen ihrer Läufe bleiben erhalten. Sie können bis zu 50 Aufgaben haben.

## Die Zeiten wählen

| Art | Beispiel | Hinweise |
|---|---|---|
| **Einmal** | 24. Dezember, 09:00 | Die Aufgabe schaltet sich beim Start selbst aus |
| **Alle** | Alle 2 Stunden | 15 Minuten bis 24 Stunden, gezählt ab dem Speichern des Intervalls |
| **An Tagen** | Montag bis Freitag um 02:00 | Mindestens ein Wochentag |

Es gelten die Ortszeiten Ihres Computers. Bei der Zeitumstellung verschiebt sich eine Uhrzeit, die es an diesem Tag nicht gibt, um die Dauer der Umstellung nach vorn, und eine doppelt vorkommende Uhrzeit zählt einmal.

## VERA muss laufen

VERA startet Aufgaben nur, solange es läuft und der Computer wach ist. Das Fenster darf minimiert oder im Infobereich verborgen sein.

- Schalten Sie **Beim Schließen in den Infobereich minimieren** unter **Einstellungen** → **Daten & Datenschutz** ein. Ohne diese Option beendet das Schließen des Fensters VERA, und die Seite weist darauf hin.
- Schalten Sie auf derselben Seite **Computer wach halten** ein, wenn Aufgaben nachts laufen.
- Schalten Sie auf derselben Seite **VERA bei der Anmeldung starten** ein, wenn Aufgaben auch nach einem Neustart des Computers laufen sollen. VERA startet dann ohne Fenster im Infobereich, wenn Sie sich anmelden.

Ein Termin ist verpasst, wenn VERA die Aufgabe nicht innerhalb von 10 Minuten starten konnte. Mit **Verpassten Termin nachholen, wenn VERA wieder läuft** läuft die Aufgabe dann einmal, egal wie viele Termine sie verpasst hat. Ohne diese Option wartet sie auf den nächsten Termin, und der Verlauf zeigt **Übersprungen**.

Fällt ein Termin in einen noch laufenden Lauf derselben Aufgabe, wird er übersprungen. Ist das Limit gleichzeitiger Durchläufe erreicht, wartet die Aufgabe, bis ein Durchlauf endet.

## Freigaben

Eine Aufgabe arbeitet in dem Berechtigungsmodus, den Sie für sie gewählt haben, und womöglich ist niemand da, um zu antworten. Ein Lauf, der eine Freigabe braucht, wartet darauf, mit derselben Benachrichtigung wie jede andere Sitzung. Als Ergebnis steht dann **Freigabe erforderlich** statt **Läuft**, oder **Antwort erforderlich**, wenn er eine Frage gestellt hat. Solange er wartet, läuft die Aufgabe nicht erneut.

Damit eine Aufgabe allein fertig wird:

- Wählen Sie **Auto-Edit**, und erlauben Sie die Befehle, die sie braucht. Wenn der Agent in diesem Workbench einen Befehl anfragt, wählen Sie **Immer erlauben**. Die Liste finden Sie unter **Workbench bearbeiten** → **Agent und Chat** → **Erlaubte Befehle**. Manche Befehle fragen immer nach, zum Beispiel rekursives Löschen und erzwungenes Pushen.
- Wählen Sie **Nur lesen** für eine Aufgabe, die nur liest und berichtet.
- Wählen Sie **Bypass** nur, wenn Sie akzeptieren, dass jeder Befehl ohne Nachfrage läuft. VERA lässt Sie die Auswahl bestätigen.

Was jeder Modus erlaubt, steht unter [Berechtigungen](permissions.md).

## Ergebnisse

Die Liste zeigt den nächsten Lauf und das Ergebnis des letzten. **Bearbeiten** zeigt auch die letzten 20 Läufe. Wählen Sie ein Ergebnis, um seine Sitzung zu öffnen; dort lesen Sie die Antwort und führen das Gespräch weiter.

| Ergebnis | Bedeutung |
|---|---|
| **Abgeschlossen** | Der Agent hat seine Antwort beendet |
| **Limit erreicht** | Der Lauf endete an einem der Limits eines Durchlaufs, siehe [Erweiterte Einstellungen](advanced-settings.md) |
| **Fehlgeschlagen** | Der Lauf endete mit dem angezeigten Fehler, zum Beispiel weil der Ordner des Workbenchs verschoben wurde. VERA benachrichtigt Sie auch, je nach **Abschluss eines Durchlaufs** in den [Einstellungen](settings.md) |
| **Gestoppt** | Sie haben den Lauf gestoppt oder VERA währenddessen beendet |
| **Unterbrochen** | VERA wurde während des Laufs unerwartet beendet |
| **Übersprungen** | Der Termin verging ohne Lauf |

Jeder Lauf erhält eine eigene Sitzung. Nach einem abgeschlossenen Lauf archiviert VERA die Sitzungen älterer abgeschlossener Läufe und behält die neuesten zehn. Eine Sitzung, in der Sie eine Nachricht geschrieben haben, wird nie archiviert.
