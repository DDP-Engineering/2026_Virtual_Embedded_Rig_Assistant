# FreeCAD-Mechanikkonstruktion

Mit diesem Plugin modelliert, ändert und prüft der Agent mechanische Bauteile mit FreeCAD. Es erstellt jedes Bauteil aus einem FreeCAD-Skript, das der Agent für Sie schreibt, mit Ihren Maßen als Parametern, und ändert vorhandene Modelle auf dieselbe Weise. Es untersucht und prüft FreeCAD-, STEP- und BREP-Modelle, ändert einzelne Parameter an einer Kopie, vergleicht zwei Modelle, prüft, ob Teile zusammenpassen, berechnet Festigkeit und Erwärmung und exportiert STEP, STL, BREP oder eine A3-SVG-Zeichnung. Jeder Lauf schreibt einen neuen Ordner unter `mechanical-results/` mit einer Ergebnisdatei, einem Bericht und, für neue oder geänderte Modelle, einem FCStd-Kandidaten, seinem STEP, einer Zeichnung und Bildern. Der Agent sieht sich die Bilder an, bevor er berichtet, wenn Ihr KI-Modell Bilder verarbeiten kann.

## Was es braucht

- **FreeCAD 1.1 oder 26.3.** Unter Windows lädt **Install dependencies** das festgelegte offizielle FreeCAD 1.1.4 (etwa 420 MB) in VERAs Programmordner; VERA findet auch Ihre eigene Installation und übergeht andere Versionen. Unter Ubuntu installieren Sie eine davon selbst (FreeCAD-PPA oder das offizielle AppImage, mit `--appimage-extract` entpackt und mit `usr/bin` im `PATH`). Der Abschnitt **Dependencies** der Plugin-Seite zeigt, was gefunden wurde.
- **freecad-tool**, ein Python-Skript des Plugins, das VERA selbst installiert. Der Agent arbeitet immer darüber.
- Keine Hardware und keine Konfiguration.

## So verwenden Sie es

Der Agent verwendet den Skill `mechanical-cad`. Er fragt nach den Maßen, die er braucht, und erfindet nie eines.

- „Mach eine Buchse: Flansch 30 mm, 4 mm dick, Schaft 16 mm, 20 mm lang, Bohrung 8 mm." / „Dasselbe mit 10 mm Bohrung."
- „Mach eine Schelle für ein 12-mm-Kabel mit zwei 4,5-mm-Befestigungslöchern im Abstand von 40 mm."
- „Füge in mech/plate.FCStd zwei 3,2-mm-Löcher ein, 10 mm von der Vorderkante."
- „Was enthält mech/pump.step, und wie groß ist es?"
- „Prüfe mech/gearbox.FCStd und liste seine Parameter."
- „Mach den Flansch 2 mm dicker und übernimm es dann."
- „Vergleiche die neue Version mit der alten." / „Exportiere die Schelle als STL."
- „Passt der Motor mit 0,5 mm Luft ringsum in den Rahmen? Er sitzt 30 mm von der linken Kante." (der Agent fragt, wo jedes Teil sitzt, und meldet dann Überschneidungen, die kleinsten Abstände und versetzte Bohrungen)
- „Ist das letzte Ergebnis noch aktuell?"
- „Ist diese Wand dick genug?" / „Welchen Durchmesser hat die ausgewählte Bohrung?" (mit VERA Link, siehe unten)
- „Hält der Hebel 50 N an der Spitze? Er ist aus S235." / „Wie heiß wird die Platte bei 3 W?" (lineare Statik oder stationäre Wärmeleitung mit CalculiX; der Agent fragt nach den Werkstoffwerten und ihrer Quelle und meldet Bilanzen, Konvergenz und Spannungssingularitäten)

Ein Klick auf ein CAD-Modell im Chat öffnet es in FreeCAD, ebenso **Öffnen in** im Menü unter **Dateien** (FCStd, STEP, BREP und STL). Ein bereits geöffnetes FreeCAD übernimmt die Datei und bleibt offen, wenn Sie VERA schließen. Ohne FreeCAD öffnet das Standardprogramm des Systems die Datei.

## VERA Link: mit dem geöffneten Dokument arbeiten

VERA Link ist ein kleines Add-on für Ihr FreeCAD. Damit weiß der Agent, welche Dokumente offen sind und was Sie ausgewählt haben, sieht Ihre aktuelle Ansicht und kann das Dokument samt noch nicht gespeicherten Änderungen kopieren. Nach Ihrer Freigabe ändert es auch das geöffnete Dokument.

