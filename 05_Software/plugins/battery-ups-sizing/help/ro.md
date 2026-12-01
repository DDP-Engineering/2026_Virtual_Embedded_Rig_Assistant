# Dimensionarea UPS și a acumulatorilor

Acest plugin permite agentului să calculeze cât timp un UPS sau o baterie de acumulatori alimentează sarcinile: construiește profilul de sarcină din sarcinile modelului electric, citește tabelele de descărcare ale producătorului cu metoda pe secțiuni, verifică bateria față de UPS (tensiune DC, tensiune de oprire, putere și curent de vârf, încărcător, temperaturi), dimensionează și ordonează baterii candidate din proiect sau dintr-un catalog industrial și compară sisteme. Rezultatele ajung în `electrical-automation-results/`, lângă celelalte rezultate electrice, și devin învechite când se schimbă sarcinile, proiectul sau catalogul.

## De ce are nevoie

- **ups-sizing**, un script Python fără pachete suplimentare pe care VERA îl instalează singur cu **Instalează dependențele**.
- **Un fișier de proiect** (`vera-ups-project`): pașii de sarcină, autonomia cerută, temperatura ambiantă, starea de sănătate și rezerva de proiectare, valorile bateriei și ale UPS-ului din fișele lor tehnice cu sursa, sistemele sau candidații de evaluat.
- **Tabelul de descărcare al bateriei** (wați sau amperi pe bloc sau celulă pentru fiecare durată până la o tensiune finală). Fără el estimarea este doar preliminară.

## Cum se folosește

Agentul folosește skill-ul `ups-sizing`.

- „Cât rezistă UPS-ul camerei serverelor cu două șiruri?”
- „Câte șiruri din aceste baterii de 12 V îmi trebuie pentru 15 minute?”
- „Ce baterie din catalogul nostru se potrivește UPS-ului de 384 V?”
- „Compară un șir cu două șiruri.”

## Risc și aprobări

- **Sigur** (rulează fără întrebare): toate operațiile. Pluginul citește fișiere din workbench și scrie un dosar nou de rezultate; nu modifică niciodată proiectul, modelul sau un catalog și nu încarcă, nu descarcă și nu comandă nimic.

## Limite

Cifrele sunt estimări inginerești din datele furnizate, nu o autonomie garantată. Lipsa curbelor, a randamentului sau a datelor de temperatură face estimarea preliminară și o trecere „necunoscută”. Pluginul nu proiectează BMS-ul, protecția bateriei sau instalația de încărcare.
