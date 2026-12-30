# Proiectare mecanică FreeCAD

Acest plugin îi permite agentului să proiecteze și să verifice piese mecanice cu FreeCAD. Face orice piesă dintr-un script FreeCAD pe care agentul îl scrie pentru tine, cu dimensiunile tale ca parametri, și modifică la fel modelele existente. Generează și o carcasă parametrică pentru o placă (fund, pereți, distanțiere la găurile de prindere, decupaje pentru conectori, capac) sau un suport în L, verifică fiecare dimensiune față de valori calculate din numerele tale, inspectează și validează modele FreeCAD și STEP, schimbă parametri pe o copie, exportă STEP, STL, BREP sau un desen SVG A3 și compară două modele. Fiecare rulare scrie un folder nou în `mechanical-results/`, cu un fișier de rezultat, un raport și, pentru modele noi sau modificate, un candidat FCStd, STEP-ul lui, un desen și imagini. Agentul se uită la imagini înainte să raporteze, dacă modelul AI ales poate vedea imagini.

## Ce îi trebuie

- **FreeCAD 1.1 sau 26.3.** Pe Windows, **Install dependencies** descarcă FreeCAD 1.1.4 oficial, fixat (circa 420 MB), în folderul de programe al VERA; VERA găsește și propria ta instalare și trece peste alte versiuni. Pe Ubuntu instalează singur una dintre ele (PPA-ul FreeCAD sau AppImage-ul oficial extras cu `--appimage-extract`, cu `usr/bin` în `PATH`). Secțiunea **Dependencies** din pagina pluginului arată ce s-a găsit.
- **freecad-tool**, un script Python din plugin, pe care VERA îl instalează singur. Agentul lucrează mereu prin el.
- Nu necesită hardware și nicio configurare.

## Cum îl folosești

Agentul folosește skill-ul `mechanical-cad`. Cere dimensiunile de care are nevoie și nu le inventează niciodată.

- „Fă o carcasă pentru placa mea de 60 x 40 mm: patru găuri M3 la 3,5 mm de colțuri, un USB-C în față, componente de până la 12 mm."
- „Generează un suport în L de 40 x 30 x 20 mm din tablă de 3 mm, cu două găuri de 4,3 mm pe fiecare braț."
- „Fă o bucșă: flanșă de 30 mm, groasă de 4 mm, ax de 16 mm, lung de 20 mm, alezaj de 8 mm." / „La fel, cu alezaj de 10 mm."
- „Adaugă două găuri de 3,2 mm în mech/plate.FCStd, la 10 mm de marginea din față."
- „Inspectează mech/case.FCStd și listează-i parametrii."
- „Validează mech/case.FCStd."
- „Fă carcasa cu 2 mm mai înaltă, apoi aplic-o."
- „Exportă capacul în STL." / „Compară cele două carcase."
- „Verifică dacă placa mea KiCad încape în carcasă și dacă USB-C-ul e accesibil." (agentul rulează întâi kicad-tool inspect și un export STEP, apoi verifică coliziunile, distanțele, găurile de prindere și accesul la conectori; componentele fără model 3D sunt raportate ca necunoscute)
- „Mai e actual raportul de potrivire?"
- „Rezistă suportul la 50 N la capăt? E oțel S235." / „Cât de caldă devine placa radiatorului la 3 W?" (FEM static liniar sau termic staționar cu CalculiX; agentul cere valorile materialului și sursa lor și raportează bilanțurile, convergența și singularitățile de tensiune)

Un clic pe un model CAD din chat îl deschide în FreeCAD; la fel și **Deschide în** din meniul din **Fișiere** (FCStd, STEP, BREP și STL). Dacă FreeCAD e deja deschis, primește fișierul, și rămâne deschis când închizi VERA. Fără FreeCAD, fișierul se deschide în programul implicit al sistemului.

## Risc și aprobări

**freecad-tool script** este evaluat **Scriere dispozitiv** și cere aprobarea ta în modurile **Întreabă** și **Editare automată**: aici nu e vorba de un dispozitiv conectat, ci de faptul că scriptul Python al agentului rulează pe calculatorul tău, cu drepturile tale. Ar putea citi, modifica sau șterge oricare dintre fișierele tale și porni programe, așa că citește scriptul înainte să-l aprobi. Modelul tău rămâne neschimbat; rezultatul ajunge în folderul rulării. Toate celelalte operații freecad-tool sunt evaluate **Safe**: FreeCAD rulează pe o copie a modelului, pe calculatorul tău, și nu îl modifică. Rularea directă a programului de consolă FreeCAD este **Blocked**, pentru că rulează orice script primește. Un candidat îți înlocuiește modelul doar prin **apply_candidate**, care cere aprobarea ta ca orice modificare de fișier; închide întâi documentul în FreeCAD, pentru că FreeCAD nu blochează fișierul.

## Limite

- Windows x64 și Linux x64; FreeCAD 1.1 sau 26.3.
- FreeCAD rulează în safe mode: addon-urile, macro-urile și preferințele tale FreeCAD nu participă. Documentele cu obiecte Python din afara FreeCAD, valori Python serializate cu pickle sau legături către alte fișiere sunt refuzate.
- Două șabloane (carcasă și suport în L); desenele sunt SVG, nu PDF. Fără CAM, G-code sau controlul imprimantei.
- Raportul spune ce dimensiuni au fost verificate și pe care nu le-a declarat nimeni. O verificare trecută compară modelul cu numerele pe care agentul le-a luat din cererea ta.
- Rezultatele descriu modelul FreeCAD, nu o piesă măsurată, și nu sunt o certificare mecanică.
