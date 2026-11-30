# Analiză de schemă și PCB KiCad

Analiza de schemă și PCB KiCad îi permite agentului să analizeze proiecte KiCad (fișiere din KiCad 8 încoace) cu KiCad 10, fără să le modifice. Citește ierarhia foilor, instanțele de simboluri, net-urile, variantele, straturile plăcii, stackup-ul, statisticile și clasele de net-uri; rulează ERC și DRC din KiCad și raportează fiecare încălcare cu obiectele și pozițiile ei, cu excluderile separat; listează fapte pentru revizie (arborele de alimentare, decuplarea, rezistențele de pull-up I2C, net-urile de depanare, piesele fără MPN); și produce un BOM pe care pluginul parts-search îl importă, hărți de pini cu un header C pentru firmware, diferențe între revizii, exporturi de inspecție, de fabricație (JLCPCB, PCBWay) și 3D, fiecare verificat, precum și jobset-urile proiectului. KiCad rulează doar pe o copie a proiectului. Fiecare rulare creează un folder în `electronics-results/` din workbench cu `result.json`, `report.md` și fișierele proprii KiCad; agentul citește rezultatele lungi pagină cu pagină.

## Ce îi trebuie

- **KiCad 10**, pe care îl instalați singur de la https://www.kicad.org/download/ (pe Ubuntu din PPA-ul KiCad 10). Apoi folosiți **Verifică dependențele** pe pagina pluginului.
- **kicad-tool**: un script din plugin, instalat automat de **Instalează dependențele**.
- Un proiect KiCad (un fișier `.kicad_pro`, `.kicad_sch` sau `.kicad_pcb`, ori folderul lui) în workbench. Fișierele din KiCad 8 sau 9 rulează cu un avertisment; fișierele mai vechi decât KiCad 8 sau mai noi decât KiCad 10 sunt refuzate și trebuie salvate mai întâi în KiCad 10.
- Niciun plugin necesar și niciun parametru de configurare.

## Cum îl folosiți

- „Revizuiește schema din hardware/sensor.” (skill-ul `schematic-review`)
- „Rulează DRC pe placă și verifică paritatea cu schema.” (skill-ul `pcb-review`)
- „Fă un pachet de fabricație JLCPCB pentru placă.”
- „Scrie harta de pini a lui U1 ca header C pentru firmware.”
- „Ce s-a schimbat în schemă de la ultimul commit?”
- „Exportă BOM-ul cu coloana LCSC pentru parts-search.”

Agentul nu cere opțiuni: detaliile lipsă primesc valori implicite (toate straturile de cupru pentru Gerber, zone reumplute înainte de DRC, piesele DNP lăsate în afara fișierelor de plasare), pe care rezultatul le listează ca presupuneri. O foaie lipsă sau o bibliotecă nerezolvată este un avertisment, nu o oprire. Într-o revizie, agentul ține constatările KiCad separat de propriile observații și marchează fiecare observație ca fapt sau ipoteză. Nu declară un net sau o piesă dimensionată corect fără cerințele electrice din spatele ei. Zero încălcări DRC nu validează nici funcționarea, nici capacitatea de curent, nici impedanța, nici căile de retur.

## Risc și aprobări

- Sigur, rulează fără întrebare în orice mod de permisiuni: toate operațiile `kicad-tool`. Lucrează pe o copie temporară și creează doar foldere noi de rulare; proiectul nu este modificat niciodată, iar o rulare ale cărei surse s-au schimbat între timp este abandonată.
- Blocat: rularea directă a `kicad-cli`, în afară de versiune sau ajutor, pentru că rescrie fișiere în folderul de proiect pe care îl citește și poate salva sau actualiza un proiect.

Nu există comenzi de citire sau de scriere pe dispozitive și nici comenzi ireversibile.

## Limite

- Windows x64 și Linux x64. Verificat cu KiCad 10.0.8 pe Windows 11; Ubuntu x64 nativ și un KiCad Flatpak nu sunt verificate.
- Șabloanele de fabricație folosesc numele publice de coloane ale fabricanților și nu aplică corecții de rotație; verificați previzualizarea de asamblare a fabricantului.
- Fără modificări de schemă sau de placă (vedeți pluginul kicad-layout) și fără actualizări.
- Referință: https://docs.kicad.org/10.0/en/cli/cli.html
