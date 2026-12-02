# Inginerie PLC și I/O

Pluginul de inginerie PLC transformă cerințele PLC într-un candidat de inginerie: o listă I/O verificată față de modelul electric al proiectului, o selecție de CPU, module I/O și sursă de alimentare din catalogul industrial, un tabel de taguri, Structured Text IEC 61131-3 și un fișier PLCopen XML. Rezultatele ajung în `electrical-automation-results/<run-id>/` din workbench, împreună cu lista I/O pe care o citește pluginul de punere în funcțiune.

## De ce are nevoie

- **plc-tool**: un script instalat de **Instalează dependențele** pe pagina pluginului.
- Modelul electric al proiectului (`electrical-automation-model.json`) cu PLC-ul, obiectele io, bornele, aparatele de câmp și tagurile lui.
- Un catalog industrial cu CPU-urile, modulele I/O și sursele PLC pe care le puteți folosi (categoriile `plc-cpu`, `plc-io-module`, `plc-power-supply`), cu valori confirmate.
- O cerere de proiectare în workbench. Agentul o scrie împreună cu dumneavoastră; un exemplu vine cu pluginul.

## Cum se folosește

- „Scrie o cerere de proiectare PLC pentru stația cu două pompe din cerințele din docs/." (skill `plc-design`)
- „Rulează proiectarea PLC și arată-mi lista I/O și selecția de module."
- „De ce nu a fost selectat niciun modul de intrări analogice?"
- „Am modificat prg_main.st; verifică-l din nou."
- „Verifică Structured Text-ul scris de mine în conveyor/program." (fără model sau catalog; nu se scrie nimic)
- „Citește acest export PLCopen din mediul producătorului și spune-mi ce s-ar pierde."
- „Aprob candidatul ca inginer de automatizări."

## Risc și aprobări

- Fiecare comandă plc-tool este sigură: citește fișiere și scrie doar propriul folder de rulare din workbench. Nu contactează niciodată un PLC.
- O aprobare se înregistrează doar așa cum o declarați, pentru fișiere care au trecut verificarea nemodificate. Nu este o semnătură.

## Limite

- Se generează doar Structured Text în dialectul IEC 61131-3. Ladder, FBD și SFC nu se generează.
- Verificarea statică nu este o compilare în mediul producătorului și nu validează funcții de siguranță. Codul din afara parserului ei este raportat ca neanalizat, niciodată ca trecut.
- PLCopen XML acoperă un subset mapat: tipuri de date, POU-uri cu corp ST, variabile globale și un task. Restul este listat ca nemapat.
- Doar valorile confirmate din catalog decid o selecție. Catalogul exemplu este fictiv.
- Încă necompilat și netestat într-un mediu al producătorului sau într-un soft PLC.
