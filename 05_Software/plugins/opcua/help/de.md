# OPC-UA-Client

Mit dem OPC-UA-Client arbeitet der Agent über OPC UA mit einer SPS, einem SCADA-Server oder einer SoftSPS. Er listet die Endpunkte und Zertifikate des Servers auf, durchsucht die Knoten unterhalb der von einem Profil deklarierten Wurzeln, liest Variablen mit Typ, Status und Zeitstempeln, zeichnet ihre Änderungen über die Zeit in eine CSV-Datei mit Statistik auf, schreibt eine beschreibbare Variable innerhalb ihrer Grenzen mit einem Rücklesen und ruft eine deklarierte Methode auf. Die Ergebnisse landen in `electrical-automation-results/<run-id>/` in der Workbench.

## Was es braucht

- **opcua-tool**: ein Skript, das **Abhängigkeiten installieren** auf der Plugin-Seite installiert.
- `lab/resources.json` in der Workbench (Parameter `lab-resources`): ein Eintrag `opcua-server` mit Alias und `opc.tcp://`-Endpunkt. Der Abschnitt **Konfiguration** der Plugin-Seite zeigt, ob die Datei gültig ist.
- Ein Profil in der Workbench, das den Application URI des Servers, Sicherheitsrichtlinie und -modus, das fest hinterlegte Serverzertifikat sowie Zertifikats- und Schlüsseldatei des Clients deklariert, dazu Variablen und Methoden über den Namensraum-URI mit Typen, Einheiten, Grenzen und physischen Wirkungen. Ein Beispiel liegt dem Plugin bei.

## So wird es verwendet

- „Liste die Endpunkte von skid auf und zeige mir die Zertifikats-Fingerabdrücke.“ (Skill `opcua-servers`)
- „Schreibe ein OPC-UA-Profil für den Pumpenskid aus der Tag-Liste in docs/skid-tags.xlsx.“ (Skill `opcua-profiles`)
- „Durchsuche das Pumpenobjekt auf skid.“
- „Lies Drehzahl und Betriebszustand von Pumpe 1.“
- „Zeichne den Tankfüllstand zwei Minuten lang jede Sekunde auf.“
- „Stelle die Pumpendrehzahl auf 25 Hz und bestätige es.“

## Risiko und Freigaben

- Sicher, läuft ohne Rückfrage: Backend und Profil beschreiben sowie die Bereinigung durch VERA.
- Gerät lesen: Endpunkte auflisten, durchsuchen, lesen und abonnieren (es wird nichts geschrieben).
- Gerät schreiben: eine Variable schreiben und eine Methode aufrufen. Eine Variable oder Methode mit deklarierter physischer Wirkung (startet einen Motor, öffnet ein Ventil) wird erst verwendet, nachdem der Agent dir die Wirkung genannt hat.

In den Modi Fragen und Automatisch bearbeiten fragt VERA vor jedem Gerät-lesen- und Gerät-schreiben-Befehl.

## Grenzen

- Windows x64 und Linux x64. Nur mit einem lokalen Testserver geprüft, noch nicht mit einem echten Server.
- Nur anonyme Identität; Anmeldung mit Benutzername oder Benutzerzertifikat wird noch nicht unterstützt. Der Client-Schlüssel ist eine Datei in der Workbench: halte ihn aus der Versionsverwaltung heraus.
- Ein neues Serverzertifikat wird nie von selbst akzeptiert, und ein fehlender sicherer Endpunkt wird nie durch einen schwächeren ersetzt.
- Ein Schreibvorgang oder Methodenaufruf wird einmal gesendet: Geht die Antwort verloren, wurde er womöglich ausgeführt und wird nicht wiederholt. Ein Abonnement läuft höchstens 3500 s.
- Referenz: https://reference.opcfoundation.org/
