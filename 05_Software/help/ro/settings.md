# Setări

**Setări** din partea de jos a barei laterale deschide setările aplicației. Acestea se aplică tuturor workbench-urilor; setările unui singur workbench se află la **Editează workbench-ul** (vezi [Workbench-uri](workbenches.md)). Modificările de pe o pagină rămân o ciornă până apeși **Salvează**, în dreapta sus; **Anulează** renunță la ele. Modificările de aspect se văd imediat pe ecran, înainte de salvare. Dacă părăsești o pagină cu modificări nesalvate, VERA te întreabă dacă renunți la ele sau rămâi. **Înapoi la workbench-uri** te readuce la lucru.

| Pagină | Ce setează |
|---|---|
| **Furnizori** | Accesul la modele AI; vezi [Furnizori și modele](providers.md) |
| **Acces web** | Căutarea și citirea pe web pentru agent |
| **Aspect și limbă** | Limba, tema și dimensiunile textului |
| **Comenzi** | Shell-ul pentru comenzile agentului și terminalele noi |
| **Roluri** | Rolurile tale pentru agent, lângă rolurile implicite blocate |
| **Comenzi rapide** | Propriile tale combinații de taste |
| **Actualizări** | Cum se actualizează VERA |
| **Date și confidențialitate** | Accesul complet pentru sarcinile delegate, memoria, notificările desktop și rularea în fundal |
| **Despre** | Versiunea, runtime-ul, licența și componentele terțe |
| **Dictare** | Modele Whisper locale și limba vorbită |

## Importă conversații

Deschide **Importă conversații** pentru a lista conversațiile locale din proiectele Claude Code și dosarele de sesiuni Codex. Poți alege alt dosar pentru fiecare sursă. Bifează conversațiile, alege workbench-ul de destinație și apasă **Importă selecția**. VERA deschide fișierele sursă doar pentru citire.

Mesajele vizibile ale utilizatorului și asistentului devin sesiuni separate. Dacă imporți din nou aceeași conversație în același workbench, VERA o marchează ca deja importată. Când trimiți un mesaj nou într-o sesiune importată, istoricul vizibil poate deveni context pentru furnizorul ales.

La alegerea manuală a sursei, selectează dosarul `projects` pentru Claude Code sau dosarul de profil Codex. VERA citește transcrieri JSONL necomprimate. Pentru o conversație Claude readusă la un mesaj anterior, VERA importă ramura pe care o reia Claude Code; dacă ramura este incompletă, rândul arată motivul. O conversație aflată încă în curs de scriere eșuează cu acest motiv: importă-o din nou după ce se încheie.

## Date și confidențialitate

### Notificări

**Sunet notificări** este dezactivat implicit. Categoria **Clasice** include 16 sunete, printre care Clopoțel și Ping. Folosește **Importă sunete** pentru a adăuga în **Cinema** fragmente WAV PCM locale. Fiecare fragment trebuie să dureze 0,3–5 secunde și să aibă cel mult 4 MiB. VERA copiază fragmentele în profilul curent.

Alege un sunet din **Clasice** sau **Cinema** și folosește **Redă mostra** pentru a-l asculta înainte de salvare. VERA redă sunetul salvat când afișează o notificare pe desktop, inclusiv când fereastra este în zona de notificare.

La **Finalizarea unei ture** poți alege **Niciodată**, **În fundal** (implicit) sau **Întotdeauna**. VERA este în fundal când fereastra este minimizată, ascunsă sau nu este activă.

Opțiunea **Cereri de aprobare în fundal** este activată implicit. Verifică cererile și răspunde în VERA. Cererile în așteptare apar în bara laterală și în conversație.

Opțiunea **Notificări pentru întrebări** este activată implicit. Primești o alertă când o sesiune așteaptă un răspuns și VERA este în fundal. Timpul de așteptare pentru răspunsul recomandat se configurează separat în workbench. Apasă pe o alertă activă pentru a deschide sesiunea și a muta focalizarea pe întrebare. Poți răspunde și din Activitate sau din conversație.

Apasă pe bannerul unei alerte cât timp rulează VERA pentru a deschide sesiunea. VERA îți cere confirmarea înainte de a renunța la modificările nesalvate.

Pe Windows, alertele desktop necesită instalarea VERA. Versiunea ZIP portabilă folosește indicatorii sesiunilor și cardurile de aprobare și de întrebări din VERA; acolo, setările de notificări și sunetele nu sunt disponibile, iar pagina arată acest lucru. Pe Linux, alertele desktop necesită un serviciu de notificări desktop. În mediile compatibile, sistemul de operare decide dacă afișează alertele cât timp rulează VERA. Dacă alertele lipsesc, verifică setările de notificări ale sistemului pentru VERA și modul Nu deranja. Indicatorii sesiunilor și cardurile de aprobare și de întrebări rămân disponibile în aplicație.

