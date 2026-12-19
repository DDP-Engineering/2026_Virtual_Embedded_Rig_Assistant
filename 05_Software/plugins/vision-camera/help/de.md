# Kameraaufnahme und Kalibrierung

Mit diesem Plugin nutzt der Agent eine USB-Kamera am Messplatz: Kameras auflisten, eine prüfen, eine begrenzte Zahl verlustfreier PNG-Bilder aufnehmen, die LEDs einer Platine einige Sekunden beobachten (dauernd an, blinkend mit Frequenz und Tastgrad, ein Blinkmuster), ein maßstabsgetreues Schachbrett-Ziel drucken, die Kamera kalibrieren und die Kalibrierung an Ansichten prüfen, die sie nicht gesehen hat. Jedes Bild trägt die Identität der Kamera, die zurückgelesenen Einstellungen und eine Qualitätsprüfung (dunkel, hell, übersteuert oder unscharf). Eine Kalibrierung wird nur auf Bilder derselben Kamera, Auflösung und Fokussierung angewendet. Die Ergebnisse landen in `vision-results/`.

## Was es braucht

- **camera**, ein Python-Skript mit OpenCV, das VERA mit **Abhängigkeiten installieren** selbst installiert.
- **Eine USB-Kamera** (UVC). Unter Windows nutzt das Plugin DirectShow, unter Linux Video4Linux2; WSL hat keinen Kameratreiber.
- **Das Messplatz-Register** `lab/resources.json` in der Workbench (erforderlich), das die Kamera über ihre USB-ID deklariert, zum Beispiel `{"alias": "cam1", "kind": "camera", "resource": "usb:1d6c:0103"}`. `camera list` zeigt die IDs. Der Abschnitt **Konfiguration** der Plugin-Seite zeigt, ob die Datei vorhanden und gültig ist.
- Ein Drucker und ein Messschieber für das Kalibrierziel.

## So nutzen Sie es

Der Agent nutzt die Skills `camera-capture` und `camera-calibration`.

- „Liste die Kameras auf und deklariere die USB-Webcam als cam1.“
- „Prüfe cam1 und sag mir, welche Auflösungen sie unterstützt.“
- „Nimm 5 Bilder der Platine mit 1920x1080 und festem Fokus auf.“
- „Beobachte die Platine 8 Sekunden: Welche LEDs blinken und wie schnell?“
- „Erstelle ein 9x6-Schachbrett mit 20-mm-Feldern für A4.“
- „Kalibriere cam1 aus dieser Aufnahme und prüfe sie an der zweiten Aufnahme.“
- „Entzerre die Bilder von Aufnahme X mit dieser Kalibrierung.“

## Risiko und Freigaben

- **Sicher** (läuft ohne Rückfrage): Ziel, Kalibrierung, Prüfung und Entzerrung, die nur Bilder in der Workbench lesen.
- **Gerät lesen** (fragt im Modus **Ask**, läuft in **Auto-edit** selbstständig): Kameras auflisten, eine prüfen und eine Aufnahme oder Beobachtung mit den automatischen Einstellungen der Kamera. Bilder können Personen oder den Raum zeigen.
- **Gerät schreiben** (fragt in **Ask** und **Auto-edit**): eine Aufnahme oder Beobachtung, die Belichtung, Verstärkung oder Fokus setzt (die vorigen Werte werden wiederhergestellt und zurückgelesen), und die Bereinigung durch VERA nach einer unterbrochenen Aufnahme.

Eine Kamera wird nie über einen Index gewählt: Eine fehlende oder mehrdeutige Kamera wird abgelehnt. Nichts wird gestreamt oder hochgeladen.

## Grenzen

- Windows x64 und Linux x64; die Live-Aufnahme ist unter Windows mit einer USB-Webcam belegt, noch nicht auf einem nativen Linux.
- Eine Kamera startet oft mit 640x480. Der Agent fordert für Bilder, die er ansieht, die größte unterstützte Auflösung an; Sie können eine nennen, etwa „mit 1920x1080“.
- Eine Aufnahme umfasst höchstens 200 Bilder; Bilder mit höchstens 40 Megapixeln. Eine Beobachtung dauert höchstens 60 Sekunden und misst bis zu 16 Lichter.
- Eine Beobachtung löst Blinken bis zur halben Bildrate der Kamera auf (etwa 15 Hz bei einer 30-fps-Webcam); schnellere oder per PWM gedimmte LEDs erscheinen als zu schnell oder dauernd an.
- Reglerwerte sind so, wie der Kameratreiber sie meldet, in seinen eigenen Einheiten.
- Die Kalibrierung gilt für eine Kamera, Auflösung und Fokussierung. Die Prüfung testet das Kameramodell und die Entzerrung auf einer Ebene; ohne Referenz kann sie keine absolute Größe prüfen.
- Nicht enthalten: Live-Vorschau, Videoaufnahme, Stereo oder Tiefe sowie Prüfung oder Vermessung von Teilen.
