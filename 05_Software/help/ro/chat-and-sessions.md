# Chat și sesiuni

## Memoria workbench-ului

În **Setări aplicație → Date și confidențialitate → Memorie**, alegi setarea implicită pentru memoria agentului. Inițial, memoria este dezactivată. În **Editează workbench-ul → Agent și chat → Memorie**, alege **Folosește setarea aplicației**, **Activată** sau **Dezactivată**. Alegerea se aplică agentului din acel workbench. Poți gestiona notele salvate și când memoria agentului este dezactivată.

Când agentul propune o notă, conversația afișează textul exact. Pentru o actualizare, vezi nota curentă alături de propunere. **Salvează nota** confirmă propunerea o singură dată. **Respinge** o închide. Într-o altă conversație din același workbench, îi poți cere agentului să caute note relevante.

În **Note salvate**, poți căuta în titlul, textul și etichetele notelor din workbench-ul curent. Din rezultate poți deschide conversația sursă, edita nota sau șterge nota. Ștergerea conversației sursă păstrează nota. Ștergerea unei note o elimină din rezultatele căutării în memorie. Textul deja înregistrat în conversații urmează regulile obișnuite de păstrare a sesiunilor.

În **Note salvate**, folosește **Șterge toate notele de memorie** pentru a goli memoria acestui workbench. Verifică numărul de note și confirmă ștergerea definitivă. Propunerile de memorie în așteptare din acest workbench expiră.

Schema de memorie din versiunea preliminară necesită o bază de date actuală. Recrearea unui fișier mai vechi `.vera/vera.db` elimină conversațiile, planurile, modificările înregistrate și indexul de documente.

## Deschide un cadru citat în Wireshark

În răspunsul agentului, alege **Deschide cadrul … în Wireshark**, apoi **Deschide în Wireshark**. Instalează local Wireshark Desktop și TShark. VERA verifică fișierul PCAP sau PCAPNG citat și deschide o copie verificată la numărul cadrului din acel fișier, inclusiv pentru o captură derivată.

Lasă câmpul **Filtru de afișare** gol pentru a folosi filtrul citării, dacă există. Poți introduce alt filtru de afișare offline. Dacă filtrul ascunde cadrul citat, VERA îl include în filtru și te anunță. Dacă fișierul s-a schimbat sau nu este disponibil, inspectează-l din nou pentru a obține o citare nouă.

O sesiune este o conversație cu agentul în cadrul unui workbench. VERA salvează fiecare sesiune în workbench, așa că poți închide aplicația și continua mai târziu. Mai multe sesiuni pot rula în același timp. Implicit, cel mult patru ture rulează simultan în toate workbench-urile deschise, sau câte sunt setate la **Ture simultane** în [Setări avansate](advanced-settings.md); un mesaj trimis la limită rămâne netrimis în caseta de mesaj până se termină o tură.

## Pornește și gestionează sesiuni

- **Sesiune nouă** pornește o conversație în workbench-ul deschis. Dacă există o sesiune goală nefolosită, VERA o deschide pe aceea în loc să creeze alta.
- Primul mesaj devine titlul. Folosește **Redenumește** oricând, inclusiv în timpul unei ture.
- Apasă lupa **Caută sesiuni** de lângă **Sesiune nouă** pentru a căuta după titlu și textul mesajelor. Apasă **Esc** în câmpul de căutare sau apasă din nou lupa pentru a reveni la lista completă. Folosește comenzile de paginare de sub listele lungi pentru a vedea mai multe sesiuni.
- Fiecare rând de sesiune are un meniu cu **Exportă Markdown**, **Exportă JSON**, **Redenumește**, **Mută mai sus**, **Mută mai jos**, **Arhivează** și **Șterge**.
- Ca să încerci altă variantă dintr-un punct anterior, ține cursorul pe unul dintre mesajele tale sau ajungi la el cu Tab, apoi apasă **Ramifică de aici**. Se deschide o sesiune nouă cu conversația de dinaintea acelui mesaj; mesajul și imaginile lui așteaptă în caseta de mesaj și nu se trimite nimic până nu apeși **Trimite**. **Ramifică după acest răspuns**, de la un răspuns, păstrează conversația până la acel răspuns inclusiv și deschide o casetă de mesaj goală. Sesiunea originală nu se schimbă, iar execuția ei în curs continuă.
- O linie din sesiunea nouă arată unde începe ramura și numește originalul; apasă titlul ca să te întorci la el. Se copiază doar conversația: fișierele din workbench își păstrează conținutul actual și nu sunt restaurate. Un artefact salvat din nou după punctul de ramificare nu apare în ramură.
- O sesiune își afișează starea: **Inactiv**, **În lucru**, **Așteaptă aprobare** sau **Eroare**. O sesiune în lucru are un semn care se rotește lângă oră, iar una care așteaptă aprobare un scut.