### Sarcini delegate

Schimbă opțiunea **Permite acces complet pentru sarcinile delegate**, apoi selectează **Salvează**. VERA cere confirmarea înainte de a activa accesul complet. Vezi [Permisiuni](permissions.md) pentru modurile de lucru.

### Rulare în fundal

**Menține computerul activ** împiedică suspendarea automată cât timp rulează VERA. Ecranul se poate stinge în continuare. Închiderea capacului laptopului urmează setările de energie ale sistemului de operare.

**Minimizează în zona de notificare la închidere** lasă VERA și sesiunile active să ruleze în fundal când închizi fereastra pe Windows sau Linux. Alege **Deschide VERA** din meniul pictogramei sau lansează din nou VERA pentru a redeschide aceeași fereastră. Alege **Închide VERA** din meniu pentru a ieși complet. Când închiderea ferestrei sau a aplicației VERA ar opri o execuție ori un program în curs, sau o aprobare care așteaptă, VERA întreabă mai întâi. Un desktop Linux care nu afișează pictograme în zona de notificare, de exemplu GNOME fără o extensie pentru ele, nu poate ține VERA în fundal; închiderea ferestrei o oprește.

**Pornește VERA la conectare** deschide VERA în zona de notificare, fără fereastră, când te conectezi la computer. Astfel [sarcinile programate](scheduled-tasks.md) rulează și după o repornire. Când o activezi, se activează și **Minimizează în zona de notificare la închidere**, iar când o dezactivezi pe aceea, se dezactivează și aceasta. Dacă mediul desktop nu are zonă de notificare, VERA își deschide fereastra. Dacă oprești pornirea din setările Windows, opțiunea apare dezactivată. Este disponibilă în VERA instalată și în AppImage, nu și în versiunea ZIP portabilă. Dezinstalarea VERA o oprește.

Aceste opțiuni sunt dezactivate implicit și se aplică după **Salvează**.

## Aspect și limbă

- **Limba interfeței**: **Sistem**, **English**, **Română**, **Deutsch** sau **Français**. **Sistem** folosește limba sistemului de operare atunci când este una dintre aceste patru și engleza în rest. Datele calendaristice și numerele urmează limba interfeței, iar Ajutorul este afișat tot în ea.
- **Temă**: **Luminoasă**, **Întunecată**, **Soft CRT**, **Ivory Terminal**, **Sage Terminal**, **DOS Classic**, **Cobalt ’89**, **Program Desk ’92**, **Field Console**, **Silverline Light**, **Silverline Dark**, **Glacier**, **Night Orbit** sau **Sistem**. Soft CRT folosește o paletă verde discretă pentru aplicație și terminal.
- Trei dimensiuni de text separate, fiecare de la **Foarte mic** la **Maxim**, cu previzualizare:
  - **Dimensiunea textului interfeței**: meniuri, etichete, butoane și aranjamentul din jurul lor.
  - **Dimensiunea textului conversației**: mesajele unei sesiuni.
  - **Dimensiunea codului și a rezultatelor**: blocuri de cod, ieșirea instrumentelor și conținutul fișierelor.
- **Restabilește dimensiunile implicite** readuce toate trei la valorile implicite.

## Comenzi rapide

Pagina listează fiecare comandă cu combinația sa de taste. Poți adăuga, schimba sau elimina combinații; **Restabilește valoarea implicită** și **Restabilește toate valorile implicite** anulează modificările tale. Combinațiile folosesc Ctrl, opțional cu Alt sau Shift, și o literă, o cifră, virgula sau bara oblică; VERA refuză combinațiile rezervate sau deja atribuite. Lista implicită se află în [Comenzi rapide](shortcuts.md).

## Actualizări

- **Mod de actualizare**: **Oprit**, **Notifică** sau **Descarcă automat**. Cu **Notifică**, VERA te anunță când există o versiune nouă și o descarcă doar când selectezi **Descarcă actualizarea**.
- **Canal**: **Stabil** sau **Beta (include stabil)**.
- **Verifică acum** verifică imediat, inclusiv când modul este **Oprit**. Altfel, VERA verifică la pornire și la fiecare șase ore sau la **Intervalul verificării actualizărilor** din [Setări avansate](advanced-settings.md).

