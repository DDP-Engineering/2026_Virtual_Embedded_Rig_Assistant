# Producție fotovoltaică (pvlib)

Acest plugin îi permite agentului să estimeze câtă energie produce un sistem PV într-un amplasament: verifică datele meteo, simulează oră cu oră cu pvlib puterea fiecărui câmp de module și a fiecărui invertor, arată energia pierdută prin limitarea invertorului, verifică tensiunile și curenții stringurilor față de limitele din fișa invertorului și compară producția cu sarcinile din modelul electric. Rezultatele ajung în `electrical-automation-results/`, alături de celelalte rezultate electrice, și devin învechite când se schimbă sarcinile, proiectul sau fișierul meteo.

## Ce îi trebuie

- **pv-design**, un script Python cu pvlib pe care VERA îl instalează singur cu **Instalează dependențele**.
- **Un fișier meteo** în workbench: un fișier EPW, un fișier PVGIS TMY JSON sau un CSV cu `time,ghi,dni,dhi,temp_air[,wind_speed]` ale cărui momente au decalaj UTC. Pluginul nu descarcă nimic; descărcați-l dumneavoastră (de exemplu din PVGIS) sau lăsați agentul să-l descarce cu aprobarea dumneavoastră.
- **Un fișier de proiect PV** (`vera-pv-project`): amplasamentul, fișierul meteo, valorile modulelor și invertoarelor din fișele lor tehnice, cu sursa, câmpurile de module, pierderile și, pentru potrivirea cu sarcinile, sarcinile din modelul electric cu un profil zilnic.

## Cum îl folosiți

Agentul folosește skill-ul `pv-yield`.

- „Verifică fișierul meteo din pv/roof.json."
- „Simulează producția acoperișului și spune-mi cât se pierde prin limitare."
- „Compară 2 stringuri de câte 9 module cu un string de 18."
- „Cât din sarcina biroului poate acoperi acoperișul?"

## Risc și aprobări

- **Sigur** (rulează fără întrebare): toate operațiile. Pluginul citește fișiere din workbench și scrie un dosar nou de rezultate; nu modifică niciodată proiectul, fișierul meteo sau modelul electric și nu comandă niciun invertor.

## Limite

Cifrele sunt estimări preliminare pentru un singur scenariu meteo, nu o garanție de producție. Umbrirea intră doar ca procent de pierdere; o valoare lipsă din fișa tehnică lasă verificarea ei „neevaluată". Aprobarea racordării la rețea rămâne în afara pluginului.