## Sesiuni din alte workbench-uri

Turele continuă să ruleze când deschizi alt workbench. Rândul unui workbench din bara laterală afișează un semn cu numărul sesiunilor în lucru și al celor care așteaptă, chiar și când rândul este restrâns; un scut înseamnă că o sesiune așteaptă aprobarea ta. Selectează semnul (sau focalizează-l și apasă Enter) pentru a vedea aceste sesiuni. Alege o sesiune pentru a o deschide în workbench-ul ei, unde poți verifica aprobarea, sau **Oprește** pentru a încheia doar acea tură. Cât timp rulează ture, **Workbench-uri** arată câte rulează și limita **Ture simultane**. La limită, un mesaj nou rămâne în caseta de mesaj: așteaptă să se termine o tură sau oprește una din bara laterală, apoi trimite-l din nou.

## Activitate

Deschide **Activitate** din bara de titlu pentru a vedea sesiunile în curs, aprobările și întrebările în așteptare și răspunsurile necitite din toate workbench-urile. Folosește Tab pentru navigare, Enter pentru a deschide un element și Escape pentru a închide fereastra. VERA cere confirmare înainte de a abandona modificările nesalvate. O întrebare încă în așteptare se deschide la cardul ei.

Răspunsurile necitite sunt disponibile și cu alertele desktop dezactivate. VERA păstrează cel mult 100 de răspunsuri finalizate cu succes de la pornirea aplicației. Deschiderea unui răspuns necitit îl marchează ca citit. **Marchează toate ca citite** golește lista de răspunsuri necitite și păstrează vizibile sesiunile în curs și cererile în așteptare.

## Scrie un mesaj

Scrie în caseta de mesaj (**Întreabă VERA despre proiect…**). Enter trimite, Shift+Enter adaugă un rând, iar @ completează căile fișierelor din workbench. Pentru a-i da agentului un fișier, alege **Atașează ca context** pe acel fișier în fila **Fișiere**; fișierul apare ca etichetă deasupra casetei de mesaj.

Lângă caseta de mesaj alegi **Rol**, **Model**, **Nivel de reasoning** și **Mod de permisiuni** pentru această sesiune. Sesiunile noi preiau rolul, modelul și modul de permisiuni din setările workbench-ului. Ține cursorul pe **Rol** ca să citești ce adaugă rolul ales; caseta de mesaj goală numește și ea rolul. Într-o fereastră îngustă, **Rol** arată doar iconița. Alt rol, sau **Niciun rol**, se aplică de la următoarea cerere și rămâne la această sesiune, și după o repornire; rolul implicit al workbench-ului nu se schimbă. Rolurile tale din Setări → Roluri urmează după cele implicite; dacă rolul unei sesiuni este șters, sesiunea folosește rolul workbench-ului ei.

Lipește sau trage o imagine în caseta de mesaj sau alege **Atașează imagine** pentru a selecta un fișier. În Fișiere, trage imaginea în caseta de mesaj sau alege **Atașează imagine** din meniul ei. Elimină imaginea cu butonul de pe miniatură. VERA păstrează fișierele importate originale în workbench. Imaginile atașate din Fișiere își păstrează căile.

Selectează miniatura dintr-un mesaj trimis pentru a deschide imaginea în vizualizatorul de fișiere. Dacă imaginea lipsește, mesajul afișează calea salvată în workbench.

Implicit, un mesaj poate include până la opt imagini PNG, JPEG, GIF sau WebP, cu o limită de 20 MiB pe fișier. Poți schimba limitele în **Setări** → **Avansat** → **Imagini**. Furnizorul poate refuza o cerere care îi depășește propriile limite. VERA redimensionează copia trimisă unui model care acceptă imagini la cel mult 2048 de pixeli pe latura lungă și păstrează fișierul original. Un model care acceptă doar text primește căile. Compactarea păstrează căile imaginilor mai vechi în note text. Exporturile sesiunii includ aceste căi.

Vezi [Furnizori și modele](providers.md) pentru a afla cum stabilește VERA dacă modelul ales acceptă imagini.

Pentru ca agentul să examineze o imagine din workbench, indică-i calea relativă. Cu un model care acceptă imagini, agentul poate folosi `view_image` pentru fișiere PNG, JPEG, GIF, WebP, TIFF sau BMP în limita de mărime configurată. Latura cea mai lungă a copiei trimise modelului are cel mult 2048 de pixeli. Instrumentul deschide fișierele pe care le deschide și `read`: din workbench, din folderele adăugate la el și, în modul Bypass, de oriunde de pe calculator. Rezultatul din istoricul sesiunii păstrează calea. Comutatorul apare în **Editează workbench-ul** → **Instrumente** dacă modelul implicit al workbench-ului acceptă imagini.

