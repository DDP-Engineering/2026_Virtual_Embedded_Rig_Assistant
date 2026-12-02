# Teste pentru aplicații PLC

Pluginul de teste pentru aplicații PLC verifică ce face programul PLC generat de pluginul de inginerie PLC. Un plan de test descrie scenarii: ce intrări se schimbă, cât se așteaptă și ce ieșiri sau stări vă așteptați. Planul este legat de o versiune a programului și a listei I/O, rulează pe un simulator de scan inclus sau pe un PLC software CODESYS de laborator și produce rapoarte JSON, JUnit și Markdown trasate la cerințele dumneavoastră. Rezultatele ajung în `electrical-automation-results/<run-id>/` din workbench.

## De ce are nevoie

- **plc-test-tool**: un script instalat de **Instalează dependențele** pe pagina pluginului.
- O rulare a pluginului de inginerie PLC (programul, tabelul de taguri și lista I/O) sau un folder cu propriul Structured Text (`program/*.st`).
- Un plan de test în workbench. Agentul îl scrie împreună cu dumneavoastră; un exemplu pentru stația cu două pompe vine cu pluginul.
- Pentru rulări pe un PLC software: pluginul CODESYS, o compilare reușită și un PLC software de laborator fără I/O de câmp, declarat pentru teste.

## Cum se folosește

- „Scrie scenarii de test pentru stația de pompare: mod automat și manual, alternanță, senzor de nivel defect și o pompă care nu confirmă pornirea.” (skill `plc-test-plans`)
- „Pregătește planul de test pentru ultimul proiect PLC și rulează-l în simulator.”
- „Ce cerință nu este încă testată?”
- „Rulează planul pregătit pe PLC-ul software de laborator și dă-mi raportul JUnit.”

## Risc și aprobări

- Toate comenzile plc-test-tool sunt sigure: citesc fișiere și scriu doar propriile dosare de rulare. Nu contactează niciodată un PLC.
- Testele scriu doar intrări și comenzi software. Ieșirile nu sunt niciodată scrise sau forțate.
- O rulare pe un PLC software este apelul propriu al pluginului CODESYS, aprobat separat, pentru că schimbă PLC-ul software.

## Limite

- Simulatorul este un model simplificat al Structured Text generat. Un rezultat trecut acolo nu este un test de timing pe un PLC real.
- Când programul, tagurile sau lista I/O se schimbă, planul pregătit devine învechit și trebuie pregătit din nou.
- Scenariile oprite, depășite ca timp sau omise sunt raportate ca incomplete sau omise, niciodată ca trecute.
- Calea pe PLC software este verificată doar pe un substitut; TIA Portal și TwinCAT nu sunt încă suportate.
