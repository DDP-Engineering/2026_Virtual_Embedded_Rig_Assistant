# Proiectare iluminat

Proiectarea iluminatului îi oferă agentului instrumentul integrat `lighting_design` al VERA pentru iluminatul interior sau de siguranță al unei încăperi dreptunghiulare. O încăpere și un corp de iluminat cu fișierul lui `.ies` sau `.ldt` sunt de ajuns: fiecare valoare lipsă ia o valoare implicită declarată (reflectanțe 0,7/0,5/0,2, plan de lucru la 0,75 m, factor de mentenanță 0,8, grila din EN 12464-1), pe care o poți schimba ulterior. Nivelul preliminar dă componenta directă pe grilă, partea interreflectată, media, minimul și uniformitatea estimate, UGR la observatori presupuși sau dați, iluminarea pereților, a tavanului și cea cilindrică, corpurile necesare, puterea instalată, LENI și o verificare a sarcinilor de iluminat din modelul electric, cu un tabel de sinteză la început. Poate propune o amplasare, poate ordona corpurile dintr-un catalog și poate exporta pozițiile în CSV. Nivelul de verificare citește un raport DIALux evo, ca înregistrare sau ca text, și dă verdictele motorului când raportul corespunde proiectului. VERA nu scrie niciun fișier DIALux și nu rulează DIALux.

## Ce necesită

- Fără programe: pluginul aduce un skill, iar agentul folosește instrumentul integrat al VERA, oferit doar cât timp pluginul este activat. Nu e nimic de instalat.
- Un proiect de iluminat, minimum o încăpere și un corp de iluminat. Agentul completează ce știi; restul sunt valori implicite listate la Ipoteze în rezultat.
- Fișierele `.ies` sau `.ldt` ale producătorului, nemodificate, în `electrical-automation-photometry/` sau acolo unde sunt deja în workbench. Un corp fără fișier, dar cu un flux din catalog sau din proiect, se calculează ca downlight lambertian, iar ipoteza este declarată.
- Opțional: un catalog industrial cu corpuri de iluminat, propriul tău tabel de cerințe cu rândurile standardului aplicabil, un model electric cu sarcinile de iluminat.
- Pentru verificare: DIALux evo pe Windows, unde construiești aceeași încăpere, calculezi și exporți raportul.

## Cum se folosește

- „Calculează acest birou de 8 pe 6 m cu aceste panouri.” (skill `lighting-design`)
- „Câte corpuri de acestea îmi trebuie pentru 500 lx și unde le pun? Exportă pozițiile.”
- „Ce corp din catalog dă acestei încăperi 500 lx cu cea mai mică putere?”
- „Verifică iluminatul de siguranță al căii de evacuare de-a lungul holului.”
- „Mai corespunde sarcina de iluminat din model cu corpurile? Actualizeaz-o.”
- „Iată textul raportului DIALux: verifică încăperea față de el.”

Fișierele de proiect, fotometrie, tabele de cerințe și rapoarte stau în `electrical-automation-lighting/` și `electrical-automation-photometry/`; fiecare rezultat ajunge în `electrical-automation-results/<run-id>/` și nu suprascrie niciodată unul anterior. Un rezultat devine învechit când sarcinile de iluminat din model sau unul dintre fișierele citite se schimbă.

## Riscuri și aprobări

Instrumentul scrie: nu este oferit în sesiunile Doar citire, iar VERA cere aprobare înainte să salveze un rezultat, un fișier de amplasare sau un fișier de proiect, ca la orice scriere de fișier. Nu modifică niciodată singur modelul electric: când sarcinile de iluminat diferă de corpuri, propune modificarea, iar modelul se schimbă doar prin modificarea de model aprobată obișnuită. Nu pornește niciun program. Nu are comenzi de citire sau scriere pe dispozitiv și nici comenzi ireversibile.

## Limite

- Windows x64 și Linux x64. Verificat pe Windows x64 și WSL2; încă nerulat pe Ubuntu x64 nativ.
- Nivelul preliminar este o estimare: partea interreflectată este o medie a încăperii, deci minimul și uniformitatea estimate rămân apropiate de cele ale componentei directe. Un proiect verificat are nevoie de raportul unui motor fotometric.
- UGR după formula CIE 117 în pozițiile observatorilor; UGR tabelar din CIE 190 nu se calculează.
- Iluminatul de siguranță se verifică după EN 1838 pe lumina directă la nivelul pardoselii; durata, semnalizarea și alimentarea de siguranță nu se verifică. Iluminatul exterior și rutier nu este acceptat.
- VERA nu livrează niciun tabel dintr-un standard: cerințele vin de la tine sau din tabelul tău de cerințe.