Agentul poate redeschide o imagine trimisă din caseta de mesaj a acestei sesiuni folosind calea salvată. Poate examina până la opt imagini într-un pas și păstrează în turul curent ultimele opt imagini obținute cu instrumentul.

Apasă pe o cale locală sau pe un link Markdown către un fișier din chat. VERA verifică workbench-ul și folderele sale suplimentare aprobate. Pentru căile cu spații, folosește formatarea de cod în linie. Pentru rapoarte HTML, **Deschide în browser** îți afișează calea completă și cere confirmarea înainte de a deschide fișierul în aplicația asociată.

## Pași următori sugerați

Activează **Sugerează pași următori** în **Setări > Aspect și limbă**. Un workbench poate prelua setarea globală sau o poate suprascrie în **Editează workbench-ul > Agent și chat**. Setarea este dezactivată implicit și se preia la crearea sesiunii.

Într-o sesiune cu setarea activă, un răspuns încheiat poate oferi până la trei sugestii, de exemplu un test pe care agentul l-ar putea rula în continuare. Prima sugestie din ultimul răspuns apare în cursiv în câmpul de mesaj gol. Apasă tasta sau indicatorul **Tab** din câmp pentru a o insera. Apasă pe o sugestie de sub un răspuns pentru a o insera la cursor. Poți edita ciorna înainte de trimitere. Sugestiile salvate rămân disponibile când redeschizi sesiunea.

## Dictează un mesaj

Alege un model din [Setări > Dictare](settings.md). În modul cu apăsare continuă, ține apăsat butonul microfonului sau comanda configurată. Cu butonul focalizat, ține apăsată tasta Spațiu sau Enter. Eliberează pentru transcriere. În modul pornire/oprire, apasă o dată pentru înregistrare și din nou pentru transcriere. Escape sau Anulează dictarea renunță la înregistrare ori transcriere și lasă agentul să continue. Dacă părăsești chatul sau fereastra pierde focalizarea, dictarea se anulează.

Rezultatul apare la cursorul inițial sau după textul selectat. Dacă ai editat mesajul în timpul dictării, rezultatul se adaugă la final. Textul și atașamentele se păstrează. Verifică textul și trimite-l cu Enter sau Trimite.

## Ghidează sau oprește o execuție în curs

Cât timp agentul lucrează, poți continua să scrii și să trimiți mesaje, de exemplu „verifică și errata”. Acestea afișează **În așteptarea livrării** până când agentul le preia la pasul următor. Poți edita ciorna în timp ce VERA trimite un mesaj sau așteaptă aprobarea ta. Poți trimite din nou după acceptarea mesajului sau soluționarea aprobării. Ciorna rămâne în sesiunea ei când schimbi pagina.

În timpul unui răspuns, poți pregăti o ciornă cu alt model, alt nivel de reasoning sau alt rol și o poți trimite imediat. VERA o păstrează și o pornește ca tura următoare, cu aceste setări, după ce se încheie tura curentă; până atunci o poți edita în continuare. **Anulează trimiterea** păstrează ciorna netrimisă. Ciorna rămâne netrimisă și dacă oprești tura, dacă schimbi modul de permisiuni, dacă apare o eroare sau dacă treci la altă sesiune înainte de încheierea turei. Cu aceleași setări, poți trimite o instrucțiune suplimentară către tura activă.

**Oprește** încheie execuția curentă. Escape deschide **Oprești execuția curentă?** cu butonul **Oprește** focalizat. Apasă Enter pentru a opri tura. Lucrul deja finalizat, cum ar fi modificările de fișiere aplicate, rămâne.

## Răspunde la o întrebare

Când VERA pune o întrebare, alege o variantă sau scrie răspunsul tău, apoi selectează **Trimite răspunsul**. Poți apăsa și Enter în câmpul răspunsului. Poți scrie și trimite răspunsul în caseta principală de mesaj. Răspunsul poate avea cel mult 2.000 de caractere, fără imagini. Dacă depășește limita sau conține imagini, ciorna rămâne în caseta de mesaj pentru editare. Cardul marchează varianta recomandată. Poți selecta **Anulează întrebarea** pentru a continua execuția cu o anulare sau poți opri execuția. Deschide o întrebare în așteptare din meniul de activitate al workbench-ului.

