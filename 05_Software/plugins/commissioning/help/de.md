# Inbetriebnahme (FAT/SAT)

Mit dem Inbetriebnahme-Plugin führt der Agent Werks- und Baustellenabnahmetests nach einem Plan aus. Jeder Schritt ist an Anforderungen, Geräte, Klemmen, E/A-Tags und die geprüften Versionen von Anwendung, Dokumentation und HMI gebunden. Automatische Schritte laufen über das Modbus- oder OPC-UA-Plugin, ihre Ergebnisse werden als Nachweise aufbewahrt. Sichtprüfungen, Messungen und Bedienerbestätigungen werden so erfasst, wie Sie sie angeben. Die Ergebnisse landen in `electrical-automation-results/<run-id>/` im Workbench.

## Was es braucht

- **commissioning-tool**: ein Skript, das **Abhängigkeiten installieren** auf der Plugin-Seite installiert.
- Einen Plan und seine Eingabedateien im Workbench: die E/A-Liste, die Identität der Anwendung und optional die HMI-Tag-Liste. Beispiele liegen dem Plugin bei.
- Für automatische Schritte: das Modbus- oder OPC-UA-Plugin, die Geräte in `lab/resources.json` (Parameter `lab-resources`) und ihre Profile, deren Punkte die E/A-Tags tragen.

## So wird es benutzt

- „Schreibe einen FAT-Plan für die Pumpstation aus der E/A-Liste und den Anforderungen in docs/.“ (Skill `commissioning-plans`)
- „Prüfe den Plan und starte den FAT-Lauf.“ (Skill `commissioning-runs`)
- „Führe den nächsten Schritt aus.“
- „Die Verdrahtungsprüfung ist bestanden; erfasse sie als FAT-Prüfer.“
- „Schreibe den FAT-Bericht.“

## Risiko und Freigaben

- Jeder Inbetriebnahme-Befehl ist sicher: Er prüft den Plan, führt den Laufordner und gibt Gerätebefehle aus, kontaktiert aber nie ein Gerät.
- Jeder Gerätebefehl läuft über das Modbus- oder OPC-UA-Plugin und braucht dessen Freigabe. Vor einem Schreibvorgang mit physischer Wirkung (startet einen Motor, öffnet ein Ventil) nennt Ihnen der Agent die Wirkung.
- Bestätigungen und Freigaben werden nur so erfasst, wie Sie sie angeben. Sie sind keine Unterschriften.

## Grenzen

- Ein Stimulus schreibt nur Software-Tags (Befehle und Sollwerte). Ein- und Ausgänge werden nie forciert.
- Nach einem Schreibvorgang ohne Antwort bleibt der Punkt in unbekanntem Zustand, bis er zurückgelesen ist. Kein Schreibvorgang wird von selbst wiederholt, und nach Stop startet nichts neu.
- Der Bericht ist kein Zertifikat und keine Konformitätserklärung. Offene Abweichungen bleiben sichtbar.
- Nur mit einem lokalen Modbus-Simulator geprüft. Noch keine reale Anlage und keine reale SPS.
