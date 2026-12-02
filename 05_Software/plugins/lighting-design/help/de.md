# Beleuchtungsplanung

Beleuchtungsplanung gibt dem Agenten das integrierte VERA-Werkzeug `lighting_design` für die Innen- oder Notbeleuchtung eines rechteckigen Raums. Ein Raum und eine Leuchte mit ihrer `.ies`- oder `.ldt`-Datei genügen: Jeder fehlende Wert nimmt einen genannten Standardwert an (Reflexionsgrade 0,7/0,5/0,2, Nutzebene in 0,75 m, Wartungsfaktor 0,8, das Raster nach EN 12464-1), den Sie später ändern können. Die vorläufige Stufe liefert den Direktanteil auf dem Raster, den Anteil aus Mehrfachreflexion, den geschätzten Mittelwert, das Minimum und die Gleichmäßigkeit, UGR an angenommenen oder angegebenen Beobachterplätzen, Wand-, Decken- und zylindrische Beleuchtungsstärke, die nötigen Leuchten, die installierte Leistung, LENI und eine Prüfung der Beleuchtungslasten des Elektromodells, mit einer Übersichtstabelle zuerst. Sie kann eine Anordnung vorschlagen, die Leuchten eines Katalogs reihen und die Positionen als CSV exportieren. Die Verifikationsstufe liest einen DIALux-evo-Bericht als Eintrag oder als Text und gibt die Urteile der Engine, wenn er zum Projekt passt. VERA schreibt keine DIALux-Datei und führt DIALux nicht aus.

## Voraussetzungen

- Keine Programme: Das Plugin bringt einen Skill mit, und der Agent nutzt das integrierte Werkzeug von VERA, das nur bei aktiviertem Plugin angeboten wird. Es gibt nichts zu installieren.
- Ein Beleuchtungsprojekt, schon ein Raum und eine Leuchte reichen. Der Agent trägt ein, was Sie wissen; alles andere ist ein Standardwert, der im Ergebnis unter Annahmen steht.
- Die unveränderten `.ies`- oder `.ldt`-Dateien des Herstellers, in `electrical-automation-photometry/` oder dort, wo sie im Workbench schon liegen. Eine Leuchte ohne Datei, aber mit Lichtstrom aus Katalog oder Projekt, wird als lambertsche Downlight berechnet, und diese Annahme wird genannt.
- Optional: ein Industriekatalog mit Leuchten, Ihre eigene Anforderungstabelle mit den Zeilen der für Sie geltenden Norm, ein Elektromodell mit den Beleuchtungslasten.
- Für die Verifikation: DIALux evo unter Windows, wo Sie denselben Raum aufbauen, berechnen und den Bericht exportieren.

## Verwendung

- „Berechnen Sie dieses Büro mit 8 mal 6 m mit diesen Panels.“ (Skill `lighting-design`)
- „Wie viele dieser Leuchten brauche ich für 500 lx, und wo kommen sie hin? Exportieren Sie die Positionen.“
- „Welche Leuchte aus dem Katalog bringt diesem Raum 500 lx mit der geringsten Leistung?“
- „Prüfen Sie den Fluchtweg entlang des Flurs auf Notbeleuchtung.“
- „Passt die Beleuchtungslast im Modell noch zu den Leuchten? Aktualisieren Sie sie.“
- „Hier ist der Text des DIALux-Berichts: Prüfen Sie den Raum dagegen.“

Projekt-, Photometrie-, Anforderungstabellen- und Berichtsdateien liegen in `electrical-automation-lighting/` und `electrical-automation-photometry/`; jedes Ergebnis liegt in `electrical-automation-results/<run-id>/` und überschreibt nie ein früheres. Ein Ergebnis wird veraltet, wenn sich die Beleuchtungslasten des Modells oder eine der gelesenen Dateien ändern.

## Risiko und Freigaben

Das Werkzeug schreibt: In Sitzungen im Modus Nur lesen wird es nicht angeboten, und VERA fragt vor dem Speichern eines Ergebnisses, einer Anordnungsdatei oder einer Projektdatei nach, wie bei jedem Schreiben einer Datei. Das Elektromodell ändert es nie selbst: Weichen die Beleuchtungslasten von den Leuchten ab, schlägt es die Änderung vor, und das Modell wird nur über die übliche freigegebene Modelländerung geändert. Es startet kein Programm. Es gibt keine Befehle der Stufen Gerät lesen, Gerät schreiben oder Irreversibel.

## Grenzen

- Windows x64 und Linux x64. Geprüft unter Windows x64 und WSL2; unter nativem Ubuntu x64 noch nicht ausgeführt.
- Die vorläufige Stufe ist eine Schätzung: Der Anteil aus Mehrfachreflexion ist ein Raummittel, daher bleiben das geschätzte Minimum und die Gleichmäßigkeit nahe denen des Direktanteils. Eine geprüfte Planung braucht den Bericht einer photometrischen Engine.
- UGR nach der Formel von CIE 117 an Beobachterplätzen; das Tabellenverfahren nach CIE 190 wird nicht berechnet.
- Notbeleuchtung wird nach EN 1838 am Direktlicht auf Bodenhöhe geprüft; Betriebsdauer, Zeichen und Notstromversorgung werden nicht geprüft. Außen- und Straßenbeleuchtung werden nicht unterstützt.
- VERA liefert keine Tabelle einer Norm: Anforderungen kommen von Ihnen oder aus Ihrer Anforderungstabelle.