În setările **Agent și chat** ale workbench-ului, opțiunea **Folosește răspunsurile recomandate după un interval** este dezactivată implicit. Activeaz-o și stabilește un număr întreg de la 1 la 1440 de minute. Cardul afișează termenul când se poate aplica o recomandare validă, iar conversația marchează răspunsul automat. Timpul continuă să curgă în fundal și la reîncărcarea interfeței. Operațiunile care necesită aprobare o cer separat.

## Urmărește sesiunile delegate

Când VERA deleagă o sarcină, sesiunea copil apare indentată sub sesiunea părinte în lista de sesiuni, cu rezultatul ultimei execuții delegate. Folosește săgeata din fața sesiunii părinte pentru a-i afișa sau ascunde sesiunile copil; VERA reține alegerea pentru workbench. Cât timp sesiunile copil sunt ascunse, rândul părinte arată dacă una dintre ele te așteaptă, a eșuat sau rulează. Selectează o sesiune copil pentru a-i deschide fila Chat și a-i urmări conversația; dacă o deschizi din activitate sau dintr-o notificare, apare în listă. Pentru a reveni la sesiunea părinte, selectează rândul ei de deasupra sesiunilor copil. **Mută mai sus** și **Mută mai jos** mută o sesiune copil printre sesiunile surori, iar o sesiune părinte împreună cu sesiunile ei copil. O sesiune copil al cărei părinte este arhivat sau lipsește din rezultate apare separat.

Pentru a opri o sesiune copil în curs, deschide-o și folosește **Oprește** lângă câmpul pentru mesaje. Sesiunea părinte poate continua. Dacă se cere aprobare, folosește cardul de aprobare din sesiunea respectivă. Când redeschizi oricare dintre sesiuni după repornirea VERA, legătura și rezultatul execuției delegate rămân disponibile.

Când pornește o sesiune copil, agentul părinte îi poate alege rolul potrivit sarcinii, de exemplu **Redactor tehnic** pentru documentație; altfel sesiunea copil preia rolul părintelui. **Rol** din sesiunea copil arată alegerea. Agentul părinte poate trimite instrucțiuni noi în aceeași conversație copil și îi poate alege modelul și nivelul de raționament pentru rundele următoare. Mesajele sunt etichetate **Instrucțiune de la agentul părinte**. Dacă sesiunea copil este activă, o instrucțiune eligibilă așteaptă următoarea cerere către model. Folosește cardul de aprobare din sesiunea copil când este necesară o decizie a utilizatorului. Agentul poate alege și unul dintre rolurile tale, după descrierea lui.

Agentul părinte poate verifica dacă o instrucțiune este încă în coadă și în ce tură a primit-o sesiunea copil. Dacă oprești sesiunea copil înainte de livrare, instrucțiunea poate fi preluată în tura următoare. Oprirea cere și închiderea programelor de fundal ale sesiunii copil, inclusiv a celor pornite în ture anterioare.

O sesiune copil nouă pornește în modul de permisiuni curent al sesiunii părinte. Copilul unei sesiuni părinte în Bypass pornește în Editare automată, cu excepția cazului în care activezi **Permite acces complet pentru sarcinile delegate** în **Setări > Date și confidențialitate** și confirmi. Setarea este oprită implicit și se aplică lansărilor viitoare din toate workbench-urile; dacă o oprești, sesiunile existente își păstrează modul. După lansare, alege separat modul fiecărei sesiuni în câmpul ei de compunere. Pentru a limita accesul unei sesiuni copil, schimbă modul în chatul ei.

Într-o copie de lucru partajată, lasă o sesiune copil să termine implementarea și verifică predarea înainte de a porni următoarea.

O sesiune delegată în Bypass respectă aceleași reguli ca o sesiune Bypass directă: comenzile shell, programele pluginurilor și modificările de fișiere rulează fără să întrebe, inclusiv publicarea la distanță, de exemplu `git push`. Programele blocate, verificarea instalării pluginurilor și pluginurile de probă își păstrează propriile aprobări. În Întreabă și Editare automată, comenzile shell rulează automat doar dacă se potrivesc unui prefix salvat de utilizator în workbench; pentru celelalte, ți se cere aprobarea în chatul sesiunii copil.

## Niveluri de detaliu

**Nivel de detaliu** se setează pentru fiecare workbench în **Editează workbench-ul** → **Agent și chat**:

| Nivel | Ce afișează conversația |
|---|---|
| **Verbose** | Fiecare apel de instrument cu argumentele și rezultatul său, raționamentul modelului și, sub fiecare mesaj al tău, data și ora trimiterii și statisticile de tokenuri |
| **Normal** | Apelurile de rutină ale instrumentelor, grupate într-o linie extensibilă **Operații** |
| **Minimal** | Ascunde apelurile de rutină și afișează un indicator cât timp agentul lucrează. Apelurile eșuate afișează doar **Eroare**; selectează indicatorul pentru a vedea comanda și detaliile erorii. |

