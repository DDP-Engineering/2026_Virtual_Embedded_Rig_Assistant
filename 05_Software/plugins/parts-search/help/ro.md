# Căutare și selecție de componente

Acest plugin îl ajută pe agent să aleagă componente electronice pe baza dovezilor. Agentul caută în cataloagele furnizorilor pe care le activezi (Mouser, DigiKey, TME, Farnell, Rutronik), cu prețuri la cantitatea ta, stoc, ciclu de viață și alternative DigiKey, confirmă valorile critice în datasheetul producătorului, cu pagina și condițiile de test, și compară candidații mai întâi cu constrângerile obligatorii și apoi cu preferințele. Scrie o comparație, un plan de achiziție și un BOM propus cu alternative într-un folder nou din `electronics-results/`. Nu se comandă nimic și nu se modifică nicio schemă și niciun BOM de proiect.

## Ce necesită

- **parts-compare**, un script Python din plugin, pe care VERA îl instalează singură cu **Instalează dependențele**. Compară offline.
- **Credențialele furnizorilor** (`supplier-keys`): credențiala API a fiecărui furnizor în care vrei să cauți, cu regiunea folosită de căutări. Setează-le în secțiunea **Configurare** de pe pagina pluginului: Mouser (cheie API), DigiKey (client ID și client secret), TME (token API și secretul aplicației), Farnell (cheie API și magazin) și Rutronik (cheie API de la persoana ta de contact Rutronik). Credențialele rămân în depozitul de credențiale al VERA de pe computerul tău și sunt trimise doar furnizorului lor; răspunsurile furnizorilor ajung la agent așa cum au fost trimise.
- **Acces web** activat în **Setări** și pluginul activat pentru workbench. Căutarea este oferită doar când ambele sunt active și cel puțin un furnizor este activat.
- Fără hardware și fără alte pluginuri.

## Cum se folosește

Agentul folosește skill-ul `component-selection` pentru fluxul de lucru și `component-families` pentru verificările fiecărei familii de componente (MOSFET-uri, regulatoare, amplificatoare operaționale, rezistoare, condensatoare, diode, bobine). Stabilește cu tine constrângerile obligatorii și preferințele înainte să caute. Detaliile lipsă primesc o valoare implicită, pe care comparația o listează la **Presupuneri**, ca lucrul să nu se oprească.

- „Găsește un MOSFET cu canal N în SOT-23 care comută 5 A de la 24 V cu o comandă de grilă de 3,3 V, în stoc pentru 500 de bucăți.”
- „Caută BSS806NE la furnizorii activați și arată ofertele la 1000 de bucăți.”
- „Compară aceste trei LDO-uri pentru 3,3 V la 300 mA din 5 V, cel mai ieftin primul, pentru 500 de bucăți în EUR.”
- „Mai are acest MLCC 10 µF la o polarizare DC de 12 V? Verifică datasheetul.”
- „Propune un înlocuitor direct pentru regulatorul de pe placă și listează alternativele DigiKey.”
- „Citește BOM-ul meu KiCad pentru 20 de plăci cu 5 % pierderi și aprovizionează fiecare linie.”

Comparația pune piesele nerecomandate pentru proiecte noi, la sfârșit de viață sau scoase din fabricație după cele active și numește riscurile: ciclul de viață, stoc sub cantitate, un singur furnizor, termen de livrare. Planul de achiziție comandă un prag de preț mai mare când costă mai puțin în total și împarte o comandă între furnizori când niciunul nu are singur stocul. `bom.csv` este UTF-8 și folosește separatorul de listă pe care setările regionale Windows îl dau lui Excel (punct și virgulă cu virgulă zecimală în multe setări europene).

## Risc și aprobări

Compararea candidaților, schițarea unei cereri și citirea sau unirea fișierelor BOM au nivelul **Sigur**: rulează offline pe computerul tău, nu deschid nicio conexiune de rețea, nu suprascriu niciodată nimic și rulează fără să întrebe. O căutare la furnizori trimite doar textul căutării sau codul piesei, producătorul și dorința de stoc către furnizorii pe care i-ai activat.

## Limitări

- Windows x64 și Linux x64.
- Fiecare căutare este live, iar VERA nu stochează niciun rezultat de la furnizori. Ofertele sunt un instantaneu fără taxe sau transport.
- Parametrii furnizorilor sunt neconfirmați până când sunt verificați în datasheet. Valorile de pe curbe sau din pagini scanate trebuie confirmate de tine.
- Alternativele și filtrul de stoc DigiKey, precum și monedele magazinelor Farnell, urmează documentația publicată de furnizori și nu au fost verificate pe serviciile live.
- Date TME: powered by TME.eu Data; nu se garantează acuratețea datelor.
