# Primii pași

Această pagină te duce de la prima pornire la un prim răspuns cu citări. Durează câteva minute, plus timpul de care VERA are nevoie pentru a-ți indexa documentele.

## De ce ai nevoie

- VERA instalat pe Windows x64 sau Linux x64. Fără rețea, vezi [Instalare offline](offline-install.md).
- Acces la un model AI: o cheie API OpenAI, un abonament ChatGPT sau un server local de modele, cum ar fi LM Studio sau Ollama.
- Un folder de proiect pe un disc local, ideal împreună cu documentația sa (fișe tehnice, manuale de referință, scheme în format PDF, notițe în Markdown).

## Prima pornire

VERA se deschide pe **Acasă**, care îți afișează **Workbench-uri** și oferă **Creează un workbench**. Bara laterală conține **Workbench nou**, **Deschide workbench** și **Pluginuri**; **Setări** se află în partea de jos a barei laterale.

Pentru a schimba mai întâi limba interfeței, deschide **Setări** → **Aspect și limbă** și alege o valoare la **Limba interfeței**.

## Pasul 1: conectează un furnizor

1. Deschide **Setări** → **Furnizori**.
2. Alege una dintre variante:
   - Abonament ChatGPT: selectează **Adaugă furnizor**, alege **Abonament ChatGPT** ca **Furnizor**, selectează **Autentificare cu ChatGPT** și finalizează autentificarea în browser.
   - Cheie API sau server local: selectează **Adaugă furnizor**, alege **Furnizor** (**API OpenAI**, LM Studio, Ollama sau **Alt furnizor compatibil**), completează câmpurile și selectează **Salvează**.
3. Selectează **Testează** lângă conexiune. Toți cei patru pași (**Conectivitate**, **Autentificare și model**, **Apelare instrumente**, **Streaming**) ar trebui să afișeze **Reușit**.

Detaliile sunt în [Furnizori și modele](providers.md).

## Pasul 2: creează un workbench

1. Selectează **Workbench nou**.
2. Selectează **Alege folderul** și alege folderul proiectului. Numele se completează din numele folderului.
3. La **Documente și RAG**, verifică folderele de documentație găsite de VERA sau folosește **Adaugă folder…**.
4. Selectează **Creează un workbench**.

VERA deschide o sesiune cu caseta de mesaj focalizată și începe indexarea în fundal. Poți folosi deja chatul; bara din **Fișiere** indică activitatea, iar prezentarea generală a workbench-ului arată progresul detaliat. Vezi [Workbench-uri](workbenches.md) și [Documente și căutare](documents-and-search.md).

## Pasul 3: pune o primă întrebare

1. Folosește sesiunea deschisă odată cu workbench-ul. Pentru altă conversație, selectează **Sesiune nouă**.
2. În controalele casetei de mesaj, alege un **Model**. Deocamdată lasă modul de permisiuni pe **Întreabă**.
3. Scrie o întrebare despre proiect, de exemplu „Care este frecvența maximă de ceas SPI a senzorului și ce pini folosește?”, și apasă Enter.

Agentul caută în documente, citește paginile relevante și răspunde. Etichetele de citare din răspuns numesc sursa; selectează una pentru a deschide documentul la pagina, titlul sau linia citată.

Dacă agentul vrea să modifice un fișier sau să ruleze un program, îți cere mai întâi acordul printr-un card de aprobare. Vezi [Permisiuni](permissions.md).

## Pașii următori

- Rulează CLI-ul VERA din terminal. Pe Windows, deschide folderul aplicației instalate sau al arhivei ZIP extrase și rulează `./vera-cli.cmd --help`. Cu pachetul deb pentru Linux, rulează `vera-cli --help`. Pentru AppImage, extrage pachetul cu `--appimage-extract` și rulează `./squashfs-root/vera-cli --help`.
- Lasă agentul să lucreze cu instrumentele de pe bancul tău de lucru: [Pluginuri](plugins.md).
- Află cum funcționează sesiunile, ghidarea și exportul: [Chat și sesiuni](chat-and-sessions.md).
- Ajustează dimensiunile textului, tema și actualizările: [Setări](settings.md).

## Încearcă prototipul de terminal offline

Dintr-un terminal, rulează `.\vera-cli.cmd chat --lang ro` din folderul VERA pe Windows sau `vera-cli chat --lang ro` după instalarea pe Linux (`./vera-cli` din pachetul extras). Enter trimite textul și pornește un răspuns demonstrativ predefinit. În timpul redării poți scrie un alt mesaj sau redimensiona fereastra. Shift+Enter sau Ctrl+J adaugă un rând, Esc oprește redarea și Ctrl+C închide prototipul. Mesajele există doar cât timp este deschis prototipul.