Aprobările care te așteaptă, erorile și cardurile de descărcare sunt afișate la orice nivel; aprobările automate obișnuite sunt ascunse la **Minimal** și grupate la **Normal**. Scrierile pe dispozitiv și operațiile ireversibile ale pluginurilor rămân vizibile. Nivelul schimbă doar afișarea; sesiunea salvată și exporturile ei sunt întotdeauna complete.

Activitatea instrumentelor arată pe scurt acțiunea, fișierul, pagina sau comanda vizată și starea. Extinde operația pentru rezultat sau pentru comanda exactă și folderul de lucru. **Detalii tehnice** conține numele instrumentului, durata, argumentele originale și rezultatul brut; fragmentele mari salvate pot fi încărcate integral. Un cod de ieșire diferit de zero apare ca eroare, iar rulările în fundal au o etichetă distinctă. Nivelurile de detaliu și cererile de aprobare își păstrează comportamentul. Operațiile de actualizare a planului arată pașii efectivi și starea lor la extindere; detaliile tehnice sunt opționale și separate.

## Raționament

Pentru modelele care îl acceptă, **Nivel de reasoning** oferă **Implicit** și nivelurile declarate de model, de exemplu **Minim**, **Redus**, **Mediu**, **Ridicat** sau **Maxim**. Nivelurile mai ridicate gândesc mai mult înainte de a răspunde. Pentru modelele fără niveluri de raționament, controlul este ascuns. Noul nivel se aplică atunci când trimiți următoarea tură. Textul raționamentului este afișat doar la **Verbose**.

## Sesiuni lungi și context

Indicatorul de context arată cât din bugetul de intrare este utilizat, după rezervarea spațiului pentru răspuns și a marjei de siguranță. Când o sesiune devine prea lungă pentru model, VERA rezumă istoricul mai vechi (**Se rezumă istoricul…**). Între timp indicatorul se rotește și păstrează ultimul procent, care se actualizează când următoarea cerere este pregătită. Transcriptul complet rămâne salvat și vizibil. O linie în conversație marchează fiecare loc în care s-a întâmplat acest lucru.

Selectează indicatorul de context pentru a deschide **Utilizare și limite**. **Contextul modelului** arată separat bugetul de intrare și fereastra totală de context și marchează estimările. **Utilizare în această sesiune** afișează tokenurile de intrare și de ieșire înregistrate pentru conversație, inclusiv după repornire. O parte din utilizare poate să nu fi fost raportată. Statisticile ultimei ture sunt separate. **Limitele furnizorului** identifică conexiunea activă. Cu un abonament ChatGPT, **Vezi utilizarea în ChatGPT** deschide pagina de setări în browserul de sistem.

În **Contextul modelului**, **Rezumat** arată aceste valori, iar **Defalcare** împarte ultima cerere pe categorii: reguli de sistem, WORKBENCH.md, mediu, skill-uri, programe, definiții de unelte, mesajele utilizatorului și ale asistentului, raționament, rezultatele uneltelor (fișiere, căutare, web, shell și altele), rezumatul istoricului și imagini. Numărul de tokeni este o estimare, iar categoriile însumează mărimea cererii. Selectează **Reguli de sistem**, **WORKBENCH.md**, **Mediu**, **Skill-uri**, **Programe** sau **Definiții de unelte** pentru a citi textul exact al acelei cereri și a-l copia, chiar și când VERA a refuzat-o pentru că nu încăpea în context. VERA păstrează acest text doar cât rulează; după o repornire, el este din nou disponibil de la următoarea cerere a sesiunii.

Pentru API-ul OpenAI, VERA afișează ultimele limite de cereri și tokenuri observate pentru modelul activ, împreună cu ora observației. Pentru o conexiune MiniMax M Plan, afișează consumul și orele de resetare pentru intervalele de cinci ore și de o săptămână.

Pentru o conexiune internațională MiniMax M Plan salvată, VERA consultă furnizorul când deschizi dialogul. Afișează procentul utilizat și ora locală a resetării pentru intervalul de 5 ore și cel săptămânal, dacă MiniMax le raportează. Un interval fără limită este marcat separat. Dacă verificarea eșuează, selectează **Încearcă din nou**. Cotele sunt separate de tokenurile înregistrate în sesiune și nu se aplică opțiunii MiniMax API cu plată în funcție de consum.

