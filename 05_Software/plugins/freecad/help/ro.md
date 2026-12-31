# Proiectare mecanică FreeCAD

Acest plugin îi permite agentului să modeleze, să modifice și să verifice componente mecanice cu FreeCAD. Face orice componentă dintr-un script FreeCAD pe care agentul îl scrie pentru tine, cu dimensiunile tale ca parametri, și modifică la fel modelele existente. Inspectează și validează modele FreeCAD, STEP și BREP, schimbă parametri izolați pe o copie, compară două modele, verifică dacă piesele se potrivesc între ele, calculează rezistența și încălzirea și exportă STEP, STL, BREP sau un desen SVG A3. Fiecare rulare scrie un folder nou în `mechanical-results/`, cu un fișier de rezultat, un raport și, pentru modele noi sau modificate, un candidat FCStd, STEP-ul lui, un desen și imagini. Agentul se uită la imagini înainte să raporteze, dacă modelul AI ales poate vedea imagini.

## Ce îi trebuie

- **FreeCAD 1.1 sau 26.3.** Pe Windows, **Install dependencies** descarcă FreeCAD 1.1.4 oficial, fixat (circa 420 MB), în folderul de programe al VERA; VERA găsește și propria ta instalare și trece peste alte versiuni. Pe Ubuntu instalează singur una dintre ele (PPA-ul FreeCAD sau AppImage-ul oficial extras cu `--appimage-extract`, cu `usr/bin` în `PATH`). Secțiunea **Dependencies** din pagina pluginului arată ce s-a găsit.
- **freecad-tool**, un script Python din plugin, pe care VERA îl instalează singur. Agentul lucrează mereu prin el.
- Nu necesită hardware și nicio configurare.

## Cum îl folosești

Agentul folosește skill-ul `mechanical-cad`. Cere dimensiunile de care are nevoie și nu le inventează niciodată.

- „Fă o bucșă: flanșă de 30 mm, groasă de 4 mm, ax de 16 mm, lung de 20 mm, alezaj de 8 mm." / „La fel, cu alezaj de 10 mm."
- „Fă o clemă pentru un cablu de 12 mm, cu două găuri de prindere de 4,5 mm, la 40 mm una de alta."
- „Adaugă două găuri de 3,2 mm în mech/plate.FCStd, la 10 mm de marginea din față."
- „Ce conține mech/pump.step și ce dimensiuni are?"
- „Validează mech/gearbox.FCStd și listează-i parametrii."
- „Fă flanșa cu 2 mm mai groasă, apoi aplic-o."
- „Compară versiunea nouă cu cea veche." / „Exportă clema în STL."
- „Încape motorul în cadru cu 0,5 mm de jur împrejur? Stă la 30 mm de marginea din stânga." (agentul întreabă unde stă fiecare piesă, apoi raportează suprapunerile, distanțele cele mai mici și găurile deplasate)
- „Mai e actual ultimul rezultat?"
- „E destul de gros peretele acesta?" / „Ce diametru are gaura selectată?" (cu VERA Link, mai jos)
- „Rezistă pârghia la 50 N la capăt? E oțel S235." / „Cât de caldă devine placa la 3 W?" (FEM static liniar sau termic staționar cu CalculiX; agentul cere valorile materialului și sursa lor și raportează bilanțurile, convergența și singularitățile de tensiune)

Un clic pe un model CAD din chat îl deschide în FreeCAD; la fel și **Deschide în** din meniul din **Fișiere** (FCStd, STEP, BREP și STL). Dacă FreeCAD e deja deschis, primește fișierul, și rămâne deschis când închizi VERA. Fără FreeCAD, fișierul se deschide în programul implicit al sistemului.

## VERA Link: lucrul cu documentul deschis

VERA Link este un add-on mic pentru FreeCAD-ul tău. Cu el, agentul știe ce documente sunt deschise și ce ai selectat, vede imaginea curentă din fereastră și poate copia documentul cu tot cu modificările încă nesalvate. După aprobarea ta, face și modificări în documentul deschis.

