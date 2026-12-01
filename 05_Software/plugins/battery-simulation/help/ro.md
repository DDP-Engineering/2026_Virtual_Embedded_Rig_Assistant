# Simularea celulei de baterie (PyBaMM)

Acest plugin permite agentului să simuleze o celulă litiu-ion cu PyBaMM: cum evoluează tensiunea, starea de încărcare și temperatura pe un profil de sarcină, când o limită de tensiune, SOC sau temperatură o oprește, cum se schimbă rezultatul într-un baleiaj și cât de bine se potrivește modelul cu o descărcare măsurată. Poate simula profilul pe celulă al unei baterii dimensionate cu battery-ups-sizing. Rezultatele ajung în `electrical-automation-results/`, lângă celelalte rezultate electrice, și devin învechite când se schimbă proiectul, profilul sau datele măsurate.

## De ce are nevoie

- **cell-sim**, un script Python cu PyBaMM pe care VERA îl instalează singur cu **Instalează dependențele**.
- **Un fișier de proiect de simulare** (`vera-cell-simulation`): modelul, setul de parametri și eventualele suprascrieri cu sursa lor, SOC-ul inițial, temperatura ambiantă, limitele și profilul.
- Setul de parametri descrie celula pe care a fost măsurat (ORegan2022 = LG M50, 5 Ah) și este valabil în domeniul declarat (circa 25-27,5 °C, descărcări până la C/2 cu DFN sau SPMe termic concentrat, altfel până la C/10); în afara lui rularea este refuzată, dacă nu acceptați o extrapolare preliminară.

## Cum se folosește

Agentul folosește skill-ul `cell-simulation`.

- „Simulează celula LG M50 la C/2 de la plin și arată-mi tensiunea și temperatura.”
- „Rămân celulele bateriei UPS dimensionate peste 3,0 V timp de 15 minute?”
- „Baleiază temperatura ambiantă de la 25 la 27 °C.”
- „Compară simularea cu descărcarea mea măsurată la C/2.”

## Risc și aprobări

- **Sigur** (rulează fără întrebare): toate operațiile. Pluginul citește fișiere din workbench și scrie un dosar nou de rezultate; telemetria PyBaMM este oprită, nu se descarcă nimic și nu se comandă nicio celulă sau BMS.

## Limite

Se simulează o singură celulă; o baterie este considerată din celule identice și echilibrate. Nu există model de îmbătrânire, deci nu se prezic durata de viață sau numărul de cicluri. Un eșec al solverului este raportat cu diagnosticul său, niciodată ca rezultat.