Pentru conexiunile cu cheie API OpenAI, **Ultima limită API observată** arată valorile raportate pentru modelul selectat într-un răspuns la o cerere existentă. Sunt afișate ora observației și valorile și orele de resetare disponibile pentru cereri, tokenuri și, separat, tokenuri de proiect. La ora resetării, grupul este marcat ca expirat. VERA nu estimează un nou număr rămas. Fără anteturi valide, limitele nu sunt disponibile. Aceste date nu reprezintă utilizarea lunară, cheltuielile, soldul de credit sau cota abonamentului ChatGPT. Pentru alte conexiuni, limitele nu sunt disponibile.

Dacă ultima tură eșuează din cauza unei erori temporare a furnizorului, alege **Reîncearcă** pentru a retrimite mesajul. La o eroare de limită de context, alege **Compactează acum** când butonul este disponibil. Dacă primul mesaj al unei sesiuni este refuzat, conversația arată de câți tokeni are nevoie VERA și câți lasă modelul pentru intrare; setează o fereastră de context mai mare pentru model în **Furnizori**. Când un răspuns se oprește la limita de ieșire a modelului, conversația arată că răspunsul este incomplet; mărește **Ieșire maximă** a modelului în **Furnizori** sau alege **Continuă** pentru o tură nouă. **Continuă** apare și după limita de apeluri ale instrumentelor. Dacă modelul încheie o tură fără niciun răspuns, conversația o spune; alege **Reîncearcă** sau verifică setările modelului.

Dacă furnizorul refuză cererea din cauza dimensiunii, alege **Schimbă imaginile și reîncearcă**, debifează atașamentele de scos și alege **Retrimite mesajul**. Atașamentele inițiale rămân vizibile în conversație.

**Caută în conversație** caută în sesiunea curentă. Apasă Enter pentru potrivirea următoare și Shift+Enter pentru cea anterioară. Trimiterea unui mesaj sau acțiunea **Mergi la ultimul mesaj** te duce la final. Banda de marcaje de la marginea stângă a conversației are câte un marcaj pentru fiecare mesaj al tău; indică un marcaj pentru a previzualiza mesajul și selectează-l pentru a sări la el.

## Arhivează, șterge și exportă

- **Arhivează** mută o sesiune încheiată în **Sesiuni arhivate**; **Restaurează** o readuce. Nu se pierde nimic.
- **Șterge** elimină sesiunea și artefactele ei după o confirmare. Fișierele descărcate de agent rămân în workbench.
- **Exportă Markdown** scrie un transcript lizibil cu rezumate ale instrumentelor, citări și modificări aplicate; **Exportă JSON** scrie înregistrarea completă a evenimentelor. Ambele deschid un dialog de salvare și funcționează și în workbench-urile doar pentru citire.

Marcajele salvate ale mesajelor rămân în exporturile JSON; Markdown indică mesajele utilizatorului cu marcaj. Marcajele aparțin sesiunii și nu sunt trimise agentului.

## Panoul din dreapta

Folosește **Arată sau ascunde panoul din dreapta** pentru a vedea filele sesiunii deschise. **Modificări și artefacte** afișează modificările fișierelor din sesiune și rezultatele text salvate, cu butoanele **Exportă** și **Arată în folder** pentru artefacte. Secțiunea **Fișiere descărcate** a workbench-ului apare sub artefacte. **Plan** afișează lista de sarcini a agentului. Vezi [Filele panoului din dreapta](workbenches.md) pentru selecția implicită și activarea celorlalte file.

Selectează o editare din **Modificări** pentru a-i deschide diferențele într-un tab lângă Chat.

Cere agentului să găsească și să refolosească un artefact text salvat în aceeași sesiune, inclusiv după
ce o redeschizi. Pentru a alege un anumit artefact, dă-i referința exactă `artifact:...`.

**Modificări** grupează operațiile de editare înregistrate după tur, când apelul de instrument poate fi legat de un tur salvat. Restul apar la **Neatribuite**. Fiecare editare își păstrează patch-ul, chiar dacă o editare ulterioară o anulează. Acesta este un istoric al operațiilor, nu o diferență netă sau un instantaneu al turului.

## File deschise

În **Setări > Aspect și limbă**, la **Mod de deschidere a filelor**, alege **File separate** sau **Filă de previzualizare**. În **Editează workbench-ul > Interfață**, fiecare workbench poate folosi setarea globală sau poate alege propriul mod. În **Fișiere**, **Deschide** urmează modul activ al workbench-ului. Pentru un singur fișier, alege din meniul contextual **Deschide ca previzualizare** în modul File separate sau **Deschide în tab separat** în modul Filă de previzualizare. Următoarea previzualizare o înlocuiește pe cea de lângă Chat. Fixează fila de previzualizare pentru a păstra fișierul deschis. Previzualizarea este disponibilă cât timp rulează VERA. Filele separate și fixate pot fi restaurate după repornire.