## Conversează cu un model din terminal

Deschide un workbench VERA existent cu lansatorul instalat. Înlocuiește folderul, adresa serverului și identificatorul modelului din exemplu.

```text
vera-cli chat --workbench "./board" --provider custom --base-url http://localhost:1234/v1 --model MODEL_ID --lang ro
```

Enter trimite fiecare mesaj în aceeași sesiune. Esc anulează tura activă, inclusiv atunci când aceasta așteaptă o decizie. Ctrl+C închide conversația. Pentru a o relua, folosește identificatorul afișat cu `--session` și același workbench.

Rulează `vera-cli chat --workbench "./board"` pentru a folosi profilul, modelul, instrumentele, pluginurile și abilitățile din VERA Desktop. Cu `--model <provider/model>` alegi un model pentru sesiunea curentă. Pentru abonamentul ChatGPT adaugă `--provider chatgpt`. VERA folosește autentificarea salvată sau deschide browserul când este nevoie. Dacă browserul nu revine, lipește adresa finală de redirecționare în terminal și apasă Enter. Intrarea este ascunsă. Esc sau Ctrl+C anulează autentificarea.

Tastează `/` pentru lista de comenzi și primele litere pentru a o filtra. Folosește ↑/↓ pentru selecție, Tab pentru completarea numelui, Enter pentru executare și Esc pentru a continua editarea.

Dintr-un workbench sau un subfolder al său, rulează `vera-cli` pentru a deschide o sesiune. Cu `/help` vezi comenzile, iar cu `/status` vezi workbench-ul, sesiunea și modelul. Folosește `/model` sau `/reasoning`, săgețile și Enter pentru a selecta.

Folosește `/providers` pentru ChatGPT, OpenAI, un furnizor găzduit, LM Studio sau un server compatibil OpenAI. Alege conexiunea pentru editare, testare, selectarea modelelor sau deconectare. Testul trimite cereri către furnizor. Spațiu bifează un model, iar Enter salvează selecția în profil. Pentru prima conexiune locală, folosește `/providers add lmstudio`, introdu numele și URL-ul serverului, apoi alege modelul și verifică limitele de tokeni. Ctrl+U golește câmpul. Introdu chei API și URL-uri de redirecționare numai în câmpul ascuns. Fără stocare protejată câmpul afișează Necriptat, iar cheia se salvează necriptată.

Cu `/workbench` deschizi un workbench recent sau introduci calea folderului. `/new` pornește o sesiune, iar `/resume` listează conversațiile active din workbench. Poți folosi și `/resume <id>`. Folosește `/rename` pentru titlu și confirmă `/archive` cu Enter. Esc anulează. Încheie tura curentă și răspunde cererilor în așteptare înainte de a schimba sesiunea.

Gestionează pluginurile, instrumentele și skill-urile workbench-ului curent cu `/plugins`, `/tools` și `/skills`. Tastează pentru a filtra, selectează cu ↑/↓ și apasă Enter pentru detalii și acțiuni. Enter aplică acțiunea, F5 reîncarcă lista și Esc revine. Modificările se aplică turelor următoare. Poți folosi și `list`, `info <id>`, `enable <id>` sau `disable <id>` după fiecare comandă. `/skills show <name>` afișează local textul skill-ului.

În `/tools`, apasă Spațiu pentru a bifa sau debifa instrumentul selectat. VERA salvează imediat alegerea în workbench.

În `/plugins`, apasă F3 pentru catalog sau F4 pentru un dosar sau o arhivă ZIP. Cu `/plugins review <cale absolută>` verifici pachetul, iar cu `/plugins install <cale absolută>` îl instalezi în profil. `/plugins install catalog <id>` alege un pachet din catalog. `/plugins trust <id>` autorizează copia verificată din workbench pe acest calculator. Verifică SHA-256, sursa, definițiile programelor și regulile cu ↑/↓. Scrie `da` și apasă Enter pentru confirmare sau Esc pentru anulare. Activează separat pluginurile. `/plugins provision <id>` configurează programele. `/plugins configure <id>` afișează setările declarate. Selectează un secret și apasă Enter pentru a adăuga sau înlocui datele de autentificare din profil. Introdu secretele doar în câmpul ascuns. Fără stocare protejată, datele se salvează necriptate.