Când o actualizare este descărcată, selectează **Repornește pentru actualizare**. VERA așteaptă până când toate execuțiile în curs și aprobările în așteptare s-au încheiat. Fiecare actualizare este verificată înainte de instalare, iar VERA nu instalează niciodată o versiune mai veche.

Versiunea portabilă doar anunță actualizările: deschide linkul de descărcare, apoi înlocuiește folderul aplicației. O instalare Linux `.deb` se actualizează cu apt. Adaugă o singură dată depozitul VERA:

1. Instalează cheia lui de semnare: `wget -qO- https://github.com/DDP-Engineering/2026_Virtual_Embedded_Rig_Assistant/releases/latest/download/vera-archive-keyring.gpg | sudo tee /usr/share/keyrings/vera-archive-keyring.gpg > /dev/null`
2. Adaugă depozitul: `echo "deb [signed-by=/usr/share/keyrings/vera-archive-keyring.gpg] https://github.com/DDP-Engineering/2026_Virtual_Embedded_Rig_Assistant/releases/latest/download/ /" | sudo tee /etc/apt/sources.list.d/vera.list`
3. Actualizează VERA odată cu sistemul: `sudo apt update && sudo apt upgrade`

Fără depozit, selectează **Deschide linkul de descărcare** pe pagina **Actualizări** și instalează fișierul descărcat cu `sudo apt install ./VERA-<v>-linux-amd64.deb`.

**Oprit** oprește și verificarea zilnică a catalogului de pluginuri; **Caută actualizări** de pe pagina **Pluginuri** funcționează în continuare.

## Acces web

Accesul web îi permite agentului să caute pe webul public, să citească pagini publice și să descarce fișiere de pe internet sau din rețeaua ta locală, de exemplu de pe serverul web al unui dispozitiv. Citirea unei pagini trece prin furnizorul de căutare, deci ajunge doar la pagini publice; descărcările și browserul interactiv se conectează de pe calculatorul tău și ajung și la dispozitivele din rețea. Este activat implicit, cu Exa în mod anonim.

1. Bifează sau debifează **Activează accesul web**.
2. Alege **Furnizor de căutare**: Exa, Tavily sau Brave.
3. Alege **Mod de acces**: **Anonim — fără cont** sau **Folosește cheia mea API** și introdu cheia. Brave are întotdeauna nevoie de o cheie și doar caută; nu poate citi pagini.
4. Selectează **Salvează**, apoi **Testează conexiunea**.

Doar textul căutării și adresele cerute de agent părăsesc calculatorul tău; VERA nu încarcă fișiere de proiect pentru o căutare. Utilizarea anonimă este supusă limitelor furnizorului. Rezultatele web sunt tratate drept conținut nesigur, iar agentul le citează cu linkurile lor publice. Selectează o citare ca să deschizi linkul public în browser.

Dezactivarea accesului web oprește și căutările și descărcările în curs. Workbench-urile individuale pot dezactiva instrumentele web la **Editează workbench-ul** → **Instrumente**.

### Browser interactiv

În **Setări → Acces web**, selectează **Instalează browserul** pentru a descărca și verifica Chromium. O descărcare întreruptă continuă de unde a rămas. Poți anula instalarea sau elimina browserul. Bifează **Activează browserul interactiv în VERA** și **Permite browserul interactiv în acest workbench**. Ambele opțiuni sunt inițial dezactivate. Fără rețea, selectează **Instalează din fișier…** și alege arhiva browserului dintr-o livrare VERA (vezi [Instalare offline](offline-install.md)).

În chat, introdu la **Origine** originea exactă, de exemplu `https://example.com` sau un dispozitiv din rețeaua ta, ca `http://192.168.1.20:8080`, apoi selectează **Acordă acces**. Include protocolul și portul dacă diferă de cel implicit. Fiecare chat are propriile autorizări și propria fereastră. Autorizează individual originile suplimentare pentru redirecționări sau resurse.

Cere agentului să deschidă și să citească o pagină sau să urmeze un link. Chatul arată activitatea și pagina autorizată. **Arată browserul** aduce fila în prim-plan. **Oprește navigarea** oprește tura și anulează operația în curs. **Revocă accesul** și **Închide browserul** închid sesiunea temporară și șterg autorizările. Închiderea ferestrei, dezactivarea oricărei opțiuni sau eliminarea browserului revocă accesul. Pentru fișierele acceptate, folosește descărcarea gestionată.

Dacă browserul se închide după o navigare eșuată, acordă din nou acces înainte de a reîncerca.

## Despre