Alege **Redeschide ultima filă închisă** lângă Chat pentru a recupera un document sau o comparație din sesiunea curentă. Fă clic dreapta pe o filă și alege **Fixează fila** ca să rămână lângă Chat când închizi mai multe file. Alege **Caută în filele deschise** pentru a filtra după titlu sau cale, apoi selectează rezultatul cu mouse-ul ori cu săgețile și Enter.

Din meniul unei file deschise, alege **Afișează lângă Chat** ca să o citești în dreapta, cu conversația în stânga. Selectează altă filă pentru a o afișa în dreapta. Trage separatorul sau selectează-l și folosește săgețile pentru redimensionare. **Închide vederea alăturată** revine la un singur panou și păstrează filele deschise. Într-o fereastră îngustă, folosește bara de file.

## Feedback și revizuirea planului

Alege **Deschide planul** în Chat pentru a vedea pașii planului curent. Răspunde la cererea de decizie din cardul întrebării. Dacă ești în altă sesiune, notificarea sau intrarea din **Activitate** deschide sesiunea și fila **Plan**.

În **Plan**, alege **Adaugă comentariu** pentru un pas întreg sau selectează mai întâi text dintr-un singur pas pentru a cita fragmentul. Cu tastatura, selectează cu Shift și săgețile în **Textul pasului**, apoi alege **Folosește textul selectat**; **Întregul pas** elimină fragmentul. Pașii goi acceptă doar comentarii pentru întregul pas. Scrie feedback pe mai multe rânduri, de exemplu „Verifică tensiunea înainte de programare”, și alege **Salvează schița**. Salvarea nu trimite mesaje și nu pornește agentul. Anulare sau Escape renunță la editările nesalvate și readuce focalizarea în Plan.

Numărul schițelor și al comentariilor trimise deschide comentariile acelui pas exact. **Editează feedbackul** schimbă doar textul; **Șterge feedbackul** elimină o schiță. Fiecare înlocuire a planului invalidează ancorele anterioare, chiar dacă unele texte sunt identice. **Necesită reancorare** păstrează schițele lizibile: alege **Reancorează**, selectează un pas curent numerotat, alege explicit întregul text sau un fragment, apoi **Salvează reancorarea**. Schițele salvate rămân după închiderea sau schimbarea sesiunii.

**Revizuiește planul** trimite întregul plan curent și toate schițele valide într-o singură cerere în același chat. Agentul poate revizui planul structurat sau cere lămuriri, dar nu poate executa pași, modifica fișierele proiectului, rula programe sau comenzi ori acorda permisiuni în timpul revizuirii. Mesajele obișnuite sunt suspendate până la încheiere; **Oprește** încheie doar revizuirea, nu și programele independente din fundal. Modul de permisiuni doar pentru citire permite revizuirea planului; sesiunile arhivate și workbench-urile doar pentru citire permit numai consultarea.

**Revizuiri anterioare** păstrează comentariile trimise, contextul citat și rezultatele, inclusiv după golirea planului. Dacă trimiterea eșuează, schițele rămân disponibile. **Reîncearcă revizuirea** confirmă o trimitere cu răspuns necunoscut folosind cererea originală, fără a crea o a doua revizuire. După o revizuire acceptată dar eșuată, oprită sau limitată de context, **Restaurează feedbackul** pregătește schițele lipsă fără a suprascrie editările sau istoricul. Reîncercarea din chat face același lucru. Reancorează schițele învechite și alege din nou explicit **Revizuiește planul**; restaurarea nu trimite cereri automat. Limitele existente ale contextului conversației rămân valabile.

Schimbările de model actualizează afișarea. Editorul deschis păstrează feedbackul nesalvat, dar ascunde citatul capturat anterior; selectează explicit o țintă curentă înainte de a salva un comentariu nou sau o reancorare.

## Marcaje

Treci cu indicatorul peste un mesaj propriu sau folosește Tab pentru a ajunge la pictograma de marcaj. Alege **Marchează**; pictograma plină oferă **Elimină marcajul**. Previzualizarea de pe margine arată primul rând al mesajului și începutul răspunsului agentului, cu aceeași acțiune de marcaj. Modificarea apare imediat; dacă salvarea eșuează, starea anterioară revine și apare o eroare. În sesiunile arhivate și workbench-urile doar pentru citire poți doar consulta marcajele.

