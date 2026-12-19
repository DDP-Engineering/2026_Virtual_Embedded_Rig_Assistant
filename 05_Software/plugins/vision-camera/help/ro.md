# Captură și calibrare de cameră

Acest plugin îi permite agentului să folosească o cameră USB pe bancul de lucru: listează camerele, inspectează una, capturează un set limitat de cadre PNG fără pierderi, urmărește LED-urile unei plăci câteva secunde (aprinse continuu, intermitente cu frecvența și factorul de umplere, un model de clipire), tipărește o țintă de șah la scară exactă, calibrează camera și verifică calibrarea pe vederi pe care nu le-a folosit. Fiecare cadru are identitatea camerei, setările citite înapoi și o verificare a calității (întunecat, supraexpus, saturat sau neclar). O calibrare se aplică doar imaginilor de la aceeași cameră, cu aceeași rezoluție și focalizare. Rezultatele ajung în `vision-results/`.

## De ce are nevoie

- **camera**, un script Python cu OpenCV pe care VERA îl instalează singur cu **Instalează dependențele**.
- **O cameră USB** (UVC). Pe Windows pluginul folosește DirectShow. Pe Linux folosește Video4Linux2; WSL nu are driver de cameră.
- **Registrul bancului** `lab/resources.json` din workbench (obligatoriu), care declară camera după ID-ul USB, de exemplu `{"alias": "cam1", "kind": "camera", "resource": "usb:1d6c:0103"}`. `camera list` arată ID-urile. Secțiunea **Configurare** a paginii pluginului arată dacă fișierul există și este valid.
- O imprimantă și un șubler pentru ținta de calibrare.

## Cum îl folosești

Agentul folosește skill-urile `camera-capture` și `camera-calibration`.

- „Listează camerele și declară camera web USB ca cam1.”
- „Inspectează cam1 și spune-mi ce rezoluții suportă.”
- „Capturează 5 cadre ale plăcii la 1920x1080 cu focalizarea blocată.”
- „Urmărește placa 8 secunde: ce LED-uri clipesc și cât de repede?”
- „Fă o țintă de șah 9x6 cu pătrate de 20 mm pentru A4.”
- „Calibrează cam1 din captura aceea și valideaz-o pe a doua captură.”
- „Corectează distorsiunea imaginilor din captura X cu acea calibrare.”

## Risc și aprobări

- **Sigur** (rulează fără să întrebe): ținta, calibrarea, validarea și corectarea distorsiunii, care doar citesc imagini din workbench.
- **Citire dispozitiv** (întreabă în modul **Ask**, rulează singur în **Auto-edit**): listarea camerelor, inspectarea uneia și o captură sau o urmărire cu setările automate ale camerei. Cadrele pot arăta persoane sau încăperea.
- **Scriere dispozitiv** (întreabă în **Ask** și **Auto-edit**): o captură sau o urmărire care setează expunerea, câștigul sau focalizarea (valorile anterioare sunt restaurate și citite înapoi) și curățarea făcută de VERA după o captură întreruptă.

O cameră nu este aleasă niciodată după index: o cameră lipsă sau ambiguă este refuzată. Nimic nu este transmis în flux sau încărcat.

## Limite

- Windows x64 și Linux x64; captura live este dovedită pe Windows cu o cameră web USB, încă nu pe un Linux nativ.
- O cameră pornește adesea la 640x480. Agentul cere cea mai mare rezoluție acceptată pentru cadrele pe care le privește; poți numi una, de exemplu „la 1920x1080”.
- O captură are cel mult 200 de cadre; imagini de cel mult 40 de megapixeli. O urmărire durează cel mult 60 de secunde și măsoară până la 16 lumini.
- O urmărire distinge clipiri de până la jumătate din rata de cadre a camerei (circa 15 Hz la o cameră web de 30 fps); LED-urile mai rapide sau reglate prin PWM apar ca prea rapide sau continue.
- Valorile controalelor sunt cele raportate de driverul camerei, în unitățile lui.
- Calibrarea acoperă o cameră, o rezoluție și o focalizare. Validarea verifică modelul camerei și corecția distorsiunii pe un plan; fără o referință nu poate verifica dimensiunea absolută.
- Nu sunt incluse: previzualizare live, înregistrare video, stereo sau adâncime, inspecția sau măsurarea pieselor.