**Despre** afișează versiunea aplicației, platforma, arhitectura, dacă VERA rulează ca versiune portabilă, setările regionale ale sistemului, versiunile runtime, licența și lista componentelor terțe cu licențele lor.

## Roluri

Setări → Roluri funcționează ca alegerea unei teme. Alege un rol în **Rol** ca să vezi ce conține:

- **Numele**
- **Descrierea**, afișată ca indiciu și arătată agentului când alege un rol pentru o sarcină delegată
- **Identitatea**, care completează „You are VERA, …”, de exemplu „a firmware auditor”
- **Instrucțiunile**, câte una pe rând, cel mult 30

Rolurile implicite au un lacăt: nu pot fi modificate sau șterse, așa că **Editează** și **Șterge** rămân inactive pentru ele.

- **Clonează** copiază rolul ales, cu tot cu instrucțiuni, într-un rol nou pe care îl poți schimba; poți defini până la 50 de roluri. O copie nemodificată a unui rol implicit funcționează exact ca originalul.
- **Bazat pe** îi dă rolului tău regulile pe care un rol implicit le adaugă în afara instrucțiunilor lui; Asistent electronică adaugă regulile despre citarea surselor și despre a nu ghici valori.
- Deschide **Previzualizare prompt** ca să citești promptul de sistem al rolului ales sau, în timp ce editezi, al rolului nesalvat, cu workbench-ul activ.
- **Salvează**, sus în dreapta, îl păstrează în setările VERA de pe acest computer, pentru toate workbench-urile. Rolurile tale apar după cele implicite în **Rol**, lângă caseta de mesaj, și în setările workbench-ului.
- **Editează** schimbă unul dintre rolurile tale, inclusiv numele, de la următoarea cerere a fiecărei sesiuni care îl folosește.
- **Șterge** cere mai întâi confirmarea; workbench-urile care foloseau rolul trec la Asistent electronică, iar sesiunile care îl foloseau trec la rolul workbench-ului lor.

## Comenzi shell

În Setări → Comenzi, alege Automat, PowerShell 7, Windows PowerShell, Cmd, Bash sau Personalizat, apoi Salvare. Variantele instalate sunt detectate în căile de căutare și în directoarele standard; cele indisponibile sunt dezactivate. Personalizat acceptă un nume de executabil sau o cale absolută. Automat preferă PowerShell 7, Windows PowerShell, apoi Cmd pe Windows; Linux preferă Bash, apoi sh. PowerShell rulează neinteractiv, fără profil și cu ieșire UTF-8. Bash folosește `-lc`; profilurile pot modifica mediul. Pe Windows, Bash înseamnă Bash nativ, de exemplu Git Bash; launcherul WSL vechi nu este selectat. Comenzile Cmd folosesc `/d /s /c`, acceptă o singură linie cu `&` sau `&&` între comenzi, iar ieșirea comenzilor interne folosește pagina de cod Windows. Pentru ieșire UTF-8, folosește PowerShell sau Bash. Setarea se aplică următoarelor comenzi ale agentului și terminalelor noi; terminalele existente păstrează shell-ul curent. Un shell ales explicit, dar indisponibil produce o eroare.

## Dictare

Alege **Whisper Small** (recomandat) sau **Whisper Base** (compact). Pagina afișează dimensiunea descărcării și starea instalării pentru fiecare model. Alege **Descarcă** și urmărește progresul. **Anulează** șterge descărcarea parțială; una întreruptă de rețea continuă de unde a rămas. Dacă VERA raportează o descărcare eșuată sau fișiere deteriorate, alege **Reîncearcă**. Eliberează spațiu pe disc dacă este necesar. Fără rețea, selectează **Instalează din fișier…** la model și alege arhiva lui dintr-o livrare VERA.

După instalare, alege **Folosește modelul**. VERA păstrează selecția la repornire. **Elimină** șterge fișierele modelului și golește selecția dacă modelul era activ. Dacă eliminarea eșuează, închide aplicațiile care folosesc fișierele modelului și alege **Reîncearcă**. Modelele se află în datele aplicației VERA și sunt comune tuturor workbench-urilor.

La **Limba vorbită**, alege **Detectare automată** sau selectează limba în care vei vorbi.

Alege **Ține apăsat pentru a vorbi** (modul implicit) ca să ții apăsat butonul microfonului sau comanda lui cât timp vorbești. Alege **Apasă pentru a porni sau a opri** pentru două apăsări separate. Selectează **Adaugă comandă rapidă** în fila Dictare pentru a atribui o combinație valabilă în VERA. Editorul respinge combinațiile rezervate și pe cele deja folosite. Poți folosi butonul microfonului și fără comandă rapidă.