Marcajele de pe margine sunt pline, în culoarea principală și puțin mai lungi. Un grup este marcat dacă oricare mesaj din el are un marcaj. Folosește **Marcajul următor** (**Ctrl+Alt+N**) sau **Marcajul anterior** (**Ctrl+Alt+P**) pentru a sări între mesaje; navigarea se oprește la primul sau ultimul marcaj. Modifică tastele în **Setări → Comenzi rapide**.

Fila **Marcaje** din panoul din dreapta listează în ordine marcajele acestei conversații, fiecare cu începutul mesajului tău și al răspunsului. Activeaz-o din **Editează workbench-ul > Interfață > Filele panoului din dreapta**. Scrie în **Filtrează marcajele** ca să cauți în textul mesajului sau al răspunsului; numărul arată atunci potrivirile din total. Alege un rând sau apasă Enter ca să sari la mesaj în Chat; săgețile mută între rânduri. Bifează rânduri (sau **Selectează tot** pentru rândurile filtrate) și alege **Elimină selecția**, ori elimină un singur rând cu iconița de coș. **Șterge toate** elimină, după confirmare, toate marcajele conversației, indiferent de filtru. Eliminarea unui marcaj nu șterge niciodată mesajul; dacă eliminarea eșuează, nu se schimbă nimic și apare o eroare. Sesiunile arhivate și workbench-urile doar-citire permit doar filtrarea și saltul.

## Comenzi shell

Folosește opțiuni neinteractive: intrarea standard a agentului este închisă. Comenzile în prim-plan întorc codul de ieșire, cel mult 12.000 de caractere (începutul și sfârșitul unei ieșiri mai lungi) și jurnalul complet în `.vera/runs`. Cele în fundal întorc un identificator; agentul citește `program_output`, cu `until` pentru mesajul de disponibilitate, și le oprește cu `program_stop`. Continuă după încheierea apelului, dar se opresc cu sesiunea, aplicația sau modul Bypass care le-a pornit. Procesul moștenește mediul utilizatorului fără cheile furnizorilor VERA sau valorile acreditărilor stocate. Comenzile sunt limitate la 4.096 de caractere.

Aprobările comenzilor și prefixele salvate sunt descrise în [Permisiuni](permissions.md); folderele din afara workbench-ului în [Workbench-uri](workbenches.md).

## Comenzi în Rulări

Deschide **Rulări** în panoul din dreapta pentru comanda exactă, folder, ieșire în timp real, cod de ieșire și durată. **Oprește** încheie întregul arbore de procese; agentul vede oprirea la următoarea citire a ieșirii. Pentru rulările încheiate, **Deschide jurnalul** deschide jurnalul păstrat în vizualizatorul text, inclusiv ieșirea dinaintea cozii afișate; dintr-un jurnal de peste 8 MiB se afișează ultimii 8 MiB. Sesiunea curentă este selectată implicit; alege **Toate sesiunile** pentru alte rulări. Programele pluginurilor își păstrează etichetele declarate.

## Terminalul utilizatorului

Deschide **Terminal** în panoul din dreapta sau apasă **Ctrl+Shift+T**. Shell-ul interactiv pornește în folderul workbench-ului, folosind Setări → Comenzi. Creează și închide file cu **Terminal nou** și **Închide terminalul**; redimensionează panoul pentru a rearanja ieșirea. Programele interactive acceptă tastarea. Oprirea sesiunii agentului lasă terminalele active; închiderea sau înlocuirea workbench-ului și ieșirea din VERA le închid. Suportul nativ este inclus.

Răspunsurile și blocurile de cod au acțiuni separate de copiere. Executarea este disponibilă pentru blocuri complete etichetate explicit PowerShell sau Bash, cu 1–16.384 de caractere și fără caractere de control ale terminalului. Execută folosește terminalul selectat dacă shell-ul corespunde blocului și linia de comandă este goală. Dacă terminalul nu e disponibil, poți alege altul pregătit. Când niciun terminal nu e pregătit, VERA deschide unul curat, fără profiluri shell. Textul netrimis și programele interactive rămân neatinse. **Terminal nou** pornește în continuare shell-ul configurat cu profilurile obișnuite. Anulare sau Escape readuce focalizarea pe Execută.

Fiecare terminal pornește privat. Pentru a permite agentului să citească unul, vezi [Permisiuni](permissions.md).

## Agent, artefacte și exporturi

Rezultatele instrumentelor trimise furnizorului, răspunsurile transmise, căutarea în sesiuni, artefactele salvate și exporturile JSON/Markdown ale sesiunilor conțin textul așa cum a fost citit sau salvat. Erorile furnizorului, testele conexiunii și jurnalul local arată credențialele stocate așa cum sunt; doar un export de diagnosticare le înlocuiește. Citirea terminalului cere în continuare acordul pentru acel terminal.
