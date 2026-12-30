# FreeCAD-Mechanikkonstruktion

Mit diesem Plugin entwirft und prüft der Agent mechanische Teile mit FreeCAD. Es erstellt jedes Teil aus einem FreeCAD-Skript, das der Agent für Sie schreibt, mit Ihren Maßen als Parametern, und ändert vorhandene Modelle auf dieselbe Weise. Es erzeugt außerdem ein parametrisches Gehäuse für eine Platine (Boden, Wände, Abstandshalter an den Befestigungslöchern, Steckerausschnitte, Deckel) oder einen L-Winkel, prüft jedes Maß gegen Werte, die aus Ihren Zahlen berechnet werden, untersucht und prüft FreeCAD- und STEP-Modelle, ändert Parameter an einer Kopie, exportiert STEP, STL, BREP oder eine A3-SVG-Zeichnung und vergleicht zwei Modelle. Jeder Lauf schreibt einen neuen Ordner unter `mechanical-results/` mit einer Ergebnisdatei, einem Bericht und, für neue oder geänderte Modelle, einem FCStd-Kandidaten, seinem STEP, einer Zeichnung und Bildern. Der Agent sieht sich die Bilder an, bevor er berichtet, wenn Ihr KI-Modell Bilder verarbeiten kann.

## Was es braucht

- **FreeCAD 1.1 oder 26.3.** Unter Windows lädt **Install dependencies** das festgelegte offizielle FreeCAD 1.1.4 (etwa 420 MB) in VERAs Programmordner; VERA findet auch Ihre eigene Installation und übergeht andere Versionen. Unter Ubuntu installieren Sie eine davon selbst (FreeCAD-PPA oder das offizielle AppImage, mit `--appimage-extract` entpackt und mit `usr/bin` im `PATH`). Der Abschnitt **Dependencies** der Plugin-Seite zeigt, was gefunden wurde.
- **freecad-tool**, ein Python-Skript des Plugins, das VERA selbst installiert. Der Agent arbeitet immer darüber.
- Keine Hardware und keine Konfiguration.

## So verwenden Sie es

Der Agent verwendet den Skill `mechanical-cad`. Er fragt nach den Maßen, die er braucht, und erfindet nie eines.

- „Erstelle ein Gehäuse für meine 60 x 40 mm große Platine: vier M3-Löcher 3,5 mm von den Ecken, vorn ein USB-C, Bauteile bis 12 mm."
- „Erzeuge einen L-Winkel 40 x 30 x 20 mm aus 3-mm-Blech mit zwei 4,3-mm-Löchern je Schenkel."
- „Mach eine Buchse: Flansch 30 mm, 4 mm dick, Schaft 16 mm, 20 mm lang, Bohrung 8 mm." / „Dasselbe mit 10 mm Bohrung."
- „Füge in mech/plate.FCStd zwei 3,2-mm-Löcher ein, 10 mm von der Vorderkante."
- „Untersuche mech/case.FCStd und liste seine Parameter."
- „Prüfe mech/case.FCStd."
- „Mach das Gehäuse 2 mm höher und übernimm es dann."
- „Exportiere den Deckel als STL." / „Vergleiche die beiden Gehäuse."
- „Prüfe, ob meine KiCad-Platine ins Gehäuse passt und der USB-C erreichbar ist." (der Agent führt zuerst kicad-tool inspect und einen STEP-Export aus und prüft dann Kollisionen, Abstände, Befestigungslöcher und Steckerzugang; Bauteile ohne 3D-Modell werden als unbekannt gemeldet)
- „Ist der Passungsbericht noch aktuell?"
- „Hält der Winkel 50 N an der Spitze? Er ist aus S235." / „Wie heiß wird die Kühlplatte bei 3 W?" (lineare Statik oder stationäre Wärmeleitung mit CalculiX; der Agent fragt nach den Werkstoffwerten und ihrer Quelle und meldet Bilanzen, Konvergenz und Spannungssingularitäten)

Ein Klick auf ein CAD-Modell im Chat öffnet es in FreeCAD, ebenso **Öffnen in** im Menü unter **Dateien** (FCStd, STEP, BREP und STL). Ein bereits geöffnetes FreeCAD übernimmt die Datei und bleibt offen, wenn Sie VERA schließen. Ohne FreeCAD öffnet das Standardprogramm des Systems die Datei.

## Risiko und Freigaben

**freecad-tool script** ist als **Gerät schreiben** eingestuft und bittet in **Nachfragen** und **Auto-Edit** um Ihre Freigabe: Gemeint ist hier kein angeschlossenes Gerät, sondern dass das Python-Skript des Agenten auf Ihrem Rechner mit Ihren Rechten läuft. Es könnte jede Ihrer Dateien lesen, ändern oder löschen und Programme starten; lesen Sie das Skript, bevor Sie es freigeben. Ihr Modell bleibt unverändert, das Ergebnis kommt in den Laufordner. Alle anderen freecad-tool-Vorgänge sind als **Safe** eingestuft: FreeCAD arbeitet auf Ihrem Rechner mit einer Kopie des Modells und ändert es nie. Das direkte Ausführen von FreeCADs Konsolenprogramm ist **Blocked**, weil es jedes übergebene Skript ausführt. Ein Kandidat ersetzt Ihr Modell nur über **apply_candidate**, das wie jede Dateiänderung um Ihre Freigabe bittet; schließen Sie das Dokument vorher in FreeCAD, denn FreeCAD sperrt die Datei nicht.

## Grenzen

- Windows x64 und Linux x64; FreeCAD 1.1 oder 26.3.
- FreeCAD läuft im abgesicherten Modus: Ihre FreeCAD-Addons, Makros und Einstellungen wirken nicht mit. Dokumente mit Python-Objekten von außerhalb FreeCAD, mit pickle serialisierten Python-Werten oder Verweisen auf andere Dateien werden abgelehnt.
- Zwei Vorlagen (Gehäuse und L-Winkel); Zeichnungen sind SVG, nicht PDF. Kein CAM, kein G-Code, keine Druckersteuerung.
- Der Bericht nennt die geprüften Maße und jene, die niemand angegeben hat. Eine bestandene Prüfung vergleicht das Modell mit den Zahlen, die der Agent Ihrer Anfrage entnommen hat.
- Die Ergebnisse beschreiben FreeCADs Modell, kein vermessenes Teil, und sind keine mechanische Zertifizierung.