`/settings` deschide preferințele profilului comun. Alege Limbă, apasă Enter, selectează limba și confirmă cu Enter. Repornește terminalul pentru aplicare. Opțiunea explicită `--lang` are prioritate.

`/logins` deschide autentificările pe care agentul le poate citi, la fel ca **Setări → Autentificări**. Selectează o autentificare pentru a o modifica sau **Adaugă autentificare**. Câmpul parolei este ascuns; lasă-l gol pentru a păstra parola stocată. **Șterge autentificarea** cere confirmare înainte de ștergere. `/settings` o afișează ca **Autentificări**.

Deschide Acces web și alege furnizorul și autentificarea. Introdu cheia în câmpul mascat. Testul conexiunii respectă starea salvată a accesului web. Esc oprește testul sau revine la meniul anterior. Configurează browserul interactiv separat pentru profil și workbench. Instalează browserul din Desktop. Salvează aplică modificările și înlocuiește o cheie salvată, iar Anulează le abandonează. Ștergerea cheii se aplică imediat după confirmare. Dacă stocarea securizată nu este disponibilă, cheia se salvează necriptată.

`/advanced` deschide limitele workbench-ului și opțiunile avansate. Ambele comenzi acceptă `profile`, `workbench` sau `session`. Folosește ←/→ sau pornește cu `/settings profile`, `/settings workbench` ori `/settings session`. Tastează pentru a filtra, selectează cu ↑/↓ și apasă Enter pentru editare, apoi din nou pentru salvare. Del elimină valoarea locală, F5 reîncarcă, iar Esc revine. Modelul și permisiunile implicite se aplică sesiunilor noi. Folosește `/permissions` pentru sesiunea curentă. Citește avertismentul înainte să activezi Bypass.

Sub mesaj vezi modelul, raționamentul disponibil, contextul utilizat și permisiunile. `/status` arată detaliile. `~` indică o estimare, iar `—` o valoare necunoscută. Procentele raportează dimensiunea cererii la fereastra completă sau la bugetul de intrare.

Deschide `/statusline` sau alege `statusline` în `/settings`. Cu ←/→ alegi nivelul, cu 1/2/3 aspectul și cu ↑/↓ un câmp. Spațiu îl activează sau dezactivează, iar +/− îl mută. Enter salvează, Esc anulează, Del previzualizează resetarea. VERA verifică preferințele locale pentru sesiune, workbench și profil, în această ordine, apoi folosește aspectul compact.

Folosește `/context` pentru a vedea utilizarea contextului și a bugetului de intrare. `~` indică o estimare. Confirmă `/compact` pentru a rezuma istoricul fără a modifica conversația. Dacă sesiunea nu poate fi compactată, VERA afișează motivul cunoscut.

Folosește `/export` pentru a alege Markdown sau JSON. Introdu calea absolută a unui fișier nou `.md` sau `.json` în afara folderului `.vera` și a profilului VERA. Verifică destinația; exportul conține sesiunea așa cum este salvată. Enter confirmă exportul sau compactarea, iar Esc anulează operația înainte de pornire.

În antet vezi versiunea instalată și noutățile. Deschide `/changelog` pentru notele versiunilor și `/hotkeys` pentru scurtături. Dacă verificarea este activată, apare și versiunea disponibilă pentru actualizare. Page Up și Page Down derulează conversația, inclusiv mesajele recente dintr-o sesiune reluată. Ctrl+End revine la mesajele noi. `/reload` reîncarcă setările, pluginurile și abilitățile workbench-ului. `/login` și `/logout` deschid confirmarea pentru ChatGPT în profilul comun. Poți ieși și cu `/quit`.

Folosește `/import` cu calea absolută a unui export JSON VERA local din afara profilului și a folderului `.vera` (maximum 8 MiB și 20.000 de evenimente). Verifică fișierul, amprenta, numărul de mesaje și workbench-ul de destinație. Esc anulează. Enter creează o sesiune nouă cu textul utilizatorului și al asistentului. VERA ignoră atașamentele, operațiile și permisiunile. La următorul mesaj, istoricul poate ajunge la furnizorul selectat. Importă doar conversații de încredere.

Când VERA solicită o decizie, apasă F2 pentru a examina cererea. Scrie `approve` sau `deny`. Dacă apare un cuvânt de confirmare, scrie `approve` urmat de acel cuvânt. La o întrebare, introdu numărul opțiunii, un răspuns liber sau `/cancel`. Esc revine la ciornă. Închide terminalul cu `/exit` sau Ctrl+C. Cu `/text 2` trimiți textul literal `2`.