- **Das geöffnete Dokument ändern:** Wählen Sie eine Bohrung aus und schreiben Sie „Mach diese Bohrung 4,3 mm groß". Der Agent probiert die Änderung an einer Kopie aus, prüft sie und bittet um Ihre Freigabe. Danach erscheint sie in FreeCAD als ein Schritt: **Rückgängig** nimmt sie zurück, und nur Sie speichern. Haben Sie inzwischen weitergearbeitet oder weicht das Ergebnis von der Kopie ab, bleibt Ihr Dokument, wie es ist.
- **Installieren:** Bitten Sie den Agenten „Installiere VERA Link", geben Sie **freecad-tool link install** frei und starten Sie FreeCAD neu. Bei mehreren FreeCAD-Versionen lassen Sie dabei die Version offen, die Sie benutzen. Das Add-on kommt nach `Mod/VERALink` in Ihrem FreeCAD-Benutzerordner. Nach einem Plugin-Update bietet der Agent die neue Version an.
- **Ausschalten:** Klicken Sie in FreeCADs Werkzeugleiste auf **VERA**. VERA sieht dieses FreeCAD dann nicht mehr, bis Sie erneut klicken.
- **Entfernen:** Bitten Sie den Agenten „Entferne VERA Link". Seine Dateien werden gelöscht.

Das Add-on spricht nur auf Ihrem Rechner mit VERA und öffnet keinen Netzwerkport. Was der Agent liest, geht wie jede gelesene Datei an das KI-Modell, das Sie gewählt haben.

## Risiko und Freigaben

**freecad-tool script** ist als **Gerät schreiben** eingestuft und bittet in **Nachfragen** und **Auto-Edit** um Ihre Freigabe: Gemeint ist hier kein angeschlossenes Gerät, sondern dass das Python-Skript des Agenten auf Ihrem Rechner mit Ihren Rechten läuft. Es könnte jede Ihrer Dateien lesen, ändern oder löschen und Programme starten; lesen Sie das Skript, bevor Sie es freigeben. Ihr Modell bleibt unverändert, das Ergebnis kommt in den Laufordner. **freecad-tool link** fragt ebenso, weil es ein Add-on in Ihr FreeCAD kopiert oder dort löscht, und auch **freecad-tool live apply**, weil es Ihr geöffnetes Dokument ändert; ist die Änderung ein Skript, läuft es dabei in Ihrem FreeCAD mit Ihren Rechten. Alle anderen freecad-tool-Vorgänge sind als **Safe** eingestuft: FreeCAD arbeitet auf Ihrem Rechner mit einer Kopie des Modells und ändert es nie, und die übrigen **live**-Vorgänge lesen das geöffnete Fenster nur. Das direkte Ausführen von FreeCADs Konsolenprogramm ist **Blocked**, weil es jedes übergebene Skript ausführt. Ein Kandidat ersetzt Ihr Modell nur über **apply_candidate**, das wie jede Dateiänderung um Ihre Freigabe bittet; mit VERA Link lehnt es ab, solange das Dokument in FreeCAD ungespeicherte Änderungen hat; sonst lädt FreeCAD die neue Datei von selbst. Ohne VERA Link schließen Sie das Dokument vorher in FreeCAD, denn FreeCAD sperrt die Datei nicht.

## Grenzen

- Windows x64 und Linux x64; FreeCAD 1.1 oder 26.3.
- FreeCAD läuft im abgesicherten Modus: Ihre FreeCAD-Addons, Makros und Einstellungen wirken nicht mit. Der Code eines Add-on-Objekts in einem Dokument läuft nie: Der Agent kann seine gespeicherte Form ansehen, messen und exportieren, ein solches Dokument aber nicht ändern, prüfen oder berechnen. Exportieren Sie das Teil dafür aus Ihrem FreeCAD als STEP.
- Ein Dokument kann Teile aus anderen FCStd-Dateien verknüpfen, wenn diese in der Workbench liegen. Der Agent ändert nur das Dokument, das Sie nennen, nicht die verknüpften Dateien.
- Zeichnungen sind SVG, nicht PDF. Kein CAM, kein G-Code, keine Druckersteuerung.
- Der Bericht nennt die geprüften Maße und jene, die niemand angegeben hat. Eine bestandene Prüfung vergleicht das Modell mit den Zahlen, die der Agent Ihrer Anfrage entnommen hat.
- Die Passungsprüfung kennt nur die Formen in den Dateien: Was im Modell fehlt, etwa ein Kabel oder eine Schraube, wird nicht geprüft, und jedes Teil steht dort, wo Sie es angeben.
- Die Ergebnisse beschreiben FreeCADs Modell, kein vermessenes Teil, und sind keine mechanische Zertifizierung.
