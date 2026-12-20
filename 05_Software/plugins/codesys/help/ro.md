# Inginerie CODESYS și runtime de laborator

Pluginul CODESYS lucrează cu propriul tău CODESYS Development System 3.5 (SP19 sau mai nou) pe Windows. Inspectează, importă, exportă și compilează un proiect și poate descărca, porni și opri aplicația pe un PLC software CODESYS Control din laboratorul tău. CODESYS rulează fără fereastră și numai cu scriptul de adaptor fix al pluginului; agentul nu scrie niciodată un script pentru el. Rezultatele ajung în `electrical-automation-results/<run-id>/` în workbench.

## Ce îi trebuie

- **codesys-tool**: un script instalat prin **Install dependencies** pe pagina pluginului.
- CODESYS Development System 3.5 SP19 sau mai nou, instalat din distribuția standard în Program Files. Pornește-l o dată tu însuți după instalare, ca să își termine propria instalare.
- Când sunt instalate mai multe versiuni sau profiluri CODESYS: `codesys/environment.json` în workbench, cu versiunea și profilul de folosit.
- Pentru download, start și stop: un PLC software CODESYS Control declarat în `lab/resources.json` (tipul `codesys-runtime`) cu gateway-ul, host-ul, portul și numele dispozitivului, iar utilizatorul lui de dispozitiv stocat la Utilizatori de dispozitiv CODESYS în Configurația acestui plugin.

## Cum îl folosești

- „Ce CODESYS am și ce profil vei folosi?”
- „Inspectează pump-station.project și spune-mi ce descrieri de dispozitiv lipsesc.”
- „Importă fișierul PLCopen din ultimul design PLC într-o copie a proiectului și compilează-l.”
- „Arată-mi avertismentele de compilare cu obiectele și liniile lor.”
- „Descarcă acel build pe PLC-ul software de laborator.” Apoi, separat: „Pornește-l.” și mai târziu „Oprește-l.”

## Risc și aprobări

- Discover, inspect, import, export și build sunt sigure: CODESYS deschide o copie a proiectului într-un dosar nou de rulare, deci fișierul tău de proiect nu se schimbă, și nu se contactează niciun PLC. Un build nu descarcă niciodată.
- Login citește de pe PLC-ul software. Download, start și stop îl modifică; fiecare cere propria aprobare, iar PLC-ul software este rezervat pentru apel.
- Download acceptă numai un build trecut ale cărui fișiere sunt neschimbate, către un runtime care raportează numele de dispozitiv declarat. Start cere ca runtime-ul să conțină exact acea aplicație.
- Test rulează un plan plc-testing pe un PLC software declarat de dumneavoastră pentru teste (fără I/O de câmp): resetează și pornește aplicația la fiecare scenariu și scrie doar intrări și comenzi software, niciodată forțate. Cere propria aprobare.
- Oprirea închide CODESYS și tot ce a pornit. Nimic nu se reîncearcă; după un download, start sau stop întrerupt, starea runtime-ului este necunoscută până la un nou login.

## Limite

- Numai Windows, numai distribuția standard CODESYS; edițiile OEM nu sunt căutate.
- Numai PLC-uri software de laborator (CODESYS Control Win sau Control for Linux SL).
- Obiectele importate se adaugă la aplicație; un obiect cu un nume existent este refuzat dacă nu ceri înlocuirea. Adoptarea copiei importate ca proiect este pasul tău.
- Un build nu este un test și nici o validare de siguranță.
- Înainte de primul apel către runtime, conectează-te o dată la runtime în CODESYS (adaugă gateway-ul, acceptă certificatul, creează utilizatorul de dispozitiv), apoi stochează acel utilizator în Configurația acestui plugin. Un apel către runtime îl primește pe intrarea sa, iar agentul îl poate citi cu `credential_get` când o sarcină are nevoie de el. VERA nu creează niciodată gateway-uri sau utilizatori.
