# Sarcini programate

O sarcină programată este un prompt pe care VERA îl trimite singură, la orele alese de tine, în workbench-ul ales de tine. O poți folosi, de exemplu, pentru un build în fiecare noapte sau pentru un rezumat al celor mai noi jurnale în fiecare vineri. Deschide pagina cu **Sarcini programate** din bara laterală.

## Creează o sarcină

Alege **Sarcină nouă**, completează câmpurile și alege **Salvează**. Nimic nu se schimbă înainte de salvare.

| Câmp | Ce face |
|---|---|
| **Nume** | Denumește sarcina și sesiunile rulărilor ei |
| **Workbench** | Unde rulează sarcina. Nu trebuie să fie deschis |
| **Prompt** | Ce primește agentul, ca și cum ai fi scris textul într-o sesiune nouă |
| **Când** | Orele sarcinii, vezi mai jos |
| **Rol**, **Model**, **Nivel de reasoning** | Lasă valorile implicite din workbench sau alege altele pentru această sarcină |
| **Mod de permisiuni** | Ce poate face sarcina fără să întrebe, vezi mai jos |
| **Rulează o oră ratată când VERA revine** | Ce se întâmplă cu o oră la care VERA nu rula |

Comutatorul din listă pornește sau oprește o sarcină. **Rulează acum** o pornește imediat, chiar dacă este oprită. **Șterge** elimină sarcina și istoricul ei; sesiunile rulărilor rămân. Poți avea cel mult 50 de sarcini.

## Alege orele

| Fel | Exemplu | Observații |
|---|---|---|
| **O dată** | 24 decembrie, 09:00 | Sarcina se oprește singură când pornește |
| **La fiecare** | La fiecare 2 ore | Între 15 minute și 24 de ore, numărate din momentul în care salvezi intervalul |
| **În anumite zile** | De luni până vineri, la 02:00 | Cel puțin o zi a săptămânii |

Orele sunt cele locale ale computerului. Când se schimbă ora, o oră care nu există în acea zi se mută înainte cu durata schimbării, iar o oră care apare de două ori rulează o singură dată.

## VERA trebuie să ruleze

VERA pornește sarcinile doar cât timp rulează și computerul este activ. Fereastra poate fi minimizată sau ascunsă în zona de notificare.

- Activează **Minimizează în zona de notificare la închidere** în **Setări** → **Date și confidențialitate**. Fără această opțiune, închiderea ferestrei oprește VERA, iar pagina îți spune acest lucru.
- Activează **Menține computerul activ** pe aceeași pagină dacă sarcinile rulează noaptea.
- Activează **Pornește VERA la conectare** pe aceeași pagină dacă sarcinile trebuie să ruleze și după repornirea computerului. VERA pornește atunci în zona de notificare, fără fereastră, când te conectezi.

O oră este ratată când VERA nu a putut porni sarcina în 10 minute. Cu **Rulează o oră ratată când VERA revine**, sarcina rulează atunci o singură dată, oricâte ore a ratat. Fără această opțiune, sarcina așteaptă ora următoare, iar istoricul arată **Omisă**.

Dacă vine o oră cât timp rularea anterioară a aceleiași sarcini este încă activă, acea oră este omisă. Dacă limita de ture simultane este atinsă, sarcina așteaptă până se termină o tură.

## Aprobări

O sarcină lucrează în modul de permisiuni ales pentru ea și este posibil ca nimeni să nu fie acolo ca să răspundă. O rulare care are nevoie de aprobare o așteaptă, cu aceeași notificare ca orice altă sesiune. Rezultatul ei arată atunci **Necesită aprobare** în loc de **Rulează**, sau **Necesită răspuns** când a pus o întrebare. Cât timp așteaptă, sarcina nu mai rulează.

Pentru ca o sarcină să se termine singură:

- Alege **Editare automată** și permite comenzile de care are nevoie. Când agentul cere o comandă în acest workbench, alege **Permite întotdeauna**. Lista se află în **Editează workbench-ul** → **Agent și chat** → **Comenzi permise**. Unele comenzi cer mereu aprobare, de exemplu ștergerile recursive și push-ul forțat.
- Alege **Doar citire** pentru o sarcină care doar citește și raportează.
- Alege **Bypass** numai dacă accepți ca orice comandă să ruleze fără să întrebe. VERA îți cere confirmarea când îl alegi.

Vezi [Permisiuni](permissions.md) pentru ce permite fiecare mod.

## Rezultate

Lista arată următoarea rulare și rezultatul ultimei rulări. **Editează** arată și ultimele 20 de rulări. Alege un rezultat pentru a deschide sesiunea lui, unde poți citi răspunsul și poți continua conversația.

| Rezultat | Înseamnă |
|---|---|
| **Finalizată** | Agentul și-a terminat răspunsul |
| **Limită atinsă** | Rularea s-a încheiat la una dintre limitele unei ture, vezi [Setări avansate](advanced-settings.md) |
| **Eșuată** | Rularea s-a încheiat cu eroarea afișată, de exemplu pentru că folderul workbench-ului a fost mutat. VERA te și notifică, după opțiunea **Finalizarea unei ture** din [Setări](settings.md) |
| **Oprită** | Ai oprit rularea sau ai închis VERA în timpul ei |
| **Întreruptă** | VERA s-a închis neașteptat în timpul rulării |
| **Omisă** | Ora a trecut fără o rulare |

Fiecare rulare are propria sesiune. După o rulare finalizată, VERA arhivează sesiunile rulărilor finalizate mai vechi și le păstrează pe cele mai noi zece. O sesiune în care ai scris un mesaj nu este arhivată niciodată.
