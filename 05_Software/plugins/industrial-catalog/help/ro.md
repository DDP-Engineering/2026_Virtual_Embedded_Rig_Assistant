# Catalog industrial și selecție documentată

Catalogul industrial și selecția documentată îi permit agentului să aleagă echipamente de joasă tensiune pe baza dovezilor de la producător, nu din memorie sau din textul unui distribuitor. Acoperă contactoare, disjunctoare pentru motoare, relee termice, siguranțe, dispozitive diferențiale, protecție la supratensiuni, softstartere, variatoare, module PLC și I/O și accesorii. Catalogurile sunt fișiere din workbench care păstrează codul de comandă al producătorului, varianta și accesoriile separat de SKU-urile distribuitorilor, fiecare parametru fiind citat cu sursa, revizia și pagina sau tabelul, în condițiile sale. Agentul selectează pe baza cerințelor tale ferme, explică fiecare eliminare și își declară sursele, unitățile, ipotezele și limitele. Rulează offline și nu atinge hardware.

## Ce necesită

- Niciun program și nimic de instalat: pluginul nu are. Agentul folosește instrumentele integrate `industrial_catalog` și `industrial_catalog_import` ale VERA, oferite doar cât timp pluginul este activat.
- Un catalog în `electrical-automation-catalogs/` din workbench. Agentul poate importa catalogul de pornire, poate importa un tabel CSV, XLSX sau ODS exportat de tine din instrumentul de selecție al unui producător sau poate scrie unul de mână; fiecare este o scriere de fișier aprobată. O intrare defectă este pusă deoparte cu un avertisment, iar restul rămâne utilizabil.
- Cerințele tale. Acolo unde o valoare depinde de o condiție pe care nu ai numit-o, agentul ia o valoare implicită declarată (tensiunea sursei din model, altfel 400 V; AC-3 pentru un contactor) și îți spune.
- Fără pluginuri necesare, hardware sau configurare.

## Cum se folosește

- „Importă catalogul de pornire și arată-mi ce acoperă.” (skill `industrial-selection`)
- „Importă tables/contactors.xlsx ca un catalog de contactoare Schneider Electric.”
- „Ce contactoare din catalog se potrivesc unui motor de 4 kW la 400 V în AC-3, cu bobină de 230 V?”
- „Ce disjunctoare pentru motoare suportă 20 kA la 400 V și pot fi reglate la 8,5 A?”
- „Găsește LC1D09P7 și spune-mi dacă 394-9790 este un cod de comandă sau un SKU de distribuitor.”
- „Ce siguranțe coordonează tip 2 cu LC1D18P7 la 400 V?”
- „Ce alte contactoare din catalog îndeplinesc valorile nominale ale lui LC1D09P7?”
- „Am verificat valorile din pagina GV2ME14: marchează-le confirmate.”
- „Propune acest contactor pentru model ca producător și cod de comandă, cu catalogul ca sursă.”

Fiecare rezultat este eligibil, necunoscut sau eliminat, iar fiecare valoare este citată cu condițiile și sursa ei. Un preț mai mic, un stoc mai mare sau un nume asemănător nu fac niciodată două articole echivalente. Agentul nu modifică niciodată un catalog fără aprobarea ta.

## Risc și aprobări

`industrial_catalog` doar citește fișiere: nu cere aprobare, nu caută nimic live și nu salvează nimic. `industrial_catalog_import` scrie un fișier de catalog nou sau marchează valori ale unui catalog ca confirmate și cere aprobare ca orice scriere de fișier; nu înlocuiește niciodată un catalog. O modificare a modelului care îți înregistrează alegerea (`electrical_model_change`) cere și ea aprobare. Nu se extrage nimic de pe web, nu se comandă nimic și nu se înlocuiește nimic într-o schemă și nu există comenzi de citire sau scriere pe dispozitiv ori ireversibile.

## Limite

- Windows x64 și Linux x64. Verificat pe Windows x64 și WSL2; încă nerulat pe Ubuntu x64 nativ.
- Valorile lipsă sau neconfirmate rămân necunoscute și nu trec niciodată. O valoare importată sau extrasă nu este verificată în sursă și nu decide nicio cerință până când nu o confirmi.
- Tabelele de coordonare se aplică doar produselor exacte și condițiilor pe care le numesc; altfel coordonarea rămâne necunoscută. O capacitate de rupere citată doar la o tensiune mai mare este considerată valabilă și la una mai mică, iar o valoare nominală este redusă doar cu factori de reducere citați.
- Echivalentele îndeplinesc valorile nominale confirmate ale referinței din același catalog; sunt candidate, nu înlocuitori direcți, iar punctele de declanșare nu sunt comparate.
- Catalogul de pornire este un mic eșantion de valori preluate din pagini publice de produs (citite la 15.11.2026), cu termenii lor de licență; nu conține cataloage complete de producător, tabele IEC sau tabele de coordonare licențiate. Fișierele BMEcat și ETIM nu se importă: exportă coloanele necesare în CSV sau XLSX.
- Prețurile și stocurile live vin din pluginul parts-search și sunt doar informații comerciale. O selecție este o propunere, nu o aprobare de proiect.