- **Modificarea documentului deschis:** selectează o gaură și scrie „Fă gaura asta de 4,3 mm". Agentul încearcă modificarea pe o copie, o verifică și îți cere aprobarea. Ea apare apoi în FreeCAD ca un singur pas: **Undo** o anulează, iar de salvat salvezi doar tu. Dacă ai lucrat între timp la document sau rezultatul diferă de copie, documentul rămâne cum era.
- **Instalare:** cere-i agentului „Instalează VERA Link", aprobă **freecad-tool link install** și repornește FreeCAD. Dacă ai mai multe versiuni de FreeCAD, ține deschisă în timpul instalării versiunea pe care o folosești. Add-on-ul ajunge în `Mod/VERALink`, în folderul tău de utilizator FreeCAD. După o actualizare a pluginului, agentul îți propune versiunea nouă.
- **Oprire:** apasă **VERA** în bara de instrumente FreeCAD. VERA nu mai vede acest FreeCAD până nu apeși din nou.
- **Dezinstalare:** cere-i agentului „Dezinstalează VERA Link". Fișierele lui sunt șterse.

Add-on-ul comunică cu VERA doar pe calculatorul tău și nu deschide niciun port de rețea. Ce citește agentul ajunge la modelul AI pe care l-ai ales, ca orice fișier pe care îl citește.

## Risc și aprobări

**freecad-tool script** este evaluat **Scriere dispozitiv** și cere aprobarea ta în modurile **Întreabă** și **Editare automată**: aici nu e vorba de un dispozitiv conectat, ci de faptul că scriptul Python al agentului rulează pe calculatorul tău, cu drepturile tale. Ar putea citi, modifica sau șterge oricare dintre fișierele tale și porni programe, așa că citește scriptul înainte să-l aprobi. Modelul tău rămâne neschimbat; rezultatul ajunge în folderul rulării. **freecad-tool link** cere aprobarea la fel, pentru că pune un add-on în FreeCAD-ul tău sau îl șterge, și la fel **freecad-tool live apply**, pentru că modifică documentul deschis; dacă modificarea este un script, el rulează atunci chiar în FreeCAD-ul tău, cu drepturile tale. Toate celelalte operații freecad-tool sunt evaluate **Safe**: FreeCAD rulează pe o copie a modelului, pe calculatorul tău, și nu îl modifică, iar celelalte operații **live** doar citesc fereastra deschisă. Rularea directă a programului de consolă FreeCAD este **Blocked**, pentru că rulează orice script primește. Un candidat îți înlocuiește modelul doar prin **apply_candidate**, care cere aprobarea ta ca orice modificare de fișier; cu VERA Link, refuză cât timp documentul are în FreeCAD modificări nesalvate, iar altfel FreeCAD încarcă singur fișierul nou. Fără VERA Link, închide întâi documentul în FreeCAD, pentru că FreeCAD nu blochează fișierul.

## Limite

- Windows x64 și Linux x64; FreeCAD 1.1 sau 26.3.
- FreeCAD rulează în safe mode: addon-urile, macro-urile și preferințele tale FreeCAD nu participă. Codul unui obiect dintr-un add-on nu rulează niciodată: agentul îi poate privi, măsura și exporta forma salvată, dar nu poate modifica, valida sau analiza un astfel de document. Pentru asta, exportă piesa ca STEP din FreeCAD-ul tău.
- Un document poate lega piese din alte fișiere FCStd, dacă acestea sunt în workbench. Agentul modifică doar documentul pe care îl numești, nu și fișierele legate.
- Desenele sunt SVG, nu PDF. Fără CAM, G-code sau controlul imprimantei.
- Raportul spune ce dimensiuni au fost verificate și pe care nu le-a declarat nimeni. O verificare trecută compară modelul cu numerele pe care agentul le-a luat din cererea ta.
- Verificarea potrivirii cunoaște doar formele din fișiere: ce lipsește din model, de exemplu un cablu sau un șurub, nu este verificat, iar fiecare piesă stă acolo unde spui tu.
- Rezultatele descriu modelul FreeCAD, nu o piesă măsurată, și nu sunt o certificare mecanică.
